# Weather on a phone

What Atoll changes in GNOME Weather 50 and why. Measured in a Debian sid container at 360x780 logical pixels in German,
with fixed, invented weather. The pictures are on the `media` branch. Not yet tested on a phone.

## What gets in the way

| On a phone I want to | Weather 50.0 |
| --- | --- |
| see today and the next days | two views behind a switcher, each scrolls sideways |
| know if it rains, and how much | an icon |
| change the place | a popover that fills the window; one place at a time |
| keep my order of places | choosing one moves it to the front |
| take a removal back | impossible |
| use it with large text | switcher and credits are cut off at 360 px |
| see that there is no network | "0°", a sun and "Updated just now" |

## What changes

| Change | With | Second way |
| --- | --- | --- |
| One page that scrolls: now, hours, days, details. A day opens to show its parts | libadwaita | - |
| Swipe between places | `AdwCarousel` | list of places, Ctrl+Page Up/Down |
| Places in a sheet (a dialog on a desktop): choose, search, order, remove, undo | libadwaita | - |
| Order the places by dragging | GTK | menu of the row, Alt+Up/Down |
| Swipe a row to remove the place | `PrielSwipeBin` | menu of the row, Delete |
| Pull down to refresh | `PrielRefreshView` | button, F5, Ctrl+R |
| Refresh and places at the bottom edge while the window is narrow | libadwaita | at the top when it is wide |
| Pages for: no place, no data, older data, location off | libadwaita | - |

`AdwCarousel` and not `PrielViewPager`: places come and go while the app runs, and the pager does not take that well.

## Where the values come from

| Value | Source |
| --- | --- |
| temperature, conditions, wind, humidity, pressure | libgweather (MET Norway; a weather station for "now") |
| sunrise, sunset | calculated by libgweather; none in a polar day or night, then there is no tile |
| amount of precipitation | MET Norway's `locationforecast/2.0/complete`, asked by the app: libgweather 4.6 drops it |
| chance of precipitation | the same; it came for Oslo, not for Berlin and New York, and is only shown where it comes |

- An amount that is not known is left out. "0 mm" is only there when the service says 0.
- The amount next to a time is for the hour before it, as the icon is in libgweather.
- The app asks for the spot libgweather asks for, the weather station next to the city.
- libgweather is the right place for this: with the amount in `GWeatherInfo`, `src/shared/precipitation.ts` can go.
- The services are given this fork as the contact, not GNOME, because it makes the additional requests. The app's own
  request also has the version with `+atoll`.
- Times and days are those of the place. The forecast's last day is left out if it ends before noon.

## Open

- Amounts are always in millimeters. libgweather has no unit for them.
- Without a chosen unit the pressure is in hPa; libgweather would take mmHg in every metric country.
- The first place in the list is the one GNOME Shell's calendar shows, also when another one was looked at last.
