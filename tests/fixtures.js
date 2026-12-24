// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import GWeather from 'gi://GWeather';

const world = GWeather.Location.get_world();

export const PLACES = {
    berlin: world.find_nearest_city(52.52, 13.4),
    oslo: world.find_nearest_city(59.91, 10.75),
    tokyo: world.find_nearest_city(35.68, 139.69),
    lisbon: world.find_nearest_city(38.72, -9.14),
};

export function equal(actual, expected, what = '') {
    const [a, b] = [actual, expected].map(value => JSON.stringify(value));
    if (a !== b) throw new Error(`${what}: ${a} instead of ${b}`);
}

export function ok(value, what) {
    if (!value) throw new Error(what);
}

/** What the widgets ask a GWeather.Info for, with values of our own. */
export class FakeInfo {
    constructor(time, temperature, location = PLACES.berlin, forecast = []) {
        Object.assign(this, {time, temperature, location, forecast});
        this._updated = Date.now();
    }

    get_location = () => this.location;
    get_forecast_list = () => this.forecast;
    get_value_update = () => [true, this.time];
    get_value_temp = () => [true, this.temperature];
    get_value_apparent = () => [true, this.temperature - 4];
    get_value_wind = () => [true, 128, GWeather.WindDirection.SSW];
    get_value_pressure = () => [true, 1013];
    get_value_sunrise = () => [false, 0];
    get_value_sunset = () => [true, this.time];
    get_conditions = () => 'Heavy freezing rain and thunderstorms';
    get_icon_name = () => 'weather-showers';
    get_humidity = () => '100%';
    get_pressure = () => '1013 hPa';
    get_attribution = () => 'Weather data from somewhere';
    is_valid = () => true;
}
