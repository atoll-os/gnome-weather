// SPDX-FileCopyrightText: 2026 Pascal Garber
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {CurrentLocationController} from './currentLocationController.js';
import {PlacesView} from './placesView.js';
import {WorldModel} from '../shared/world.js';

/**
 * Shows the places in a dialog, which is a sheet if the window is narrow.
 *
 * The view stays when it is closed, so that its content does not go away
 * before the sheet does.
 */
export class PlacesDialog {
    private view: PlacesView;
    private dialog: Adw.Dialog;
    private parent: Gtk.Widget;
    private isOpen = false;

    public constructor(
        parent: Gtk.Widget,
        model: WorldModel,
        controller: CurrentLocationController
    ) {
        this.parent = parent;
        this.view = new PlacesView(model, controller);

        const toolbarView = new Adw.ToolbarView({content: this.view});
        toolbarView.add_top_bar(new Adw.HeaderBar());
        this.dialog = new Adw.Dialog({
            title: _('Places'),
            content_width: 440,
            content_height: 600,
            child: toolbarView,
        });
        this.dialog.connect('closed', () => {
            this.isOpen = false;
        });
        this.view.connect('done', () => this.dialog.close());
    }

    /** Shows the places, or what a search for a text finds. */
    public open(search?: string): void {
        if (this.isOpen && search === undefined) return;

        this.isOpen = true;
        this.dialog.focus_widget = this.view.start(search);
        this.dialog.present(this.parent);
    }

    public release(): void {
        this.view.release();
    }
}
