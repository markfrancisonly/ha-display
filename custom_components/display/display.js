/* Display — white-point, tint and brightness correction for displays that
   render wrong (e.g. Samsung tablets with no display WB control).

   Config entries are named PROFILES, each ONE light entity: color temp =
   white point (6500 K neutral, higher = bluer, lower = warmer), an hs color
   sets the white directly, brightness dims all the way down, OFF = black
   screen. A switch turns the color correction off and keeps its settings.
   Native = on at 6500 K full brightness. Tune profiles with the normal
   light UI anywhere in HA.

   On the bundled display-card every device picks the profile to bind to
   (stored in this browser's localStorage); no binding = native output.

   The correction is computed server-side (the light's rgb_matrix/rgb_gain
   attributes) and applied through an feColorMatrix filter on <body> — a real
   recolor of every rendered pixel, not an overlay. body, NOT html: a filter
   on the root element misses fixed/promoted compositing layers in Chromium
   (the sidebar escaped it); on a non-root element the filter is a containing
   block, so those layers paint inside it. The Android WebView compositor
   promotes the sidebar out of any page-level filter (a backdrop-filter veil
   caught it no better) — it gets the correction applied directly via a
   per-shadow-root scoped filter, see CHROME_FIX. boot.js replays the cached
   matrix at first paint. iOS is unsupported: see the IS_IOS note. */

const SVG_ID = "display-svg";
const FILTER_ID = "display-filter";
const SVGNS = "http://www.w3.org/2000/svg";
const PROFILE_KEY = "display_profile";
const LEGACY_PROFILE_KEY = "white_balance_profile";
const CHANGE_EVENT = "display-changed";
const NEUTRAL = 6500;

const entities = new Map(); // light entity_id -> {gains, on, kelvin, brightness, hs}

function storedProfile() {
  try {
    return localStorage.getItem(PROFILE_KEY) || "";
  } catch (e) {
    return "";
  }
}

function setProfile(id) {
  try {
    if (id) localStorage.setItem(PROFILE_KEY, id);
    else localStorage.removeItem(PROFILE_KEY);
  } catch (e) {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function matrixEl() {
  let svg = document.getElementById(SVG_ID);
  if (!svg) {
    svg = document.createElementNS(SVGNS, "svg");
    svg.id = SVG_ID;
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "fixed";
    const filter = document.createElementNS(SVGNS, "filter");
    filter.id = FILTER_ID;
    // scale gamma-encoded values, like a display LUT (default is linearRGB)
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const m = document.createElementNS(SVGNS, "feColorMatrix");
    m.setAttribute("type", "matrix");
    filter.appendChild(m);
    svg.appendChild(filter);
    document.body.appendChild(svg);
  }
  return svg.querySelector("feColorMatrix");
}

const IDENTITY9 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function diagonal([r, g, b]) {
  return [r, 0, 0, 0, g, 0, 0, 0, b];
}

function isIdentity(m) {
  return m.every((v, i) => Math.abs(v - IDENTITY9[i]) < 0.002);
}

// 3x3 row-major -> feColorMatrix 5x4 values
function matrixValues(m) {
  const f = (v) => v.toFixed(4);
  return (
    `${f(m[0])} ${f(m[1])} ${f(m[2])} 0 0  ` +
    `${f(m[3])} ${f(m[4])} ${f(m[5])} 0 0  ` +
    `${f(m[6])} ${f(m[7])} ${f(m[8])} 0 0  0 0 0 1 0`
  );
}

const IS_IOS =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// iOS is UNSUPPORTED (2026-08-07): WKWebView promotes fixed chrome out of
// every page-level filter, clears body styles during its slow boot, and the
// partial result was worse than none — iOS renders native.
// If a future WebView stops promoting the sidebar out of the body filter,
// this double-applies (sidebar renders extra-warm) — disable it then.
// Firefox on Android does contain it.
const CHROME_FIX =
  /Android/.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent);

const SCOPED_ID = "display-scoped";

/* Chrome injection. Each corrected root ADOPTS one static constructable
   stylesheet and hosts its own copy of the SVG filter def — WebKit resolves
   url(#) strictly per tree scope and renders no external filter documents,
   and adopted sheets survive re-renders and style elements Lit creates
   later, unlike inline styles. Matrix changes only rewrite feColorMatrix
   values; the sheets never change. The sidebar rule is fully generic (the
   root's rendered top-level children, once each); the header is a nested
   div inside hui-root so it keeps a small selector list. */
const SIDEBAR_SHEET = new CSSStyleSheet();
const SIDEBAR_RULE = `:host > :not(style,link,svg,template){filter:url(#${SCOPED_ID}-f)}`;

const chromeRoots = new Set();

function ensureRoot(root, sheet) {
  if (!root.adoptedStyleSheets.includes(sheet))
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  if (!root.querySelector(`#${SCOPED_ID}`)) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.id = SCOPED_ID;
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "fixed";
    const filter = document.createElementNS(SVGNS, "filter");
    filter.id = `${SCOPED_ID}-f`;
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const fe = document.createElementNS(SVGNS, "feColorMatrix");
    fe.setAttribute("type", "matrix");
    filter.appendChild(fe);
    svg.appendChild(filter);
    root.appendChild(svg);
  }
  chromeRoots.add(root);
}

