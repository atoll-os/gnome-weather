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

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import GWeather from 'gi://GWeather';
import Graphene from 'gi://Graphene';
import Adw from 'gi://Adw';

import * as Util from '../misc/util.js';
import {PrecipitationForecast} from '../shared/precipitation.js';

// In microseconds
const ONE_HOUR = 60 * 60 * 1000 * 1000;
const TWENTY_FOUR_HOURS = 24 * ONE_HOUR;

const LINE_WIDTH = 2;
const SMOOTHNESS = 0.4;

export class HourlyForecastBox extends Gtk.Box {
    private entries: HourEntry[];

    static {
        GObject.registerClass(this);
    }

    public constructor() {
        super({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 0,
            name: 'hourly-forecast-box',
            accessible_role: Gtk.AccessibleRole.LIST,
        });

        this.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [_('Hourly Forecast')]
        );

        this.entries = [];
    }

    // Ensure that infos are sufficiently spaced, and
    // remove infos for the wrong day
    private preprocess(
        now: GLib.DateTime,
        forecastInfo: GWeather.Info,
        infos: GWeather.Info[]
    ): GWeather.Info[] {
        const untilStart = (info: GWeather.Info): number => {
            const [, date] = info.get_value_update();
            return Util.toTimeZone(date, now.get_timezone()).difference(now);
        };
        const hasCurrent = untilStart(forecastInfo) > -ONE_HOUR / 2;

        // Show the previous hour's forecast until 30 minutes in, but not after
        // the current weather: that is the same hour
        const start = hasCurrent ? 0 : -ONE_HOUR / 2;
        const hours = infos.filter(info => {
            const difference = untilStart(info);
            return difference > start && difference < TWENTY_FOUR_HOURS;
        });

        return hasCurrent ? [forecastInfo, ...hours] : hours;
    }

    public update(info: GWeather.Info, tz: GLib.TimeZone): void {
        this.clear();

        const now = GLib.DateTime.new_now(tz);
        const hourlyInfo = this.preprocess(now, info, info.get_forecast_list());

        hourlyInfo.forEach((info, i) => {
            if (i > 0) this.addSeparator();

            // An observation is often older than half an hour
            const entry = new HourEntry(info, tz, info === hourlyInfo[0]);
            this.entries.push(entry);
            this.append(entry);
        });

        if (hourlyInfo.length === 0)
            this.append(new Gtk.Label({label: _('Forecast not Available')}));
    }

    /** Undefined means that it is not known, which must not look like zero. */
    public setPrecipitation(forecast?: PrecipitationForecast): void {
        for (const entry of this.entries) entry.setPrecipitation(forecast);
    }

    private addSeparator(): void {
        const separator = new Gtk.Separator({
            orientation: Gtk.Orientation.VERTICAL,
            visible: true,
        });
        this.append(separator);
    }

    public clear(): void {
        this.entries = [];
        for (const w of Array.from(this)) {
            this.remove(w);
        }
    }

    public vfunc_snapshot(snapshot: Gtk.Snapshot): void {
        this.snapshotChart(snapshot);
        super.vfunc_snapshot(snapshot);
    }

    // The curve goes through the space the entries leave for it, wherever the
    // size of the text and the direction of the script put that.
    private snapshotChart(snapshot: Gtk.Snapshot): void {
        const temps = this.entries.map(entry => entry.temperature);
        const areas = this.entries.map(entry => entry.getChartArea(this));
        if (temps.length === 0) return;

        const maxTemp = Math.max(...temps);
        const minTemp = Math.min(...temps);
        const range = maxTemp - minTemp;

        const points = areas.map((area, i) => {
            const value = range > 0 ? (temps[i] - minTemp) / range : 0.5;
            const height = area.bottom - area.top - LINE_WIDTH;
            return {
                x: area.x,
                y: area.top + LINE_WIDTH / 2 + (1 - value) * height,
            };
        });
        // cairo draws from the left also where the text goes to the left
        if (this.get_direction() === Gtk.TextDirection.RTL) points.reverse();

        const width = this.get_width();
        const base = areas[0].base;

        // As if the hours before and after were as warm
        points.unshift({x: Math.min(0, -points[0].x), y: points[0].y});
        const last = points[points.length - 1];
        points.push({x: 2 * width - last.x, y: last.y});

        const slopes = points.map((_point, i) => {
            const before = points[Math.max(i - 1, 0)];
            const after = points[Math.min(i + 1, points.length - 1)];
            return (after.y - before.y) / (after.x - before.x);
        });

        const rect = new Graphene.Rect();
        rect.init(0, 0, width, base);
        snapshot.push_clip(rect);
        const cr = snapshot.append_cairo(rect);

        cr.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            const from = points[i - 1];
            const to = points[i];
            const gap = (to.x - from.x) * SMOOTHNESS;
            const fromGap = Math.cos(Math.atan(slopes[i - 1])) * gap;
            const toGap = Math.cos(Math.atan(slopes[i])) * gap;

            cr.curveTo(
                from.x + fromGap,
                from.y + slopes[i - 1] * fromGap,
                to.x - toGap,
                to.y - slopes[i] * toGap,
                to.x,
                to.y
            );
        }

        const context = this.get_style_context();
        const [, strokeColor] = context.lookup_color(
            'weather_temp_chart_stroke_color'
        );
        Gdk.cairo_set_source_rgba(cr, strokeColor);
        cr.setLineWidth(LINE_WIDTH);
        cr.strokePreserve();

        const [, fillColor] = context.lookup_color(
            'weather_temp_chart_fill_color'
        );
        Gdk.cairo_set_source_rgba(cr, fillColor);
        cr.lineTo(points[points.length - 1].x, base);
        cr.lineTo(points[0].x, base);
        cr.fill();

        cr.$dispose();
        snapshot.pop();
    }
}

