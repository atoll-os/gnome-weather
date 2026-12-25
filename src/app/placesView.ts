// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';

import * as Util from '../misc/util.js';
import {GWeatherInfoData, MAX_LOCATIONS, WorldModel} from '../shared/world.js';
import {CurrentLocationController} from './currentLocationController.js';
// The type has to be there before the template asks for it
import './entry.js';
import {LocationSearchEntry} from './entry.js';
import {addSwipeToRemove} from './priel.js';

const SETTINGS_ID = 'org.gnome.Settings';

/** What to say when there is no room for another place. */
export function getFullMessage(): string {
    return ngettext(
        'There is room for %d place',
        'There is room for %d places',
        MAX_LOCATIONS
    ).format(MAX_LOCATIONS);
}

class PlaceRow extends Gtk.ListBoxRow {
    declare private _content: Gtk.Box;
    declare private _handle: Gtk.Image;
    declare private _weatherIcon: Gtk.Image;
    declare private _nameLabel: Gtk.Label;
    declare private _countryLabel: Gtk.Label;
    declare private _locationIcon: Gtk.Image;
    declare private _selectedIcon: Gtk.Image;
    declare private _temperatureLabel: Gtk.Label;
    declare private _menuButton: Gtk.MenuButton;

    public readonly info: GWeatherInfoData;

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/place-row.ui',
                InternalChildren: [
                    'content',
                    'handle',
                    'weatherIcon',
                    'nameLabel',
                    'countryLabel',
                    'locationIcon',
                    'selectedIcon',
                    'temperatureLabel',
                    'menuButton',
                ],
            },
            this
        );
    }

    public constructor(model: WorldModel, info: GWeatherInfoData) {
        super();

        this.info = info;

        const [name, country = ''] = Util.getNameAndCountry(
            info.get_location()
        );
        const isCurrent = model.isCurrentLocation(info);
        const isSaved = model.isSaved(info);

        this._nameLabel.label = name;
        this._countryLabel.label = country;
        this._locationIcon.visible = isCurrent;
        this._handle.visible = isSaved;
        this._menuButton.visible = isSaved;

        if (isSaved) {
            this._menuButton.tooltip_text =
                /* Translators: the menu of a place; %s is its name */
                _('Menu for %s').format(name);
            this._menuButton.menu_model = this.buildMenu(model);
            this._menuButton.popover.connect('closed', () =>
                this.queueReturnFocus()
            );
            this.setUpDrag(model);

            this.child = null as unknown as Gtk.Widget;
            this.child = addSwipeToRemove(
                this._content,
                'places.remove',
                info._id ?? ''
            );
        }

        this.update(model);
    }

    /** What changes while the row is there: the weather and the selection. */
    public update(model: WorldModel): void {
        const isSelected = model.isSelectedLocation(this.info);
        const isValid = this.info.is_valid();

        this._selectedIcon.visible = isSelected;
        if (isValid) {
            this._weatherIcon.icon_name = `${this.info.get_icon_name()}-small`;
            this._temperatureLabel.label = Util.getTempString(this.info);
        }

        const parts = [this._nameLabel.label, this._countryLabel.label];
        if (this._locationIcon.visible) parts.push(_('Current Location'));
        if (isValid)
            parts.push(
                Util.getWeatherConditions(this.info),
                this._temperatureLabel.label
            );
        this.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [parts.filter(part => part !== '').join(', ')]
        );
        this.update_state([Gtk.AccessibleState.SELECTED], [isSelected ? 1 : 0]);
    }

    // The list may be in a popover itself. GTK then gives the focus to what is
    // behind that when the menu closes.
    private queueReturnFocus(): void {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            const list = this.get_parent();
            const focus = this.get_root()?.get_focus();
            if (list && this.get_mapped() && !focus?.is_ancestor(list))
                this._menuButton.grab_focus();
            return GLib.SOURCE_REMOVE;
        });
    }

    private buildMenu(model: WorldModel): Gio.Menu {
        const menu = new Gio.Menu();
        const id = this.info._id ?? '';
        const add = (section: Gio.Menu, label: string, action: string): void =>
            section.append(label, `places.${action}::${id}`);

        const order = new Gio.Menu();
        if (model.getNeighbour(this.info, -1)) add(order, _('Move _Up'), 'up');
        if (model.getNeighbour(this.info, 1))
            add(order, _('Move _Down'), 'down');
        menu.append_section(null, order);

        const remove = new Gio.Menu();
        add(remove, _('_Remove'), 'remove');
        menu.append_section(null, remove);
        return menu;
    }

    // The row itself has no background: the card below it does
    private buildDragIcon(): Gdk.Paintable | null {
        const [width, height] = [this.get_width(), this.get_height()];
        const [, color] =
            this.get_style_context().lookup_color('dialog_bg_color');
        const bounds = new Graphene.Rect();
        bounds.init(0, 0, width, height);

        const snapshot = new Gtk.Snapshot();
        snapshot.append_color(color, bounds);
        new Gtk.WidgetPaintable({widget: this}).snapshot(
            snapshot,
            width,
            height
        );
        return snapshot.to_paintable(null);
    }

    private setUpDrag(model: WorldModel): void {
        const source = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
        let hotspot = {x: 0, y: 0};
        // A finger that moves at once would scroll the list or pull the sheet
        source.connect('begin', () => {
            const device = source.get_current_event_device();
            if (device?.source === Gdk.InputSource.TOUCHSCREEN)
                source.set_state(Gtk.EventSequenceState.CLAIMED);
        });
        source.connect('prepare', (_, x: number, y: number) => {
            const [ok, rowX, rowY] = this._handle.translate_coordinates(
                this,
                x,
                y
            );
            if (ok) hotspot = {x: rowX, y: rowY};

            const value = new GObject.Value();
            value.init(PlaceRow.$gtype);
            value.set_object(this);
            return Gdk.ContentProvider.new_for_value(value);
        });
        source.connect('drag-begin', () => {
            source.set_icon(this.buildDragIcon(), hotspot.x, hotspot.y);
            this.add_css_class('dragged');
        });
        source.connect('drag-end', () => this.remove_css_class('dragged'));
        source.connect('drag-cancel', () => {
            this.remove_css_class('dragged');
            return false;
        });
        this._handle.add_controller(source);

        const target = Gtk.DropTarget.new(PlaceRow.$gtype, Gdk.DragAction.MOVE);
        target.connect('drop', (_, row: unknown) => {
            if (!(row instanceof PlaceRow)) return false;

            const moved = row.info;
            // This row is replaced by the change, so not in its own signal
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                model.moveLocation(moved, this.info);
                return GLib.SOURCE_REMOVE;
            });
            return true;
        });
        this.add_controller(target);
    }
}

