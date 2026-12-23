// -*- Mode: js; indent-tabs-mode: nil; c-basic-offset: 4; tab-width: 4 -*-
//
// Copyright (c) 2013 Giovanni Campagna <scampa.giovanni@gmail.com>
//
// Redistribution and use in source and binary forms, with or without
//  modification, are permitted provided that the following conditions are met:
//   * Redistributions of source code must retain the above copyright
//     notice, this list of conditions and the following disclaimer.
//   * Redistributions in binary form must reproduce the above copyright
//     notice, this list of conditions and the following disclaimer in the
//     documentation and/or other materials provided with the distribution.
//   * Neither the name of the GNOME Foundation nor the
//     names of its contributors may be used to endorse or promote products
//     derived from this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
// WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY
// DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
// (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
// LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
// ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
// SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather';

import * as System from 'system';

function loadUI(
    resourcePath: string,
    objects: {[x: string]: GObject.Object}
): Gtk.Builder {
    const ui = new Gtk.Builder();

    if (objects) {
        for (const o in objects) ui.expose_object(o, objects[o]);
    }

    ui.add_from_resource(resourcePath);
    return ui;
}

function arrayEqual<T>(one: T[], two: T[]): boolean {
    if (one.length !== two.length) return false;

    return one.every((a, i) => a === two[i]);
}

function getSettings(schemaId: string): Gio.Settings {
    const schemaSource = Gio.SettingsSchemaSource.get_default();
    const schemaObj = schemaSource?.lookup(schemaId, true);

    if (!schemaObj) {
        log(`Missing GSettings schema ${schemaId}`);
        System.exit(1);
    }

    return new Gio.Settings({settings_schema: schemaObj});
}

function getWeatherConditions(info: GWeather.Info): string {
    let conditions = info.get_conditions();
    if (conditions == '-')
        // Not significant
        conditions = info.get_sky();
    return conditions;
}

function normalizeCasefoldAndUnaccent(str: string | null): string {
    if (!str) return '';

    // The one and only!
    // Travelled all over gnome, from tracker to gnome-shell to gnome-control-center,
    // to seahorse, epiphany...
    //
    // Originally written by Aleksander Morgado <aleksander@gnu.org>

    str = GLib.utf8_normalize(str, -1, GLib.NormalizeMode.NFKD) ?? '';
    str = GLib.utf8_casefold(str, -1);

    /* Combining diacritical mark?
     *  Basic range: [0x0300,0x036F]
     *  Supplement:  [0x1DC0,0x1DFF]
     *  For Symbols: [0x20D0,0x20FF]
     *  Half marks:  [0xFE20,0xFE2F]
     */
    return str.replace(
        /[\u0300-\u036f]|[\u1dc0-\u1dff]|[\u20d0-\u20ff]|[\ufe20-\ufe2f]/,
        ''
    );
}

function getTemperature(info: GWeather.Info): string {
    const [ok1] = info.get_value_temp_min(GWeather.TemperatureUnit.DEFAULT);
    const [ok2] = info.get_value_temp_max(GWeather.TemperatureUnit.DEFAULT);

    if (ok1 && ok2) {
        /* TRANSLATORS: this is the temperature string, minimum and maximum.
           The two values are already formatted, so it would be something like
           "7 °C / 19 °C" */
        return _('%s / %s').format(info.get_temp_min(), info.get_temp_max());
    } else {
        return info.get_temp_summary();
    }
}

function getEnabledProviders(): number {
    return (
        GWeather.Provider.METAR |
        GWeather.Provider.MET_NO |
        GWeather.Provider.OWM
    );
}

function easeOutCubic(value: number): number {
    const t = value - 1;
    return t * t * t + 1;
}

function getNight(date: GLib.DateTime): GLib.DateTime {
    return GLib.DateTime.new(
        date.get_timezone(),
        date.get_year(),
        date.get_month(),
        date.get_day_of_month(),
        2,
        0,
        0
    );
}

function getMorning(date: GLib.DateTime): GLib.DateTime {
    return GLib.DateTime.new(
        date.get_timezone(),
        date.get_year(),
        date.get_month(),
        date.get_day_of_month(),
        7,
        0,
        0
    );
}

function getDay(date: GLib.DateTime): GLib.DateTime {
    return GLib.DateTime.new(
        date.get_timezone(),
        date.get_year(),
        date.get_month(),
        date.get_day_of_month(),
        12,
        0,
        0
    );
}

function getAfternoon(date: GLib.DateTime): GLib.DateTime {
    return GLib.DateTime.new(
        date.get_timezone(),
        date.get_year(),
        date.get_month(),
        date.get_day_of_month(),
        17,
        0,
        0
    );
}

function getEvening(date: GLib.DateTime): GLib.DateTime {
    return GLib.DateTime.new(
        date.get_timezone(),
        date.get_year(),
        date.get_month(),
        date.get_day_of_month(),
        22,
        0,
        0
    );
}

function getDateTime(info: GWeather.Info, tz: GLib.TimeZone): GLib.DateTime {
    const [, date] = info.get_value_update();
    return toTimeZone(date, tz);
}

