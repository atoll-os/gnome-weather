// SPDX-FileCopyrightText: 2026 The Atoll authors
// SPDX-License-Identifier: GPL-2.0-or-later

// run.js SOURCE-RESOURCE DATA-RESOURCE SUITE: runs tests/SUITE.js

import 'gi://Gtk?version=4.0';
import 'gi://Adw?version=1';
import 'gi://GWeather?version=4.0';
import 'gi://Soup?version=3.0';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const [sources, data, suite] = ARGV;

globalThis.pkg = {name: 'org.gnome.Weather', version: 'test'};
globalThis._ = text => text;
globalThis.ngettext = (one, many, n) => (n === 1 ? one : many);
imports.package.initFormat();
for (const path of [sources, data])
    Gio.resources_register(Gio.Resource.load(path));

const loop = new GLib.MainLoop(null, false);
let failed = 0;

import(`./${suite}.js`)
    .then(({tests}) => {
        for (const [name, test] of Object.entries(tests)) {
            try {
                test();
                print(`ok - ${name}`);
            } catch (error) {
                failed++;
                print(`not ok - ${name}\n${error}\n${error.stack}`);
            }
        }
    })
    .catch(error => {
        failed++;
        printerr(`${error}\n${error.stack}`);
    })
    .finally(() => loop.quit());

loop.run();
System.exit(failed > 0 ? 1 : 0);