const WIDTH = 400; // px
const SEARCH_HEIGHT = 540; // px

// The focus goes two frames after a breakpoint, and is back in the next one
const HELD_FRAMES = 3;
const MAX_FRAMES = 30;

// A sheet or a popover is as large as its content. While somebody searches the
// results come and go, and the size must not go with them.
class PlacesLayout extends Gtk.LayoutManager {
    private _isSteady = false;

    static {
        GObject.registerClass(this);
    }

    public set isSteady(isSteady: boolean) {
        if (isSteady === this._isSteady) return;
        this._isSteady = isSteady;
        this.layout_changed();
    }

    public vfunc_measure(
        widget: Gtk.Widget,
        orientation: Gtk.Orientation,
        for_size: number
    ): [number, number, number, number] {
        const [minimum = 0, natural = 0] =
            widget.get_first_child()?.measure(orientation, for_size) ?? [];
        if (orientation === Gtk.Orientation.HORIZONTAL)
            return [minimum, Math.max(minimum, WIDTH), -1, -1];

        return [
            minimum,
            this._isSteady ? Math.max(minimum, SEARCH_HEIGHT) : natural,
            -1,
            -1,
        ];
    }

    public vfunc_allocate(
        widget: Gtk.Widget,
        width: number,
        height: number,
        baseline: number
    ): void {
        widget.get_first_child()?.allocate(width, height, baseline, null);
    }
}

