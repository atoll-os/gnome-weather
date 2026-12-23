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

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import * as Util from '../misc/util.js';
import {WeatherApplication} from './application.js';
import {PlacesPager} from './pager.js';
import {getFullMessage, PlacesDialog} from './placesDialog.js';
import {WorldModel} from '../shared/world.js';

// Older weather is loaded again when somebody looks at it
const OLD = 30 * 60 * 1000; // ms

export class MainWindow extends Adw.ApplicationWindow {
    declare private _searchView: Adw.ToolbarView;
    declare private _searchViewStatus: Adw.StatusPage;
    declare private _placeLabel: Gtk.Label;
    declare private _oldBanner: Adw.Banner;
    declare private _dots: Adw.CarouselIndicatorDots;
    declare private _cityBin: Adw.Bin;
    declare private _cityBox: Adw.ToolbarView;
    declare private _stack: Gtk.Stack;
    declare private _toastOverlay: Adw.ToastOverlay;
    declare private _narrowBreakpoint: Adw.Breakpoint;
    declare private _wideBreakpoint: Adw.Breakpoint;

    private model: WorldModel;
    private pager: PlacesPager;
    private settings: Gio.Settings;
    private placesDialog?: PlacesDialog;
    private modelHandlerIds: number[];
    private networkHandlerId: number;

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/window.ui',
                InternalChildren: [
                    'placeLabel',
                    'oldBanner',
                    'dots',
                    'stack',
                    'searchView',
                    'searchViewStatus',
                    'cityBox',
                    'cityBin',
                    'toastOverlay',
                    'narrowBreakpoint',
                    'wideBreakpoint',
                ],
            },
            this
        );
    }

    public constructor(
        params: Partial<Adw.ApplicationWindow.ConstructorProps> | undefined
    ) {
        super(params);

        const app = this.application as WeatherApplication;

        const actions: Record<string, () => void> = {
            about: () => this.showAbout(),
            refresh: () => this.update(),
            places: () => this.showPlaces(),
            search: () => this.showPlaces(''),
            'previous-place': () => this.pager.go(-1),
            'next-place': () => this.pager.go(1),
        };
        for (const [name, callback] of Object.entries(actions)) {
            const action = new Gio.SimpleAction({enabled: true, name});
            action.connect('activate', callback);
            this.add_action(action);
        }

        this.model = app.model;

        this._searchViewStatus.icon_name = pkg.name ?? '';

        this.pager = new PlacesPager(this.model);
        this._cityBin.child = this.pager;
        this._dots.carousel = this.pager.carousel;

        // A finger needs more room than a pointer
        this._narrowBreakpoint.connect('apply', () =>
            this.add_css_class('narrow')
        );
        this._narrowBreakpoint.connect('unapply', () =>
            this.remove_css_class('narrow')
        );
        this._wideBreakpoint.connect('apply', () => {
            this.pager.wide = true;
        });
        this._wideBreakpoint.connect('unapply', () => {
            this.pager.wide = false;
        });

        this.modelHandlerIds = [
            'items-changed',
            'selected-location-changed',
            'info-loading',
            'info-updated',
        ].map(signal => this.model.connect(signal, () => this.sync()));

        const network = Gio.NetworkMonitor.get_default();
        this.networkHandlerId = network.connect(
            'network-changed',
            (_, available: boolean) => {
                if (available) this.model.updateOlderThan(OLD);
            }
        );
        this.connect('notify::is-active', () => {
            if (this.is_active) this.model.updateOlderThan(OLD);
        });

        if (pkg.name?.endsWith('Devel')) {
            const ctx = this.get_style_context();
            ctx.add_class('devel');
        }

        this.settings = Util.getSettings('org.gnome.Weather');
        this.restoreWindowGeometry();
        this.connect('close-request', () => {
            this.saveWindowGeometry();
            this.release();
        });

        this.sync();
    }

    private release(): void {
        for (const id of this.modelHandlerIds) this.model.disconnect(id);
        this.modelHandlerIds = [];
        if (this.networkHandlerId)
            Gio.NetworkMonitor.get_default().disconnect(this.networkHandlerId);
        this.networkHandlerId = 0;
        this.pager.release();
    }

    public update(): void {
        const info = this.model.getSelectedLocation();
        if (info) this.model.updateInfo(info);
    }

    private sync(): void {
        const info = this.model.getSelectedLocation();
        this._stack.visible_child = info ? this._cityBox : this._searchView;
        this._dots.visible = this.model.length > 1;
        if (!info) return;

        [this._placeLabel.label] = Util.getNameAndCountry(info.get_location());

        // Without any weather the page itself says so
        const isOld =
            !!info._failed && !info._loading && info._updated !== undefined;
        if (isOld && info._updated) {
            const time = GLib.DateTime.new_from_unix_local(
                Math.floor(info._updated / 1000)
            );
            /* Translators: the weather could not be loaded again; %s is a time like "14:30" */
            this._oldBanner.title = _('No connection. Weather from %s').format(
                Util.formatTime(time)
            );
        }
        this._oldBanner.revealed = isOld;
    }

    private saveWindowGeometry(): void {
        this.settings.set_boolean('window-maximized', this.maximized);

        const defaultWindowSize = this.get_default_size();
        this.settings.set_int('window-width', defaultWindowSize[0]);
        this.settings.set_int('window-height', defaultWindowSize[1]);
    }

    private restoreWindowGeometry(): void {
        if (this.settings.get_boolean('window-maximized')) {
            this.maximize();
        }

        const width = this.settings.get_int('window-width');
        const height = this.settings.get_int('window-height');
        this.set_default_size(width, height);
    }

    /** Shows the places, or what a search for a text finds. */
    public showPlaces(search?: string): void {
        if (this.placesDialog) {
            if (search === undefined) return;
            this.placesDialog.force_close();
        }

        const app = this.application as WeatherApplication;
        const dialog = new PlacesDialog(
            this.model,
            app.currentLocationController,
            search
        );
        dialog.connect('closed', () => {
            if (this.placesDialog === dialog) this.placesDialog = undefined;
        });
        this.placesDialog = dialog;
        dialog.present(this);
    }

    public showFull(): void {
        this._toastOverlay.add_toast(new Adw.Toast({title: getFullMessage()}));
    }

    private showAbout(): void {
        const designers = [
            'Jakub Steiner <jimmac@gmail.com>',
            'Pink Sherbet Photography (D. Sharon Pruitt)',
            'Elliott Brown',
            'Analogick',
            'DBduo Photography (Daniel R. Blume)',
            'davharuk',
            'Tech Haven Ministries',
            'Jim Pennucci',
        ];

        const copyright = 'Copyright 2013-2015 The Weather Developers';
        const attribution = this.model.getSelectedLocation()?.get_attribution();

        const aboutDialog = new Adw.AboutDialog({
            developers: ['Giovanni Campagna <gcampagna@src.gnome.org>'],
            designers: designers,
            translator_credits: _('translator-credits'),
            application_name: _('Weather'),
            application_icon: pkg.name,
            developer_name: _('The GNOME Project'),
            copyright: copyright,
            license_type: Gtk.License.GPL_2_0,
            version: pkg.version,
            website: 'https://apps.gnome.org/Weather/',
            issue_url: 'https://gitlab.gnome.org/GNOME/gnome-weather/-/issues/',
        });

        if (attribution) {
            aboutDialog.add_legal_section(
                _('Weather'),
                null,
                Gtk.License.CUSTOM,
                attribution
            );
        }

        aboutDialog.present(this);
    }
}
