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
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';

import * as Util from '../misc/util.js';
import {
    fetchPrecipitation,
    PrecipitationForecast,
} from '../shared/precipitation.js';
import {GWeatherInfoData, WorldModel} from '../shared/world.js';

import './thermometer.js';
import './hourlyForecast.js';
import './dailyForecast.js';
import {HourlyForecastBox} from './hourlyForecast.js';
import {DailyForecastBox} from './dailyForecast.js';
import {addPullToRefresh, PullToRefresh} from './priel.js';

const SCROLLING_ANIMATION_TIME = 400; //ms

const UPDATED_TIME_TIMEOUT = 60; //s

const ONE_DAY = 24 * 60 * 60; //s

/** The weather of one place, on one page. */
export class WeatherWidget extends Adw.Bin {
    declare private _conditionsImage: Gtk.Image;
    declare private _temperatureLabel: Gtk.Label;
    declare private _conditionsLabel: Gtk.Label;
    declare private _apparentLabel: Gtk.Label;
    declare private _startButton: Gtk.Button;
    declare private _endButton: Gtk.Button;
    declare private _forecastHourly: HourlyForecastBox;
    declare private _forecastHourlyScrollWindow: Gtk.ScrolledWindow;
    declare private _forecastHourlyAdjustment: Gtk.Adjustment;
    declare private _forecastDaily: DailyForecastBox;
    declare private _columns: Gtk.Box;
    declare private _windLabel: Gtk.Label;
    declare private _windDirectionLabel: Gtk.Label;
    declare private _precipitationLabel: Gtk.Label;
    declare private _humidityLabel: Gtk.Label;
    declare private _pressureLabel: Gtk.Label;
    declare private _sunriseLabel: Gtk.Label;
    declare private _sunsetLabel: Gtk.Label;
    declare private _updatedTimeLabel: Gtk.Label;
    declare private _attributionLabel: Gtk.Label;

