// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {CurrentLocationController} from './currentLocationController.js';
import {PlacesView} from './placesView.js';
import {addPane, Pane} from './priel.js';
import {WorldModel} from '../shared/world.js';

/**
 * Shows the places: in a popover of their button, or in a sheet if the window
 * is narrow or low. Without Priel it is a dialog, which libadwaita makes a
 * sheet.
 *
 * The view stays when it is closed, so that its content does not go away
 * before the sheet does.
 */
export class PlacesDialog {
    private model: WorldModel;
    private view: PlacesView;
    private pane: Pane;
    private isCompact = false;
    private inDialog = false;
    private handlerId: number;

    public constructor(
        /** Has the button of the places as its child */
        bin: Adw.Bin,
        model: WorldModel,
        controller: CurrentLocationController
    ) {
        this.model = model;
        this.view = new PlacesView(model, controller);
        this.pane =
            addPane(bin, _('Places'), this.view) ?? this.createDialog(bin);

        this.view.connect('done', () => this.pane.close());
        this.handlerId = model.connect('items-changed', () => this.sync());
        this.sync();
    }

    /** Whether the window is a phone's, upright or sideways. */
    public set compact(compact: boolean) {
        // Priel keeps the focus if it changes what it shows, but a sheet that
        // stays a sheet loses it to the breakpoint
        if (compact === this.isCompact) this.view.keepFocus();
        this.isCompact = compact;
        this.sync();
    }

    /** Shows the places, or what a search for a text finds. */
    public open(search?: string): void {
        if (this.pane.isOpen && search === undefined) return;

        this.sync();
        this.pane.open(this.view.start(this.isCompact, search));
    }

    public release(): void {
        this.model.disconnect(this.handlerId);
        this.view.release();
    }

    // Without a place there is no page with the button, so nothing that a
    // popover could point at. The last place can be removed in the popover,
    // and taking that back must be possible, so it goes on as a dialog.
    private sync(): void {
        const wasDialog = this.pane.isOpen && this.inDialog;
        this.inDialog =
            !this.isCompact && (this.model.length === 0 || wasDialog);

        if (this.isCompact) this.pane.present('SHEET');
        else this.pane.present(this.inDialog ? 'DIALOG' : 'POPOVER');
    }

    private createDialog(parent: Gtk.Widget): Pane {
        const toolbarView = new Adw.ToolbarView({content: this.view});
        toolbarView.add_top_bar(new Adw.HeaderBar());
        const dialog = new Adw.Dialog({
            title: _('Places'),
            content_width: 440,
            content_height: 600,
            child: toolbarView,
        });

        let isOpen = false;
        dialog.connect('closed', () => {
            isOpen = false;
        });
        return {
            get isOpen(): boolean {
                return isOpen;
            },
            open(focus): void {
                isOpen = true;
                dialog.focus_widget = focus;
                dialog.present(parent);
            },
            close: () => dialog.close(),
            present(): void {
                /* libadwaita decides */
            },
        };
    }
}
