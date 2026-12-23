// -*- Mode: js; indent-tabs-mode: nil; c-basic-offset: 4; tab-width: 4 -*-
//
// Copyright (c) 2012 Giovanni Campagna <scampa.giovanni@gmail.com>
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

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GWeather from 'gi://GWeather';

import * as Util from '../misc/util.js';

/** Every place is asked for its weather at the start, so there is an end. */
export const MAX_LOCATIONS = 10;

/** Where the services that are asked for the weather reach who runs this app */
export const CONTACT = 'https://github.com/atoll-os/gnome-weather';

export type GWeatherInfoData = GWeather.Info & {
    /** Names the place in the target of an action, as long as the app runs */
    _id?: string;
    _loading?: boolean;
    /** When the weather was loaded, in ms; undefined if it never was */
    _updated?: number;
    /** The last try to load it did not work */
    _failed?: boolean;
};

/**
 * The places, in the order the person gave them.
 *
 * The current location comes first, but is only in the list for as long as the
 * app runs. If it is one of the places, it stays where that is.
 */
export class WorldModel extends GObject.Object {
    private world?: GWeather.Location;
    private settings: Gio.Settings;
    private providers: number;
    private loadingCount: number;
    private currentLocationInfo?: GWeatherInfoData;
    private selectedLocation?: GWeatherInfoData;
    private selectCurrentLocation: boolean;
    private infoList: GWeatherInfoData[];
    private allInfos: GWeatherInfoData[];
    private queueSaveSettingsId?: number;
    private nextId: number;

    static {
        GObject.registerClass(
            {
                Signals: {
                    'selected-location-changed': {
                        param_types: [GWeather.Info.$gtype],
                    },
                    'info-loading': {param_types: [GWeather.Info.$gtype]},
                    'info-updated': {param_types: [GWeather.Info.$gtype]},
                },
                Properties: {
                    loading: GObject.ParamSpec.boolean(
                        'loading',
                        '',
                        '',
                        GObject.ParamFlags.READABLE,
                        false
                    ),
                },
                Implements: [Gio.ListModel],
            },
            this
        );
    }

    public constructor(world?: GWeather.Location) {
        super();

        this.world = world;

        this.settings = Util.getSettings('org.gnome.Weather');
        this.providers = Util.getEnabledProviders();

        this.loadingCount = 0;
        this.nextId = 0;
        this.selectCurrentLocation = false;

        this.infoList = [];
        this.allInfos = [];
    }

    public get length(): number {
        return this.allInfos.length;
    }

    public getAll(): GWeatherInfoData[] {
        return this.allInfos;
    }

    public getAtIndex(index: number): GWeatherInfoData | undefined {
        return this.allInfos[index];
    }

    public getById(id: string): GWeatherInfoData | undefined {
        return this.allInfos.find(info => info._id === id);
    }

    public getCurrentLocation(): GWeatherInfoData | undefined {
        return this.currentLocationInfo;
    }

    public getSelectedLocation(): GWeatherInfoData | undefined {
        return this.selectedLocation;
    }

    /** Whether there is room for another place. */
    public get full(): boolean {
        return this.infoList.length >= MAX_LOCATIONS;
    }

    public load(): void {
        const locations: GLib.Variant[] = this.settings
            .get_value('locations')
            .deep_unpack();

        for (const variant of locations.slice(0, MAX_LOCATIONS)) {
            const location = this.world?.deserialize(variant);

            if (location && !this.find(location)) {
                const info = this.buildInfo(location);
                this.infoList.push(info);
                this.updateInfo(info);
            }
        }

        // -1 is the current location, which is not known yet
        const selected = this.settings.get_int('selected-location');
        this.selectCurrentLocation = selected < 0;
        this.invalidate();
        this.select(this.infoList[Math.max(0, selected)] ?? this.infoList[0]);
    }

    private invalidate(): void {
        const removed = this.allInfos.length;
        const current = this.currentLocationInfo;

        this.allInfos =
            current && !this.infoList.includes(current)
                ? [current, ...this.infoList]
                : [...this.infoList];

        // @ts-expect-error ts-for-gir doesn't know how to handle interfaces
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        this.items_changed(0, removed, this.allInfos.length);
    }

    private updateLoadingCount(delta: number): void {
        const wasLoading = this.loadingCount > 0;
        this.loadingCount += delta;
        const isLoading = this.loadingCount > 0;

        if (wasLoading != isLoading) this.notify('loading');
    }

    public updateInfo(info: GWeatherInfoData): void {
        if (info._loading) return;

        info._loading = true;
        this.updateLoadingCount(+1);
        this.emit('info-loading', info);
        info.update();
    }

    /** Loads what is older than an age in ms, or could not be loaded. */
    public updateOlderThan(age: number): void {
        const now = Date.now();

        for (const info of this.allInfos) {
            if (info._failed || now - (info._updated ?? now) > age)
                this.updateInfo(info);
        }
    }

    // Also when a unit was changed
    private onInfoUpdated(info: GWeatherInfoData): void {
        const wasLoading = !!info._loading;

        info._failed = !info.is_valid();
        if (wasLoading && !info._failed) info._updated = Date.now();

        this.finishLoading(info);
        this.emit('info-updated', info);
    }

    private finishLoading(info: GWeatherInfoData): void {
        if (!info._loading) return;

        info._loading = false;
        this.updateLoadingCount(-1);
    }

    public get loading(): boolean {
        return this.loadingCount > 0;
    }

    public setSelectedLocation(info: GWeatherInfoData): void {
        this.selectCurrentLocation = false;
        this.select(info);
        this.queueSaveSettings();
    }

    private select(info?: GWeatherInfoData): void {
        if (this.selectedLocation === info) return;

        this.selectedLocation = info;
        this.emit('selected-location-changed', info ?? null);
    }

