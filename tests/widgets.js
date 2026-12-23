// SPDX-FileCopyrightText: 2026 Pascal Garber
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {WeatherWidget} from 'resource:///org/gnome/Weather/js/app/city.js';
import {PlacesDialog} from 'resource:///org/gnome/Weather/js/app/placesDialog.js';
import {addSwipeToRemove} from 'resource:///org/gnome/Weather/js/app/priel.js';
import {PrecipitationForecast} from 'resource:///org/gnome/Weather/js/shared/precipitation.js';
import {WorldModel} from 'resource:///org/gnome/Weather/js/shared/world.js';
import {equal, FakeInfo, ok, PLACES} from './fixtures.js';

Adw.init();

const PHONE = 360;
const HOUR = 3600;
const NOW = Math.floor(Date.now() / 1000 / HOUR) * HOUR;

// The German words are longer than ours
const po = new TextDecoder().decode(
    GLib.file_get_contents(
        GLib.build_filenamev([
            GLib.path_get_dirname(import.meta.url.replace('file://', '')),
            '../po/de.po',
        ])
    )[1]
);
const german = new Map(
    [...po.matchAll(/^msgid "(.+)"\nmsgstr "(.+)"$/gm)].map(m => [m[1], m[2]])
);
globalThis._ = text => german.get(text) ?? text;

function translate(widget) {
    if (widget instanceof Gtk.Label) widget.label = globalThis._(widget.label);
    for (const child of widget) translate(child);
}

function weather() {
    const hours = Array.from(
        {length: 100},
        (_, i) => new FakeInfo(NOW + (i + 1) * HOUR, -10 - (i % 9))
    );
    return new FakeInfo(NOW, -12, PLACES.berlin, hours);
}

const periods = Array.from({length: 100}, (_, i) => ({
    start: NOW + i * HOUR,
    end: NOW + (i + 1) * HOUR,
    amount: 9.9,
    probability: 100,
}));

class Model extends WorldModel {
    static {
        GObject.registerClass(this);
    }

    updateInfo() {}
}

const minimum = widget => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[0];

function withFonts(callback) {
    for (const size of [11, 16.5]) {
        Gtk.Settings.get_default().gtk_font_name = `Sans ${size}`;
        callback(size);
    }
}

export const tests = {
    'the page fits a phone in German with large text'() {
        withFonts(size => {
            const page = new WeatherWidget();
            page.update(weather());
            page.setPrecipitation(new PrecipitationForecast(periods));
            translate(page);
            new Gtk.Window({child: page});
            const width = minimum(page);
            ok(width <= PHONE, `${width} px with a font of ${size}`);
        });
    },

    'the list of places fits a phone with large text'() {
        const model = new Model(PLACES.berlin.get_parent());
        for (const place of Object.values(PLACES)) model.addNewLocation(place);
        const controller = new (GObject.registerClass(
            {Signals: {'state-changed': {}}},
            class Controller extends GObject.Object {
                state = 'off';
            }
        ))();
        // The window has the template's child: a dialog has no own size
        withFonts(size => {
            const dialog = new PlacesDialog(model, controller);
            translate(dialog.child);
            const width = minimum(dialog.child);
            ok(width <= PHONE, `${width} px with a font of ${size}`);
        });
    },

    'a value that is not known has no tile'() {
        const page = new WeatherWidget();
        page.update(weather());
        page.setPrecipitation(undefined);
        const tile = label => label.get_ancestor(Gtk.FlowBoxChild.$gtype);
        ok(!tile(page._sunriseLabel).visible, 'no sunrise in polar night');
        ok(tile(page._sunsetLabel).visible, 'but a sunset');
        ok(!tile(page._precipitationLabel).visible, 'rain is not known');
        page.setPrecipitation(new PrecipitationForecast(periods));
        ok(tile(page._precipitationLabel).visible, 'rain is known');
    },

    'without Priel a row is only a row'() {
        const child = new Gtk.Label();
        equal(addSwipeToRemove(child, 'places.remove', '1') === child, true);
    },
};
