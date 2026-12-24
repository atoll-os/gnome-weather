// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import GObject from 'gi://GObject';

import {GWeatherInfoData, WorldModel} from '../shared/world.js';
import {WeatherView} from './city.js';

/** The places next to each other, a page each, in the order of the model. */
export class PlacesPager extends Adw.Bin {
    public readonly carousel: Adw.Carousel;

    private model: WorldModel;
    private pages: WeatherView[];
    private isWide = false;
    private handlerIds: number[];

    static {
        GObject.registerClass(this);
    }

    public constructor(model: WorldModel) {
        super();

        this.model = model;
        this.pages = [];

        this.carousel = new Adw.Carousel({
            hexpand: true,
            vexpand: true,
            // At the end of a page the wheel would go on to the next place
            allow_scroll_wheel: false,
        });
        this.carousel.connect('page-changed', (_, index: number) =>
            this.onPageChanged(index)
        );
        this.child = this.carousel;

        this.handlerIds = [
            model.connect('items-changed', () => this.syncPages()),
            model.connect('selected-location-changed', () =>
                this.showSelected()
            ),
        ];
        this.syncPages();
        this.showSelected();
    }

    public release(): void {
        for (const id of this.handlerIds) this.model.disconnect(id);
        this.handlerIds = [];
        for (const page of this.pages) page.release();
    }

    public set wide(wide: boolean) {
        this.isWide = wide;
        for (const page of this.pages) page.wide = wide;
    }

    public get selectedPage(): WeatherView | undefined {
        const selected = this.model.getSelectedLocation();
        return this.pages.find(page => page.info === selected);
    }

    /** Goes to the place before (-1) or after (1) the shown one. */
    public go(offset: -1 | 1): void {
        const selected = this.selectedPage;
        const page =
            selected && this.pages[this.pages.indexOf(selected) + offset];
        if (page) this.model.setSelectedLocation(page.info);
    }

    private syncPages(): void {
        const infos: GWeatherInfoData[] = this.model.getAll();

        for (const page of this.pages) {
            if (infos.includes(page.info)) continue;

            page.release();
            this.carousel.remove(page);
        }
        this.pages = this.pages.filter(page => infos.includes(page.info));

        infos.forEach((info, index) => {
            const old = this.pages.findIndex(page => page.info === info);
            if (old === index) return;

            if (old < 0) {
                const page = new WeatherView(this.model, info);
                page.wide = this.isWide;
                this.pages.splice(index, 0, page);
                this.carousel.insert(page, index);
            } else {
                const [page] = this.pages.splice(old, 1);
                this.pages.splice(index, 0, page);
                this.carousel.reorder(page, index);
            }
        });

        this.prepareNeighbours();
    }

    private prepareNeighbours(): void {
        const page = this.selectedPage;
        if (!page) return;

        const index = this.pages.indexOf(page);
        page.prepare();
        this.pages[index - 1]?.prepare();
        this.pages[index + 1]?.prepare();
    }

    private showSelected(): void {
        const page = this.selectedPage;
        if (!page) return;

        this.prepareNeighbours();
        this.carousel.scroll_to(page, this.get_mapped());
    }

    private onPageChanged(index: number): void {
        // While pages come and go the carousel may name one that nobody chose
        const page = this.pages[index];
        if (!page || page === this.selectedPage) return;

        this.model.setSelectedLocation(page.info);
    }
}
