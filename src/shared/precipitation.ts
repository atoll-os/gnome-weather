// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

// How much rain (or melted snow) MET Norway expects.
//
// The forecast libgweather loads has these amounts, but libgweather does not
// read them. Until it does, they are fetched here, from the same service. The
// chance of rain comes only for the places MET Norway gives it for.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GWeather from 'gi://GWeather';
import Soup from 'gi://Soup?version=3.0';

const URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
const TIMEOUT = 20; // s
const HOUR = 60 * 60; // s

export type Precipitation = {
    /** In unix seconds, as the other times here */
    start: number;
    end: number;
    /** In mm */
    amount: number;
    /** In percent; undefined if the service does not give one */
    probability?: number;
};

type Period = {
    details?: {
        precipitation_amount?: number;
        probability_of_precipitation?: number;
    };
};

type Response = {
    properties?: {
        timeseries?: {
            time: string;
            data: {next_1_hours?: Period; next_6_hours?: Period};
        }[];
    };
};

/** The periods of a forecast, in order and without overlaps. */
export function parsePrecipitation(text: string): Precipitation[] {
    const periods: Precipitation[] = [];
    const response = JSON.parse(text) as Response;

    for (const {time, data} of response.properties?.timeseries ?? []) {
        const start = Date.parse(time) / 1000;
        // The hours of the first days also carry a sum for six hours.
        const hours = data.next_1_hours ? 1 : 6;
        const details = (data.next_1_hours ?? data.next_6_hours)?.details;
        const amount = details?.precipitation_amount;

        if (Number.isNaN(start) || amount === undefined) continue;
        if (periods.length > 0 && start < periods[periods.length - 1].end)
            continue;

        periods.push({
            start,
            end: start + hours * HOUR,
            amount,
            probability: details?.probability_of_precipitation,
        });
    }

    return periods;
}

export class PrecipitationForecast {
    private periods: Precipitation[];

    public constructor(periods: Precipitation[]) {
        this.periods = periods;
    }

    public get hasProbability(): boolean {
        return this.periods.some(p => p.probability !== undefined);
    }

    /**
     * What falls in the hour before a time. The conditions libgweather gives
     * for a time are those of the hour before it, too.
     */
    public hourBefore(time: number): Precipitation | undefined {
        return this.periods.find(
            p => p.end === time && p.start === time - HOUR
        );
    }

    /**
     * The sum between two times, in mm. A period over one of the ends counts
     * where its middle is. Undefined if the forecast does not cover the time.
     */
    public sum(start: number, end: number): number | undefined {
        const inside = this.periods.filter(p => {
            const middle = (p.start + p.end) / 2;
            return middle >= start && middle < end;
        });
        if (inside.length === 0) return undefined;

        const covered = inside.reduce((sum, p) => sum + p.end - p.start, 0);
        if (covered < end - start - 6 * HOUR) return undefined;

        return inside.reduce((sum, p) => sum + p.amount, 0);
    }
}

/** The service asks for the name and version of the app and a contact. */
export function getUserAgent(contact: string): string {
    return `${pkg.name}/${pkg.version}+atoll (${contact})`;
}

let session: Soup.Session | undefined;
let cache: Soup.Cache | undefined;

function getSession(contact: string): Soup.Session {
    if (session) return session;

    session = new Soup.Session({
        timeout: TIMEOUT,
        user_agent: getUserAgent(contact),
    });

    // The service also asks not to load a forecast again before it expires.
    const directory = GLib.build_filenamev([
        GLib.get_user_cache_dir(),
        pkg.name ?? 'org.gnome.Weather',
    ]);
    if (GLib.mkdir_with_parents(directory, 0o700) === 0) {
        cache = Soup.Cache.new(directory, Soup.CacheType.SINGLE_USER);
        session.add_feature(cache as unknown as Soup.SessionFeature);
        cache.load();
    }

    return session;
}

export function storeCache(): void {
    cache?.flush();
    cache?.dump();
}

/**
 * libgweather asks for the weather at the station next to a city. The rain has
 * to be from the same spot, or it could rain without a drop.
 */
function getCoords(location: GWeather.Location): number[] | undefined {
    const station =
        location.get_level() === GWeather.LocationLevel.CITY
            ? location.next_child(null)
            : null;
    const spot = station?.has_coords() ? station : location;

    return spot.has_coords() ? spot.get_coords() : undefined;
}

/**
 * Loads the forecast for a place; undefined if it cannot be had.
 *
 * With a callback, because the app runs inside of a promise (see main.ts), and
 * no other one is settled until that ends.
 */
export function fetchPrecipitation(
    info: GWeather.Info,
    callback: (forecast?: PrecipitationForecast) => void
): void {
    // More than four decimals are refused.
    const coords = getCoords(info.get_location())?.map(c => c.toFixed(4));
    const message =
        coords &&
        Soup.Message.new('GET', `${URL}?lat=${coords[0]}&lon=${coords[1]}`);
    if (!message) {
        callback(undefined);
        return;
    }

    getSession(info.get_contact_info()).send_and_read_async(
        message,
        GLib.PRIORITY_DEFAULT,
        null,
        (source, result: Gio.AsyncResult) => {
            let periods: Precipitation[] = [];
            try {
                const bytes = source?.send_and_read_finish(result);
                if (message.get_status() !== Soup.Status.OK || !bytes)
                    throw new Error(message.get_reason_phrase() ?? '');

                periods = parsePrecipitation(
                    new TextDecoder().decode(bytes.toArray())
                );
            } catch (error) {
                console.log(
                    `No precipitation: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            callback(
                periods.length > 0
                    ? new PrecipitationForecast(periods)
                    : undefined
            );
        }
    );
}
