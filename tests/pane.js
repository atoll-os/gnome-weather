// SPDX-License-Identifier: GPL-2.0-or-later

// The places in a sheet, a popover or a dialog. Needs Priel.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {PlacesDialog} from 'resource:///org/gnome/Weather/js/app/placesDialog.js';
import {initPriel} from 'resource:///org/gnome/Weather/js/app/priel.js';
import {MainWindow} from 'resource:///org/gnome/Weather/js/app/window.js';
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
    dialog.compact = narrow;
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

const application = new Adw.Application({
    application_id: 'org.gnome.Weather.Test',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});
application.register(null);

// The window of the app, with its breakpoints
function withWindow(callback) {
    const model = new Model(PLACES.berlin.get_parent());
    for (const info of [...model.getAll()]) model.removeLocation(info);
    for (const place of Object.values(PLACES)) model.addNewLocation(place);

    application.model = model;
    application.currentLocationController = new Controller();
    const window = new MainWindow({application});
    const resize = (width, height) => {
        window.set_default_size(width, height);
        spin();
        // Without a window manager the frame is a part of the size
        ok(
            Math.abs(window.get_width() - width) <= 20 &&
                Math.abs(window.get_height() - height) <= 20,
            `${window.get_width()}x${window.get_height()}`
        );
    };
    window.present();
    try {
        const {places} = window;
        callback({places, resize, view: places.view, window});
    } finally {
        window.close();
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
            dialog.compact = true;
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
                dialog.compact = narrow;
                spin();
                equal(view._entry.text, 'Ber');
                ok(focus.has_focus, `the focus stays, narrow: ${narrow}`);
            }
        });
    },

    'a phone has a sheet that begins in the list, also sideways'() {
        withWindow(({places, resize, view, window}) => {
            for (const [width, height, type] of [
                [360, 780, Adw.Dialog],
                [780, 360, Adw.Dialog],
                [900, 400, Adw.Dialog],
                [780, 600, Gtk.Popover],
                [1050, 650, Gtk.Popover],
            ]) {
                const size = `${width}x${height}`;
                resize(width, height);
                places.open();
                spin();
                ok(isIn(view, type), `${size}: ${type.$gtype.name}`);
                const start =
                    type === Gtk.Popover ? view._entry : view._placesList;
                ok(window.get_focus()?.is_ancestor(start), `${size}: focus`);
                places.pane.close();
                spin();
            }
        });
    },

    'turning a phone keeps the sheet, the text and the focus'() {
        withWindow(({places, resize, view, window}) => {
            resize(360, 780);
            places.open('Ber');
            spin();
            const focus = window.get_focus();
            ok(focus?.is_ancestor(view._entry), 'the search has the focus');

            const pane = view.get_ancestor(Adw.Dialog.$gtype);
            focus.select_region(2, 2);
            for (const [width, height] of [
                [780, 360],
                [360, 780],
            ]) {
                resize(width, height);
                equal(view._entry.text, 'Ber');
                ok(focus.has_focus, `${width}x${height}: the focus stays`);
                equal(focus.get_position(), 2);
                ok(!focus.get_selection_bounds()[0], 'nothing is selected');
                ok(view.get_ancestor(Adw.Dialog.$gtype) === pane, 'same sheet');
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
