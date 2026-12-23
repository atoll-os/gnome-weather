/* thermometer.js
 *
 * Copyright 2021-2022 Vitaly Dyachkov <obyknovenius@me.com>
 * Copyright 2022 Evan Welsh <contact@evanwelsh.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Graphene from 'gi://Graphene';
import Gsk from 'gi://Gsk';

import * as Util from '../misc/util.js';

const SCALE_HEIGHT = 8;

export class TemperatureRange {
    public dailyLow;
    public dailyHigh;
    public weeklyLow;
    public weeklyHigh;

    public constructor({
        dailyLow,
        dailyHigh,
        weeklyLow,
        weeklyHigh,
    }: {
        dailyLow: number;
        dailyHigh: number;
        weeklyLow: number;
        weeklyHigh: number;
    }) {
        this.dailyLow = dailyLow;
        this.dailyHigh = dailyHigh;
        this.weeklyLow = weeklyLow;
        this.weeklyHigh = weeklyHigh;
    }
}

/** The temperatures of a day as a part of those of the week, from cold to warm. */
class ThermometerScale extends Gtk.Widget {
    public range?: TemperatureRange;

    static {
        GObject.registerClass({CssName: 'WeatherThermometerScale'}, this);
    }

    public constructor(params?: Partial<Gtk.Widget.ConstructorProps>) {
        super({
            accessible_role: Gtk.AccessibleRole.PRESENTATION,
            height_request: SCALE_HEIGHT,
            valign: Gtk.Align.CENTER,
            ...params,
        });
    }

    public vfunc_snapshot(snapshot: Gtk.Snapshot): void {
        if (!this.range) return;

        const width = this.get_width();
        const height = this.get_height();
        const {dailyHigh, dailyLow, weeklyHigh, weeklyLow} = this.range;
        const rtl = this.get_direction() === Gtk.TextDirection.RTL;

        // A day without a difference is still a dot
        const factor = (width - height) / (weeklyHigh - weeklyLow || 1);
        const length = factor * (dailyHigh - dailyLow) + height;
        const start = factor * (dailyLow - weeklyLow);

        const context = this.get_style_context();
        const [, trackColor] = context.lookup_color(
            'weather_scale_track_color'
        );
        const [, warmColor] = context.lookup_color(
            'weather_thermometer_warm_color'
        );
        const [, coolColor] = context.lookup_color(
            'weather_thermometer_cold_color'
        );

        const track = new Graphene.Rect();
        track.init(0, 0, width, height);
        const trackOutline = new Gsk.RoundedRect();
        trackOutline.init_from_rect(track, height / 2);
        snapshot.push_rounded_clip(trackOutline);
        snapshot.append_color(trackColor, track);
        snapshot.pop();

        const bounds = new Graphene.Rect();
        bounds.init(rtl ? width - start - length : start, 0, length, height);
        const outline = new Gsk.RoundedRect();
        outline.init_from_rect(bounds, height / 2);

        snapshot.push_rounded_clip(outline);
        snapshot.append_linear_gradient(
            bounds,
            new Graphene.Point({x: rtl ? width : 0, y: 0}),
            new Graphene.Point({x: rtl ? 0 : width, y: 0}),
            [
                new Gsk.ColorStop({offset: 0.0, color: coolColor}),
                new Gsk.ColorStop({offset: 1.0, color: warmColor}),
            ]
        );
        snapshot.pop();
    }
}

export class Thermometer extends Gtk.Box {
    private highLabel;
    private lowLabel;
    private scale;

    static {
        GObject.registerClass({CssName: 'WeatherThermometer'}, this);
    }

    public constructor(params?: Partial<Gtk.Box.ConstructorProps>) {
        super({spacing: 6, ...params});

        this.lowLabel = new Gtk.Label({
            css_classes: ['low', 'numeric'],
            xalign: 1,
        });
        this.append(this.lowLabel);

        this.scale = new ThermometerScale({hexpand: true, width_request: 24});
        this.append(this.scale);

        this.highLabel = new Gtk.Label({
            css_classes: ['high', 'numeric'],
            xalign: 0,
        });
        this.append(this.highLabel);
    }

    public joinSizeGroups(low: Gtk.SizeGroup, high: Gtk.SizeGroup): void {
        low.add_widget(this.lowLabel);
        high.add_widget(this.highLabel);
    }

    public set range(range: TemperatureRange) {
        this.lowLabel.label = Util.formatTemperature(range.dailyLow);
        this.highLabel.label = Util.formatTemperature(range.dailyHigh);
        this.scale.range = range;
        this.scale.queue_draw();
    }
}