let lastMatrix = IDENTITY9;

function syncChrome() {
  if (!CHROME_FIX) return;
  const active = !isIdentity(lastMatrix);
  SIDEBAR_SHEET.replaceSync(active ? SIDEBAR_RULE : "");
  if (!active) return;
  const main = document
    .querySelector("home-assistant")
    ?.shadowRoot?.querySelector("home-assistant-main")?.shadowRoot;
  const sidebarRoot = main?.querySelector("ha-sidebar")?.shadowRoot;
  if (sidebarRoot) ensureRoot(sidebarRoot, SIDEBAR_SHEET);
  const values = matrixValues(lastMatrix);
  for (const root of chromeRoots)
    root.querySelector(`#${SCOPED_ID} feColorMatrix`)?.setAttribute("values", values);
}

// remounts (navigation replaces hui-root; login replaces main) arrive via a
// debounced observer on the app subtree, with a slow belt tick
let syncQueued = false;
function queueSync() {
  if (syncQueued || !CHROME_FIX) return;
  syncQueued = true;
  setTimeout(() => {
    syncQueued = false;
    syncChrome();
  }, 100);
}

if (CHROME_FIX) {
  let observed = null;
  const observer = new MutationObserver(queueSync);
  const watch = () => {
    const main = document
      .querySelector("home-assistant")
      ?.shadowRoot?.querySelector("home-assistant-main")?.shadowRoot;
    if (main && main !== observed) {
      observer.disconnect();
      observer.observe(main, { childList: true, subtree: true });
      observed = main;
      queueSync();
    }
  };
  window.addEventListener("location-changed", queueSync);
  setInterval(watch, 10000);
  watch();
}

function applyMatrix(m) {
  if (IS_IOS) return;
  lastMatrix = m;
  if (isIdentity(m)) {
    // only our own: a theme or another module may filter the page too
    if (document.body.style.filter.includes(FILTER_ID))
      document.body.style.removeProperty("filter");
  } else {
    matrixEl().setAttribute("values", matrixValues(m));
    document.body.style.filter = `url(#${FILTER_ID})`;
  }
  syncChrome();
  // a veil-era copy of this script may have left its overlay behind
  document.getElementById("display-veil")?.remove();
}

const MATRIX_CACHE_KEY = "display_matrix";

// hands the first-paint duty back from boot.js
window.__displayLive = true;

try {
  // migrate the white_balance-era key name (entity migration happens live)
  const legacy = localStorage.getItem(LEGACY_PROFILE_KEY);
  if (legacy && !localStorage.getItem(PROFILE_KEY))
    localStorage.setItem(PROFILE_KEY, legacy);
  localStorage.removeItem(LEGACY_PROFILE_KEY);
} catch (e) {}

// the last correction is cached per browser so it applies at FIRST PAINT,
// before the backend connection is even up; the live state re-applies over
// it. An unbound browser clears what an earlier binding left in the cache.
if (storedProfile()) {
  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(MATRIX_CACHE_KEY));
  } catch (e) {}
  if (Array.isArray(cached) && cached.length === 9 && cached.every(Number.isFinite)) {
    applyMatrix(cached);
  } else {
    // a stale copy of boot.js would replay a damaged cache as black
    try {
      localStorage.removeItem(MATRIX_CACHE_KEY);
    } catch (e) {}
    applyMatrix(IDENTITY9);
  }
} else {
  recompute();
}

// the frontend boot (and themes) can clear body inline styles — re-assert
new MutationObserver(() => {
  if (!isIdentity(lastMatrix) && !document.body.style.filter) applyMatrix(lastMatrix);
}).observe(document.body, { attributes: true, attributeFilter: ["style"] });

// bindings written by the number-entity era point at number.<x>_white_point;
// rewrite them to the profile's light entity once it is seen
function migrateBinding() {
  const id = storedProfile();
  if (!id || entities.has(id)) return;
  const m = id.match(/^number\.(.+)_white_point$/);
  if (m && entities.has(`light.${m[1]}_display`)) {
    setProfile(`light.${m[1]}_display`);
  }
}