function toTimeZone(time: number, tz: GLib.TimeZone): GLib.DateTime {
    const utc = GLib.DateTime.new_from_unix_utc(time);
    return utc.to_timezone(tz) ?? utc;
}

function getTemp(info: GWeather.Info): number {
    const [, temp] = info.get_value_temp(GWeather.TemperatureUnit.DEFAULT);
    return temp;
}

function formatTemperature(value: number): string {
    const text = `${Math.round(value).toFixed(0)}°`;
    // The sign stays in front of the number also in a right-to-left script
    return text.startsWith('-') ? `\u200e${text}` : text;
}

function getTempString(info: GWeather.Info): string {
    try {
        const [, temp] = info.get_value_temp(GWeather.TemperatureUnit.DEFAULT);
        return formatTemperature(temp);
    } catch {
        return '';
    }
}

let gweatherSettings: Gio.Settings | undefined;
let interfaceSettings: Gio.Settings | undefined;

/** The speed of the wind, or an empty string if it is not known. */
function getWindString(info: GWeather.Info): string {
    const [ok, speed] = info.get_value_wind(GWeather.SpeedUnit.DEFAULT);
    if (!ok) return '';

    // The speed is in the unit from the settings, so that has to be the one
    // that is named, too. SpeedUnit.DEFAULT names the one of the locale.
    gweatherSettings ??= new Gio.Settings({schema_id: 'org.gnome.GWeather4'});
    const unit = gweatherSettings.get_enum('speed-unit');

    return `${formatNumber(speed, 0)} ${GWeather.speed_unit_to_string(unit)}`;
}

/** The pressure of the air, or an empty string if it is not known. */
function getPressureString(info: GWeather.Info): string {
    const [ok] = info.get_value_pressure(GWeather.PressureUnit.DEFAULT);
    if (!ok) return '';

    // Without a choice libgweather takes millimeters of mercury in all metric
    // countries, where weather reports have hectopascals.
    gweatherSettings ??= new Gio.Settings({schema_id: 'org.gnome.GWeather4'});
    const isDefault =
        gweatherSettings.get_enum('pressure-unit') ===
        (GWeather.PressureUnit.DEFAULT as number);
    const [, mercury] = info.get_value_pressure(GWeather.PressureUnit.MM_HG);
    const [, real] = info.get_value_pressure(GWeather.PressureUnit.DEFAULT);
    if (!isDefault || Math.abs(mercury - real) > 0.01)
        return info.get_pressure();

    const [, value] = info.get_value_pressure(GWeather.PressureUnit.HPA);
    /* Translators: the pressure of the air in hectopascals, like "1013 hPa" */
    return _('%s hPa').format(formatNumber(value, 0));
}

/** Where the wind comes from, or an empty string if it is not known. */
function getWindDirection(info: GWeather.Info): string {
    const [ok, speed, direction] = info.get_value_wind(
        GWeather.SpeedUnit.DEFAULT
    );

    return ok && speed > 0
        ? (GWeather.wind_direction_to_string(direction) ?? '')
        : '';
}

function formatNumber(value: number, digits: number): string {
    return value.toLocaleString(undefined, {
        maximumFractionDigits: digits,
        useGrouping: false,
    });
}

function formatPrecipitation(amount: number): string {
    /* Translators: an amount of rain in millimeters, like "1.2 mm" */
    return _('%s mm').format(formatNumber(amount, amount < 10 ? 1 : 0));
}

function formatTime(datetime: GLib.DateTime): string {
    interfaceSettings ??= new Gio.Settings({
        schema_id: 'org.gnome.desktop.interface',
    });

    if (interfaceSettings.get_string('clock-format') !== '12h')
        return datetime.format('%R') ?? '';

    /* Translators: this is a time format without date used for AM/PM */
    return datetime.format(_('%l∶%M %p'))?.trim() ?? '';
}

/** The time zone of a place: its times are shown as clocks there show them. */
function getTimeZone(location: GWeather.Location): GLib.TimeZone {
    const own = location.get_timezone();
    if (own) return own;

    const [latitude, longitude] = location.get_coords();
    const city = GWeather.Location.get_world()?.find_nearest_city(
        latitude,
        longitude
    );
    return city?.get_timezone() ?? GLib.TimeZone.new_local();
}

function getNameAndCountry(
    location: GWeather.Location
): [string] | [string, string] {
    let country = location.get_parent();
    while (country && country.get_level() > GWeather.LocationLevel.COUNTRY)
        country = country.get_parent();

    if (country) return [location.get_name() ?? '', country.get_name() ?? ''];
    else return [location.get_name() ?? ''];
}

export {
    loadUI,
    formatTemperature,
    getDateTime,
    getTemp,
    getEvening,
    getAfternoon,
    getTempString,
    getWindString,
    getWindDirection,
    getPressureString,
    getTimeZone,
    toTimeZone,
    formatNumber,
    formatPrecipitation,
    formatTime,
    getNight,
    normalizeCasefoldAndUnaccent,
    arrayEqual,
    getSettings,
    getMorning,
    getTemperature,
    getDay,
    easeOutCubic,
    getEnabledProviders,
    getWeatherConditions,
    getNameAndCountry,
};
