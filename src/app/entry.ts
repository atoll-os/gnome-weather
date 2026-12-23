import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';

import * as Util from '../misc/util.js';
import {LocationRow} from './locationRow.js';

function* locationChildren(
    location: GWeather.Location
): Generator<GWeather.Location> {
    let child = location.next_child(null);

    while (child != null) {
        yield child;
        child = location.next_child(child);
    }
}

function getAllCitiesAndWeatherStations(): GWeather.Location[] {
    const locations = new Set<GWeather.Location>();
    const world = GWeather.Location.get_world();

    if (world) {
        for (const region of locationChildren(world)) {
            for (const country of locationChildren(region)) {
                for (const location of locationChildren(country)) {
                    const level = location.get_level();
                    if (level === GWeather.LocationLevel.ADM1) {
                        for (const cityOrStation of locationChildren(
                            location
                        )) {
                            const level = cityOrStation.get_level();

                            if (level === GWeather.LocationLevel.CITY) {
                                locations.add(cityOrStation);
                            } else if (
                                level === GWeather.LocationLevel.WEATHER_STATION
                            ) {
                                locations.add(cityOrStation);
                            }
                        }
                    } else if (level === GWeather.LocationLevel.CITY) {
                        locations.add(location);
                    } else if (
                        level === GWeather.LocationLevel.WEATHER_STATION
                    ) {
                        locations.add(location);
                    }
                }
            }
        }
    }

    return [...locations.values()];
}

class LocationListModel extends GObject.Object {
    private list: GWeather.Location[];

    static {
        GObject.registerClass(
            {
                Implements: [Gio.ListModel],
            },
            this
        );
    }

    public constructor() {
        super();

        this.list = [];
    }

    public load(): void {
        const items = getAllCitiesAndWeatherStations();
        this.list.push(...items);

        // @ts-expect-error ts-for-gir interface stuff
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        this.items_changed(0, 0, this.list.length);
    }

    public vfunc_get_item_type(): GObject.GType {
        return GWeather.Location.$gtype;
    }

    public vfunc_get_n_items(): number {
        return this.list.length;
    }

    public vfunc_get_item(n: number): GWeather.Location | null {
        return this.list[n] ?? null;
    }
}

const locationListModel = new LocationListModel();
imports.mainloop.idle_add(() => {
    try {
        locationListModel.load();
    } catch (error) {
        console.error(error);
    }

    return false;
});

// Avoid the overhead of closures and Gtk.StringFilter

class LocationFilter extends Gtk.Filter {
    private itemMap: WeakMap<GWeather.Location, string>;
    private filter?: string;
    private filterLowerCase?: string;

    static {
        GObject.registerClass(this);
    }

    public constructor() {
        super();

        this.itemMap = new WeakMap();
    }

    public setFilterString(filter: string): void {
        if (filter !== this.filter) {
            this.filter = filter;
            this.filterLowerCase = this.filter?.toLowerCase() ?? null;
            this.changed(Gtk.FilterChange.DIFFERENT);
        }
    }

    public vfunc_match(item: GWeather.Location): boolean {
        if (!this.filter) return false;

        const cached = this.itemMap.get(item);
        const string = cached ?? item.get_name()?.toLowerCase();
        if (!cached && string) this.itemMap.set(item, string);

        if (this.filterLowerCase)
            return string?.includes(this.filterLowerCase) ?? false;
        else return false;
    }
}

// The city that was typed before those that only have it in their name
class LocationSorter extends Gtk.Sorter {
    private filter = '';

    static {
        GObject.registerClass(this);
    }

    public setFilterString(filter: string): void {
        this.filter = filter.toLowerCase();
        this.changed(Gtk.SorterChange.DIFFERENT);
    }

    private rank(location: GWeather.Location): number {
        const name = location.get_name()?.toLowerCase() ?? '';
        if (name === this.filter) return 0;
        // Shorter names first: they have more in common with the text
        return name.startsWith(this.filter) ? 1 + name.length / 1000 : 2;
    }

    public vfunc_compare(
        a: GWeather.Location,
        b: GWeather.Location
    ): Gtk.Ordering {
        const difference = this.rank(a) - this.rank(b);
        if (difference === 0) return Gtk.Ordering.EQUAL;
        return difference < 0 ? Gtk.Ordering.SMALLER : Gtk.Ordering.LARGER;
    }

    public vfunc_get_order(): Gtk.SorterOrder {
        return Gtk.SorterOrder.PARTIAL;
    }
}

export class LocationSearchEntry extends Adw.Bin {
    private _text: string;
    private _location?: GWeather.Location;

    private entry: Gtk.SearchEntry;
    private listView?: Gtk.ListView;
    private filter: LocationFilter;
    private filtered: Gtk.FilterListModel;
    private sorter: LocationSorter;
    private results: Gtk.SortListModel;
    private listViewHandlerId = 0;
    private searchedText = '';
    private factory: Gtk.SignalListItemFactory;