function recompute() {
  migrateBinding();
  const id = storedProfile();
  // a bound profile that isn't loaded (HA restarting) keeps the shown correction
  if (id && !entities.has(id)) return;
  const m = id ? entities.get(id).matrix : IDENTITY9;
  try {
    localStorage.setItem(MATRIX_CACHE_KEY, JSON.stringify(m));
  } catch (e) {}
  applyMatrix(m);
}

function consider(state) {
  const a = state.attributes;
  if (!a || !Array.isArray(a.rgb_gain) || a.rgb_gain.length !== 3) {
    return entities.delete(state.entity_id);
  }
  entities.set(state.entity_id, {
    // full Bradford matrix when the backend provides it; older backends
    // fall back to the diagonal gains
    matrix:
      Array.isArray(a.rgb_matrix) && a.rgb_matrix.length === 9
        ? a.rgb_matrix.map(Number)
        : diagonal(a.rgb_gain.map(Number)),
    on: state.state === "on",
    kelvin: a.color_temp_kelvin ? Math.round(a.color_temp_kelvin) : null,
    brightness: a.brightness ? Math.round((a.brightness / 255) * 100) : null,
    hs: a.color_mode === "hs" ? a.hs_color : null,
  });
  return true;
}

function waitFor(fn) {
  return new Promise((resolve) => {
    const poll = () => {
      const v = fn();
      if (v) resolve(v);
      else setTimeout(poll, 100);
    };
    poll();
  });
}

window.addEventListener(CHANGE_EVENT, recompute);
// storage events only fire in OTHER tabs (key null = all of it cleared);
// same-tab changes use CHANGE_EVENT, which the card listens to as well
window.addEventListener("storage", (ev) => {
  if (ev.key === PROFILE_KEY || ev.key === null)
    window.dispatchEvent(new Event(CHANGE_EVENT));
});

// Follow the frontend's own copy of the states (the one cards get): no
// subscription of our own, and it re-syncs itself after a reconnect. The
// frontend replaces a state object when that entity changes.
(async () => {
  const haEl = await waitFor(() => document.querySelector("home-assistant"));
  let seen = {};
  const poll = () => {
    const states = haEl.hass && haEl.hass.states;
    if (!states || states === seen) return;
    let changed = false;
    for (const id of Object.keys(states)) {
      if (id.startsWith("light.") && states[id] !== seen[id]) {
        changed = consider(states[id]) || changed;
      }
    }
    for (const id of entities.keys()) {
      if (!states[id]) changed = entities.delete(id) || changed;
    }
    seen = states;
    if (changed) recompute();
  };
  setInterval(poll, 500);
  poll();
})();

/* ---- the card: bind this device to a profile and adjust that profile ---- */

const COLORS = ["red", "green", "blue"];

