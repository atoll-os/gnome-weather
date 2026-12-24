// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GWeather from 'gi://GWeather';

import {
    getUserAgent,
    parsePrecipitation,
    PrecipitationForecast,
} from 'resource:///org/gnome/Weather/js/shared/precipitation.js';
import {
    MAX_LOCATIONS,
    WorldModel,
} from 'resource:///org/gnome/Weather/js/shared/world.js';
import {groupByDay} from 'resource:///org/gnome/Weather/js/app/dailyForecast.js';
import {equal, FakeInfo, ok, PLACES} from './fixtures.js';

const HOUR = 3600;
const START = Date.parse('2026-12-23T12:00:00Z') / 1000;

function response(...entries) {
    const timeseries = entries.map(([hour, hours, amount, chance]) => {
        const details = {};
        if (amount !== undefined) details.precipitation_amount = amount;
        if (chance !== undefined) details.probability_of_precipitation = chance;
        return {
            time: new Date((START + hour * HOUR) * 1000).toISOString(),
            data: hours ? {[`next_${hours}_hours`]: {details}} : {},
        };
    });
    return JSON.stringify({properties: {timeseries}});
}

const forecast = (...entries) =>
    new PrecipitationForecast(parsePrecipitation(response(...entries)));

const settings = new Gio.Settings({schema_id: 'org.gnome.Weather'});

// Without the network: nothing is loaded
class Model extends WorldModel {
    static {
        GObject.registerClass(this);
    }

    updateInfo() {}
}

function model(...places) {
    settings.reset('locations');
    settings.reset('selected-location');
    const result = new Model(PLACES.berlin.get_parent());
    for (const place of places) result.addNewLocation(place);
    return result;
}

const names = m => m.getAll().map(info => info.get_location().get_name());

export const tests = {
    'rain is what falls in the hour before'() {
        const f = forecast([0, 1, 0.4, 80], [1, 1, 0], [2, 0]);
        equal(f.hourBefore(START), undefined, 'before the forecast');
        equal(f.hourBefore(START + HOUR).amount, 0.4, 'first hour');
        equal(f.hourBefore(START + 2 * HOUR).amount, 0, 'dry hour');
        equal(f.hourBefore(START + 3 * HOUR), undefined, 'after it');
        ok(f.hasProbability, 'has a probability');
    },

    'an unknown amount is not zero'() {
        equal(parsePrecipitation(response([0, 1], [1, 0])), [], 'no amounts');
        equal(parsePrecipitation('{}'), [], 'nothing at all');
        ok(!forecast([0, 1, 2]).hasProbability, 'no probability');
        equal(forecast([0, 1, 2]).sum(START, START + 24 * HOUR), undefined);
    },

    'overlapping periods count once'() {
        const f = forecast(
            [0, 6, 3],
            [1, 1, 5],
            [6, 6, 1],
            [12, 6, 2],
            [18, 6, 4]
        );
        equal(f.sum(START, START + 24 * HOUR), 10, 'sum of a day');
        equal(f.hourBefore(START + 6 * HOUR), undefined, 'six are not one');
    },

    'days are those of the place, and whole'() {
        const infos = [];
        for (let h = 0; h < 66; h += 6)
            infos.push(new FakeInfo(START + h * HOUR, h));

        const days = zone => {
            const tz = GLib.TimeZone.new_identifier(zone);
            const now = GLib.DateTime.new_from_unix_utc(START).to_timezone(tz);
            return groupByDay(infos, tz, now).map(({day, infos}) => [
                day.format('%d'),
                infos.length,
            ]);
        };
        // The forecast ends on the 26th at 0:00, 9:00 and 13:00 o'clock
        equal(
            days('UTC'),
            [
                ['24', 4],
                ['25', 4],
            ],
            'UTC'
        );
        equal(
            days('Asia/Tokyo'),
            [
                ['24', 4],
                ['25', 4],
            ],
            'Tokyo'
        );
        equal(
            days('Pacific/Auckland'),
            [
                ['25', 4],
                ['26', 3],
            ],
            'Auckland'
        );
    },

    'the services are told to ask Atoll, not GNOME'() {
        const contact = model(PLACES.oslo).getAtIndex(0).get_contact_info();
        equal(contact, 'https://github.com/atoll-os/gnome-weather');
        equal(
            getUserAgent(contact),
            'org.gnome.Weather/test+atoll (https://github.com/atoll-os/gnome-weather)'
        );
    },

    'choosing a place does not move it'() {
        const m = model(PLACES.berlin, PLACES.oslo, PLACES.tokyo);
        const before = names(m);
        m.setSelectedLocation(m.getAtIndex(1));
        equal(names(m), before);
        m.saveSettingsNow();
        equal(settings.get_int('selected-location'), 1);
        equal(settings.get_value('locations').n_children(), 3);
    },

    'places can be moved'() {
        const m = model(PLACES.berlin, PLACES.oslo, PLACES.tokyo);
        const [berlin, oslo, tokyo] = names(m);
        const first = m.getAtIndex(0);
        m.moveLocation(first, m.getAtIndex(2));
        equal(names(m), [oslo, tokyo, berlin]);
        m.moveLocation(first, m.getNeighbour(first, -1));
        equal(names(m), [oslo, berlin, tokyo]);
        equal(m.getNeighbour(m.getAtIndex(2), 1), undefined);
    },

    'a removed place comes back where it was'() {
        const m = model(PLACES.berlin, PLACES.oslo, PLACES.tokyo);
        const before = names(m);
        const oslo = m.getAtIndex(1);
        m.setSelectedLocation(oslo);
        const index = m.removeLocation(oslo);
        equal(names(m), [before[0], before[2]]);
        ok(m.isSelectedLocation(m.getAtIndex(1)), 'the next one is shown');
        ok(m.restoreLocation(oslo, index), 'restored');
        equal(names(m), before);

        for (const info of [...m.getAll()]) m.removeLocation(info);
        equal(m.getSelectedLocation(), undefined, 'none left');
        m.restoreLocation(oslo, 0);
        ok(m.isSelectedLocation(oslo), 'the only one is shown');
    },

    'a place too many is refused, none is thrown out'() {
        const m = model();
        const world = GWeather.Location.get_world();
        for (let longitude = -120; !m.full && longitude < 180; longitude += 10)
            m.addNewLocation(world.find_nearest_city(40, longitude));
        const before = names(m);
        equal(before.length, MAX_LOCATIONS);
        equal(m.addNewLocation(PLACES.tokyo), undefined);
        equal(names(m), before);
    },

    'the current location goes when it is turned off'() {
        const m = model(PLACES.berlin);
        m.currentLocationChanged(PLACES.oslo);
        equal(m.length, 2);
        ok(!m.isSaved(m.getAtIndex(0)), 'it is not one of the places');
        m.setSelectedLocation(m.getAtIndex(0));
        m.forgetCurrentLocation();
        equal(m.length, 1);
        ok(m.isSelectedLocation(m.getAtIndex(0)), 'another one is shown');
    },
};
