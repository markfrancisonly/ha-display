# Display

Correct the **white point, tint and brightness of the Home Assistant
frontend itself** — for displays that render wrong and offer no controls of
their own (wall-mounted tablets that show pure white slightly warm, for
example).

Every device opts in per browser, and everything is tuned through a normal
**light entity** — from anywhere, including scenes, automations and voice.

## How it works

- Each **config entry is a named profile**: one light entity
  (`light.<name>_display`).
  - **Color temp** = the white point, full 2000–12000 K wheel: 6500 =
    untouched, higher = bluer, lower = warmer.
  - **A color** from the light's color picker sets the white directly (e.g. a
    red night mode).
  - **Brightness** dims in the same matrix, all the way down.
  - **White balance red, green and blue** show that same white and change it
    one channel at a time; see [Colors](#colors).
  - **Color correction** is a switch: off shows the screen's own colors and
    keeps every setting for when it is turned on again. Brightness still works.
  - **Off** = black screen — the profile behaves like a real light.
    Native output = on at 6500 K, full brightness.
- On the bundled `display-card` each login session **opts in to a profile**
  with a dropdown (stored in that browser's localStorage, key
  `display_profile`). No binding = native output, always — an unbound
  device is never affected, not even by off.
- A bound device whose profile isn't loaded (Home Assistant restarting, or
  the profile deleted) keeps its last correction; pick Unbound on the card
  for native output.
- iPhone and iPad are not supported: they always show native output.
- The card also shows the picked profile's switch and sliders, which are on its
  device page too. They change every device on that profile.
- Tuning happens through the normal light UI — more-info dialog, tile
  cards, scenes, automations, voice — and adjusts every device bound to
  that profile, from anywhere.
- Shared correction = several devices bound to one profile; per-device
  correction = a dedicated profile for that display.

The correction is computed server-side as one matrix (brightness × white ×
saturation and hue) and published as the light's `rgb_matrix` attribute — the
single ground truth devices apply. The frontend module (a dashboard
resource the integration adds itself) applies it through an SVG
`feColorMatrix` filter on `<body>`. That recolors every rendered
pixel — UI, images, camera streams — it is **not** a translucent overlay.
Because the white only attenuates (nothing can exceed 100% without clipping
white), going bluer dims red/green slightly and going warmer dims blue —
the same trade every software white-balance shift makes.

<!-- ha-marketplace:exclude-start -->

## Installation

### Home Assistant Marketplace

[![Open Display in Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=markfrancisonly&repository=ha-display&category=integration)

1. Open the button above as a Home Assistant administrator. The Marketplace
   button requires Home Assistant 2026.11 or later.
2. Connect GitHub if prompted, then add **markfrancisonly/ha-display** as a
   custom **Integration** repository and select **Install**.
3. Restart Home Assistant if prompted, then [set up Display](#set-up-display).

You can also use **Settings → Marketplace → Add from link** and paste
`https://github.com/markfrancisonly/ha-display`.

<details>
<summary>HACS or manual installation</summary>

- **HACS** (Home Assistant before 2026.11) — Open **Custom repositories**, add
  `https://github.com/markfrancisonly/ha-display` as an **Integration**,
  then download **Display**.
- **Manual** — Download `display.zip` from the
  [latest release](https://github.com/markfrancisonly/ha-display/releases/latest) and
  extract it into `config/custom_components/display/`.

Restart Home Assistant, then continue with setup.

</details>

<!-- ha-marketplace:exclude-end -->

## Set up Display

Add the integration (Settings → Devices & Services → Add Integration →
Display) once per profile you want — a profile is just a name.

The frontend module is added to your dashboard resources automatically.
Dashboards in YAML mode need it added by hand: `/display/display.js` as a
JavaScript module.

## Usage

1. Create a profile (e.g. `Tablets`) — you get `light.tablets_display`.
2. Put the card on any dashboard the target devices can reach:

   ```yaml
   type: custom:display-card
   ```

3. On each device that should be corrected, pick the profile in the card's
   dropdown. Done — the device now follows that light.
4. Move the sliders on the card, or tune the light from anywhere, for example
   with a tile:

   ```yaml
   type: tile
   entity: light.tablets_display
   features:
     - type: light-brightness
     - type: light-color-temp
   ```

Remote per-device binding (e.g. wall tablets, with
[browser_mod](https://github.com/thomasloven/hass-browser_mod)) without
touching the screen:

```yaml
service: browser_mod.javascript
data:
  browser_id: <id>
  code: >-
    localStorage.setItem('display_profile', 'light.living_room_display');
    window.dispatchEvent(new Event('display-changed'));
```

### Colors

Set the **white balance** first. Open a page with white and neutral grays next
to a good screen, and set the color temp until they look close. Then trim with
the Red, Green and Blue sliders: if grays look green, lower Green; if they look
warm, lower Red. The strongest of the three is always 100%, because white
cannot get brighter than the screen allows, so lowering the strongest one
raises the other two instead.

The color temp, the color picker and these three sliders all set the same
white. Whichever you used last counts, and the sliders always show it.

If white and grays are right but a color is still off, open **Advanced** on the
card. Each color has two sliders, all 0 to start with:

- **Saturation**: higher makes the color stronger, lower makes it duller.
- **Hue** moves the color toward its neighbor:

  | | Below 0 | Above 0 |
  | --- | --- | --- |
  | Red | pink | orange |
  | Green | yellow | cyan |
  | Blue | cyan | violet |

White and grays never change with these. Every other color is a mix of red,
green and blue, so it moves with them. For example, reds that look dull and
orange need a higher red saturation and a red hue below 0.

Changes show at once on every device that follows the profile. Turn the color
correction off and on to compare with the screen's own colors.

A different kind of screen gets its own profile.

## Notes

- The module is served with an explicit `Cache-Control: no-cache` view —
  a header-less static response is heuristically cached by WebViews, which
  then reuse stale copies across reloads. no-cache forces an ETag
  revalidation every load; unchanged files still 304.
- Filter target is `<body>`, NOT `<html>`: a filter on the root element
  misses fixed/promoted compositing layers in Chromium (the sidebar escapes
  it); on a non-root element the filter is a containing block, so those
  layers paint inside it.
- `color-interpolation-filters="sRGB"` is set on the filter so gains scale
  gamma-encoded values like a display LUT; without it SVG filters operate in
  linear RGB and the shift comes out too strong.
- A profile's tune is preserved across restarts even while off (restore
  extra data — a light's plain attributes are stripped when off).
- Because off blacks the bound displays, keep profile lights out of
  blanket "all lights off" groups/scenes unless that's what you want.
- Brand icons ship in `custom_components/display/brand/` (HA 2026.3+).
