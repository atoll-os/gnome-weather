// SPDX-FileCopyrightText: 2026 Pascal Garber
// SPDX-License-Identifier: GPL-2.0-or-later

// Gestures from Priel (https://github.com/atoll-os/priel). Only this file knows
// it. Without Priel these functions do nothing, and everything a gesture does
// has a button or a menu item, too.

import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

// Only what is used here
type PrielNamespace = {
    RefreshView: new (params: {child: Gtk.Widget}) => Gtk.Widget & {
        refreshing: boolean;
    };
    SwipeBin: new () => Gtk.Widget & {
        child: Gtk.Widget;
        end_action: GObject.Object;
    };
    SwipeAction: new (params: Record<string, unknown>) => GObject.Object;
    SwipeRole: {DESTRUCTIVE: number};
};

let Priel: PrielNamespace | undefined;

/** Loads Priel if the app was built with it. */
export function initPriel(): void {
    if (!globalThis.HAVE_PRIEL) return;

    try {
        imports.gi.versions.Priel = '0';
        Priel = (imports.gi as unknown as {Priel: PrielNamespace}).Priel;
    } catch (error) {
        console.warn(`No gestures: ${String(error)}`);
    }
}
