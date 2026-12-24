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
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';
import Adw from 'gi://Adw';

import * as Thermometer from './thermometer.js';
import * as Util from '../misc/util.js';
import {PrecipitationForecast} from '../shared/precipitation.js';

type DayInfo = {
    day: GLib.DateTime;
    infos: GWeather.Info[];
};

function addDay(base: GLib.DateTime): GLib.DateTime {
    const day = base.add_days(1);
    if (!day) {
        throw new Error(
            "We're only adding a single day. Have 10,000 years passed already?"
        );
    }

    return day;
}

function getMidnight(day: GLib.DateTime): GLib.DateTime {
    const [year, month, date] = day.get_ymd();
    return GLib.DateTime.new(day.get_timezone(), year, month, date, 0, 0, 0);
}

/** The days from tomorrow on, as they are at the place of the forecast. */
export function groupByDay(
    infos: GWeather.Info[],
    tz: GLib.TimeZone,
    now: GLib.DateTime
): DayInfo[] {
    const today = now.format('%F') ?? '';
    const days = new Map<string, DayInfo>();

    for (const info of infos) {
        const datetime = Util.getDateTime(info, tz);
        const key = datetime.format('%F') ?? '';
        if (key <= today) continue;

        const day = days.get(key);
        if (day) day.infos.push(info);
        else days.set(key, {day: datetime, infos: [info]});
    }

    // The forecast often ends in a night. That is not the weather of a day.
    return [...days.values()].filter(({infos}) =>
        infos.some(info => Util.getDateTime(info, tz).get_hour() >= 12)
    );
}

export class DailyForecastBox extends Adw.Bin {
    private listBox?: Gtk.ListBox;
    private entries: DayEntry[];

    static {
        GObject.registerClass(this);
    }

    public constructor() {
        super({name: 'daily-forecast-box'});

        this.entries = [];
    }

    public update(info: GWeather.Info, tz: GLib.TimeZone): void {
        const days = groupByDay(
            info.get_forecast_list(),
            tz,
            GLib.DateTime.new_now(tz)
        );

        this.clear();

        if (days.length === 0) {
            this.child = new Gtk.Label({
                label: _('Forecast not Available'),
                css_classes: ['card', 'forecast-missing'],
            });
            return;
        }

        const temperatures = days.flatMap(({infos}) =>
            infos.map(info => Util.getTemp(info))
        );
        const weeklyHigh = Math.max(...temperatures);
        const weeklyLow = Math.min(...temperatures);

        this.listBox = new Gtk.ListBox({
            css_classes: ['boxed-list'],
            selection_mode: Gtk.SelectionMode.NONE,
        });
        this.listBox.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [_('Daily Forecast')]
        );

        for (const day of days) {
            const entry = new DayEntry(day, weeklyHigh, weeklyLow);
            this.entries.push(entry);
            this.listBox.append(entry);
        }

        this.child = this.listBox;

        // The scales are below each other, so that they can be compared
        const low = new Gtk.SizeGroup({mode: Gtk.SizeGroupMode.HORIZONTAL});
        const high = new Gtk.SizeGroup({mode: Gtk.SizeGroupMode.HORIZONTAL});
        // An amount of rain can be wider than the icon, with large text
        const sky = new Gtk.SizeGroup({mode: Gtk.SizeGroupMode.HORIZONTAL});
        for (const entry of this.entries) {
            entry.thermometer.joinSizeGroups(low, high);
            sky.add_widget(entry._sky);
        }
    }

    public setPrecipitation(forecast?: PrecipitationForecast): void {
        for (const entry of this.entries) entry.setPrecipitation(forecast);
    }

    public clear(): void {
        this.entries = [];
        this.listBox = undefined;
        // @ts-expect-error ts-for-gir says undefined when it should be null
        this.child = null;
    }
}

export class DayEntry extends Adw.ExpanderRow {
    declare public readonly _sky: Gtk.Box;
    declare private _image: Gtk.Image;
    declare private _precipitationLabel: Gtk.Label;
    declare private _thermometer: Thermometer.Thermometer;
    declare private _periods: Gtk.Box;
    declare private _temperatureIcon: Gtk.Image;
    declare private _humidityIcon: Gtk.Image;
    declare private _windIcon: Gtk.Image;

    private columns: Gtk.SizeGroup[];

    private day: GLib.DateTime;
    private summary: string[];