    private scrollAnimation?: Adw.TimedAnimation;
    private updatedTime?: number;
    private updatedTimeTimeoutId: number;

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/weather-widget.ui',
                InternalChildren: [
                    'conditionsImage',
                    'temperatureLabel',
                    'conditionsLabel',
                    'apparentLabel',
                    'startButton',
                    'endButton',
                    'forecastHourly',
                    'forecastHourlyScrollWindow',
                    'forecastHourlyAdjustment',
                    'forecastDaily',
                    'columns',
                    'windLabel',
                    'windDirectionLabel',
                    'precipitationLabel',
                    'humidityLabel',
                    'pressureLabel',
                    'sunriseLabel',
                    'sunsetLabel',
                    'updatedTimeLabel',
                    'attributionLabel',
                ],
            },
            this
        );
    }

    public constructor() {
        super({
            name: 'weather-page',
        });

        Object.assign(this.layoutManager, {
            maximumSize: 1010,
            // Ensures ~18px of margin on the right side
            tighteningThreshold: 992,
        });

        this._forecastHourlyAdjustment.connect('changed', () =>
            this.syncLeftRightButtons()
        );
        this._forecastHourlyAdjustment.connect('value-changed', () =>
            this.syncLeftRightButtons()
        );
        this._startButton.connect('clicked', () => this.scrollHours(-1));
        this._endButton.connect('clicked', () => this.scrollHours(1));

        this.updatedTimeTimeoutId = 0;
    }

    /** Days and details next to each other instead of below each other. */
    public set wide(wide: boolean) {
        this._columns.orientation = wide
            ? Gtk.Orientation.HORIZONTAL
            : Gtk.Orientation.VERTICAL;
    }

    public vfunc_map(): void {
        super.vfunc_map();

        this.syncUpdatedTime();
        this.updatedTimeTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            UPDATED_TIME_TIMEOUT,
            () => {
                this.syncUpdatedTime();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    public vfunc_unmap(): void {
        if (this.updatedTimeTimeoutId) {
            GLib.Source.remove(this.updatedTimeTimeoutId);
            this.updatedTimeTimeoutId = 0;
        }

        super.vfunc_unmap();
    }

    private get isRtl(): boolean {
        return this.get_direction() === Gtk.TextDirection.RTL;
    }

    private syncLeftRightButtons(): void {
        const {value, lower, upper, page_size} = this._forecastHourlyAdjustment;
        const left = value > lower;
        const right = value < upper - page_size;

        this._startButton.visible = this.isRtl ? right : left;
        this._endButton.visible = this.isRtl ? left : right;
    }

    private scrollHours(pages: -1 | 1): void {
        const adjustment = this._forecastHourlyAdjustment;
        const {value, lower, upper, page_size} = adjustment;
        const target = value + pages * (this.isRtl ? -1 : 1) * page_size;

        this.scrollAnimation?.pause();
        this.scrollAnimation = new Adw.TimedAnimation({
            widget: this,
            value_from: value,
            value_to: Math.max(lower, Math.min(target, upper - page_size)),
            duration: SCROLLING_ANIMATION_TIME,
            easing: Adw.Easing.EASE_OUT_CUBIC,
            target: Adw.PropertyAnimationTarget.new(adjustment, 'value'),
        });
        this.scrollAnimation.play();
    }

    public update(info: GWeatherInfoData): void {
        const tz = Util.getTimeZone(info.get_location());

        this._conditionsImage.iconName = `${info.get_icon_name()}-large`;
        this._temperatureLabel.label = Util.getTempString(info);
        this._conditionsLabel.label = Util.getWeatherConditions(info);

        const [, tempValue] = info.get_value_temp(
            GWeather.TemperatureUnit.DEFAULT
        );
        const [hasApparent, apparentValue] = info.get_value_apparent(
            GWeather.TemperatureUnit.DEFAULT
        );
        this._apparentLabel.label = _('Feels like %.0f°').format(apparentValue);
        this._apparentLabel.visible =
            hasApparent && Math.round(apparentValue) !== Math.round(tempValue);

        this._forecastHourly.update(info, tz);
        this._forecastDaily.update(info, tz);

        const wind = Util.getWindString(info);
        this.setDetail(this._windLabel, wind !== '', wind);
        const direction = Util.getWindDirection(info);
        this._windDirectionLabel.label = direction;
        this._windDirectionLabel.visible = direction !== '';

        // libgweather has only texts for these two. They have a digit if the
        // value is known.
        const humidity = info.get_humidity();
        this.setDetail(this._humidityLabel, /\p{Nd}/u.test(humidity), humidity);
        const pressure = Util.getPressureString(info);
        this.setDetail(this._pressureLabel, pressure !== '', pressure);

        // Beyond the polar circles there are days without them
        const [hasSunrise, sunrise] = info.get_value_sunrise();
        this.setDetail(
            this._sunriseLabel,
            hasSunrise,
            Util.formatTime(Util.toTimeZone(sunrise, tz))
        );
        const [hasSunset, sunset] = info.get_value_sunset();
        this.setDetail(
            this._sunsetLabel,
            hasSunset,
            Util.formatTime(Util.toTimeZone(sunset, tz))
        );

        this.updatedTime = info._updated;
        this.syncUpdatedTime();

        this._attributionLabel.label = info.get_attribution() ?? '';
    }

    public setPrecipitation(forecast?: PrecipitationForecast): void {
        this._forecastHourly.setPrecipitation(forecast);
        this._forecastDaily.setPrecipitation(forecast);

        const now = Math.floor(Date.now() / 1000);
        const amount = forecast?.sum(now, now + ONE_DAY);
        this.setDetail(
            this._precipitationLabel,
            amount !== undefined,
            Util.formatPrecipitation(amount ?? 0)
        );
    }

    // A value that is not known has no tile
    private setDetail(label: Gtk.Label, known: boolean, text: string): void {
        label.label = text;

        const child = label.get_ancestor(Gtk.FlowBoxChild.$gtype);
        if (child) child.visible = known;
    }

    private syncUpdatedTime(): void {
        this._updatedTimeLabel.label = this.formatUpdatedTime();
    }

    private formatUpdatedTime(): string {
        if (!this.updatedTime) return '';

        const milliseconds = Date.now() - this.updatedTime;

        const seconds = milliseconds / 1000;
        if (seconds < 60) return _('Updated just now.');

        const minutes = seconds / 60;
        if (minutes < 60)
            return ngettext(
                'Updated %d minute ago.',
                'Updated %d minutes ago.',
                minutes
            ).format(minutes);

        const hours = minutes / 60;
        if (hours < 24)
            return ngettext(
                'Updated %d hour ago.',
                'Updated %d hours ago.',
                hours
            ).format(hours);

        const days = hours / 24;
        if (days < 7)
            return ngettext(
                'Updated %d day ago.',
                'Updated %d days ago.',
                days
            ).format(days);

        const weeks = days / 7;
        if (days < 30)
            return ngettext(
                'Updated %d week ago.',
                'Updated %d weeks ago.',
                weeks
            ).format(weeks);

        const months = days / 30;
        return ngettext(
            'Updated %d month ago.',
            'Updated %d months ago.',
            months
        ).format(months);
    }
}

WeatherWidget.set_layout_manager_type(Adw.ClampLayout.$gtype);

/** The page of a place: its weather, or why there is none. */
export class WeatherView extends Adw.Bin {
    declare private _stack: Gtk.Stack;
    declare private _infoWindow: Gtk.ScrolledWindow;

    public readonly info: GWeatherInfoData;

    private model: WorldModel;
    private handlerIds: number[];
    private infoPage?: WeatherWidget;
    private precipitation?: PrecipitationForecast;
    private pullToRefresh?: PullToRefresh;
    private isWide = false;

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/city.ui',
                InternalChildren: ['stack', 'infoWindow'],
            },
            this
        );
    }

    public constructor(model: WorldModel, info: GWeatherInfoData) {
        super({hexpand: true, vexpand: true});

        this.model = model;
        this.info = info;
        this.handlerIds = [
            model.connect('info-loading', (_, changed: GWeather.Info) => {
                if (changed === info) this.sync();
            }),
            model.connect('info-updated', (_, changed: GWeather.Info) => {
                if (changed === info) this.onUpdated();
            }),
        ];

        this.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [Util.getNameAndCountry(info.get_location()).join(', ')]
        );
        this.sync();
    }

    /** Stops to follow the model. A page is not used again after that. */
    public release(): void {
        for (const id of this.handlerIds) this.model.disconnect(id);
        this.handlerIds = [];
        this.pullToRefresh?.release();
    }

    /** Makes the page. That takes time, so only the shown one and its
     * neighbours have it. */
    public prepare(): void {
        if (this.infoPage) return;

        this.infoPage = new WeatherWidget();
        this.infoPage.wide = this.isWide;
        this._infoWindow.child = this.infoPage;
        this.pullToRefresh = addPullToRefresh(this._stack, this._infoWindow);

        if (this.info.is_valid()) this.onUpdated();
        else this.sync();
    }

    public set wide(wide: boolean) {
        this.isWide = wide;
        if (this.infoPage) this.infoPage.wide = wide;
    }

    /** Whether there is something to see, even if it is old. */
    public get hasWeather(): boolean {
        return this._stack.visible_child_name === 'info';
    }

    private onUpdated(): void {
        // libgweather forgets the old weather when it loads. The page keeps
        // it until there is a new one.
        if (this.infoPage && this.info.is_valid()) {
            this.infoPage.update(this.info);
            this._stack.visible_child_name = 'info';
            this.updatePrecipitation(this.infoPage);
        }

        this.sync();
    }

    private updatePrecipitation(page: WeatherWidget): void {
        // Until the new one is there, so that the lines do not come and go
        page.setPrecipitation(this.precipitation);

        const updated = this.info._updated;

        fetchPrecipitation(this.info, forecast => {
            // Not the one for a forecast that was replaced in the meantime
            if (this.handlerIds.length === 0 || this.info._updated !== updated)
                return;

            this.precipitation = forecast;
            page.setPrecipitation(forecast);
        });
    }

    private sync(): void {
        // Without any weather the page says itself that it is loading. The
        // indicator would only push the weather down when it comes.
        this.pullToRefresh?.setRefreshing(
            !!this.info._loading && this.hasWeather
        );

        if (!this.hasWeather)
            this._stack.visible_child_name =
                this.info._failed && !this.info._loading ? 'error' : 'loading';
    }
}
