# Atoll's patches to GNOME Weather

`atoll-50` is upstream's [gnome-weather](https://gitlab.gnome.org/GNOME/gnome-weather) tag `50.0`
(the version in Debian sid) plus the commits below, rebased onto every upstream tag. Atoll builds it
as the Debian package `gnome-weather` (`atoll/weather` in [atoll-os/atoll](https://github.com/atoll-os/atoll)).
Every commit but those marked "only for Atoll" is written to go upstream; offering one there is done by hand, not by
an agent.

| Commit | From | Needs Priel | State |
| --- | --- | --- | --- |
| Fix build with TypeScript 6.0 | upstream !227, Marek Kasik | no | drop when upstream has it; Debian carries it as a patch |
| Raise existing window instead of opening new one on activation | upstream !194, Balló György | no | drop when upstream has it |
| Add current wind and humidity conditions | upstream !224, Friderik Diadkov | no | carried; its place in the page and the unit of the wind changed below |
| Apply formatter fixes | upstream !224, Friderik Diadkov | no | carried |
| shared: Load the amount of precipitation | Atoll | no | belongs into libgweather, see docs |
| world: Keep the places in the user's order | Atoll | no | carried |
| location: Follow the switch of the system | Atoll | no | carried |
| entry: The city that was typed comes first | Atoll | no | carried |
| One page for each place, next to each other | Atoll | no | carried |
| Places in a sheet: order them, undo removing | Atoll | no | carried |
| build: Add an option for Priel | Atoll | yes | carried |
| city: Pull down to refresh | Atoll | yes | carried |
| placesDialog: Swipe a place away | Atoll | yes | carried |
| tests: Rain, days, places and widths | Atoll | no | carried |
| Update German translation | Atoll | no | carried |
| docs: Describe Atoll's changes | Atoll | no | only for Atoll, not upstream |
| shared: Name Atoll as the contact | Atoll | no | only for Atoll, not upstream |
| Make the places a view of their own | Atoll | no | carried |
| Places in a popover, or in a sheet if narrow | Atoll | 0.0.6 | carried |
| placesView: Let the handle keep the finger | Atoll | no | carried |
| style: Do not add padding to 48 px | Atoll | no | carried |
| hourlyForecast: Show the hour that is now once | Atoll | no | carried |
| city: Do not push the first weather down | Atoll | yes | carried |
| dailyForecast: Align the days with large text | Atoll | no | carried |
| weather-widget: Do not dim the link | Atoll | no | carried |
| entry: No two results that look the same | Atoll | no | carried |
| tests: Places, hours, days and results | Atoll | in part | carried |
| Update German translation (second time) | Atoll | no | carried |
| docs: Describe the places in a popover | Atoll | no | only for Atoll, not upstream |
| priel: Leave the height of the sheet to Priel | Atoll | 0.0.7 | carried |
| placesView: Begin a popover in the search | Atoll | 0.0.7 | carried |
| docs: Describe the focus of the places | Atoll | no | only for Atoll, not upstream |
| window: Places in a sheet if it is low, too | Atoll | in part | carried |
| docs: Describe the places in a low window | Atoll | no | only for Atoll, not upstream |
| placesView: One toast for all removed places | Atoll | no | carried |
| placesView: One word in the toast at large text | Atoll | no | carried |
| window: The main menu is a sheet on a phone | Atoll | yes | carried |
| style: Header buttons as in Atoll's other apps | Atoll | no | can be squashed into "window: Header buttons with the class of Priel", which replaces it |
| Update German translation (third time) | Atoll | no | carried |
| window: Header buttons with the class of Priel | Atoll | 0.0.9 | carried |
| window: Translate the close button of a dialog | Atoll | no | goes when libadwaita looks the word up in its own translations |
| docs: Header buttons and the keyboard | Atoll | no | only for Atoll, not upstream |

What they change and why is in [docs/atoll-mobile.md](docs/atoll-mobile.md). With `-Dpriel=disabled`
Weather builds and works without [Priel](https://github.com/atoll-os/priel). With it, it needs version 0.0.9.

Not taken: upstream !217 (rain in the hourly view). Its amounts are made from the names of the icons, not from data.

`meson test` runs `tests/data.js` (rain, days, order of the places) and, with xvfb-run, `tests/widgets.js` (nothing is
wider than 360 px in German with a font of 1.5 times the size; unknown values are not shown) and `tests/words.c` (the
word on the close button of a dialog; only with the locale `de_DE.UTF-8` or `en_US.UTF-8`). With Priel it also runs
`tests/pane.js` (the places as popover, sheet and dialog, and what stays when that changes).