type RemovedPlace = {
    info: GWeatherInfoData;
    index: number;
    wasSelected: boolean;
};

/** The list of places: choose, search, order and remove them. */
export class PlacesView extends Adw.Bin {
    declare private _entry: LocationSearchEntry;
    declare private _toastOverlay: Adw.ToastOverlay;
    declare private _stack: Gtk.Stack;
    declare private _locationList: Gtk.ListBox;
    declare private _locationRow: Adw.ActionRow;
    declare private _locationActionIcon: Gtk.Image;
    declare private _placesWindow: Gtk.ScrolledWindow;
    declare private _placesList: Gtk.ListBox;
    declare private _fullLabel: Gtk.Label;
    declare private _resultsView: Gtk.ListView;

    private model: WorldModel;
    private controller: CurrentLocationController;
    // Removed while the toast shows, so that it can bring all of them back
    private removed: RemovedPlace[] = [];
    private removedToast?: Adw.Toast;
    private layout = new PlacesLayout();
    private scrollId = 0;
    private focusId = 0;
    private modelHandlerIds: number[];
    private controllerHandlerId: number;

    static {
        GObject.registerClass(
            {
                Signals: {
                    // A place was chosen, or the person is done
                    done: {},
                },
                Template: 'resource:///org/gnome/Weather/places-view.ui',
                InternalChildren: [
                    'entry',
                    'toastOverlay',
                    'stack',
                    'locationList',
                    'locationRow',
                    'locationActionIcon',
                    'placesWindow',
                    'placesList',
                    'fullLabel',
                    'resultsView',
                ],
            },
            this
        );
    }

    public constructor(
        model: WorldModel,
        controller: CurrentLocationController
    ) {
        super();

        this.model = model;
        this.controller = controller;
        this.layout_manager = this.layout;
        this.setUpActions();

        this._entry.setListView(this._resultsView);
        this._entry.captureKeys(this);
        this._entry.connect('search-updated', () => this.syncStack());
        this._entry.connect('results-changed', () => {
            this.syncStack();
            this.queueScrollToFirst();
        });
        this._entry.connect('stop-search', () => {
            if (this._entry.text) this._entry.text = '';
            else this.emit('done');
        });
        this._entry.connect('notify::location', () => this.onLocationChosen());

        this._placesList.bind_model(
            model as unknown as Gio.ListModel<GWeather.Info>,
            info => new PlaceRow(model, info)
        );
        this._fullLabel.label = getFullMessage();

        const updateRows = (): void => {
            for (const row of this.rows) row.update(model);
        };
        this.modelHandlerIds = [
            model.connect('items-changed', () => this.syncPlaces()),
            model.connect('info-updated', updateRows),
            model.connect('selected-location-changed', updateRows),
        ];
        this.controllerHandlerId = controller.connect('state-changed', () =>
            this.syncLocation()
        );

        this.syncPlaces();
        this.syncLocation();
    }

    /** Stops to follow the model. The view is not used again after that. */
    public release(): void {
        for (const id of this.modelHandlerIds) this.model.disconnect(id);
        this.modelHandlerIds = [];
        if (this.controllerHandlerId)
            this.controller.disconnect(this.controllerHandlerId);
        this.controllerHandlerId = 0;
        if (this.scrollId) GLib.source_remove(this.scrollId);
        this.scrollId = 0;
        if (this.focusId) this.remove_tick_callback(this.focusId);
        this.focusId = 0;
        this._entry.releaseListView();
        // @ts-expect-error ts-for-gir says undefined when it should be null
        this._placesList.bind_model(null, null);
    }

    /**
     * Shows the places, or what a search for a text finds, and says what gets
     * the focus. The search would bring up the keyboard over the list on a
     * phone, so in a window like that it is only that if somebody wants to
     * search.
     */
    public start(isCompact: boolean, search?: string): Gtk.Widget {
        this._entry.text = search ?? '';
        this._placesWindow.vadjustment.value = 0;
        if (!isCompact || search !== undefined || this.model.length === 0)
            return this._entry;

        return (
            this.rows.find(row => this.model.isSelectedLocation(row.info)) ??
            this._placesList
        );
    }

