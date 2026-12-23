// -*- Mode: js; indent-tabs-mode: nil; c-basic-offset: 4; tab-width: 4 -*-
//
// Copyright (c) 2014 Saurabh Patel <srp201201051@gmail.com>
//
// Gnome Weather is free software; you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by the
// Free Software Foundation; either version 2 of the License, or (at your
// option) any later version.
//
// Gnome Weather is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
// or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU General Public License
// for more details.
//
// You should have received a copy of the GNU General Public License along
// with Gnome Weather; if not, write to the Free Software Foundation,
// Inc., 51 Franklin St, Fifth Floor, Boston, MA  02110-1301  USA

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import GWeather from 'gi://GWeather';
import Geoclue from 'gi://Geoclue';
import Gio from 'gi://Gio';

import {WorldModel} from '../shared/world.js';

/** `off` is the switch for the whole system, `failed` is anything else. */
export type LocationState = 'searching' | 'found' | 'off' | 'failed';

export class CurrentLocationController extends GObject.Object {
    private model: WorldModel;
    private simple?: Geoclue.Simple;
    private starting = false;
    private systemSettings?: Gio.Settings;
    private _state: LocationState = 'searching';

    static {
        GObject.registerClass({Signals: {'state-changed': {}}}, this);
    }

    public constructor(model: WorldModel) {
        super();

        this.model = model;

        // In a sandbox the setting is not the one of the system. There the
        // portal says no if it is off.
        const schema = GLib.file_test('/.flatpak-info', GLib.FileTest.EXISTS)
            ? undefined
            : Gio.SettingsSchemaSource.get_default()?.lookup(
                  'org.gnome.system.location',
                  true
              );
        if (schema) {
            this.systemSettings = new Gio.Settings({settings_schema: schema});
            this.systemSettings.connect('changed::enabled', () => this.start());
        }

        this.start();
    }

    public get state(): LocationState {
        return this._state;
    }

    private setState(state: LocationState): void {
        if (this._state === state) return;

        this._state = state;
        this.emit('state-changed');
    }

    /** Asks for the location, also again after it did not work. */
    public start(): void {
        if (this.systemSettings?.get_boolean('enabled') === false) {
            this.setState('off');
            this.model.forgetCurrentLocation();
            return;
        }

        if (this.simple) {
            this.onLocationUpdated();
            return;
        }

        this.setState('searching');
        if (this.starting) return;
        this.starting = true;

        const onReady = (_: unknown, result: Gio.AsyncResult): void =>
            this.onSimpleReady(result);

        if (Geoclue.Simple.new_with_thresholds) {
            Geoclue.Simple.new_with_thresholds(
                pkg.name,
                Geoclue.AccuracyLevel.CITY,
                0 /* time threshold */,
                100 /* distance threshold */,
                null,
                onReady
            );
        } else {
            Geoclue.Simple.new(
                pkg.name,
                Geoclue.AccuracyLevel.CITY,
                null,
                onReady
            );
        }
    }

    private onSimpleReady(result: Gio.AsyncResult): void {
        this.starting = false;

        try {
            this.simple = Geoclue.Simple.new_finish(result);
        } catch (e) {
            if (e instanceof Error)
                log('Failed to connect to GeoClue2 service: ' + e.message);
            if (this._state !== 'off') this.setState('failed');
            return;
        }

        // geoclue doesn't use a client proxy inside a flatpak sandbox
        if (this.simple.client && !Geoclue.Simple.new_with_thresholds) {
            this.simple.client.distance_threshold = 100;
        }

        this.simple.connect('notify::location', () => this.onLocationUpdated());
        this.onLocationUpdated();
    }

    private onLocationUpdated(): void {
        // Turned off while it was looking
        if (this.systemSettings?.get_boolean('enabled') === false) return;

        const geoclueLocation = this.simple?.get_location();
        const city = geoclueLocation
            ? GWeather.Location.get_world()?.find_nearest_city(
                  geoclueLocation.latitude,
                  geoclueLocation.longitude
              )
            : undefined;

        if (!city) {
            this.setState('failed');
            return;
        }

        this.setState('found');
        this.model.currentLocationChanged(city);
    }
}