class DisplayCard extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
  }

  getCardSize() {
    return 2;
  }

  set hass(hass) {
    this._hass = hass;
    for (const el of this._tiles || []) el.hass = hass;
    if (this._card) this._sync();
  }

  connectedCallback() {
    this._onChange = () => this._sync();
    window.addEventListener(CHANGE_EVENT, this._onChange);
    this._render();
  }

  disconnectedCallback() {
    window.removeEventListener(CHANGE_EVENT, this._onChange);
  }

  _profiles() {
    const states = (this._hass && this._hass.states) || {};
    const out = [];
    for (const id of Object.keys(states)) {
      if (!id.startsWith("light.")) continue;
      const a = states[id].attributes || {};
      if (Array.isArray(a.rgb_gain) && a.rgb_gain.length === 3) {
        out.push({
          id,
          name: (a.friendly_name || id).replace(/ Display$/, ""),
          on: states[id].state === "on",
          kelvin: a.color_temp_kelvin ? Math.round(a.color_temp_kelvin) : null,
          brightness: a.brightness ? Math.round((a.brightness / 255) * 100) : null,
          corrected: a.color_correction !== false,
          hs: a.color_mode === "hs" && a.hs_color?.[1] > 0, // 6500 K, not a custom white
        });
      }
    }
    return out.sort((x, y) => x.name.localeCompare(y.name));
  }

  // Home Assistant's own tiles for everything the picked profile can adjust
  async _showControls(id) {
    if (id === this._controlled) return;
    this._controlled = id;
    if (this._controls) this._controls.remove();
    this._controls = this._tiles = null;
    if (!id) return;
    const { createCardElement } = await window.loadCardHelpers();
    if (id !== this._controlled) return; // another profile was picked meanwhile
    const registry = this._hass.entities;
    const device = registry[id] && registry[id].device_id;
    const settings = Object.values(registry).filter(
      (e) => device && e.device_id === device
    );
    const slider = (key, name, icon) => {
      const e = settings.find((n) => n.translation_key === key);
      return (
        e && {
          type: "tile",
          entity: e.entity_id,
          name: name || e.name,
          icon,
          color: COLORS.find((c) => key.includes(c)),
          features: [{ type: "numeric-input", style: "slider" }],
          features_position: "inline",
        }
      );
    };
    const stack = (...cards) => {
      const el = createCardElement({ type: "vertical-stack", cards: cards.filter(Boolean) });
      el.style.cssText = "display:block;margin-top:8px";
      return el;
    };
    const correction = settings.find((e) => e.translation_key === "color_correction");
    const main = stack(
      {
        type: "tile",
        entity: id,
        features: [{ type: "light-brightness" }, { type: "light-color-temp" }],
      },
      correction && {
        type: "tile",
        entity: correction.entity_id,
        name: correction.name,
        features: [{ type: "toggle" }],
        features_position: "inline",
      },
      { type: "heading", heading: "White balance", heading_style: "subtitle" },
      ...COLORS.map((c) => slider(`white_${c}`, c[0].toUpperCase() + c.slice(1), "mdi:white-balance-sunny"))
    );
    const trims = stack(
      ...COLORS.flatMap((c) => [
        slider(`${c}_saturation`, null, "mdi:contrast-circle"),
        slider(`${c}_hue`, null, "mdi:palette"),
      ])
    );
    const advanced = document.createElement("details");
    advanced.innerHTML = `<summary style="padding:16px 4px;cursor:pointer">Advanced</summary>`;
    advanced.append(trims);
    this._controls = document.createElement("div");
    this._controls.append(main, advanced);
    this._tiles = [main, trims];
    for (const el of this._tiles) el.hass = this._hass;
    this.appendChild(this._controls);
  }

  _describe(p) {
    if (!p.on) return "off — black";
    if (!p.corrected) return `color correction off, ${p.brightness ?? 100}%`;
    if (p.hs) return `custom white, ${p.brightness ?? 100}%`;
    const k = p.kelvin ?? NEUTRAL;
    const dir = Math.abs(k - NEUTRAL) < 25 ? "native" : k > NEUTRAL ? "bluer" : "warmer";
    return `${k} K (${dir}), ${p.brightness ?? 100}%`;
  }

  _render() {
    if (this._card) {
      this._sync();
      return;
    }
    this._card = document.createElement("ha-card");
    this._card.header = "Display — this device";
    const body = document.createElement("div");
    body.style.cssText = "padding:0 16px 16px";

    this._select = document.createElement("select");
    this._select.style.cssText =
      "width:100%;padding:8px;font:inherit;color:var(--primary-text-color);" +
      "background:var(--card-background-color);" +
      "border:1px solid var(--divider-color);border-radius:4px";
    this._select.addEventListener("change", () => {
      setProfile(this._select.value);
      this._sig = null;
      this._sync();
    });

    this._status = document.createElement("div");
    this._status.style.cssText =
      "margin-top:12px;color:var(--secondary-text-color);font-size:0.9em";

    body.appendChild(this._select);
    body.appendChild(this._status);
    this._card.appendChild(body);
    this.appendChild(this._card);
    this._sync();
  }

  _sync() {
    const current = storedProfile();
    const profiles = this._profiles();
    const sig = JSON.stringify([current, profiles]);
    if (sig !== this._sig) {
      this._sig = sig;
      this._select.innerHTML = "";
      const off = document.createElement("option");
      off.value = "";
      off.textContent = "Unbound — native output";
      this._select.appendChild(off);
      let found = false;
      for (const p of profiles) {
        const el = document.createElement("option");
        el.value = p.id;
        el.textContent = `${p.name} (${this._describe(p)})`;
        if (p.id === current) found = true;
        this._select.appendChild(el);
      }
      if (current && !found) {
        const el = document.createElement("option");
        el.value = current;
        el.textContent = `${current} (missing)`;
        this._select.appendChild(el);
      }
      this._select.value = current;
    }

    const bound = profiles.find((p) => p.id === current);
    this._showControls(bound && !IS_IOS ? bound.id : null);
    this._status.textContent = IS_IOS
      ? "iPhone and iPad are not supported — this device shows native output."
      : bound
        ? `Following “${bound.name}”. The sliders change every device on this profile.`
        : current
          ? "This profile isn't loaded — the last correction stays. Pick Unbound for native output."
          : "This device shows native output.";
  }
}

// a second copy (the resource listed twice, or edited in an open tab) must not throw
if (!customElements.get("display-card")) {
  customElements.define("display-card", DisplayCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "display-card",
    name: "Display",
    description: "Pick the Display profile this device follows, and adjust it.",
  });
}
