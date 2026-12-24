// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

// Gestures from Priel (https://github.com/atoll-os/priel). Only this file knows
// it. Without Priel these functions do nothing, and everything a gesture does
// has a button or a menu item, too.

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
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
    SwipeAction: new (params: Record<string, unknown>) => GObject.Object & {
        set_action_target_value(target: GLib.Variant): void;
    };
    SwipeRole: {DESTRUCTIVE: number};
    AdaptivePane: new (params: {
        child: Gtk.Widget;
        content: Gtk.Widget;
        title: string;
    }) => Gtk.Widget & {
        open: boolean;
        presentation: number;
    };
    AdaptivePanePresentation: Record<'SHEET' | 'DIALOG' | 'POPOVER', number>;
};

// A refresh from the cache is done at once. An indicator that only flashes up
// looks like a failure.
const SHORTEST_REFRESH = 1000; // ms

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

export type PullToRefresh = {
    setRefreshing(refreshing: boolean): void;
    release(): void;
};

/** Makes the page of a stack one that can be pulled down to refresh. */
export function addPullToRefresh(
    stack: Gtk.Stack,
    child: Gtk.ScrolledWindow
): PullToRefresh | undefined {
    if (!Priel) return undefined;

    const page = stack.get_page(child);
    const name = page.name ?? '';
    stack.remove(child);

    const view = new Priel.RefreshView({child});
    view.connect('refresh-requested', () => {
        view.activate_action('win.refresh', null);
    });
    stack.add_named(view, name);

    let since = 0;
    let timeoutId = 0;
    const cancel = (): void => {
        if (timeoutId) GLib.source_remove(timeoutId);
        timeoutId = 0;
    };

    return {
        setRefreshing(refreshing): void {
            cancel();

            if (refreshing) {
                if (!view.refreshing) since = Date.now();
                view.refreshing = true;
                return;
            }

            const rest = SHORTEST_REFRESH - (Date.now() - since);
            if (!view.refreshing || rest <= 0) {
                view.refreshing = false;
                return;
            }

            timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, rest, () => {
                timeoutId = 0;
                view.refreshing = false;
                return GLib.SOURCE_REMOVE;
            });
        },
        release: cancel,
    };
}

/**
 * Lets a row be swiped towards its start to remove what it shows. The id is
 * the target of the action, so that it is always the row that was touched.
 */
export function addSwipeToRemove(
    child: Gtk.Widget,
    actionName: string,
    id: string
): Gtk.Widget {
    if (!Priel) return child;

    const action = new Priel.SwipeAction({
        title: _('Remove'),
        icon_name: 'user-trash-symbolic',
        action_name: actionName,
        role: Priel.SwipeRole.DESTRUCTIVE,
        dismisses: true,
    });
    action.set_action_target_value(new GLib.Variant('s', id));

    const bin = new Priel.SwipeBin();
    bin.child = child;
    bin.end_action = action;
    return bin;
}

export type Pane = {
    readonly isOpen: boolean;
    /** Opens it, with the focus in a widget of the content. */
    open(focus: Gtk.Widget): void;
    close(): void;
    /** May change while it is open: text, focus and scroll position stay. */
    present(as: 'SHEET' | 'DIALOG' | 'POPOVER'): void;
};

/**
 * Gives the button in a bin a pane with content of its own: a sheet, a dialog
 * or a popover that points at the button.
 */
export function addPane(
    bin: Adw.Bin,
    title: string,
    content: Gtk.Widget
): Pane | undefined {
    const button = bin.child;
    if (!Priel || !button) return undefined;

    const {AdaptivePane, AdaptivePanePresentation} = Priel;
    bin.child = null as unknown as Gtk.Widget;
    const pane = new AdaptivePane({child: button, content, title});
    bin.child = pane;
    button.update_property([Gtk.AccessibleProperty.HAS_POPUP], [1]);

    // The dialog of the pane would keep the size its content had at first
    const getDialog = (): Adw.Dialog | undefined => {
        const dialog = content.get_ancestor(Adw.Dialog.$gtype);
        return dialog instanceof Adw.Dialog ? dialog : undefined;
    };
    content.connect('map', () => {
        const dialog = getDialog();
        if (dialog) dialog.follows_content_size = true;
    });

    return {
        get isOpen(): boolean {
            return pane.open;
        },
        open(focus): void {
            pane.open = true;
            // The pane has no way to say it. Its dialog would give the focus
            // to the first control some frames later.
            const dialog = getDialog();
            if (dialog) dialog.focus_widget = focus;
            focus.grab_focus();
        },
        close(): void {
            pane.open = false;
        },
        present(as): void {
            pane.presentation = AdaptivePanePresentation[as];
        },
    };
}
