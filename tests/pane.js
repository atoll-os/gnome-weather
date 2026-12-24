// SPDX-License-Identifier: GPL-2.0-or-later

// The places in a sheet, a popover or a dialog. Needs Priel.

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {PlacesDialog} from 'resource:///org/gnome/Weather/js/app/placesDialog.js';
import {initPriel} from 'resource:///org/gnome/Weather/js/app/priel.js';
import {WorldModel} from 'resource:///org/gnome/Weather/js/shared/world.js';
import {equal, ok, PLACES} from './fixtures.js';

globalThis.HAVE_PRIEL = true;
initPriel();
Adw.init();
Gtk.Settings.get_default().gtk_enable_animations = false;

class Model extends WorldModel {
    static {
        GObject.registerClass(this);
    }

    updateInfo() {}
}

class Controller extends GObject.Object {
    static {
        GObject.registerClass({Signals: {'state-changed': {}}}, this);
    }

    state = 'off';
}

function spin(milliseconds = 300) {
    let isDone = false;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, milliseconds, () => {
        isDone = true;
        return GLib.SOURCE_REMOVE;
    });
    while (!isDone) GLib.MainContext.default().iteration(true);
}

function withPlaces(places, narrow, callback) {
    const model = new Model(PLACES.berlin.get_parent());
    for (const info of [...model.getAll()]) model.removeLocation(info);
    for (const place of places) model.addNewLocation(place);

    const bin = new Adw.Bin({child: new Gtk.Button({label: 'Places'})});
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
    box.append(bin);
    const window = new Adw.Window({
        content: box,
        default_width: 700,
        default_height: 780,
    });
    const dialog = new PlacesDialog(bin, model, new Controller());
    dialog.narrow = narrow;
    window.present();
    spin();
    try {
        callback({dialog, model, window, view: dialog.view});
    } finally {
        dialog.release();
        window.destroy();
        spin(50);
    }
}

const isIn = (widget, type) => widget.get_ancestor(type.$gtype) !== null;

export const tests = {
    'a wide window has a popover, a narrow one a sheet'() {
        withPlaces(Object.values(PLACES), false, ({dialog, view}) => {
            dialog.open();
            spin();
            ok(isIn(view, Gtk.Popover), 'a popover');
            dialog.narrow = true;
            spin();
            ok(view.get_mapped() && isIn(view, Adw.Dialog), 'a sheet');
        });
    },

    'a sheet begins in the list, and the search never has the focus'() {
        withPlaces(Object.values(PLACES), true, ({dialog, view, window}) => {
            const open = search => {
                const seen = [];
                const id = window.connect('notify::focus-widget', () =>
                    seen.push(window.get_focus())
                );
                dialog.open(search);
                spin();
                window.disconnect(id);
                return seen.filter(widget => widget?.is_ancestor(view._entry));
            };
            const isInList = () =>
                window.get_focus()?.is_ancestor(view._placesList);

            equal(open().length, 0);
            ok(isInList(), 'a place has the focus');

            // Closed with results on the screen, it begins in the list again
            dialog.pane.close();
            spin();
            ok(open('Ber').length > 0, 'a search begins in the search');
            dialog.pane.close();
            spin();
            equal(open().length, 0);
            ok(isInList(), 'a place has the focus after a search');
        });
    },

    'a popover begins in the search'() {
        withPlaces(Object.values(PLACES), false, ({dialog, view, window}) => {
            dialog.open();
            spin();
            ok(isIn(view, Gtk.Popover), 'a popover');
            ok(
                window.get_focus()?.is_ancestor(view._entry),
                'the search has the focus'
            );
        });
    },

    'a search takes the focus in an open sheet'() {
        withPlaces(Object.values(PLACES), true, ({dialog, view, window}) => {
            dialog.open();
            spin();
            dialog.open('Ber');
            spin();
            equal(view._entry.text, 'Ber');
            ok(
                window.get_focus()?.is_ancestor(view._entry),
                'the search has the focus'
            );
        });
    },

    'text and focus survive a rotation'() {
        withPlaces(Object.values(PLACES), true, ({dialog, view, window}) => {
            dialog.open('Ber');
            spin();
            const focus = window.get_focus();
            ok(focus instanceof Gtk.Text, 'the search has the focus');

            for (const narrow of [false, true]) {
                dialog.narrow = narrow;
                spin();
                equal(view._entry.text, 'Ber');
                ok(focus.has_focus, `the focus stays, narrow: ${narrow}`);
            }
        });
    },

    'the sheet makes room for the results'() {
        withPlaces([PLACES.berlin], true, ({dialog, view}) => {
            dialog.open();
            spin();
            const before = view.get_height();
            view._entry.text = 'Ber';
            spin(600);
            const after = view.get_height();
            ok(after > before + 100, `${before} px, then ${after} px`);
        });
    },

    'the last place can be brought back'() {
        withPlaces([PLACES.berlin], false, ({dialog, model, view}) => {
            dialog.open();
            spin();
            view.removePlace(model.getAll()[0]);
            spin();
            equal(model.length, 0);
            ok(view.get_mapped() && isIn(view, Adw.Dialog), 'still open');
            view.removedToast.emit('button-clicked');
            spin();
            equal(model.length, 1);
            ok(view.get_mapped(), 'open after that');
        });
    },
};