export class HourEntry extends Adw.Bin {
    declare private _timeLabel: Gtk.Label;
    declare private _image: Gtk.Image;
    declare private _chart: Gtk.Widget;
    declare private _forecastTemperatureLabel: Gtk.Label;
    declare private _precipitationLabel: Gtk.Label;
    declare private _probabilityLabel: Gtk.Label;
    declare private _windLabel: Gtk.Label;

    private info: GWeather.Info;
    private isNow: boolean;

    public readonly temperature: number;

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/hour-entry.ui',
                InternalChildren: [
                    'timeLabel',
                    'image',
                    'chart',
                    'forecastTemperatureLabel',
                    'precipitationLabel',
                    'probabilityLabel',
                    'windLabel',
                ],
            },
            this
        );
    }

    public constructor(
        info: GWeather.Info,
        tz: GLib.TimeZone,
        isNow: boolean,
        params?: Partial<Adw.Bin.ConstructorProps>
    ) {
        super(params);

        this.info = info;
        this.isNow = isNow;
        this.temperature = Util.getTemp(info);

        this._timeLabel.label = isNow
            ? _('Now')
            : Util.formatTime(Util.getDateTime(info, tz));
        this._image.iconName = info.get_icon_name() + '-small';
        this._forecastTemperatureLabel.label = Util.getTempString(info) ?? '';
        this._windLabel.label = Util.getWindString(info);

        this.updateAccessible();
    }

    public setPrecipitation(forecast?: PrecipitationForecast): void {
        const [, time] = this.info.get_value_update();
        const hour = this.isNow ? undefined : forecast?.hourBefore(time);

        // Kept as an empty line where only this hour is not known
        this._precipitationLabel.visible = !!forecast;
        this._precipitationLabel.label = hour
            ? Util.formatPrecipitation(hour.amount)
            : '';
        if (hour?.amount)
            this._precipitationLabel.remove_css_class('dim-label');
        else this._precipitationLabel.add_css_class('dim-label');

        this._probabilityLabel.visible = !!forecast?.hasProbability;
        this._probabilityLabel.label =
            hour?.probability === undefined
                ? ''
                : /* Translators: the chance of rain, like "80 %" */
                  _('%d %%').format(Math.round(hour.probability));

        this.updateAccessible();
    }

    // One sentence for the hour instead of six numbers without a name
    private updateAccessible(): void {
        const parts = [
            this._timeLabel.label,
            Util.getWeatherConditions(this.info),
            this._forecastTemperatureLabel.label,
        ];
        if (this._precipitationLabel.label)
            parts.push(
                /* Translators: read by a screen reader; %s is an amount like "1.2 mm" */
                _('Precipitation %s').format(this._precipitationLabel.label)
            );
        if (this._probabilityLabel.label)
            parts.push(
                /* Translators: read by a screen reader; %s is like "80 %" */
                _('Chance of rain %s').format(this._probabilityLabel.label)
            );
        if (this._windLabel.label)
            parts.push(
                /* Translators: read by a screen reader; %s is a speed like "12 km/h" */
                _('Wind %s').format(this._windLabel.label)
            );

        this.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [parts.join(', ')]
        );
    }

    /** Where the curve goes: from top to bottom, and filled down to the base. */
    public getChartArea(parent: Gtk.Widget): {
        x: number;
        top: number;
        bottom: number;
        base: number;
    } {
        const [, chart] = this._chart.compute_bounds(parent);
        const [, label] = this._forecastTemperatureLabel.compute_bounds(parent);

        return {
            x: chart.get_x() + chart.get_width() / 2,
            top: chart.get_y(),
            bottom: chart.get_y() + chart.get_height(),
            base: label.get_y() + label.get_height() + 6,
        };
    }
}