    static {
        GObject.registerClass(
            {
                Template: 'resource:///org/gnome/Weather/day-entry.ui',
                InternalChildren: [
                    'sky',
                    'image',
                    'precipitationLabel',
                    'thermometer',
                    'periods',
                    'temperatureIcon',
                    'humidityIcon',
                    'windIcon',
                ],
            },
            this
        );
    }

    public constructor(
        {day, infos}: DayInfo,
        weeklyHigh: number,
        weeklyLow: number
    ) {
        super();

        this.day = day;

        const temperatures = infos.map(info => Util.getTemp(info));
        const dailyHigh = Math.max(...temperatures);
        const dailyLow = Math.min(...temperatures);

        const nearest = (time: GLib.DateTime): GWeather.Info => {
            const differences = infos.map(info =>
                Math.abs(
                    Util.getDateTime(info, day.get_timezone()).difference(time)
                )
            );
            return infos[differences.indexOf(Math.min(...differences))];
        };

        this.title = day.format('%a') ?? '';
        /* Translators: this is the time format for day and month name according to the current locale */
        const date = day.format(_('%b %e')) ?? '';
        // Neither a gap for a second digit nor a break between day and month
        this.subtitle = date.trim().replace(/\s+/g, '\u00a0');

        const noon = nearest(Util.getDay(day));
        this._image.iconName = `${noon.get_icon_name()}-small`;
        this._thermometer.range = new Thermometer.TemperatureRange({
            dailyLow,
            dailyHigh,
            weeklyLow,
            weeklyHigh,
        });

        this.summary = [
            day.format('%A') ?? '',
            this.subtitle,
            Util.getWeatherConditions(noon),
            /* Translators: read by a screen reader, like "3° to 9°" */
            _('%s to %s').format(
                Util.formatTemperature(dailyLow),
                Util.formatTemperature(dailyHigh)
            ),
        ];
        this.updateAccessible();

        this.columns = [
            this._temperatureIcon,
            this._humidityIcon,
            this._windIcon,
        ].map(icon => {
            const group = new Gtk.SizeGroup({
                mode: Gtk.SizeGroupMode.HORIZONTAL,
            });
            group.add_widget(icon);
            return group;
        });
        [
            {name: _('Night'), info: nearest(Util.getNight(day))},
            {name: _('Morning'), info: nearest(Util.getMorning(day))},
            {name: _('Afternoon'), info: nearest(Util.getAfternoon(day))},
            {name: _('Evening'), info: nearest(Util.getEvening(day))},
        ].forEach(({name, info}) => this.addPeriod(name, info));
    }

    public get thermometer(): Thermometer.Thermometer {
        return this._thermometer;
    }

    private addPeriod(name: string, info: GWeather.Info): void {
        const image = new Gtk.Image({
            icon_name: `${info.get_icon_name()}-small`,
            pixel_size: 24,
        });
        image.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [Util.getWeatherConditions(info)]
        );

        const start = new Gtk.Box({spacing: 12, hexpand: true});
        start.append(image);
        start.append(new Gtk.Label({label: name, xalign: 0}));

        const end = new Gtk.Box({
            spacing: 12,
            hexpand: true,
            halign: Gtk.Align.END,
        });
        [
            Util.getTempString(info),
            info.get_humidity(),
            Util.getWindString(info),
        ].forEach((text, i) => {
            const label = new Gtk.Label({
                label: text,
                xalign: 1,
                css_classes: ['numeric'],
            });
            this.columns[i].add_widget(label);
            end.append(label);
        });

        // With large text the values go below the name
        const period = new Adw.WrapBox({child_spacing: 12, line_spacing: 4});
        period.append(start);
        period.append(end);
        this._periods.append(period);
    }

    public setPrecipitation(forecast?: PrecipitationForecast): void {
        const midnight = getMidnight(this.day);
        const amount = forecast?.sum(
            midnight.to_unix(),
            addDay(midnight).to_unix()
        );

        this._precipitationLabel.visible = !!forecast;
        this._precipitationLabel.label =
            amount === undefined ? '' : Util.formatPrecipitation(amount);
        if (amount) this._precipitationLabel.remove_css_class('dim-label');
        else this._precipitationLabel.add_css_class('dim-label');

        this.updateAccessible();
    }

    private updateAccessible(): void {
        const parts = [...this.summary];
        if (this._precipitationLabel.label)
            parts.push(
                /* Translators: read by a screen reader; %s is an amount like "1.2 mm" */
                _('Precipitation %s').format(this._precipitationLabel.label)
            );

        this.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [parts.join(', ')]
        );
    }
}