    public isSelectedLocation(info: GWeather.Info): boolean {
        return !!this.selectedLocation && this.selectedLocation === info;
    }

    public isCurrentLocation(info: GWeather.Info): boolean {
        return !!this.currentLocationInfo && this.currentLocationInfo === info;
    }

    /** Whether a place was added by the person, who can move and remove it. */
    public isSaved(info: GWeatherInfoData): boolean {
        return this.infoList.includes(info);
    }

    private find(location: GWeather.Location): GWeatherInfoData | undefined {
        return this.infoList.find(info => info.get_location().equal(location));
    }

    /**
     * Adds a place at the end and selects it. Returns undefined if it is a new
     * one and there is no room left.
     */
    public addNewLocation(
        location: GWeather.Location
    ): GWeatherInfoData | undefined {
        let info = this.find(location);

        if (!info) {
            if (this.full) return undefined;

            if (this.currentLocationInfo?.get_location().equal(location)) {
                info = this.currentLocationInfo;
            } else {
                info = this.buildInfo(location);
                this.updateInfo(info);
            }

            this.infoList.push(info);
            this.invalidate();
        }

        this.setSelectedLocation(info);
        return info;
    }

    /** Returns where the place was, for restoreLocation(). */
    public removeLocation(info: GWeatherInfoData): number {
        const index = this.infoList.indexOf(info);
        if (index < 0) return -1;

        this.finishLoading(info);
        this.infoList.splice(index, 1);
        this.invalidate();

        // The current location stays, at its own place
        if (this.isSelectedLocation(info) && !this.allInfos.includes(info)) {
            this.select(
                this.infoList[Math.min(index, this.infoList.length - 1)] ??
                    this.allInfos[0]
            );
        }

        this.queueSaveSettings();
        return index;
    }

    /** Takes the removal of a place back. */
    public restoreLocation(info: GWeatherInfoData, index: number): boolean {
        if (this.find(info.get_location())) return true;
        if (this.full) return false;

        this.infoList.splice(index, 0, info);
        this.invalidate();
        if (!this.selectedLocation) this.select(info);
        if (!info._updated) this.updateInfo(info);

        this.queueSaveSettings();
        return true;
    }

    /** Moves a place to where another one is. */
    public moveLocation(
        info: GWeatherInfoData,
        target?: GWeatherInfoData
    ): void {
        const from = this.infoList.indexOf(info);
        const to = target ? this.infoList.indexOf(target) : -1;
        if (from < 0 || to < 0 || from === to) return;

        this.infoList.splice(from, 1);
        this.infoList.splice(to, 0, info);
        this.invalidate();
        this.queueSaveSettings();
    }

    /** The place before (-1) or after (1) one in the person's order. */
    public getNeighbour(
        info: GWeatherInfoData,
        offset: -1 | 1
    ): GWeatherInfoData | undefined {
        const index = this.infoList.indexOf(info);
        return index < 0 ? undefined : this.infoList[index + offset];
    }

    private queueSaveSettings(): void {
        if (this.queueSaveSettingsId) return;

        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this.queueSaveSettingsId = 0;
            this.saveSettingsInternal();
            return false;
        });
        this.queueSaveSettingsId = id;
    }

    private saveSettingsInternal(): void {
        const locations = [];

        for (const info of this.infoList) {
            try {
                locations.push(info.get_location().serialize());
            } catch (error) {
                console.error(error);
            }
        }

        this.settings.set_value('locations', new GLib.Variant('av', locations));
        this.settings.set_int(
            'selected-location',
            this.selectedLocation
                ? this.infoList.indexOf(this.selectedLocation)
                : 0
        );
    }

    public saveSettingsNow(): void {
        if (!this.queueSaveSettingsId) return;

        GLib.source_remove(this.queueSaveSettingsId);
        this.queueSaveSettingsId = 0;

        this.saveSettingsInternal();
    }

    public currentLocationChanged(location?: GWeather.Location): void {
        if (!location) return;

        const old = this.currentLocationInfo;
        if (old?.get_location().equal(location)) return;

        // An old one that is not one of the places goes
        const goes = !!old && !this.infoList.includes(old);
        const wasSelected = goes && this.selectedLocation === old;
        if (goes) this.finishLoading(old);

        const saved = this.find(location);
        const info = saved ?? this.buildInfo(location);
        this.currentLocationInfo = info;
        if (!saved) this.updateInfo(info);
        this.invalidate();

        if (wasSelected || this.selectCurrentLocation || !this.selectedLocation)
            this.select(info);
        this.selectCurrentLocation = false;
    }

    /** The location was turned off. */
    public forgetCurrentLocation(): void {
        const old = this.currentLocationInfo;
        if (!old) return;

        this.currentLocationInfo = undefined;
        if (this.infoList.includes(old)) {
            this.invalidate();
            return;
        }

        this.finishLoading(old);
        this.invalidate();

        if (this.selectedLocation === old) {
            this.selectCurrentLocation = true;
            this.select(this.infoList[0]);
        }
    }

    public buildInfo(location: GWeather.Location): GWeatherInfoData {
        const info: GWeatherInfoData = new GWeather.Info({
            application_id: pkg.name,
            contact_info: CONTACT,
            location,
            enabled_providers: this.providers,
        });

        info._id = `${this.nextId++}`;
        info.connect('updated', () => this.onInfoUpdated(info));
        return info;
    }

    public vfunc_get_item_type(): GObject.GType {
        return GWeather.Info.$gtype;
    }

    public vfunc_get_n_items(): number {
        return this.allInfos.length;
    }

    public vfunc_get_item(n: number): GWeatherInfoData | null {
        return this.allInfos[n] ?? null;
    }
}
