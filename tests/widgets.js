// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';

import {WeatherWidget} from 'resource:///org/gnome/Weather/js/app/city.js';
import {DailyForecastBox} from 'resource:///org/gnome/Weather/js/app/dailyForecast.js';
import {
    describePlace,
    getPlaces,
} from 'resource:///org/gnome/Weather/js/app/entry.js';
import {HourlyForecastBox} from 'resource:///org/gnome/Weather/js/app/hourlyForecast.js';
import {PlacesView} from 'resource:///org/gnome/Weather/js/app/placesView.js';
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
        withFonts(size => {
            const view = new PlacesView(model, controller);
            translate(view);
            const width = minimum(view);
            ok(width <= PHONE, `${width} px with a font of ${size}`);
        });
    },

    'the hour that is now is not there twice'() {
        const minutes = 60;
        const tz = GLib.TimeZone.new_utc();
        const labels = age => {
            const now = Math.floor(Date.now() / 1000);
            const started = now - age * minutes;
            const box = new HourlyForecastBox();
            box.update(
                new FakeInfo(
                    now - 5,
                    1,
                    PLACES.berlin,
                    [0, 1, 2].map(i => new FakeInfo(started + i * HOUR, i))
                ),
                tz
            );
            return box.entries.map(entry => entry.temperature);
        };
        equal(labels(10), [1, 1, 2], 'now, then the next hour');

        const old = new HourlyForecastBox();
        const now = Math.floor(Date.now() / 1000);
        old.update(
            new FakeInfo(
                now - 2 * HOUR,
                9,
                PLACES.berlin,
                [-10, 50].map(m => new FakeInfo(now + m * minutes, m))
            ),
            tz
        );
        equal(
            old.entries.map(entry => entry.temperature),
            [-10, 50],
            'without a current one the hour that began stays'
        );
    },

    'the names of the days are below each other'() {
        const days = Array.from(
            {length: 100},
            (_, i) => new FakeInfo(NOW + (i + 1) * HOUR, 5)
        );
        const box = new DailyForecastBox();
        box.update(
            new FakeInfo(NOW, 5, PLACES.berlin, days),
            GLib.TimeZone.new_utc()
        );
        withFonts(size => {
            // Rain only on the first day
            box.entries.forEach((entry, i) => {
                entry._precipitationLabel.visible = true;
                entry._precipitationLabel.label = i ? '0 mm' : '100,5 mm';
            });
            const widths = box.entries.map(({_sky}) => minimum(_sky));
            equal(new Set(widths).size, 1, `widths ${widths} at ${size}`);
        });
    },

    'nobody has to choose between two equal results'() {
        const country = place => {
            while (place.get_level() !== GWeather.LocationLevel.COUNTRY)
                place = place.get_parent();
            return place;
        };
        const world = GWeather.Location.get_world();
        const texts = place => getPlaces(country(place)).map(describePlace);

        const bangui = world.find_nearest_city(4.73, 22.82);
        equal(
            texts(bangui).filter(([name]) => name === 'Bangassou').length,
            1,
            'a city and its station'
        );

        const portlands = texts(world.find_nearest_city(45.52, -122.68))
            .filter(([name]) => name === 'Portland')
            .map(([, where]) => where);
        ok(portlands.length > 1, 'there is more than one Portland');
        equal(new Set(portlands).size, portlands.length, `${portlands}`);

        const [, where] = describePlace(PLACES.oslo);
        ok(!where.includes(','), `${where}: only the country is enough`);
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