    static {
        GObject.registerClass(
            {
                Properties: {
                    text: GObject.ParamSpec.string(
                        'text',
                        'text',
                        'text',
                        GObject.ParamFlags.READWRITE,
                        ''
                    ),
                    'placeholder-text': GObject.ParamSpec.string(
                        'placeholder-text',
                        'placeholder-text',
                        'placeholder-text',
                        GObject.ParamFlags.READWRITE,
                        ''
                    ),
                    location: GObject.ParamSpec.object(
                        'location',
                        'location',
                        'location',
                        GObject.ParamFlags.READWRITE,
                        GWeather.Location.$gtype
                    ),
                },
                Signals: {
                    'search-updated': {param_types: [GObject.String.$gtype]},
                    'results-changed': {},
                    'stop-search': {},
                },
            },
            this
        );
    }

    public constructor() {
        super();

        this._text = '';
        this.entry = new Gtk.SearchEntry({
            hexpand: true,
        });
        this.entry.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [_('Search for a city')]
        );

        this.filter = new LocationFilter();
        this.filtered = new Gtk.FilterListModel({
            model: locationListModel as unknown as Gio.ListModel,
            filter: this.filter,
            incremental: true,
        });
        this.sorter = new LocationSorter();
        this.results = new Gtk.SortListModel({
            model: this.filtered,
            sorter: this.sorter,
        });
        this.results.connect('items-changed', () =>
            this.emit('results-changed')
        );
        this.filtered.connect('notify::pending', () =>
            this.emit('results-changed')
        );

        this.factory = new Gtk.SignalListItemFactory();

        this.set_child(this.entry);

        this.bind_property(
            'placeholder-text',
            this.entry,
            'placeholder-text',
            GObject.BindingFlags.DEFAULT
        );
        this.bind_property(
            'text',
            this.entry,
            'text',
            GObject.BindingFlags.BIDIRECTIONAL
        );

        this.entry.connect('search-changed', source => {
            this.searchedText = source.text;
            this.sorter.setFilterString(source.text);
            this.filter.setFilterString(source.text);
            this.emit('search-updated', source.text);
        });

        // The first result is the one meant by the Enter key
        this.entry.connect('activate', () => {
            // Not one of an older text, or before the best one was found
            const isDone =
                this.searchedText === this.entry.text &&
                this.filtered.pending === 0;
            if (this._text && isDone) this.choose(0);
        });
        this.entry.connect('stop-search', () => this.emit('stop-search'));

        this.factory.connect('setup', (_, item: Gtk.ListItem) => {
            const row = new LocationRow();
            item.set_child(row);
        });

        this.factory.connect('bind', (_, {child, item}: Gtk.ListItem) => {
            if (
                child instanceof LocationRow &&
                item instanceof GWeather.Location
            ) {
                const [name, countryName = ''] = Util.getNameAndCountry(item);

                child.placeName = name;
                child.countryName = countryName;
            }
        });
    }

    public get text(): string {
        return this._text;
    }

    public set text(text) {
        this._text = text;

        this.notify('text');
    }

    public set location(location) {
        this._location = location;

        this.notify('location');
    }

    public get location(): GWeather.Location | undefined {
        return this._location;
    }

    /** Undefined as long as there may still come some. */
    public get hasResults(): boolean | undefined {
        if (this.results.get_n_items() > 0) return true;
        return this.filtered.pending > 0 ? undefined : false;
    }

    private choose(index: number): void {
        const location = this.results.get_item(index);
        if (location instanceof GWeather.Location) this.location = location;
    }

    public setListView(listView: Gtk.ListView): void {
        this.releaseListView();

        this.listView = listView;
        listView.factory = this.factory;
        // Nothing is selected: moving over the results with the keyboard must
        // not add them.
        listView.model = new Gtk.NoSelection({model: this.results});
        listView.single_click_activate = true;
        this.listViewHandlerId = listView.connect(
            'activate',
            (_, position: number) => this.choose(position)
        );
    }

    public releaseListView(): void {
        if (!this.listView) return;

        this.listView.disconnect(this.listViewHandlerId);
        this.listView.set_model(null);
        this.listView = undefined;
    }

    /** Typing anywhere in a widget goes to the search. */
    public captureKeys(widget: Gtk.Widget): void {
        this.entry.set_key_capture_widget(widget);
        // So that the next keys, like Backspace and Enter, are for the search
        this.entry.connect('search-started', () => {
            const text = this.entry.get_delegate();
            if (text instanceof Gtk.Text) text.grab_focus_without_selecting();
        });
    }

    public vfunc_grab_focus(): boolean {
        return this.entry.grab_focus();
    }
}

LocationSearchEntry.set_layout_manager_type(Gtk.BinLayout.$gtype);
