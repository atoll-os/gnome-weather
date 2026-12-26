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
| Places in a sheet, or in a popover of their button from 600sp of width and 480px of height: choose, search, order, remove, undo | `PrielAdaptivePane`; a dialog of libadwaita without Priel | - |
| Order the places by dragging | GTK | menu of the row, Alt+Up/Down |
| Swipe a row to remove the place | `PrielSwipeBin` | menu of the row, Delete |
| Pull down to refresh | `PrielRefreshView` | button, F5, Ctrl+R |
| Refresh and places at the bottom edge while the window is narrow | libadwaita | at the top when it is wide |
| Pages for: no place, no data, older data, location off | libadwaita | - |

`AdwCarousel` and not `PrielViewPager`: places come and go while the app runs, and the pager does not take that well.

## The places: sheet, popover and dialog

- The view is one widget for the life of the window. Priel moves it when the window is turned, so the text of a search,
  the results and the focus stay. The list of places can move by less than a row.
- A phone held sideways is wide but low (780x360), and the keyboard would cover a popover that begins in the search. So
  a low window has the sheet, too. The height is in px, not sp: it is about the keyboard, which does not grow with the
  text, and a desktop with large text keeps its popover.
- A sheet that stays a sheet when the phone is turned loses the focus to the breakpoint of the window. Priel only keeps it
  when the presentation changes, so `PlacesView.keepFocus()` gives it back, with the cursor, in the frame after.
- Without a place there is no page with the button, and a popover has nothing to point at. The places are a dialog then,
  also when the last one was just removed in the popover: undo has to stay in reach.
- The sheet opens with the focus on the place that is shown and never in the search, so the keyboard does not come up.
  The popover, the first start and a search begin in the search. `PrielAdaptivePane:initial-focus` is set for that each
  time before it opens, because the rows of the list are replaced.
- While somebody searches the height stays the same, or the sheet would jump with every letter.
- A finger on the handle of a row belongs to the handle. Before, the list or the sheet took it.

## Header bars

- In a narrow window the buttons are 44 px for a finger and look like the usual 34. That is the class `priel-touch`;
  without Priel only the one in the middle is larger. The stack in the window has the class from the start, and `syncTouch()` in
  `src/app/window.ts` takes it away when the window is not narrow. It gives it to every open dialog, too.
- The class does not reach a button in the middle of the bar ([priel#59](https://github.com/atoll-os/priel/issues/59)).
  The name of the place has a rule of its own in `data/style.css` until then.
- No breakpoint has a setter for the class, so it does not matter that they come before the widget in `data/window.ui`
  ([priel#60](https://github.com/atoll-os/priel/issues/60)). But one is needed for every size, also where the layout has
  none: the window hears of a change only through them.

## The on-screen keyboard

Typing anywhere in the places searches (`gtk_search_entry_set_key_capture_widget()`). For that GTK turns the input method
on while the focus is on a place. Debian's GTK does not say that nobody is in a text field then, and the keyboard came up
with the places. Atoll's GTK does since 4.24.1+ds-1+atoll3, so nothing here works around it.

## Results of a search

About 1,000 weather stations have the name of a city in the same region. Only the city is shown. Where a name is there
more than once in a country, like Portland, the region is in the second line.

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
