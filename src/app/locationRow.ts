import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import GLib from 'gi://GLib';

/** A place among the results of a search. */
export class LocationRow extends Gtk.Box {
    declare private _label: Gtk.Label;
    declare private _countryLabel: Gtk.Label;

    static {
        GObject.registerClass(
            {
                Template: GLib.Uri.resolve_relative(
                    import.meta.url,
                    './locationRow.ui',
                    0
                ),
                InternalChildren: ['label', 'countryLabel'],
            },
            this
        );
    }

    public set placeName(name: string) {
        this._label.label = name;
    }

    public set countryName(name: string) {
        this._countryLabel.label = name;
    }
}