    /**
     * Keeps the focus where it is while the window changes its layout: a
     * breakpoint hides everything for a frame, and GTK moves the focus then.
     * A search that gets it back has all its text selected, and the next key
     * would replace it, so the cursor is kept as well.
     */
    public keepFocus(): void {
        const focus = this.get_root()?.get_focus();
        if (this.focusId || !focus?.is_ancestor(this)) return;

        const search = focus instanceof Gtk.Text ? focus : undefined;
        const text = search?.text;
        const cursor = search?.get_position() ?? 0;
        const [, start = 0, end = 0] = search?.get_selection_bounds() ?? [];
        const keepCursor = (): void => {
            if (!search || search.text !== text) return;

            const [, newStart, newEnd] = search.get_selection_bounds();
            if (newStart === start && newEnd === end) return;
            search.select_region(cursor === start ? end : start, cursor);
        };

        let frames = 0;
        let held = 0;
        this.focusId = this.add_tick_callback(() => {
            if (this.get_root()?.get_focus() === focus) {
                held++;
            } else {
                held = 0;
                focus.grab_focus();
            }
            keepCursor();
            if (held < HELD_FRAMES && ++frames < MAX_FRAMES)
                return GLib.SOURCE_CONTINUE;

            this.focusId = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    private get rows(): PlaceRow[] {
        return Array.from(this._placesList).filter(
            (row): row is PlaceRow => row instanceof PlaceRow
        );
    }

    private setUpActions(): void {
        const group = new Gio.SimpleActionGroup();
        const add = (
            name: string,
            callback: (info: GWeatherInfoData) => void
        ): void => {
            const action = new Gio.SimpleAction({
                name,
                parameter_type: new GLib.VariantType('s'),
            });
            action.connect('activate', (_, id) => {
                const info = this.model.getById(
                    id?.deep_unpack<string>() ?? ''
                );
                if (info) callback(info);
            });
            group.add_action(action);
        };

        add('up', info => this.move(info, -1));
        add('down', info => this.move(info, 1));
        add('remove', info => this.removePlace(info));
        this.insert_action_group('places', group);

        const keys = new Gtk.ShortcutController({
            propagation_phase: Gtk.PropagationPhase.CAPTURE,
        });
        const addKey = (
            trigger: string,
            callback: (info: GWeatherInfoData) => void
        ): void =>
            keys.add_shortcut(
                new Gtk.Shortcut({
                    trigger: Gtk.ShortcutTrigger.parse_string(trigger),
                    action: Gtk.CallbackAction.new(() => {
                        const row = this.rows.find(
                            row => this._placesList.get_focus_child() === row
                        );
                        if (!row || !this.model.isSaved(row.info)) return false;

                        callback(row.info);
                        return true;
                    }),
                })
            );
        addKey('<Alt>Up', info => this.move(info, -1));
        addKey('<Alt>Down', info => this.move(info, 1));
        addKey('Delete', info => this.removePlace(info));
        this._placesList.add_controller(keys);
    }

    private move(info: GWeatherInfoData, offset: -1 | 1): void {
        this.model.moveLocation(info, this.model.getNeighbour(info, offset));
        // The rows are new ones
        this.rows.find(row => row.info === info)?.grab_focus();
    }

    private removePlace(info: GWeatherInfoData): void {
        const wasSelected = this.model.isSelectedLocation(info);
        const index = this.model.removeLocation(info);
        if (index < 0) return;

        this.rows[Math.min(index, this.rows.length - 1)]?.grab_focus();

        this.removed.push({info, index, wasSelected});
        this.removedToast ??= this.createRemovedToast();

        const count = this.removed.length;
        const [name] = Util.getNameAndCountry(info.get_location());
        // With large text a phone has room for one word next to "Undo"
        const isTight = this.get_width() < Adw.length_unit_to_px(
            Adw.LengthUnit.SP, 300, this.get_settings()
        );
        if (isTight) {
            /* Translators: Places were removed. One short word */
            this.removedToast.title = _('Removed');
        } else if (count === 1) {
            /* Translators: %s is the name of a place */
            this.removedToast.title = _('%s removed').format(
                GLib.markup_escape_text(name, -1)
            );
        } else {
            this.removedToast.title = ngettext(
                '%d place removed',
                '%d places removed',
                count
            ).format(count);
        }
        // Showing it again starts its time again
        this._toastOverlay.add_toast(this.removedToast);
    }

    private createRemovedToast(): Adw.Toast {
        const toast = new Adw.Toast({
            button_label: _('_Undo'),
            priority: Adw.ToastPriority.HIGH,
        });
        toast.connect('button-clicked', () => this.restorePlaces());
        toast.connect('dismissed', () => {
            this.removed = [];
            this.removedToast = undefined;
        });
        return toast;
    }

    private restorePlaces(): void {
        const removed = this.removed;
        this.removed = [];

        // The last one first: each index is from before it was removed
        for (const {info, index, wasSelected} of removed.reverse()) {
            if (!this.model.restoreLocation(info, index)) {
                this.showToast(getFullMessage());
                return;
            }
            if (wasSelected) this.model.setSelectedLocation(info);
        }
    }

    private showToast(title: string): void {
        this._toastOverlay.add_toast(new Adw.Toast({title}));
    }

    private syncPlaces(): void {
        this._placesList.visible = this.model.length > 0;
        this._fullLabel.visible = this.model.full;
        this.syncStack();
    }

    private syncStack(): void {
        const {text, hasResults} = this._entry;
        this.layout.isSteady = !!text || this.model.length === 0;

        if (!text) this._stack.visible_child_name = 'places';
        else if (hasResults) this._stack.visible_child_name = 'results';
        else if (hasResults === false)
            this._stack.visible_child_name = 'nothing';
    }

    // The list would stay with the first result that was found, while better
    // ones come in above it. It must not be scrolled in the middle of a change.
    private queueScrollToFirst(): void {
        if (this.scrollId) return;

        this.scrollId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.scrollId = 0;
            if (this._entry.text && this._entry.hasResults)
                this._resultsView.scroll_to(0, Gtk.ListScrollFlags.NONE, null);
            return GLib.SOURCE_REMOVE;
        });
    }

    private syncLocation(): void {
        const {state} = this.controller;
        this._locationList.visible = state !== 'found';

        let icon = '';
        switch (state) {
            case 'searching':
                this._locationRow.subtitle = _('Searching…');
                break;
            case 'off':
                this._locationRow.subtitle = _('Turned off in the settings');
                if (GLib.find_program_in_path('gnome-control-center'))
                    icon = 'go-next-symbolic';
                break;
            case 'failed':
                this._locationRow.subtitle = _('Not found. Try again?');
                icon = 'view-refresh-symbolic';
                break;
        }

        this._locationActionIcon.icon_name = icon;
        this._locationActionIcon.visible = icon !== '';
        this._locationRow.activatable = icon !== '';
    }

    public _onLocationActivated(): void {
        if (this.controller.state !== 'off') {
            this.controller.start();
            return;
        }

        // The switch belongs to the whole system, so it is not turned here
        Gio.DBus.session.call(
            SETTINGS_ID,
            '/org/gnome/Settings',
            'org.freedesktop.Application',
            'ActivateAction',
            new GLib.Variant('(sava{sv})', [
                'launch-panel',
                [new GLib.Variant('(sav)', ['privacy', []])],
                {},
            ]),
            null,
            Gio.DBusCallFlags.NONE,
            -1,
            null,
            (connection, result) => {
                try {
                    connection?.call_finish(result);
                } catch (error) {
                    console.warn(`Settings do not open: ${String(error)}`);
                }
            }
        );
    }

    public _onRowActivated(_list: Gtk.ListBox, row: Gtk.ListBoxRow): void {
        if (!(row instanceof PlaceRow)) return;

        this.model.setSelectedLocation(row.info);
        this.emit('done');
    }

    private onLocationChosen(): void {
        const {location} = this._entry;
        if (!location) return;

        if (this.model.addNewLocation(location)) {
            this.emit('done');
        } else {
            this._entry.text = '';
            this.showToast(getFullMessage());
        }
    }
}
