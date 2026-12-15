import { note } from './quiet-errors.js'; // first: keeps handled failures off chrome://extensions
import * as store from './store.js';
import {
  normalizeUrl, prettyName, scanPage, resolveIcon, resolveLocalIcon,
  iconFromImageUrl, iconFromFile, letterTile, SOURCE_LABEL, ICON_PIPELINE,
} from './icons.js';
import { fetchCurrent, searchCities, currentPosition, iconSvg, describe } from './weather.js';
import { buildSettings } from './settings-ui.js';
import { uiConfirm, uiAlert } from './ui-dialog.js';
import { createWidgetLayer, WIDGET_TYPES, isKnownWidget } from './widgets.js';
import { createSearch, ENGINES } from './search.js';
import { flip, exit, measure, play, reducedMotion } from './motion.js';
import { openNotes, NOTES_ICON } from './notes.js';
import { setClock24 } from './timefmt.js';
import { loadGoogleAccounts } from './google-widget.js';
import { checkForUpdate, dismissUpdate, currentVersion, REPO } from './updates.js';
import { canUpdateInPlace, installUpdate, forgetFolder, folderName, JUST_UPDATED } from './updater.js';
import { pictureColors, clockFillFor, swatchBg, BASE_SWATCHES } from './palette.js';

// Built-in Notes app: a tile like any other, opening the notes overlay (newtab.html#notes).
const NOTES_URL = new URL('newtab.html#notes', location.href).href;
const notesApp = () => ({ id: 'notes_' + Math.random().toString(36).slice(2, 8), name: 'Notes', url: NOTES_URL, builtin: 'notes', icon: { kind: 'builtin', source: 'custom' } });
import {
  listWallpapers, getWallpaper, putWallpaper, deleteWallpaper, clearWallpapers, engineInstalled, downloadEngine, removeEngine, MODEL_SIZE_MB,
} from './wallstore.js';

const $ = (s, el = document) => el.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const ICON_TTL = 1000 * 60 * 60 * 24 * 30; // re-check cached icons monthly
function safeHttpUrl(u) {
  try { const p = new URL(String(u || '')); return p.protocol === 'http:' || p.protocol === 'https:' ? p.href : ''; } catch { return ''; }
}

const DEFAULT_SETTINGS = {
  brandfetchId: '',
  clock24: false,
  clockSec: true,      // show seconds & animate clock digits every tick
  clockMini: false,    // small clock in the top bar instead of the big one
  night: false,
  barStyle: 'bar',     // 'bar' | 'drawer'
  barCount: 8,         // icons visible in the app bar
  barScale: 100,       // % size of the app bar and its icons
  appsPopup: true,     // open dock shortcuts in a floating popup window
  popupMode: 'window', // 'window' (Chrome popup, works for all sites) | 'embed' (in-page animated popup)
  showAdvanced: false,
  widgetsShown: true,      // top-right button shows / hides widgets
  searchOn: true,          // search bar above the bar / Keep watching
  searchEngine: 'google',  // last service used in the search bar
  watchOn: true,           // Keep watching row; off gives widgets more room
  watchInWork: false,      // Keep watching also in Work mode
  continueWatching: true, // Keep watching: Prime Video
  watchNetflix: true,      // Keep watching: Netflix
  watchHotstar: true,      // Keep watching: JioHotstar
  modesOn: true,           // false = one mode: no Chill/Work switcher
  splitModes: false,       // "Separate setups": Chill and Work keep their own settings
  updateCheck: true,       // once a day, ask GitHub whether a newer BetterTab is out
  weatherOn: false,        // off until you turn it on (it needs a location)
  weatherUnit: 'celsius',  // 'celsius' | 'fahrenheit'
  weatherLoc: null,        // null = not set yet, { auto: true } = my location, else a city { name, lat, lon }
  clockScale: 100,     // % of the default clock size
  dateScale: 100,      // % of the default date size
  wxScale: 100,        // % of the default weather size
  clockX: null,        // null = centered (50vw), else horizontal %
  datePos: null,       // null = default above clock, else { x, y } in %
  wxPos: null,         // null = beside date, else { x, y } in %
  clockWeight: 400,    // 200–700 (variable font)
  clockColor: 'default', // 'default' (white, or dark on a light wallpaper) | 'white' | 'dark' | 'w0'–'w4' | 'custom'
  clockCustom: '#ffb36b',  // the colour picker's choice
  wallBlur: 0,             // 0–20: how much the wallpaper is blurred
  clockFade: 0,            // 0–100: how much the clock fades out toward its bottom
};

// Services that can show a "Keep watching" card. To add one: a content-script
// adapter (js/watch-<id>.js) plus an entry here.
const WATCH_SERVICES = [
  { id: 'prime', name: 'Prime Video', setting: 'continueWatching', color: '#1399ff', match: /primevideo\.com|amazon\.[a-z.]+\/(gp\/video|prime)/i },
  { id: 'netflix', name: 'Netflix', setting: 'watchNetflix', color: '#e50914', match: /netflix\.com/i },
  { id: 'hotstar', name: 'JioHotstar', setting: 'watchHotstar', color: '#1f6fe5', match: /hotstar\.com/i },
];
const watchKey = (id) => 'watch:' + id;


// The clock belongs to the wallpaper on each mode. profile.wallClocks[wallpaperId] keeps
// position (`top`), the CLOCK_KEYS, and whether the date shows. Switching pictures
// restores that picture's clock instead of carrying the last one over.
const CLOCK_KEYS = ['clock24', 'clockSec', 'clockMini', 'clockScale', 'dateScale', 'wxScale', 'clockX', 'datePos', 'wxPos', 'clockWeight', 'clockColor', 'clockCustom', 'clockFade'];
const activeOf = (st) => st.profiles.find((p) => p.id === st.activeProfile);
const wallKey = (p) => p?.wallpaper || 'builtin';
function clockDefaults(id) {
  const b = BUILTINS[id];
  const d = {};
  for (const k of CLOCK_KEYS) d[k] = DEFAULT_SETTINGS[k];
  if (b?.clockFade != null) d.clockFade = b.clockFade;
  return d;
}
function stashClock(st = state) {
  const p = st?.profiles && activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const prev = p.wallClocks?.[id] || {};
  const next = { ...prev };
  for (const k of CLOCK_KEYS) next[k] = st.settings[k];
  if ('showDate' in st.settings) next.showDate = st.settings.showDate;
  else delete next.showDate;
  p.wallClocks = { ...p.wallClocks, [id]: next };
}
function loadClock(st = state) {
  const p = activeOf(st);
  if (!p) return;
  const id = wallKey(p);
  const saved = p.wallClocks && Object.hasOwn(p.wallClocks, id) ? p.wallClocks[id] : null;
  const d = clockDefaults(id);
  for (const k of CLOCK_KEYS) st.settings[k] = saved && Object.hasOwn(saved, k) ? saved[k] : d[k];
  if (saved && Object.hasOwn(saved, 'showDate')) st.settings.showDate = saved.showDate;
  else delete st.settings.showDate;
}

// Settings that always stay the same in both modes, even with separate setups.
const SHARED_KEYS = ['searchEngine', 'searchApps', 'searchNewTab', 'searchRemember', 'searchAnywhere', 'searchHints', 'modesOn', 'splitModes', 'showAdvanced', 'brandfetchId', 'weatherLoc', 'builtinClockTop', 'updateCheck'];

/**
 * Bring stored state up to date and line it up with the active mode:
 *  - wallpapers live on each mode (profile.wallpaper)
 *  - with separate setups, state.settings is the active mode's settings and
 *    the other mode's are kept in state.modeSettings.
 */
function normalize(st) {
  st = migrate(st);
  st.settings = { ...DEFAULT_SETTINGS, ...st.settings };
  // "No location" used to mean "my location": keep that for anyone who already had weather on.
  if (!st.wxLocSet) {
    if (st.settings.weatherOn && !st.settings.weatherLoc) st.settings.weatherLoc = { auto: true };
    st.wxLocSet = true;
  }
  // Notes sits in every mode once by default; after that, removing it is respected.
  for (const p of st.profiles) {
    p.apps = p.apps || [];
    // A widget type this build doesn't know (a newer backup, or a hand-edited one) is ignored.
    // Known widgets stay, and boot does not throw.
    if (Array.isArray(p.widgets)) p.widgets = p.widgets.filter((w) => w && isKnownWidget(w.type));
    if (!st.notesAdded && !p.apps.some((a) => a.builtin === 'notes')) p.apps.push(notesApp());
    for (const a of p.apps) if (a.builtin === 'notes') a.url = NOTES_URL; // the extension's address can change
  }
  st.notesAdded = true;
  // The search bar and Keep watching show or hide per mode (from the old shared switches).
  for (const p of st.profiles) {
    if (p.showSearch === undefined) p.showSearch = st.settings.searchOn !== false;
    if (p.showWatch === undefined) p.showWatch = st.settings.watchOn !== false && (p.id !== 'work' || !!st.settings.watchInWork);
  }
  // Older versions had one wallpaper for everything.
  const legacyWall = st.settings.wallpaper;
  for (const p of st.profiles) if (!p.wallpaper) p.wallpaper = legacyWall || 'builtin';
  delete st.settings.wallpaper;
  // Prairie became Chill's wallpaper: switch Chill over once if it still had the old default.
  if (!st.prairieDefault) {
    const chill = st.profiles.find((p) => p.id === 'chill');
    if (chill?.wallpaper === 'builtin') { chill.wallpaper = 'dusk'; if (chill.clock) delete chill.clock.top; }
    st.prairieDefault = true;
  }
  // Dusk replaced Prairie as Chill's built-in wallpaper.
  for (const p of st.profiles) if (p.wallpaper === 'prairie') p.wallpaper = 'dusk';
  if (!st.duskDefault) {
    const chill = st.profiles.find((p) => p.id === 'chill');
    if (chill?.wallpaper === 'dusk' && chill.clock?.clockFade == null) chill.clock = { ...chill.clock, clockFade: 30 };
    st.duskDefault = true;
  }
  // Which settings sections are open stays in this tab. A new tab starts with them closed.
  delete st.settings.openSections;
  st.modeSettings = st.modeSettings || {};
  for (const ms of Object.values(st.modeSettings)) if (ms && typeof ms === 'object') delete ms.openSections;
  // Older saves kept one clock per mode. That clock stays with the wallpaper it was set on.
  for (const p of st.profiles) {
    if (p.wallClocks) continue;
    const snap = { ...(p.clock || {}) };
    // Without separate setups the shared settings are the active mode's clock, so the other mode keeps its own.
    const src = st.settings.splitModes
      ? (p.id === st.activeProfile ? st.settings : st.modeSettings[p.id])
      : (p.id === st.activeProfile ? st.settings : null);
    if (src) for (const k of CLOCK_KEYS) if (k in src) snap[k] = src[k];
    if (src && 'showDate' in src) snap.showDate = src.showDate;
    else if (!st.settings.splitModes && 'showDate' in st.settings) snap.showDate = st.settings.showDate;
    p.wallClocks = Object.keys(snap).length ? { [p.wallpaper || 'builtin']: snap } : {};
  }
  if (st.settings.splitModes && st.settingsMode && st.settingsMode !== st.activeProfile) {
    swapSettings(st, st.settingsMode, st.activeProfile);
  }
  if (st.settings.splitModes) st.settingsMode = st.activeProfile;
  loadClock(st);
  return st;
}

/** Park the current mode's settings and load the next mode's (keeping shared ones). */
function swapSettings(st, from, to) {
  st.modeSettings[from] = { ...st.settings };
  const next = st.modeSettings[to] ? { ...DEFAULT_SETTINGS, ...st.modeSettings[to] } : { ...st.settings };
  for (const k of SHARED_KEYS) next[k] = st.settings[k];
  st.settings = next;
  st.settingsMode = to;
}

/** Turning "Separate setups" on gives both modes a copy of the current settings. */
function setSplitModes(on) {
  state.settings.splitModes = on;
  if (on) {
    for (const p of state.profiles) state.modeSettings[p.id] = { ...state.settings };
    state.settingsMode = state.activeProfile;
  }
  save();
}

/** Re-apply everything that depends on settings (after a mode swap or sync). */
function applyAllSettings() {
  lastMinute = '';
  applyWidgetsShown();
  applyTypeStyle();
  applyNight();
  refreshWeather();
  syncAdvanced();
}

const CLOCK_SCALE_MIN = 35;
const CLOCK_SCALE_MAX = 180;
const SUB_SCALE_MIN = 50;
const SUB_SCALE_MAX = 250;
const BAR_SCALE_MIN = 55;
const BAR_SCALE_MAX = 150;
function applyTypeStyle() {
  const st = state.settings, root = document.documentElement.style;
  st.clockScale = Math.max(CLOCK_SCALE_MIN, Math.min(CLOCK_SCALE_MAX, Number(st.clockScale) || 100));
  st.dateScale = Math.max(SUB_SCALE_MIN, Math.min(SUB_SCALE_MAX, Number(st.dateScale) || 100));
  st.wxScale = Math.max(SUB_SCALE_MIN, Math.min(SUB_SCALE_MAX, Number(st.wxScale) || 100));
  st.barScale = Math.max(BAR_SCALE_MIN, Math.min(BAR_SCALE_MAX, Number(st.barScale) || 100));
  document.body.classList.toggle('no-date', st.showDate === false);
  root.setProperty('--clock-scale', st.clockScale / 100);
  root.setProperty('--date-scale', st.dateScale / 100);
  root.setProperty('--wx-scale', st.wxScale / 100);
  applyClockFreePositions();
  root.setProperty('--clock-weight', st.clockWeight);
  root.setProperty('--wall-blur', st.wallBlur || 0);
  setClock24(st.clock24); // widgets, weather and Notes follow the clock's 12/24-hour choice
  root.setProperty('--bar-scale', st.barScale / 100);
  $('#dockSep')?.setAttribute('aria-valuenow', String(Math.round(st.barScale)));
  document.body.classList.toggle('clock-mini', !!st.clockMini);
  applyClockColor();
  if (typeof tick === 'function' && lastMinute) tick();
  if (typeof updateArrows === 'function') requestAnimationFrame(updateArrows);
  if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
}

/* ============================ state ============================ */

// Two fixed modes. Each keeps its own list of apps.
const MODES = [
  {
    id: 'chill', name: 'Chill',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5"/></svg>',
    defaults: [
      ['YouTube', 'https://www.youtube.com/'],
      ['Netflix', 'https://www.netflix.com/'],
      ['Prime Video', 'https://www.primevideo.com/'],
      ['Spotify', 'https://open.spotify.com/'],
    ],
  },
  {
    id: 'work', name: 'Work',
    icon: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/></g></svg>',
    defaults: [
      ['Gmail', 'https://mail.google.com/'],
      ['Calendar', 'https://calendar.google.com/'],
      ['GitHub', 'https://github.com/'],
      ['Notion', 'https://www.notion.so/'],
    ],
  },
];
const modeMeta = (id) => MODES.find((m) => m.id === id);
const MAX_MODES = 5;
const EXTRA_MODE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>';

function freshState() {
  return {
    v: 2,
    settings: { ...DEFAULT_SETTINGS },
    activeProfile: 'chill',
    profiles: MODES.map((m) => ({
      id: m.id, name: m.name,
      apps: m.defaults.map(([name, url]) => ({ id: uid(), name, url, icon: null })),
      wallpaper: m.id === 'chill' ? 'dusk' : 'builtin',
      ...(m.id === 'chill' ? { clock: { clockFade: 30 } } : {}), // Dusk looks best with the clock fading into the hills
    })),
    prairieDefault: true, duskDefault: true, wxLocSet: true,
  };
}

// Older versions had "Person 1 / Person 2" profiles: turn them into Chill / Work,
// keeping every app (anything from extra profiles goes into Work).
function migrate(st) {
  if (st.v >= 2 && MODES.every((m) => st.profiles.some((p) => p.id === m.id))) return st;
  const old = st.profiles || [];
  const chillApps = old[0]?.apps || [];
  const workApps = old.slice(1).flatMap((p) => p.apps || []);
  const activeIdx = Math.max(0, old.findIndex((p) => p.id === st.activeProfile));
  return {
    ...st,
    v: 2,
    activeProfile: activeIdx === 0 ? 'chill' : 'work',
    profiles: [
      { id: 'chill', name: 'Chill', apps: chillApps },
      { id: 'work', name: 'Work', apps: workApps },
    ],
  };
}

let state;
const iconCache = new Map(); // appId -> data URL
const inflight = new Set();

const profile = () => state.profiles.find((p) => p.id === state.activeProfile) || state.profiles[0];
const findApp = (id) => profile().apps.find((a) => a.id === id);

let saveTimer = null;
let selfWrite = false;
let saveSeq = 0;
async function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const seq = ++saveSeq;
  selfWrite = true;
  try {
    await store.set({ state });
  } finally {
    setTimeout(() => { if (seq === saveSeq) selfWrite = false; }, 50);
  }
}
function save() {
  stashClock();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 60);
}
window.addEventListener('pagehide', () => { if (saveTimer) flushSave(); });

async function loadIcons(apps) {
  const keys = apps.filter((a) => a.icon?.kind === 'data' && !iconCache.has(a.id)).map((a) => 'icon:' + a.id);
  if (!keys.length) return;
  const got = await store.get(keys);
  for (const [k, v] of Object.entries(got)) {
    iconCache.set(k.slice(5), v);
    showIcon(k.slice(5), v);
  }
}
// Icons drawn before their image loaded (e.g. in an app folder) catch up here.
function showIcon(id, src) {
  document.querySelectorAll(`img[data-app-icon="${CSS.escape(id)}"]`).forEach((img) => { img.src = src; });
}

/* ============================ clock ============================ */

const dateEl = $('#dateText');
const clockEl = $('#clock');
let lastMinute = '';
let lastClockMeta = '';
let clockTimer = 0;

function makeClockSlot(cls = '') {
  const s = document.createElement('span');
  s.className = 'ck-slot' + (cls ? ' ' + cls : '');
  const cur = document.createElement('span');
  cur.className = 'ck-cur ck-glyph';
  s.append(cur);
  return s;
}

function wireResizableBox(box, { min, max, get, set, resetVal = 100, minD0 = 24, title = 'Drag corners to resize · Double-click corner to reset', onCommit } = {}) {
  box.title = title;
  const badge = document.createElement('span');
  badge.className = 'ck-badge';
  badge.setAttribute('aria-hidden', 'true');
  box.append(badge);
  for (const dir of ['nw', 'ne', 'sw', 'se']) {
    const rz = document.createElement('span');
    rz.className = `ck-rz ck-rz-${dir}`;
    rz.dataset.rz = dir;
    rz.setAttribute('aria-hidden', 'true');
    rz.addEventListener('dblclick', (e) => {
      if (state.settings.clockMini) return;
      e.preventDefault();
      e.stopPropagation();
      set(resetVal);
      onCommit?.();
    });
    rz.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.settings.clockMini) return;
      e.preventDefault();
      e.stopPropagation();
      const pid = e.pointerId;
      const r0 = box.getBoundingClientRect();
      const cx = (r0.left + r0.right) / 2;
      const cy = (r0.top + r0.bottom) / 2;
      const vx0 = e.clientX - cx;
      const vy0 = e.clientY - cy;
      const ax0 = Math.max(minD0, Math.abs(vx0));
      const ay0 = Math.max(12, Math.abs(vy0));
      const sxSign = vx0 >= 0 ? 1 : -1;
      const sySign = vy0 >= 0 ? 1 : -1;
      const s0 = Number(get()) || resetVal;
      let lastX = e.clientX, lastY = e.clientY, raf = 0;

      box.classList.add('clock-resizing');
      document.body.classList.add('resizing-clock');
      rz.setPointerCapture(pid);

      const paint = () => {
        raf = 0;
        const rx = ((lastX - cx) * sxSign) / ax0;
        const ry = ((lastY - cy) * sySign) / ay0;
        const ratio = Math.max(0.15, (rx + ry) / 2);
        const next = Math.round(Math.max(min, Math.min(max, s0 * ratio)));
        set(next);
        badge.textContent = `${next}%`;
      };
      const move = (ev) => {
        if (ev.pointerId !== pid) return;
        lastX = ev.clientX;
        lastY = ev.clientY;
        if (!raf) raf = requestAnimationFrame(paint);
      };
      const stop = (ev) => {
        if (ev && ev.type !== 'blur' && ev.pointerId !== pid) return;
        if (raf) { cancelAnimationFrame(raf); paint(); }
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        removeEventListener('blur', stop);
        box.classList.remove('clock-resizing');
        document.body.classList.remove('resizing-clock');
        onCommit?.();
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', stop);
      addEventListener('pointercancel', stop);
      addEventListener('blur', stop);
      paint();
    });
    box.append(rz);
  }
  return badge;
}

const clockSlots = (() => {
  const main = document.createElement('span');
  main.className = 'ck-main';
  const h1 = makeClockSlot();
  const h2 = makeClockSlot();
  const colonM = document.createElement('span');
  colonM.className = 'ck-colon ck-glyph';
  colonM.textContent = ':';
  const m1 = makeClockSlot();
  const m2 = makeClockSlot();
  main.append(h1, h2, colonM, m1, m2);

  const tail = document.createElement('span');
  tail.className = 'ck-tail';
  const ampm = makeClockSlot('ck-ampm');
  const secWrap = document.createElement('span');
  secWrap.className = 'ck-sec';
  const colonS = document.createElement('span');
  colonS.className = 'ck-colon ck-glyph';
  colonS.textContent = ':';
  const s1 = makeClockSlot();
  const s2 = makeClockSlot();
  secWrap.append(colonS, s1, s2);
  tail.append(ampm, secWrap);

  const box = document.createElement('span');
  box.className = 'ck-box';
  const digits = document.createElement('span');
  digits.className = 'ck-digits';
  digits.append(main, tail);
  box.append(digits);

  clockEl.replaceChildren(box);
  const badge = wireResizableBox(box, {
    min: CLOCK_SCALE_MIN, max: CLOCK_SCALE_MAX,
    get: () => state.settings.clockScale,
    set: (v) => { state.settings.clockScale = v; document.documentElement.style.setProperty('--clock-scale', v / 100); },
    resetVal: DEFAULT_SETTINGS.clockScale,
    minD0: 30,
    title: 'Drag corners to resize · Drag up/down to position · Double-click corner to reset',
    onCommit: () => { stashClock(); save(); settingsUI.refresh(); },
  });
  return { h1, h2, m1, m2, s1, s2, ampm, tail, secWrap, box, badge };
})();

function applyClockFreePositions() {
  const root = document.documentElement.style;
  const st = state.settings;
  if (st.clockX != null && Number.isFinite(+st.clockX)) root.setProperty('--clock-x', String(+st.clockX));
  else root.removeProperty('--clock-x');

  const dateBox = document.querySelector('.rsz-date');
  if (st.datePos && Number.isFinite(+st.datePos.x) && Number.isFinite(+st.datePos.y)) {
    root.setProperty('--date-x', String(+st.datePos.x));
    root.setProperty('--date-y', String(+st.datePos.y));
    dateBox?.classList.add('is-free');
  } else {
    root.removeProperty('--date-x');
    root.removeProperty('--date-y');
    dateBox?.classList.remove('is-free');
  }

  const wxHost = $('#weather');
  if (st.wxPos && Number.isFinite(+st.wxPos.x) && Number.isFinite(+st.wxPos.y)) {
    root.setProperty('--wx-x', String(+st.wxPos.x));
    root.setProperty('--wx-y', String(+st.wxPos.y));
    wxHost?.classList.add('is-free');
  } else {
    root.removeProperty('--wx-x');
    root.removeProperty('--wx-y');
    wxHost?.classList.remove('is-free');
  }
}

function wireDraggableBox(box, badge, { beforeStart, getStart, onMove, onCommit } = {}) {
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || state.settings.clockMini || e.target.closest('.ck-rz')) return;
    e.preventDefault();
    const pid = e.pointerId;
    const x0 = e.clientX, y0 = e.clientY;
    let startVal = null, lastX = x0, lastY = y0, raf = 0, moved = false;

    const paint = () => {
      raf = 0;
      const vw = Math.max(320, innerWidth || 1000);
      const vh = Math.max(300, innerHeight || 800);
      const dxPct = ((lastX - x0) / vw) * 100;
      const dyPct = ((lastY - y0) / vh) * 100;
      const label = onMove(startVal, dxPct, dyPct, lastX - x0, lastY - y0);
      if (label && badge) badge.textContent = label;
    };
    const move = (ev) => {
      if (ev.pointerId !== pid) return;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!moved) {
        moved = true;
        beforeStart?.();
        startVal = getStart();
        box.classList.add('clock-moving');
        document.body.classList.add('resizing-clock');
        box.setPointerCapture(pid);
      }
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const stop = (ev) => {
      if (ev && ev.type !== 'blur' && ev.pointerId !== pid) return;
      if (raf) { cancelAnimationFrame(raf); if (moved) paint(); }
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('blur', stop);
      if (moved) {
        box.classList.remove('clock-moving');
        document.body.classList.remove('resizing-clock');
        onCommit?.();
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('blur', stop);
  });
}

function snapshotBoxPct(el) {
  const r = el.getBoundingClientRect();
  const vw = Math.max(320, innerWidth || 1000);
  const vh = Math.max(300, innerHeight || 800);
  return {
    x: Math.round(Math.max(4, Math.min(96, ((r.left + r.right) / 2 / vw) * 100)) * 10) / 10,
    y: Math.round(Math.max(4, Math.min(96, ((r.top + r.bottom) / 2 / vh) * 100)) * 10) / 10,
  };
}

// Wrap Date & Weather in independent corner-resizable & 2D-draggable boxes, plus 2D drag on Clock
(() => {
  const dateBox = document.createElement('span');
  dateBox.className = 'rsz-box rsz-date';
  dateEl.parentNode.insertBefore(dateBox, dateEl);
  dateBox.append(dateEl);
  const dateBadge = wireResizableBox(dateBox, {
    min: SUB_SCALE_MIN, max: SUB_SCALE_MAX,
    get: () => state.settings.dateScale,
    set: (v) => { state.settings.dateScale = v; document.documentElement.style.setProperty('--date-scale', v / 100); },
    resetVal: DEFAULT_SETTINGS.dateScale,
    minD0: 16,
    title: 'Drag to move · Drag corners to resize · Double-click corner to reset',
    onCommit: () => { stashClock(); save(); settingsUI.refresh(); },
  });

  const wxHost = $('#weather');
  const wxBox = document.createElement('span');
  wxBox.className = 'rsz-box rsz-wx';
  const wxInner = document.createElement('span');
  wxInner.className = 'rsz-wx-inner';
  wxInner.append($('#wxIcon'), $('#wxTemp'));
  wxBox.append(wxInner);
  wxHost.append(wxBox);
  const wxBadge = wireResizableBox(wxBox, {
    min: SUB_SCALE_MIN, max: SUB_SCALE_MAX,
    get: () => state.settings.wxScale,
    set: (v) => { state.settings.wxScale = v; document.documentElement.style.setProperty('--wx-scale', v / 100); },
    resetVal: DEFAULT_SETTINGS.wxScale,
    minD0: 14,
    title: 'Drag to move · Drag corners to resize · Double-click corner to reset',
    onCommit: () => { stashClock(); save(); settingsUI.refresh(); },
  });

  // Independent 2D drag for Date
  wireDraggableBox(dateBox, dateBadge, {
    beforeStart: () => {
      if (!state.settings.wxPos && !wxHost.hidden) {
        state.settings.wxPos = snapshotBoxPct(wxBox);
        applyClockFreePositions();
      }
      if (!state.settings.datePos) {
        state.settings.datePos = snapshotBoxPct(dateBox);
        applyClockFreePositions();
      }
    },
    getStart: () => ({ ...(state.settings.datePos || snapshotBoxPct(dateBox)) }),
    onMove: (s, dxPct, dyPct) => {
      const x = Math.round(Math.max(4, Math.min(96, s.x + dxPct)) * 10) / 10;
      const y = Math.round(Math.max(4, Math.min(96, s.y + dyPct)) * 10) / 10;
      state.settings.datePos = { x, y };
      applyClockFreePositions();
      return `${Math.round(x)}%, ${Math.round(y)}%`;
    },
    onCommit: () => { stashClock(); save(); },
  });

  // Independent 2D drag for Weather
  wireDraggableBox(wxBox, wxBadge, {
    beforeStart: () => {
      if (!state.settings.datePos && state.settings.showDate !== false) {
        state.settings.datePos = snapshotBoxPct(dateBox);
        applyClockFreePositions();
      }
      if (!state.settings.wxPos) {
        state.settings.wxPos = snapshotBoxPct(wxBox);
        applyClockFreePositions();
      }
    },
    getStart: () => ({ ...(state.settings.wxPos || snapshotBoxPct(wxBox)) }),
    onMove: (s, dxPct, dyPct) => {
      const x = Math.round(Math.max(4, Math.min(96, s.x + dxPct)) * 10) / 10;
      const y = Math.round(Math.max(4, Math.min(96, s.y + dyPct)) * 10) / 10;
      state.settings.wxPos = { x, y };
      applyClockFreePositions();
      return `${Math.round(x)}%, ${Math.round(y)}%`;
    },
    onCommit: () => { stashClock(); save(); },
  });

  // Independent 2D drag for Clock (updates clockX & clockTop only)
  const { box: clockBox, badge: clockBadge } = clockSlots;
  let lastMovedTop = null;
  wireDraggableBox(clockBox, clockBadge, {
    getStart: () => ({ x: state.settings.clockX ?? 50, top: currentClockTop() }),
    onMove: (s, dxPct, dyPct) => {
      const x = Math.round(Math.max(5, Math.min(95, s.x + dxPct)) * 10) / 10;
      const top = Math.round(Math.max(2, Math.min(80, s.top + dyPct)) * 2) / 2;
      state.settings.clockX = x;
      lastMovedTop = top;
      applyClockFreePositions();
      applyClockTop(top);
      return `${Math.round(x)}%, ${top}%`;
    },
    onCommit: () => {
      if (lastMovedTop != null) setClockTop(lastMovedTop);
      lastMovedTop = null;
      stashClock();
      save();
      settingsUI.refresh();
    },
  });
})();

function setClockSlot(slot, val, animate) {
  if (slot.dataset.val === val) return;
  const prevVal = slot.dataset.val;
  slot.dataset.val = val;
  slot.querySelectorAll('.ck-out').forEach((n) => n.remove());
  clearTimeout(slot._animTimer);
  const cur = slot.querySelector('.ck-cur, .ck-in') || slot.firstElementChild;
  if (!animate || !prevVal || reducedMotion() || document.hidden) {
    if (cur) {
      cur.className = 'ck-cur ck-glyph';
      cur.textContent = val;
    }
    return;
  }
  if (cur) cur.className = 'ck-out ck-glyph';
  const next = document.createElement('span');
  next.className = 'ck-in ck-glyph';
  next.textContent = val;
  slot.append(next);
  const settle = () => {
    clearTimeout(slot._animTimer);
    cur?.remove();
    if (next.isConnected) next.className = 'ck-cur ck-glyph';
  };
  next.addEventListener('animationend', settle, { once: true });
  slot._animTimer = setTimeout(settle, 360);
}

function tick() {
  clearTimeout(clockTimer);
  const now = new Date();
  const is24 = !!state.settings.clock24;
  const showSec = state.settings.clockSec !== false;
  setClock24(is24); // every time on the page follows the clock's 12/24-hour choice

  const rawH = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  const h = is24 ? rawH : (rawH % 12 || 12);
  const hh = is24 ? String(h).padStart(2, '0') : String(h);
  const ap = rawH >= 12 ? 'PM' : 'AM';

  const meta = `${is24}|${showSec}`;
  const anim = meta === lastClockMeta && lastMinute !== '';
  lastClockMeta = meta;

  clockSlots.h1.hidden = hh.length < 2;
  if (hh.length === 2) setClockSlot(clockSlots.h1, hh[0], anim);
  else clockSlots.h1.dataset.val = '';
  setClockSlot(clockSlots.h2, hh[hh.length - 1], anim);
  setClockSlot(clockSlots.m1, m[0], anim);
  setClockSlot(clockSlots.m2, m[1], anim);

  clockSlots.secWrap.hidden = !showSec;
  clockSlots.ampm.hidden = is24;
  clockSlots.tail.hidden = is24 && !showSec;
  if (showSec) {
    setClockSlot(clockSlots.s1, s[0], anim);
    setClockSlot(clockSlots.s2, s[1], anim);
  }
  if (!is24) setClockSlot(clockSlots.ampm, ap, anim);

  const key = `${hh}:${m}:${is24 ? '24' : ap}`;
  if (key !== lastMinute) {
    lastMinute = key;
    dateEl.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    document.title = 'New Tab';
    if (typeof fitTopbar === 'function') requestAnimationFrame(fitTopbar);
  }
  clockTimer = setTimeout(tick, 1000 - now.getMilliseconds() + 5);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && lastMinute) tick();
});

/* ============================ top bar ============================ */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dockStack = $('#dockStack');

function moveThumb(animate = true) {
  const nav = $('#profiles');
  const thumb = nav.querySelector('.pill-thumb');
  const active = nav.querySelector('button[aria-pressed="true"]');
  if (!thumb || !active) return;
  nav.classList.toggle('no-anim', !animate);
  const from = { x: thumb._x ?? active.offsetLeft, w: thumb._w ?? active.offsetWidth };
  const to = { x: active.offsetLeft, w: active.offsetWidth };
  thumb.style.width = to.w + 'px';
  thumb.style.transform = `translateX(${to.x}px)`;
  thumb._x = to.x; thumb._w = to.w;
  if (!animate) { requestAnimationFrame(() => nav.classList.remove('no-anim')); return; }
  if (reducedMotion() || (from.x === to.x && from.w === to.w)) return;
  // Jelly: the thumb stretches across to the new mode, then its trailing edge catches up with a little bounce.
  const left = Math.min(from.x, to.x), span = Math.max(from.x + from.w, to.x + to.w) - left;
  thumb.getAnimations().forEach((an) => an.cancel());
  thumb.animate([
    { transform: `translateX(${from.x}px)`, width: from.w + 'px' },
    { transform: `translateX(${to.x > from.x ? from.x : left}px)`, width: span + 'px', offset: 0.45 },
    { transform: `translateX(${to.x}px)`, width: to.w + 'px' },
  ], { duration: 520, easing: 'cubic-bezier(.3, 1.25, .5, 1)' });
  active.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 380, delay: 120, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

const modesOn = () => state.settings.modesOn !== false;
// Per-mode switches: the search bar and Keep watching can be hidden in one mode and shown in another.
const searchShown = () => profile().showSearch !== false;
const watchShown = () => profile().showWatch !== false;

function renderProfiles() {
  const nav = $('#profiles');
  nav.hidden = !modesOn();
  nav.innerHTML = '<span class="pill-thumb" aria-hidden="true"></span>';
  for (const p of state.profiles) {
    const b = document.createElement('button');
    b.innerHTML = (modeMeta(p.id)?.icon || EXTRA_MODE_ICON) + '<span></span>';
    b.querySelector('span').textContent = p.name;
    b.title = `${p.name} mode`;
    b.dataset.mode = p.id;
    b.setAttribute('aria-pressed', String(p.id === state.activeProfile));
    b.addEventListener('click', () => {
      // Small window: the switch is one round button; tapping it opens the full switch first.
      if (document.body.classList.contains('tb-compact') && !nav.classList.contains('open')) {
        nav.classList.add('open');
        moveThumb(false);
        return;
      }
      nav.classList.remove('open');
      switchMode(p.id);
      requestAnimationFrame(() => moveThumb(false));
    });
    nav.append(b);
  }
  moveThumb(false);
  document.fonts?.ready.then(() => { moveThumb(false); fitTopbar(); }); // widths settle once Inter loads
  fitTopbar();
}

// The top bar keeps its height at any size, giving things up as the window narrows:
// 1. the mode switch shrinks to one round button (tap to open it),
// 2. the small clock drops the date,
// 3. the night button goes, then 4. the widgets button, and the small clock moves to the right end.
// The small clock stays centred until then.
const TB_CLASSES = ['tb-compact', 'tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right'];
function fitTopbar() {
  const body = document.body, nav = $('#profiles'), time = $('.time');
  if (!state || !time) return;
  nav.classList.remove('open');
  body.classList.remove(...TB_CLASSES);
  const W = innerWidth, pad = 26, room = 16, btn = 44, btnGap = 10;
  const mini = body.classList.contains('clock-mini');
  const navOn = !nav.hidden;
  const fullNav = navOn ? nav.offsetWidth : 0;
  body.classList.add('tb-compact');
  const smallNav = navOn ? nav.offsetWidth : 0;
  body.classList.remove('tb-compact');
  // the small clock's width with and without the date
  const span = (els) => {
    const rs = els.filter((e) => e && e.offsetParent !== null).map((e) => e.getBoundingClientRect());
    return rs.length ? Math.max(...rs.map((x) => x.right)) - Math.min(...rs.map((x) => x.left)) : 0;
  };
  const withDate = mini ? span([...time.children]) : 0;
  const timeOnly = mini ? span([clockEl]) : 0;
  const levels = mini
    ? [[], ['tb-compact'], ['tb-compact', 'tb-no-date'], ['tb-compact', 'tb-no-date', 'tb-no-night'],
      ['tb-compact', 'tb-no-date', 'tb-no-night', 'tb-no-widgets', 'tb-clock-right']]
    : [[], ['tb-compact'], ['tb-compact', 'tb-no-night'], ['tb-compact', 'tb-no-night', 'tb-no-widgets']];
  const fits = (lv) => {
    const left = lv.includes('tb-compact') ? smallNav : fullNav;
    const nBtn = (lv.includes('tb-no-night') ? 0 : 1) + (lv.includes('tb-no-widgets') ? 0 : 1);
    const right = nBtn ? nBtn * btn + (nBtn - 1) * btnGap : 0;
    if (!mini) return pad + left + room + right + pad <= W;
    const cw = lv.includes('tb-no-date') ? timeOnly : withDate;
    if (lv.includes('tb-clock-right')) return true;
    return W / 2 - cw / 2 >= pad + left + room && W / 2 + cw / 2 <= W - pad - right - room;
  };
  const pick = levels.find(fits) || levels[levels.length - 1];
  body.classList.add(...pick);
  moveThumb(false);
}
addEventListener('resize', () => fitTopbar());
document.addEventListener('pointerdown', (e) => {
  const nav = $('#profiles');
  if (nav.classList.contains('open') && !nav.contains(e.target)) nav.classList.remove('open');
});

let switching = false;
let switchTurn = 0;
let booted = false;   // no entrance animations on first paint

/** Animate the bar from its old width to its new natural width (FLIP). */
function glideDockWidth(fromW) {
  dock.style.width = '';
  const toW = dock.getBoundingClientRect().width;
  if (Math.abs(toW - fromW) < 1) return;
  dock.style.width = fromW + 'px';
  dock.getBoundingClientRect();     // commit the starting width
  dock.classList.add('gliding');
  dock.style.width = toW + 'px';
  clearTimeout(glideDockWidth.t);
  glideDockWidth.t = setTimeout(() => {
    dock.classList.remove('gliding');
    dock.style.width = '';
    updateArrows();
  }, 520);
}
async function switchMode(id) {
  if (id === state.activeProfile || switching) return;
  switching = true;
  setDrawer(false);
  const prev = state.activeProfile;
  stashClock();
  state.activeProfile = id;
  if (state.settings.splitModes) swapSettings(state, prev, id);
  loadClock();
  document.body.dataset.mode = id;
  for (const b of $('#profiles').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === id));
  moveThumb(true);
  save();
  // Order: everything fades out, the new wallpaper starts blending in, then the apps
  // and widgets come back, and the clock (in the new mode's style) follows.
  const turn = ++switchTurn;
  document.body.classList.add('clock-out');
  const fromW = dock.getBoundingClientRect().width;
  dockStack.classList.add('mode-out');
  widgetLayer.classList.add('mode-out');
  await wait(220);
  lastMinute = '';
  applyTypeStyle();
  if (state.settings.splitModes) applyAllSettings();
  applySearchOn();
  let shown;
  const wallShown = new Promise((r) => { shown = r; });
  applyWallpaper(shown).catch(() => {}).finally(shown);
  await wallShown;
  widgets.reset();
  requestAnimationFrame(() => widgetLayer.classList.remove('mode-out'));
  await renderDock();
  await renderContinue();
  track.scrollLeft = 0;
  glideDockWidth(fromW);
  if (sdlg.open) settingsUI.refresh();
  syncAdvanced();
  requestAnimationFrame(() => dockStack.classList.remove('mode-out'));
  switching = false;
  await wait(250); // partway into the wallpaper blend
  if (turn === switchTurn) document.body.classList.remove('clock-out');
}

function applyWidgetsShown() {
  const on = state.settings.widgetsShown !== false;
  $('#widgetLayer').classList.toggle('hidden-widgets', !on);
  const b = $('#widgetsBtn');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Hide widgets' : 'Show widgets';
  b.setAttribute('aria-label', b.title);
}
$('#widgetsBtn').addEventListener('click', () => {
  state.settings.widgetsShown = state.settings.widgetsShown === false;
  applyWidgetsShown();
  save();
});

function applyNight() {
  document.body.classList.toggle('night', !!state.settings.night);
  $('#nightBtn').setAttribute('aria-pressed', String(!!state.settings.night));
}
$('#nightBtn').addEventListener('click', () => {
  state.settings.night = !state.settings.night;
  applyNight();
  save();
});

/* ============================ dock ============================ */

const track = $('#track');
const dock = $('#dock');
const tip = $('#tip');
const openNativeWindows = new Map(); // windowId -> app.id

function syncRunningTiles() {
  const activeIds = new Set(openNativeWindows.values());
  dock.querySelectorAll('.tile[data-id]').forEach((t) => t.classList.toggle('running', activeIds.has(t.dataset.id)));
}

if (typeof chrome !== 'undefined') {
  chrome.windows?.onRemoved?.addListener((winId) => {
    if (openNativeWindows.delete(winId)) syncRunningTiles();
  });
}

function iconSrc(app) {
  if (app.builtin === 'notes') return NOTES_ICON;
  if (!app.icon) return iconCache.get(app.id) || letterTile(app.name);
  if (app.icon.kind === 'remote') return app.icon.url;
  return iconCache.get(app.id) || letterTile(app.name);
}

function tileFor(app) {
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = app.url;
  if (state.settings.appsNewTab && !app.builtin) { a.target = '_blank'; a.rel = 'noopener'; }
  a.dataset.id = app.id;
  a.setAttribute('role', 'listitem');
  a.setAttribute('aria-label', app.name);
  a.draggable = true;
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.dataset.appIcon = app.id;
  if (app.icon?.kind === 'remote') img.referrerPolicy = 'strict-origin-when-cross-origin';
  img.src = iconSrc(app);
  img.addEventListener('error', () => {
    // Brandfetch hotlink failed (blocked / removed) → fall back to the site's own icon.
    if (app.icon?.kind === 'remote') {
      app.icon = null;
      app.bfMissAt = Date.now();
      img.src = letterTile(app.name);
      queueIcon(app, { skipBrandfetch: true });
    }
  }, { once: false });
  const dot = document.createElement('span');
  dot.className = 'tile-dot';
  dot.setAttribute('aria-hidden', 'true');
  a.append(img, dot);
  if ([...openNativeWindows.values()].includes(app.id)) a.classList.add('running');
  if (!app.icon || inflight.has(app.id)) a.classList.add('loading');
  return a;
}

const drawerEl = $('#drawer');
const drawerGrid = $('#drawerGrid');

function drawerButton() {
  const b = document.createElement('button');
  b.className = 'tile util drawer-btn';
  b.id = 'drawerBtn';
  b.setAttribute('aria-label', 'All apps');
  b.setAttribute('aria-expanded', String(dock.classList.contains('open')));
  b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 15l6-6 6 6"/></svg>';
  b.addEventListener('click', () => setDrawer(!dock.classList.contains('open')));
  return b;
}

function setDrawer(open, { focus = false } = {}) {
  if (open && state.settings.barStyle !== 'drawer') open = false;
  if (open) clearDockMag();
  dock.classList.toggle('open', open);
  drawerEl.inert = !open;
  $('#drawerBtn')?.setAttribute('aria-expanded', String(open));
  hideTip();
  if (open && focus) setTimeout(() => drawerGrid.querySelector('.tile')?.focus(), 60);
}

function renderDrawer(apps) {
  drawerGrid.innerHTML = '';
  $('#drawerTitle').textContent = `${profile().name} apps`;
  $('#drawerCount').textContent = `${apps.length} app${apps.length === 1 ? '' : 's'}`;
  for (const app of apps) {
    const item = document.createElement('div');
    item.className = 'drawer-item';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = app.name;
    item.append(tileFor(app), name);
    drawerGrid.append(item);
  }
}

function needsIcon(app) {
  if (!app.icon) return true;
  const src = app.icon.source;
  if (src === 'custom') return false;
  const stale = app.icon.kind === 'data' && Date.now() - (app.icon.at || 0) > ICON_TTL;
  const oldPipeline = (app.icon.pv || 1) < ICON_PIPELINE;
  // Try Brandfetch once for icons found before a client ID was set.
  // (App Store and site app icons still win, so those don't need it).
  const upgrade = state.settings.brandfetchId && !['brandfetch', 'appstore', 'touch', 'maskable'].includes(src) && !app.bfTriedAt;
  return stale || oldPipeline || upgrade;
}

// Ids of apps kept in a folder widget in this mode: they're shown there, not on the bar.
// App folders hold shortcuts: every app stays on the bar.
const barApps = () => profile().apps;

async function renderDock() {
  const apps = barApps();
  const { barStyle, barCount } = state.settings;
  const drawerMode = barStyle === 'drawer';
  await loadIcons(profile().apps);

  const animate = booted && !switching;
  const fromW = dock.getBoundingClientRect().width;
  const tiles = () => [...track.children, searchEl, continueEl];
  const tileKey = (el) => el.dataset.id || el.id || el.className;
  const before = animate ? measure(tiles(), tileKey) : null;

  dock.classList.toggle('style-drawer', drawerMode);
  dock.style.setProperty('--count', barCount);
  clearDockMag();
  track.innerHTML = '';
  if (!apps.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.innerHTML = 'No apps yet. Press <b>+</b> to add some';
    track.append(e);
  }
  for (const app of drawerMode ? apps.slice(0, barCount) : apps) track.append(tileFor(app));
  if (drawerMode) {
    if (apps.length) track.append(drawerButton());
    renderDrawer(apps);
  } else {
    drawerGrid.innerHTML = '';
    setDrawer(false);
  }
  if (!apps.length) setDrawer(false);
  updateArrows();
  if (animate) {
    glideDockWidth(fromW);
    play(before, tiles(), { key: tileKey });
  }
  for (const app of apps) if (needsIcon(app)) queueIcon(app);
  syncRunningTiles();
}

function refreshTile(app) {
  dock.querySelectorAll(`.tile[data-id="${CSS.escape(app.id)}"]`).forEach((old) => old.replaceWith(tileFor(app)));
}

/* ---------- icon queue (3 at a time) ---------- */

const queue = [];
let running = 0;
function queueIcon(app, opts = {}) {
  if (inflight.has(app.id)) return;
  inflight.add(app.id);
  dock.querySelectorAll(`.tile[data-id="${CSS.escape(app.id)}"]`).forEach((t) => t.classList.add('loading'));
  queue.push([app, opts]);
  pump();
}
function pump() {
  while (running < 3 && queue.length) {
    const [app, opts] = queue.shift();
    running++;
    fetchIconFor(app, opts).finally(() => { running--; inflight.delete(app.id); refreshTile(app); pump(); });
  }
}
async function fetchIconFor(app, { skipBrandfetch = false } = {}) {
  const bf = state.settings.brandfetchId;
  const recentMiss = app.bfMissAt && Date.now() - app.bfMissAt < ICON_TTL;
  if (bf) app.bfTriedAt = Date.now();
  try {
    const res = await resolveIcon(app.url, { brandfetchId: bf, skipBrandfetch: skipBrandfetch || recentMiss, name: app.name });
    await applyIcon(app, res);
  } catch (err) {
    note('icon lookup failed for', app.url, err); // it keeps its current icon
  }
}

async function applyIcon(app, res) {
  if (res.kind === 'remote') {
    app.icon = { kind: 'remote', url: res.url, source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.delete(app.id);
    await store.remove('icon:' + app.id);
  } else {
    app.icon = { kind: 'data', source: res.source, at: Date.now(), pv: ICON_PIPELINE };
    iconCache.set(app.id, res.dataUrl);
    showIcon(app.id, res.dataUrl);
    await store.set({ ['icon:' + app.id]: res.dataUrl });
  }
  if (res.source === 'brandfetch') delete app.bfMissAt;
  save();
}

/* ---------- macOS dock magnification, trackpad gestures, bounce & Option-click ---------- */

const barRow = $('.bar-row', dock);
let magRaf = 0;
let magX = null;
let magRest = null;
let magScroll0 = 0;
let tipTile = null;
function applyDockMag() {
  magRaf = 0;
  if (magX == null || reducedMotion() || dock.classList.contains('open') || dragId || !$('#menu').hidden) return;
  if (!magRest) {
    const tiles = [...barRow.querySelectorAll('.tile')];
    if (!tiles.length) return;
    dock.classList.add('mag-measure');
    tiles.forEach((t) => { t.style.removeProperty('--mag'); t.style.removeProperty('--mag-extra'); });
    dock.style.removeProperty('--mag-total');
    dock.style.removeProperty('--mag-fixed');
    magScroll0 = track.scrollLeft;
    magRest = tiles.map((el) => {
      const r = el.getBoundingClientRect();
      return { el, cx: r.left + r.width / 2, w: r.width || 54, inTrack: track.contains(el) };
    });
    dock.classList.remove('mag-measure');
  }
  const scrollDx = track.scrollLeft - magScroll0;
  const tileW = magRest[0]?.w || 54;
  const radius = tileW * 2.55;
  dock.classList.add('magnifying');
  let trackTotal = 0;
  let fixedTotal = 0;
  for (const item of magRest) {
    const cx = item.cx - (item.inTrack ? scrollDx : 0);
    const dx = Math.abs(cx - magX);
    if (dx < radius) {
      const k = dx / radius;
      const w = 0.5 * (1 + Math.cos(Math.PI * k));
      const extra = item.w * 0.46 * w;
      if (item.inTrack) trackTotal += extra;
      else fixedTotal += extra;
      item.el.style.setProperty('--mag', w.toFixed(3));
      item.el.style.setProperty('--mag-extra', extra.toFixed(1) + 'px');
      item.el.style.zIndex = String(Math.round(w * 10) + 1);
    } else {
      item.el.style.setProperty('--mag', '0');
      item.el.style.setProperty('--mag-extra', '0px');
      item.el.style.zIndex = '';
    }
  }
  dock.style.setProperty('--mag-total', trackTotal.toFixed(1) + 'px');
  dock.style.setProperty('--mag-fixed', fixedTotal.toFixed(1) + 'px');
  if (tipTile && tip.classList.contains('show')) showTip(tipTile);
}
function clearDockMag() {
  magX = null;
  magRest = null;
  cancelAnimationFrame(magRaf);
  magRaf = 0;
  dock.classList.remove('magnifying');
  dock.style.removeProperty('--mag-total');
  dock.style.removeProperty('--mag-fixed');
  barRow.querySelectorAll('.tile').forEach((t) => {
    t.style.removeProperty('--mag');
    t.style.removeProperty('--mag-extra');
    t.style.zIndex = '';
  });
}
barRow.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || reducedMotion() || dock.classList.contains('open') || dock.classList.contains('resizing') || dragId || !$('#menu').hidden) return;
  if (e.target.closest?.('#dockSep')) { clearDockMag(); return; }
  magX = e.clientX;
  if (!magRaf) magRaf = requestAnimationFrame(applyDockMag);
});
barRow.addEventListener('pointerleave', clearDockMag);
window.addEventListener('blur', clearDockMag);

/* ---------- macOS dock divider resize (drag up = larger, drag down = smaller) ---------- */
const dockSep = $('#dockSep');
if (dockSep) {
  let sepTipTimer = null;
  const showScaleTip = (pctVal) => {
    tipTile = null;
    tip.textContent = `${Math.round(pctVal)}%`;
    const r = dockSep.getBoundingClientRect();
    const wrap = tip.parentElement.getBoundingClientRect();
    const bar = dock.getBoundingClientRect();
    tip.style.left = (r.left + r.width / 2 - wrap.left) + 'px';
    tip.style.bottom = (wrap.bottom - bar.top + 12) + 'px';
    tip.classList.add('show');
  };
  const setDockScale = (val, { persist = false } = {}) => {
    state.settings.barScale = Math.round(Math.max(BAR_SCALE_MIN, Math.min(BAR_SCALE_MAX, val)));
    applyTypeStyle();
    if (persist) {
      save();
      if (sdlg.open) settingsUI.refresh();
    }
    return state.settings.barScale;
  };
  dockSep.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || dock.classList.contains('open')) return;
    e.preventDefault();
    e.stopPropagation();
    clearDockMag();
    clearTimeout(sepTipTimer);
    const pid = e.pointerId;
    const startY = e.clientY;
    const startScale = state.settings.barScale || 100;
    dock.classList.add('resizing');
    document.body.classList.add('resizing-dock');
    dockSep.setPointerCapture(pid);
    showScaleTip(startScale);
    const move = (ev) => {
      if (ev.pointerId !== pid) return;
      // Dragging up (negative dy) increases size; dragging down (positive dy) decreases size.
      const dy = startY - ev.clientY;
      const next = setDockScale(startScale + dy * 0.75);
      showScaleTip(next);
    };
    const stop = (ev) => {
      if (ev && ev.type !== 'blur' && ev.pointerId !== pid) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('blur', stop);
      dock.classList.remove('resizing');
      document.body.classList.remove('resizing-dock');
      setDockScale(state.settings.barScale, { persist: true });
      clearDockMag();
      sepTipTimer = setTimeout(hideTip, 650);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('blur', stop);
  });
  dockSep.addEventListener('dblclick', (e) => {
    e.preventDefault();
    clearTimeout(sepTipTimer);
    showScaleTip(setDockScale(100, { persist: true }));
    sepTipTimer = setTimeout(hideTip, 800);
  });
  dockSep.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Home' && e.key !== '0') return;
    e.preventDefault();
    clearTimeout(sepTipTimer);
    const cur = state.settings.barScale || 100;
    const next = (e.key === 'Home' || e.key === '0') ? 100 : cur + (e.key === 'ArrowUp' ? 5 : -5);
    showScaleTip(setDockScale(next, { persist: true }));
    sepTipTimer = setTimeout(hideTip, 900);
  });
}

function bounceTile(tile) {
  if (reducedMotion()) return;
  const img = tile.querySelector('img') || tile;
  img.animate([
    { transform: 'translateY(0)' },
    { transform: 'translateY(-14px)' },
    { transform: 'translateY(0)' },
    { transform: 'translateY(-5px)' },
    { transform: 'translateY(0)' },
  ], { duration: 480, easing: 'cubic-bezier(.3, 1.2, .4, 1)' });
}
dock.addEventListener('click', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  const app = findApp(t.dataset.id);
  if (!app) return;
  if (e.altKey) {
    e.preventDefault();
    clearDockMag();
    openEditor(app);
    return;
  }
  if (e.metaKey || e.ctrlKey || e.shiftKey) {
    bounceTile(t);
    return;
  }
  if (app.builtin === 'notes') {
    e.preventDefault();
    clearDockMag();
    bounceTile(t);
    setDrawer(false);
    openNotes();
    return;
  }
  if (state.settings.appsPopup !== false) {
    e.preventDefault();
    const originEl = t.querySelector('img') || t;
    const originRect = originEl.getBoundingClientRect();
    clearDockMag();
    bounceTile(t);
    setDrawer(false);
    if (state.settings.popupMode === 'embed') openAppPopup(app, { originEl, originRect });
    else openNativeAppPopup(app);
    return;
  }
  if (state.settings.appsNewTab) bounceTile(t);
});

/* ---------- carousel scrolling & trackpad swipe ---------- */

function updateArrows() {
  const max = track.scrollWidth - track.clientWidth;
  dock.classList.toggle('overflow-l', track.scrollLeft > 4);
  dock.classList.toggle('overflow-r', track.scrollLeft < max - 4);
}
track.addEventListener('scroll', () => { updateArrows(); if (magX != null && !magRaf) magRaf = requestAnimationFrame(applyDockMag); }, { passive: true });
window.addEventListener('resize', () => { updateArrows(); clearDockMag(); hideTip(); });
const page = () => Math.max(track.clientWidth * 0.8, 120);
$('#arrowL').addEventListener('click', () => track.scrollBy({ left: -page(), behavior: 'smooth' }));
$('#arrowR').addEventListener('click', () => track.scrollBy({ left: page(), behavior: 'smooth' }));

let swipeLock = 0;
dock.addEventListener('wheel', (e) => {
  if (state.settings.barStyle === 'drawer' && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    const now = Date.now();
    if (now > swipeLock) {
      if (!dock.classList.contains('open') && e.deltaY > 24 && profile().apps.length) {
        e.preventDefault();
        swipeLock = now + 380;
        setDrawer(true);
        return;
      }
      if (dock.classList.contains('open') && e.deltaY < -24 && drawerGrid.scrollTop <= 0) {
        e.preventDefault();
        swipeLock = now + 380;
        setDrawer(false);
        return;
      }
    }
  }
  if (track.contains(e.target) && Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
    e.preventDefault();
    track.scrollLeft += e.deltaY;
  }
}, { passive: false });

// Touch/trackpad pointer swipe up/down on the dock in Drawer mode
let swipeStartY = null;
dock.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || state.settings.barStyle !== 'drawer') return;
  swipeStartY = e.clientY;
}, { passive: true });
dock.addEventListener('pointerup', (e) => {
  if (swipeStartY == null) return;
  const dy = e.clientY - swipeStartY;
  swipeStartY = null;
  if (dy < -28 && !dock.classList.contains('open') && profile().apps.length) setDrawer(true);
  else if (dy > 28 && dock.classList.contains('open') && drawerGrid.scrollTop <= 0) setDrawer(false);
}, { passive: true });
dock.addEventListener('pointercancel', () => { swipeStartY = null; });

/* ---------- name tooltip ---------- */

function showTip(tile) {
  const app = findApp(tile.dataset.id);
  const label = app ? app.name : tile.getAttribute('aria-label');
  if (!label) return;
  tipTile = tile;
  tip.textContent = label;
  const r = tile.getBoundingClientRect();
  const wrap = tip.parentElement.getBoundingClientRect();
  tip.style.left = (r.left + r.width / 2 - wrap.left) + 'px';
  tip.style.bottom = (wrap.bottom - r.top + 10) + 'px';
  tip.classList.add('show');
}
const hideTip = () => { tipTile = null; tip.classList.remove('show'); };
const barTile = (el) => { const t = el.closest?.('.tile'); return t && !t.closest('.drawer') && !dock.classList.contains('open') ? t : null; };
dock.addEventListener('pointerover', (e) => { const t = barTile(e.target); if (t) showTip(t); else if (e.target.closest('.drawer')) hideTip(); });
dock.addEventListener('pointermove', (e) => { const t = barTile(e.target); if (t && tip.classList.contains('show')) showTip(t); });
dock.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !dock.contains(e.relatedTarget.closest?.('.tile'))) hideTip(); });
dock.addEventListener('focusin', (e) => {
  const t = e.target.closest('.tile');
  if (!t) return;
  if (barTile(t)) showTip(t); else hideTip();
  t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
dock.addEventListener('focusout', hideTip);

document.addEventListener('pointerdown', (e) => {
  if (!dock.classList.contains('open')) return;
  if (dock.contains(e.target) || $('#menu').contains(e.target) || document.querySelector('dialog[open]')) return;
  setDrawer(false);
});

/* ---------- keyboard: TV-style left/right ---------- */

function allTiles() { return [...dock.querySelectorAll('.tile')].filter((t) => !t.closest('[inert]')); }
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || !$('#menu').hidden || !$('#engineOverlay').hidden) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [role="radiogroup"], .widget, #popupLayer')) return;
  const open = dock.classList.contains('open');
  if (e.key === 'Escape' && open) { setDrawer(false); $('#drawerBtn')?.focus(); return; }
  if (e.key === 'ArrowUp' && state.settings.barStyle === 'drawer' && !open && dock.contains(document.activeElement)) {
    e.preventDefault(); setDrawer(true, { focus: true }); return;
  }
  const tiles = allTiles();
  const i = tiles.indexOf(document.activeElement);
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = i < 0 ? (step > 0 ? 0 : tiles.length - 1) : Math.min(tiles.length - 1, Math.max(0, i + step));
    tiles[next]?.focus();
  } else if ((e.key === 'Delete' || e.key === 'Backspace' || e.key.toLowerCase() === 'e') && i >= 0 && tiles[i].dataset.id) {
    e.preventDefault();
    openEditor(findApp(tiles[i].dataset.id));
  }
});

/* ---------- drag to reorder ---------- */

let dragId = null;
const clearDropMarks = () => dock.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
dock.addEventListener('dragstart', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  clearDockMag();
  dragId = t.dataset.id;
  t.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/uri-list', t.href);
  e.dataTransfer.setData('application/x-app-id', dragId); // lets an app folder widget take it
  hideTip();
});
dock.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const t = e.target.closest('.tile[data-id]');
  e.preventDefault();
  clearDropMarks();
  if (t && t.dataset.id !== dragId) {
    const r = t.getBoundingClientRect();
    t.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  }
  // auto-scroll the bar near its edges
  if (track.contains(e.target)) {
    const tr = track.getBoundingClientRect();
    if (e.clientX < tr.left + 40) track.scrollLeft -= 12;
    else if (e.clientX > tr.right - 40) track.scrollLeft += 12;
  }
});
dock.addEventListener('drop', (e) => {
  if (!dragId) return;
  e.preventDefault();
  const t = dock.querySelector('.drop-before,.drop-after');
  if (t) {
    const apps = profile().apps;
    const from = apps.findIndex((a) => a.id === dragId);
    const [moved] = apps.splice(from, 1);
    let to = apps.findIndex((a) => a.id === t.dataset.id);
    if (t.classList.contains('drop-after')) to++;
    apps.splice(to, 0, moved);
    save();
    renderDock();
  }
});
dock.addEventListener('dragend', () => {
  dragId = null;
  dock.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging'));
  clearDropMarks();
});

/* ============================ context menu ============================ */

const menu = $('#menu');
let menuApp = null;
dock.addEventListener('contextmenu', (e) => {
  const t = e.target.closest('.tile[data-id]');
  if (!t) return;
  const app = findApp(t.dataset.id);
  if (!app) return;
  e.preventDefault();
  clearDockMag();
  menuApp = app;
  const apps = barApps();
  const idx = apps.indexOf(menuApp);
  menu.querySelector('[data-act="left"]').disabled = idx <= 0;
  menu.querySelector('[data-act="right"]').disabled = idx < 0 || idx === apps.length - 1;
  const other = state.profiles.find((p) => p.id !== state.activeProfile);
  const swapBtn = menu.querySelector('[data-act="swap-mode"]');
  swapBtn.hidden = !other;
  if (other) swapBtn.textContent = `Move to ${other.name}`;
  menu.hidden = false;
  const { innerWidth: W, innerHeight: H } = window;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(e.clientX, W - mw - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(e.clientY - mh, H - mh - 8)) + 'px';
  menu.querySelector('button:not(:disabled)')?.focus();
  hideTip();
});
const closeMenu = () => { menu.hidden = true; };
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });
menu.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = [...menu.querySelectorAll('button:not(:disabled):not([hidden])')];
  const cur = items.indexOf(document.activeElement);
  if (cur < 0) return;
  e.preventDefault();
  items[(cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
});
window.addEventListener('blur', closeMenu);
menu.addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act || !menuApp) return;
  closeMenu();
  const apps = profile().apps;
  const i = apps.indexOf(menuApp);
  switch (act) {
    case 'open-new': window.open(menuApp.url, '_blank', 'noopener'); break;
    case 'edit': openEditor(menuApp); break;
    case 'refetch':
      if (menuApp.icon?.source === 'custom') menuApp.icon = null;
      delete menuApp.bfMissAt;
      queueIcon(menuApp);
      break;
    case 'left': case 'right': {
      if (i < 0) break;
      // Swap with the neighbour on the bar (skipping apps tucked in folders).
      const shown = barApps();
      const k = shown.indexOf(menuApp) + (act === 'left' ? -1 : 1);
      const j = apps.indexOf(shown[k]);
      if (j < 0) break;
      [apps[i], apps[j]] = [apps[j], apps[i]];
      save(); await renderDock();
      dock.querySelector(`.tile[data-id="${CSS.escape(menuApp.id)}"]`)?.focus();
      break;
    }
    case 'swap-mode': {
      const other = state.profiles.find((p) => p.id !== state.activeProfile);
      if (!other || i < 0) break;
      apps.splice(i, 1);
      other.apps.push(menuApp);
      save(); renderDock();
      break;
    }
    case 'remove': removeApp(menuApp); break;
  }
});

async function removeApp(app) {
  const p = profile();
  p.apps = p.apps.filter((a) => a !== app);
  iconCache.delete(app.id);
  await store.remove('icon:' + app.id);
  save();
  await renderDock();
  if (addSheet.open) { renderMyShortcuts(); renderPopular(); }
  if (sdlg.open) settingsUI.refresh();
}

/* ============================ add / edit dialog ============================ */

const dlg = $('#appDialog');
const f = {
  title: $('#appTitle'), url: $('#appUrl'), name: $('#appName'),
  prevIcon: $('#previewIcon'), prevName: $('#previewName'), prevSrc: $('#previewSrc'),
  err: $('#appError'), save: $('#appSave'), remove: $('#appRemove'),
  iconUrl: $('#iconUrl'), iconFile: $('#iconFile'), opts: $('.icon-opts'),
};
let draft = null;   // { app (existing or null), url, name, nameTouched, icon:{kind,url|dataUrl,source} }
let lookupSeq = 0;

function setPreview() {
  const img = draft.icon
    ? (draft.icon.kind === 'remote' ? draft.icon.url : draft.icon.dataUrl)
    : null;
  const spin = f.prevIcon.querySelector('.spinner');
  f.prevIcon.querySelectorAll('img').forEach((x) => x.remove());
  if (img) {
    const el = document.createElement('img');
    el.referrerPolicy = 'strict-origin-when-cross-origin';
    el.src = img;
    el.alt = '';
    f.prevIcon.prepend(el);
  }
  spin.hidden = !draft.busy;
  f.prevName.textContent = draft.name || (draft.url ? prettyName(draft.url) : 'New app');
  f.prevSrc.textContent = draft.busy ? 'Finding the best icon…'
    : draft.icon ? `Icon: ${SOURCE_LABEL[draft.icon.source] || draft.icon.source}`
      : 'Paste a link to find its icon';
  f.save.disabled = !!draft.busy || !f.url.value.trim();
}

function showError(msg) {
  f.err.textContent = msg || '';
  f.err.hidden = !msg;
}

function openEditor(app = null) {
  const isNotes = app?.builtin === 'notes';
  draft = {
    app,
    url: isNotes ? NOTES_URL : (app?.url || ''),
    name: app?.name || '',
    nameTouched: !!app,
    icon: app
      ? (isNotes && app.icon?.kind !== 'data'
        ? { kind: 'builtin', source: 'custom', dataUrl: NOTES_ICON }
        : app.icon?.kind === 'remote' ? { ...app.icon } : app.icon ? { ...app.icon, dataUrl: iconCache.get(app.id) } : null)
      : null,
    busy: false,
  };
  f.title.textContent = app ? 'Edit shortcut' : 'Add a shortcut';
  f.save.textContent = app ? 'Save' : 'Add';
  f.remove.hidden = !app;
  f.url.disabled = isNotes;
  f.url.required = !isNotes;
  f.url.value = isNotes ? 'Built-in Notes' : draft.url;
  f.name.value = draft.name;
  f.iconUrl.value = '';
  f.opts.open = false;
  $('#iconAutoBtn').hidden = isNotes;
  showError('');
  setPreview();
  dlg.showModal();
  (app ? f.name : f.url).focus();
  if (app?.icon?.kind === 'data' && !iconCache.has(app.id)) {
    loadIcons([app]).then(() => {
      if (dlg.open && draft?.app === app && iconCache.has(app.id)) {
        draft.icon = { ...app.icon, dataUrl: iconCache.get(app.id) };
        setPreview();
      }
    });
  }
}

async function lookup() {
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { if (f.url.value.trim()) showError(e.message); return; }
  showError('');
  if (url === draft.url && draft.icon) return;
  draft.url = url;
  const seq = ++lookupSeq;
  draft.busy = true;
  draft.icon = null;
  if (!draft.nameTouched) { draft.name = prettyName(url); f.name.value = draft.name; }
  setPreview();
  try {
    const page = await scanPage(url);
    if (seq !== lookupSeq) return;
    if (!draft.nameTouched && page.name) { draft.name = page.name; f.name.value = page.name; }
    const res = await resolveIcon(url, { brandfetchId: state.settings.brandfetchId, page, name: draft.name });
    if (seq !== lookupSeq) return;
    draft.icon = res;
  } finally {
    if (seq === lookupSeq) { draft.busy = false; setPreview(); }
  }
}

let urlTimer;
f.url.addEventListener('input', () => {
  f.save.disabled = !!draft.busy || !f.url.value.trim();
  clearTimeout(urlTimer);
  urlTimer = setTimeout(lookup, 650);
});
f.url.addEventListener('blur', () => { if (!dlg.open) return; clearTimeout(urlTimer); lookup(); });
f.url.addEventListener('paste', () => { clearTimeout(urlTimer); setTimeout(lookup, 0); });
f.name.addEventListener('input', () => { draft.nameTouched = true; draft.name = f.name.value.trim(); setPreview(); });

async function withBusy(fn) {
  draft.busy = true; setPreview(); showError('');
  const seq = ++lookupSeq;
  try {
    const res = await fn();
    if (seq === lookupSeq) draft.icon = res;
  } catch (e) {
    showError(e.message || 'That image could not be loaded');
  } finally {
    if (seq === lookupSeq) { draft.busy = false; setPreview(); }
  }
}
$('#iconUrlBtn').addEventListener('click', () => withBusy(() => iconFromImageUrl(f.iconUrl.value)));
f.iconUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#iconUrlBtn').click(); } });
f.iconFile.addEventListener('change', () => { const file = f.iconFile.files[0]; f.iconFile.value = ''; withBusy(() => iconFromFile(file)); });
$('#iconAutoBtn').addEventListener('click', () => {
  let url;
  try { url = normalizeUrl(f.url.value); } catch (e) { showError(e.message); return; }
  draft.url = url;
  withBusy(() => resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name: draft.name }));
});

$('#appCancel').addEventListener('click', () => { dlg.close(); });
dlg.addEventListener('close', () => { clearTimeout(urlTimer); lookupSeq++; draft.busy = false; });
f.remove.addEventListener('click', () => { if (draft.app) removeApp(draft.app); dlg.close(); });

$('#appForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const isNotes = draft.app?.builtin === 'notes';
  let url = NOTES_URL;
  if (!isNotes) {
    try { url = normalizeUrl(f.url.value); } catch (err) { showError(err.message); return; }
  }
  if (draft.busy) return;
  const name = (f.name.value.trim() || draft.name || (isNotes ? 'Notes' : prettyName(url))).slice(0, 28);
  const app = draft.app || { id: uid() };
  app.name = name;
  app.url = url;
  if (isNotes && draft.icon?.kind === 'builtin') {
    app.icon = { kind: 'builtin', source: 'custom' };
    iconCache.delete(app.id);
    await store.remove('icon:' + app.id);
  } else if (draft.icon && (draft.icon.kind === 'remote' || draft.icon.dataUrl)) {
    await applyIcon(app, draft.icon);
  } else {
    app.icon = null; // found in the background after saving
  }
  if (!draft.app) profile().apps.push(app);
  save();
  dlg.close();
  await renderDock();
  if (addSheet.open) { renderMyShortcuts(); renderPopular(); }
  if (sdlg.open) settingsUI.refresh();
  const tile = track.querySelector(`[data-id="${CSS.escape(app.id)}"]`);
  tile?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
});
/* ============================ + menu (apps / widgets) ============================ */

// Popular picks. Chill leans to watching and social, Work to tools.
const POPULAR = {
  chill: [
    ['YouTube', 'https://www.youtube.com/'], ['Netflix', 'https://www.netflix.com/'], ['Prime Video', 'https://www.primevideo.com/'],
    ['Spotify', 'https://open.spotify.com/'], ['Instagram', 'https://www.instagram.com/'], ['WhatsApp', 'https://web.whatsapp.com/'],
    ['YouTube Music', 'https://music.youtube.com/'], ['X', 'https://x.com/'], ['Reddit', 'https://www.reddit.com/'],
    ['Twitch', 'https://www.twitch.tv/'], ['Disney+', 'https://www.disneyplus.com/'], ['JioHotstar', 'https://www.hotstar.com/'],
    ['Crunchyroll', 'https://www.crunchyroll.com/'], ['Apple TV', 'https://tv.apple.com/'], ['Pinterest', 'https://www.pinterest.com/'],
  ],
  work: [
    ['Gmail', 'https://mail.google.com/'], ['Calendar', 'https://calendar.google.com/'], ['Drive', 'https://drive.google.com/'],
    ['Docs', 'https://docs.google.com/'], ['Sheets', 'https://sheets.google.com/'], ['Notion', 'https://www.notion.so/'],
    ['Slack', 'https://app.slack.com/'], ['GitHub', 'https://github.com/'], ['Figma', 'https://www.figma.com/'],
    ['Claude', 'https://claude.ai/'], ['ChatGPT', 'https://chatgpt.com/'], ['LinkedIn', 'https://www.linkedin.com/'],
    ['Outlook', 'https://outlook.office.com/'], ['Teams', 'https://teams.microsoft.com/'], ['Zoom', 'https://app.zoom.us/'],
    ['Canva', 'https://www.canva.com/'], ['Trello', 'https://trello.com/'],
    ['Google Meet', 'https://meet.google.com/'], ['Gemini', 'https://gemini.google.com/'], ['Perplexity', 'https://www.perplexity.ai/'],
    ['Jira', 'https://www.atlassian.com/software/jira'], ['Asana', 'https://app.asana.com/'], ['Linear', 'https://linear.app/'],
    ['Miro', 'https://miro.com/'], ['Dropbox', 'https://www.dropbox.com/'], ['Airtable', 'https://airtable.com/'],
    ['ClickUp', 'https://app.clickup.com/'], ['Google Keep', 'https://keep.google.com/'], ['Microsoft 365', 'https://www.office.com/'],
    ['Stack Overflow', 'https://stackoverflow.com/'], ['Discord', 'https://discord.com/app'], ['Todoist', 'https://app.todoist.com/'],
  ],
};
const addSheet = $('#addSheet');
let popSet = 'chill';
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function openAddSheet(tab = 'apps') {
  setDrawer(false);
  closeSettings();
  popSet = state.activeProfile === 'work' ? 'work' : 'chill';
  showAddTab(tab);
  renderMyShortcuts();
  renderPopular();
  renderWidgetCards();
  addSheet.showModal();
}

const EDIT_ICO = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const DEL_ICO = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
function renderMyShortcuts() {
  const wrap = $('#asMine'), list = $('#asMineList');
  if (!wrap || !list) return;
  const apps = profile().apps;
  wrap.hidden = !apps.length;
  if (!apps.length) { list.innerHTML = ''; return; }
  list.replaceChildren(...apps.map((app) => {
    const slot = document.createElement('div');
    slot.className = 'as-mine-slot';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'as-mine-edit';
    edit.title = `Edit ${app.name}`;
    edit.setAttribute('aria-label', `Edit ${app.name}`);
    const img = document.createElement('img');
    img.alt = '';
    img.dataset.appIcon = app.id;
    img.src = iconSrc(app);
    const nm = document.createElement('span');
    nm.textContent = app.name;
    edit.append(img, nm);
    edit.insertAdjacentHTML('beforeend', EDIT_ICO);
    edit.addEventListener('click', () => openEditor(app));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'as-mine-del';
    del.title = `Remove ${app.name}`;
    del.setAttribute('aria-label', `Remove ${app.name}`);
    del.innerHTML = DEL_ICO;
    del.addEventListener('click', () => removeApp(app));
    slot.append(edit, del);
    return slot;
  }));
}
function showAddTab(tab) {
  addSheet.querySelectorAll('#addTabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  addSheet.querySelectorAll('.as-pane').forEach((p) => {
    const was = p.hidden;
    p.hidden = p.dataset.pane !== tab;
    if (was && !p.hidden && !reducedMotion()) p.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
addSheet.querySelectorAll('#addTabs button').forEach((b) => b.addEventListener('click', () => showAddTab(b.dataset.tab)));
$('#addTabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const tabs = [...addSheet.querySelectorAll('#addTabs button')];
  const cur = tabs.indexOf(document.activeElement);
  if (cur < 0) return;
  e.preventDefault();
  const next = tabs[(cur + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.focus();
  showAddTab(next.dataset.tab);
});
$('#addClose').addEventListener('click', () => addSheet.close());
addSheet.addEventListener('click', (e) => { if (e.target === addSheet) addSheet.close(); }); // click on the backdrop
addSheet.addEventListener('close', () => { quick.seq++; resetQuick(); });

/* ---------- popular-pick icons: found like bar icons, cached briefly ---------- */
// Kept for two weeks then dropped; an icon moves to the app itself once it's added.
const POP_KEY = 'popicons';
const POP_TTL = 1000 * 60 * 60 * 24 * 14;
let popIcons = null;
let popSaveTimer;
const popQueue = [];
let popRunning = 0;
async function loadPopIcons() {
  if (popIcons) return popIcons;
  const all = (await store.get(POP_KEY))[POP_KEY] || {};
  popIcons = {};
  for (const [host, v] of Object.entries(all)) if (Date.now() - v.at < POP_TTL) popIcons[host] = v;
  if (Object.keys(popIcons).length !== Object.keys(all).length) savePopIcons();
  return popIcons;
}
function savePopIcons() {
  clearTimeout(popSaveTimer);
  popSaveTimer = setTimeout(() => store.set({ [POP_KEY]: popIcons }), 400);
}
const popSrc = (icon) => (icon.kind === 'remote' ? icon.url : icon.dataUrl);
// A saved pick is reusable once it has a plain icon (nothing drawn behind it).
const popFresh = (v) => v && Date.now() - v.at < POP_TTL && (v.icon?.kind === 'remote' || !!v.bare);
const popPending = new Set();
function queuePopIcon(name, url, host) {
  if (popPending.has(host)) return;
  popPending.add(host);
  popQueue.push([name, url, host]);
  pumpPop();
}
function pumpPop() {
  while (popRunning < 3 && popQueue.length) {
    const [name, url, host] = popQueue.shift();
    if (popFresh(popIcons[host])) { popPending.delete(host); continue; }
    popRunning++;
    resolveIcon(url, { brandfetchId: state.settings.brandfetchId, name, withBare: true })
      .then((res) => {
        if (res.source === 'letter') return;
        const { bare, ...icon } = res;
        popIcons[host] = { at: Date.now(), icon, bare: bare || '' };
        savePopIcons();
        const img = $('#popGrid').querySelector(`[data-host="${host}"] img`);
        if (img) { img.src = bare || popSrc(icon); img.parentElement.classList.add('full'); }
      })
      .catch(() => {})
      .finally(() => { popRunning--; popPending.delete(host); pumpPop(); });
  }
}

/* ---------- add a link, right in the sheet ---------- */
const quick = { seq: 0, url: '', icon: null, custom: false, busy: false, nameTouched: false };
const qUrl = $('#asUrl'), qName = $('#asName'), qBtn = $('#asAddBtn'), qIcon = $('#asAddIcon'), qNote = $('#asAddNote');
const ICON_SVG = qIcon.innerHTML;
function drawQuick(note) {
  qIcon.innerHTML = quick.busy && !quick.custom ? '<span class="spinner"></span>' : quick.icon ? '' : ICON_SVG;
  if (quick.icon && !(quick.busy && !quick.custom)) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = popSrc(quick.icon);
    qIcon.append(img);
  }
  qIcon.classList.toggle('full', !!quick.icon);
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  const text = note || (quick.busy && !quick.custom ? 'Finding an icon…' : '');
  qNote.textContent = text;
  qNote.classList.toggle('error', !!note);
}
function resetQuick() {
  Object.assign(quick, { url: '', icon: null, custom: false, busy: false, nameTouched: false });
  qUrl.value = qName.value = '';
  $('#asIconUrl').value = '';
  closeIconMenu();
  drawQuick();
}
async function withQuick(fn) {
  const seq = ++quick.seq;
  quick.busy = true;
  drawQuick();
  let err = '';
  try {
    const icon = await fn();
    if (seq === quick.seq) { quick.icon = icon; quick.custom = true; }
  } catch (e) {
    err = e.message || 'That image could not be loaded';
  } finally {
    if (seq === quick.seq) { quick.busy = false; drawQuick(err); }
  }
}
async function quickLookup() {
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (e) { if (qUrl.value.trim()) drawQuick(e.message); return; }
  if (url === quick.url && (quick.icon || quick.busy)) return;
  const seq = ++quick.seq;
  quick.url = url;
  quick.busy = !quick.custom;
  if (!quick.custom) quick.icon = null;
  if (!quick.nameTouched) qName.value = prettyName(url);
  drawQuick();
  try {
    const page = await scanPage(url);
    if (seq !== quick.seq) return;
    if (!quick.nameTouched && page.name) qName.value = page.name.slice(0, 28);
    const icon = quick.custom ? null : await resolveIcon(url, { brandfetchId: state.settings.brandfetchId, page, name: qName.value });
    if (seq !== quick.seq) return;
    if (!quick.custom && icon) quick.icon = icon;
  } finally {
    if (seq === quick.seq) { quick.busy = false; drawQuick(); }
  }
}
let quickTimer;
qUrl.addEventListener('input', () => {
  qBtn.disabled = quick.busy || !qUrl.value.trim();
  clearTimeout(quickTimer);
  quickTimer = setTimeout(quickLookup, 650);
});
qUrl.addEventListener('paste', () => { clearTimeout(quickTimer); setTimeout(quickLookup, 0); });
qUrl.addEventListener('blur', () => { clearTimeout(quickTimer); quickLookup(); });
qName.addEventListener('input', () => { quick.nameTouched = true; });
const iconMenu = $('#asIconMenu');
function closeIconMenu() {
  iconMenu.hidden = true;
  $('#asIconUrlRow').hidden = true;
  qIcon.setAttribute('aria-expanded', 'false');
}
function openIconMenu() {
  iconMenu.hidden = false;
  qIcon.setAttribute('aria-expanded', 'true');
  // The sheet clips anything past its edge, and the button sits at the bottom, so the menu opens upward.
  const d = addSheet.getBoundingClientRect();
  const b = qIcon.getBoundingClientRect();
  const mw = iconMenu.offsetWidth, mh = iconMenu.offsetHeight;
  iconMenu.style.left = Math.max(8, Math.min(b.left - d.left, d.width - mw - 8)) + 'px';
  const above = b.top - d.top - 6 - mh;
  iconMenu.style.top = (above >= 8 ? above : b.bottom - d.top + 6) + 'px';
}
qIcon.addEventListener('click', () => (iconMenu.hidden ? openIconMenu() : closeIconMenu()));
document.addEventListener('pointerdown', (e) => {
  if (!iconMenu.hidden && !iconMenu.contains(e.target) && !qIcon.contains(e.target)) closeIconMenu();
});
addSheet.addEventListener('cancel', (e) => { if (!iconMenu.hidden) { e.preventDefault(); closeIconMenu(); } });
$('#asIconFileBtn').addEventListener('click', () => { closeIconMenu(); $('#asIconFile').click(); });
$('#asIconFile').addEventListener('change', () => {
  const file = $('#asIconFile').files[0];
  $('#asIconFile').value = '';
  if (file) withQuick(() => iconFromFile(file));
});
$('#asIconLink').addEventListener('click', () => {
  $('#asIconUrlRow').hidden = false;
  openIconMenu();
  $('#asIconUrl').focus();
});
$('#asIconUrlBtn').addEventListener('click', () => {
  closeIconMenu();
  withQuick(() => iconFromImageUrl($('#asIconUrl').value));
});
$('#asIconUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#asIconUrlBtn').click(); } });
$('#asAdd').addEventListener('submit', async (e) => {
  e.preventDefault();
  let url;
  try { url = normalizeUrl(qUrl.value); } catch (err) { drawQuick(err.message); return; }
  if (quick.busy) return;
  const app = { id: uid(), name: (qName.value.trim() || prettyName(url)).slice(0, 28), url, icon: null };
  if (quick.icon && (quick.custom || quick.url === url)) await applyIcon(app, quick.icon);
  profile().apps.push(app);
  save();
  resetQuick();
  drawQuick(`${app.name} added`);
  qNote.classList.remove('error');
  renderMyShortcuts();
  renderPopular();
  await renderDock();
});

async function renderPopular({ fan = false } = {}) {
  const sets = $('#popSets');
  sets.innerHTML = '';
  for (const [id, label] of [['chill', 'Chill picks'], ['work', 'Work picks']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-checked', String(popSet === id));
    b.addEventListener('click', () => { if (popSet === id) return; popSet = id; renderPopular({ fan: true }); });
    sets.append(b);
  }
  $('#popTitle').textContent = modesOn() ? `Popular apps · adding to ${profile().name}` : 'Popular apps';
  const have = new Map(profile().apps.map((a) => [hostOf(a.url), a]));
  const cache = await loadPopIcons();
  const grid = $('#popGrid');
  grid.innerHTML = '';
  grid.append(notesPopItem());
  for (const [name, url] of POPULAR[popSet]) {
    const host = hostOf(url);
    const mine = have.get(host);
    const saved = cache[host];
    const hit = saved?.bare ? { kind: 'data', dataUrl: saved.bare }
      : mine?.icon ? { kind: 'remote', url: iconSrc(mine) } : saved?.icon;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.host = host;
    b.className = 'pop-item' + (have.has(host) ? ' added' : '');
    b.title = have.has(host) ? `Remove ${name} from your bar` : `Add ${name}`;
    b.setAttribute('aria-pressed', String(have.has(host)));
    b.innerHTML = `<span class="pop-icon${hit ? ' full' : ''}"><img alt=""></span><span class="pop-name"></span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
    b.querySelector('.pop-name').textContent = name;
    const img = b.querySelector('img');
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.src = hit ? popSrc(hit) : `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
    img.onerror = () => { img.onerror = null; img.parentElement.classList.add('full'); img.src = letterTile(name); };
    if (!popFresh(saved)) queuePopIcon(name, url, host);
    b.addEventListener('click', async () => {
      if (b.dataset.busy) return;
      b.dataset.busy = '1';
      try {
        if (b.classList.contains('added')) {
          // Ticked: untick to take it off the bar.
          const p = profile();
          p.apps = p.apps.filter((a) => hostOf(a.url) !== host);
          popAnim(b, false);
          b.classList.remove('added');
          b.title = `Add ${name}`;
          b.setAttribute('aria-pressed', 'false');
          save();
          await renderDock();
          renderMyShortcuts();
          return;
        }
        const app = { id: uid(), name, url, icon: null };
        const cached = popIcons[host]?.icon;
        if (cached) await applyIcon(app, cached);
        profile().apps.push(app);
        popAnim(b, true);
        b.classList.add('added');
        b.title = `Remove ${name} from your bar`;
        b.setAttribute('aria-pressed', 'true');
        save();
        await renderDock();          // without a cached icon it's looked up in the background
        renderMyShortcuts();
      } finally {
        delete b.dataset.busy;
      }
    });
    grid.append(b);
  }
  // Switching between Chill and Work picks: the new ones fan in.
  if (fan && !reducedMotion()) [...grid.children].forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateY(10px) scale(.94)' }, { opacity: 1, transform: 'none' }],
    { duration: 380, delay: Math.min(i, 18) * 18, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
}

// Adding pops the icon up; removing gives it a little squash.
function popAnim(b, added) {
  if (reducedMotion()) return;
  const icon = b.querySelector('.pop-icon');
  icon.animate(added
    ? [{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(.86)' }, { transform: 'scale(1)' }],
  { duration: added ? 420 : 300, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

// "Notes" in the add sheet: ticked when it's on the bar; tap to add it back or take it off.
function notesPopItem() {
  const b = document.createElement('button');
  b.type = 'button';
  const sync = () => {
    const on = profile().apps.some((a) => a.builtin === 'notes');
    b.className = 'pop-item builtin' + (on ? ' added' : '');
    b.title = on ? 'Remove Notes from your bar' : 'Add Notes';
    b.setAttribute('aria-pressed', String(on));
  };
  b.innerHTML = `<span class="pop-icon full"><img alt="" src="${NOTES_ICON}"></span><span class="pop-name">Notes</span><span class="pop-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
  b.addEventListener('click', async () => {
    const apps = profile().apps;
    const i = apps.findIndex((a) => a.builtin === 'notes');
    if (i >= 0) apps.splice(i, 1); else apps.push(notesApp());
    popAnim(b, i < 0);
    sync();
    save();
    await renderDock();
    renderMyShortcuts();
  });
  sync();
  return b;
}

function renderWidgetCards() {
  const box = $('#widgetCards');
  box.innerHTML = '';
  for (const [type, t] of Object.entries(WIDGET_TYPES)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'widget-card';
    card.innerHTML = '<span class="wc-name"></span><span class="wc-desc"></span>';
    card.querySelector('.wc-name').textContent = t.name;
    card.querySelector('.wc-desc').textContent = t.description;
    card.addEventListener('click', async () => {
      if (!reducedMotion()) await card.animate([{ transform: 'scale(1)' }, { transform: 'scale(.95)' }, { transform: 'scale(1.02)' }], { duration: 220, easing: 'cubic-bezier(.3,1.4,.5,1)' }).finished.catch(() => {});
      addSheet.close();
      if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
      widgets.add(type);
    });
    box.append(card);
  }
}

$('#addBtn').addEventListener('click', () => openAddSheet());

/* ============================ settings ============================ */

const sdlg = $('#settingsDialog');
const ICON = {
  widgets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/></svg>',
  wallpaper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18l6-8 4 5 2.5-3L21 18z"/><circle cx="16.5" cy="7" r="1.6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5"/></svg>',
  bar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="14" width="18" height="6" rx="2.5"/><rect x="5" y="4" width="5" height="5" rx="1.5"/><rect x="14" y="4" width="5" height="5" rx="1.5"/></svg>',
  watch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M10 9l4 2-4 2z" fill="currentColor"/><path d="M8 20h8" stroke-linecap="round"/></svg>',
  weather: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8.5" cy="8" r="3"/><path d="M8.5 2.5v1M3 8h1M4.6 4.1l.7.7"/><path d="M8 19h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8 19z"/></svg>',
  modes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="16" cy="12" r="3" fill="currentColor"/></svg>',
  about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/></svg>',
};
const pct = (v) => `${v}%`;
const typeSlider = (key, label, min, max, step, format) => ({
  type: 'slider', key, label, min, max, step, format, onChange: () => applyTypeStyle(),
});

// ---- The settings, by section. Add new settings here. ----
const SETTINGS = [
  {
    id: 'wallpaper',
    title: 'Wallpaper',
    icon: ICON.wallpaper,
    summary: () => `${modesOn() ? profile().name + ': ' : ''}${currentWallRec?.name || BUILTINS[profile().wallpaper]?.name || 'Mountains'}${state.settings.wallBlur ? ' · blurred' : ''}`,
    items: [
      {
        type: 'custom',
        render: (el) => { el.innerHTML = '<div class="s-hint wall-for" id="wallFor"></div><div class="wall-grid" id="wallGrid"></div>'; },
        refresh: () => { $('#wallFor').textContent = modesOn() ? `Wallpaper for ${profile().name} mode` : 'Wallpaper'; renderWallGrid(); },
      },
      {
        type: 'custom',
        render: (el) => {
          // A drop-down: the name and its state; the description and buttons open below it.
          el.innerHTML = `<details class="engine-dd">
            <summary><span class="s-title">3D Wallpaper Engine</span><span class="engine-state" id="engineState"></span>
              <svg class="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg></summary>
            <div class="engine-body">
              <p class="engine-desc" id="engineSub"></p>
              <div class="engine-progress" id="engineProg" hidden><span></span></div>
              <div class="engine-btns" id="engineActions"></div>
            </div></details>`;
        },
        refresh: () => renderEngineRow(),
      },
      { type: 'slider', key: 'wallBlur', label: 'Wallpaper blur', advanced: true, min: 0, max: 20, step: 1, format: (v) => (+v ? String(v) : 'Off'), onChange: () => applyTypeStyle() },
    ],
  },
  {
    id: 'clock',
    title: 'Clock',
    icon: ICON.clock,
    summary: () => (state.settings.clockMini ? 'Small, in the top bar' : `At ${currentClockTop()}% · ${state.settings.clockScale}% size`) + ` · ${state.settings.clock24 ? '24' : '12'}-hour`,
    items: [
      // Everyday: Position, Size, 24-hour time. Advanced adds Weight, Fade, Colour and the rest.
      {
        type: 'slider', label: 'Position', hint: 'Saved with this wallpaper, along with the rest of the clock', min: 2, max: 80, step: 0.5, format: pct,
        get: currentClockTop, set: setClockTop, off: () => !!state.settings.clockMini,
      },
      { ...typeSlider('clockScale', 'Size', CLOCK_SCALE_MIN, CLOCK_SCALE_MAX, 1, pct), off: () => !!state.settings.clockMini },
      { ...typeSlider('clockWeight', 'Weight', 200, 700, 1), advanced: true, off: () => !!state.settings.clockMini },
      {
        type: 'slider', label: 'Fade', hint: 'Fades out toward the bottom, into the scene', advanced: true, min: 0, max: 100, step: 5, format: (v) => (+v ? v + '%' : 'Off'),
        get: () => state.settings.clockFade ?? 0, set: (v) => { state.settings.clockFade = +v; applyClockColor(); save(); },
        off: () => !!state.settings.clockMini,
      },
      { type: 'custom', advanced: true, render: renderClockColors, refresh: (el) => { if (!el.contains(document.activeElement)) renderClockColors(el); } },
      {
        type: 'toggle', key: 'clock24', label: '24-hour time',
        hint: () => (state.settings.clock24 ? 'Like 15:45, here and in widgets and weather' : 'Off: 12-hour with AM/PM everywhere'),
        onChange: (v) => { setClock24(v); lastMinute = ''; tick(); widgets.reset(); },
      },
      {
        type: 'toggle', label: 'Show seconds',
        hint: 'Live animated seconds beside the clock',
        get: () => state.settings.clockSec !== false,
        set: (v) => { state.settings.clockSec = v; save(); },
        onChange: () => { lastMinute = ''; tick(); },
      },
      {
        type: 'toggle', label: 'Show date', advanced: true, hint: 'The day and date above the time',
        get: () => state.settings.showDate !== false, set: (v) => { state.settings.showDate = v; save(); }, onChange: () => applyTypeStyle(),
      },
      { ...typeSlider('dateScale', 'Date size', SUB_SCALE_MIN, SUB_SCALE_MAX, 1, pct), off: () => !!state.settings.clockMini || state.settings.showDate === false },
      {
        type: 'toggle', key: 'clockMini', label: 'Small, in the top bar', advanced: true,
        hint: 'In line with the mode switch',
        onChange: () => { applyTypeStyle(); settingsUI.refresh(); },
      },
      { type: 'buttons', buttons: [{ label: 'Reset clock', onClick: resetClock }] },
    ],
  },
  {
    id: 'search',
    title: 'Search',
    icon: ICON.search,
    summary: () => (!searchShown() ? (modesOn() ? `Off in ${profile().name}` : 'Off') : `${(ENGINES.find((e) => e.id === state.settings.searchEngine) || ENGINES[0]).name}${state.settings.searchApps === false ? '' : ' · finds your apps too'}`),
    items: [
      {
        type: 'toggle', label: 'Show search bar',
        hint: () => (modesOn() ? `Just for ${profile().name} mode` : ''),
        get: () => searchShown(), set: (v) => { profile().showSearch = v; save(); },
        onChange: () => applySearchOn(),
      },
      {
        type: 'custom', when: () => searchShown(),
        render: (el) => { el.innerHTML = '<div class="s-label"><div class="s-title">Search with</div><div class="s-hint">You can also pick it in the search bar</div></div><select class="s-select" id="engineSelect" aria-label="Search with"></select>'; el.querySelector('select').addEventListener('change', (e) => { state.settings.searchEngine = e.target.value; save(); searchUI.refresh(); settingsUI.refresh(); }); },
        refresh: () => {
          const sel = $('#engineSelect');
          if (!sel.options.length) for (const e of ENGINES) sel.add(new Option(e.name, e.id));
          sel.value = state.settings.searchEngine || 'google';
        },
      },
      {
        type: 'toggle', label: 'Remember last service', advanced: true, when: () => searchShown(),
        hint: () => (state.settings.searchRemember === false ? 'Each new tab starts with the service above' : 'The one you pick in the search bar becomes the default'),
        get: () => state.settings.searchRemember !== false, set: (v) => { state.settings.searchRemember = v; save(); },
      },
      {
        type: 'toggle', label: 'Find my apps', advanced: true, when: () => searchShown(),
        hint: 'Show your apps that match as you type',
        get: () => state.settings.searchApps !== false, set: (v) => { state.settings.searchApps = v; save(); }, onChange: () => searchUI.refresh(),
      },
      {
        type: 'segment', label: 'Open in', advanced: true, when: () => searchShown(),
        options: [{ value: false, label: 'Same tab' }, { value: true, label: 'New tab' }],
        get: () => !!state.settings.searchNewTab, set: (v) => { state.settings.searchNewTab = v; save(); },
      },
      {
        type: 'toggle', label: 'Start typing anywhere', advanced: true, when: () => searchShown(),
        hint: 'Typing on the page jumps into search. / always works',
        get: () => state.settings.searchAnywhere !== false, set: (v) => { state.settings.searchAnywhere = v; save(); },
      },
      {
        type: 'toggle', label: 'Keyboard hints', advanced: true, when: () => searchShown(),
        hint: 'The Enter / Shift + Enter line under the search bar',
        get: () => state.settings.searchHints !== false, set: (v) => { state.settings.searchHints = v; save(); }, onChange: () => searchUI.refresh(),
      },
    ],
  },
  {
    id: 'appbar',
    title: 'App bar',
    icon: ICON.bar,
    summary: () => `${state.settings.barStyle === 'drawer' ? 'Drawer' : 'Bar'} · ${state.settings.barCount} icons · ${state.settings.barScale}% size`,
    items: [
      {
        type: 'custom',
        render: (el) => {
          el.innerHTML = '<div class="s-label"><div class="s-title">Bottom shortcuts</div><div class="s-hint">Edit, reorder or remove shortcuts in this mode</div></div><div class="bar-apps" id="barAppsList"></div>';
        },
        refresh: () => renderBarShortcuts(),
      },
      {
        type: 'segment', key: 'barStyle', label: 'Style',
        hint: () => (state.settings.barStyle === 'drawer' ? 'First apps in the bar, the arrow opens the rest' : 'Scrolls sideways when apps don’t fit'),
        options: [{ value: 'bar', label: 'Bar' }, { value: 'drawer', label: 'Drawer' }],
        onChange: () => renderDock(),
      },
      { type: 'slider', key: 'barScale', label: 'Bar size', min: BAR_SCALE_MIN, max: BAR_SCALE_MAX, step: 1, format: pct, onChange: () => applyTypeStyle() },
      { type: 'slider', key: 'barCount', label: 'Icons shown', min: 3, max: 16, step: 1, advanced: true, onChange: () => renderDock() },
      {
        type: 'toggle', label: 'Open shortcuts in popup',
        hint: 'Opens dock apps in a floating popup window',
        get: () => state.settings.appsPopup !== false,
        set: (v) => { state.settings.appsPopup = v; save(); },
      },
      {
        type: 'segment', key: 'popupMode', label: 'Popup type',
        hint: () => (state.settings.popupMode === 'embed'
          ? 'Animated inside this tab (blocked by strict sites like IRCTC)'
          : state.settings.popupMode === 'popup'
            ? 'Compact Chrome popup without tab bar — works on every website'
            : 'Floating Chrome window with full tab bar & URL bar — works on every website'),
        options: [{ value: 'window', label: 'Chrome tab' }, { value: 'popup', label: 'Minimal' }, { value: 'embed', label: 'In-page' }],
        onChange: () => {},
      },
      {
        type: 'toggle', key: 'appsNewTab', label: 'Open apps in a new tab', advanced: true,
        hint: 'Keeps this page open behind them', onChange: () => renderDock(),
      },
      {
        type: 'text', key: 'brandfetchId', label: 'Brandfetch client ID', advanced: true,
        placeholder: 'Optional',
        hint: 'Extra icon source. Free ID at developers.brandfetch.com',
        onChange: () => {
          for (const p of state.profiles) for (const a of p.apps) { delete a.bfTriedAt; delete a.bfMissAt; }
          renderDock();
        },
      },
      {
        type: 'buttons', label: 'App icons', hint: 'Look up every icon in this mode again', advanced: true,
        buttons: [{
          label: 'Refresh icons',
          onClick: (btn) => {
            for (const a of profile().apps) { if (a.icon?.source === 'custom') continue; delete a.bfMissAt; queueIcon(a); }
            btn.textContent = 'Refreshing…';
            setTimeout(() => { btn.textContent = 'Refresh icons'; }, 1500);
          },
        }],
      },
    ],
  },
  {
    id: 'widgets',
    title: 'Widgets',
    icon: ICON.widgets,
    advanced: true,
    summary: () => (state.settings.widgetsFree ? 'Move freely' : 'Snap to grid'),
    items: [
      {
        type: 'toggle', key: 'widgetsFree', label: 'Move widgets freely',
        hint: () => (state.settings.widgetsFree ? 'Widgets stay exactly where you drop them' : 'Widgets snap to an invisible grid that shows while you move them'),
        onChange: () => widgets.render(),
      },
    ],
  },
  {
    id: 'watching',
    title: 'Keep watching',
    icon: ICON.watch,
    summary: () => {
      if (!watchShown()) return modesOn() ? `Off in ${profile().name}` : 'Off';
      const on = WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false).map((svc) => svc.name);
      return on.length ? on.join(', ') : 'Off';
    },
    items: [
      {
        type: 'toggle', label: 'Show Keep watching',
        hint: () => (modesOn() ? `Just for ${profile().name} mode` : 'Pick up shows where you left off'),
        get: () => watchShown(),
        set: (v) => {
          // Keep watching takes room from the bottom of the widget area: refuse while widgets fill it.
          if (v && !roomForWatch()) {
            uiAlert({ title: 'No room for Keep watching', message: 'Your widgets fill the space Keep watching needs. Remove some widgets to turn on Keep watching.' });
            return;
          }
          profile().showWatch = v; save();
        },
        onChange: () => renderContinue(),
      },
    ].concat(WATCH_SERVICES.map((svc) => ({
      type: 'toggle', key: svc.setting, label: svc.name, advanced: true, when: () => watchShown(),
      hint: {
        prime: 'Your last show with time left',
        netflix: 'Artwork appears once you’ve browsed Netflix in this browser',
        hotstar: 'Best effort: JioHotstar’s pages change often',
      }[svc.id],
      onChange: async (on) => { if (!on) await store.remove(watchKey(svc.id)); renderContinue(); },
    }))),
  },
  {
    id: 'weather',
    title: 'Weather',
    icon: ICON.weather,
    summary: () => (state.settings.weatherOn
      ? `${state.settings.weatherUnit === 'fahrenheit' ? '°F' : '°C'} · ${locName() || 'No location set'}`
      : 'Off'),
    items: [
      { type: 'toggle', key: 'weatherOn', label: 'Show weather', hint: () => (state.settings.weatherOn && !state.settings.weatherLoc ? 'Choose a location below to see it' : 'Next to the date'), onChange: () => { refreshWeather(true); settingsUI.refresh(); } },
      {
        type: 'segment', key: 'weatherUnit', label: 'Units',
        options: [{ value: 'celsius', label: '°C' }, { value: 'fahrenheit', label: '°F' }],
        onChange: () => refreshWeather(true),
      },
      { ...typeSlider('wxScale', 'Weather size', SUB_SCALE_MIN, SUB_SCALE_MAX, 1, pct), off: () => !!state.settings.clockMini || !state.settings.weatherOn },
      { type: 'custom', render: renderLocationRow, refresh: refreshLocationRow },
    ],
  },
  {
    id: 'modes',
    title: 'Modes',
    icon: ICON.modes,
    summary: () => {
      if (!modesOn()) return 'One mode';
      const n = state.profiles.length;
      return `${n} modes · ${state.settings.splitModes ? 'separate setups' : 'shared setup'}`;
    },
    items: [
      {
        type: 'toggle', key: 'modesOn', label: 'Mode switcher',
        hint: () => (modesOn() ? 'Switch between Chill, Work and any extra modes from the top left' : `Off: one mode, using your ${profile().name} apps and wallpaper`),
        onChange: () => { renderProfiles(); syncAdvanced(); renderContinue(); applyWallpaper(); },
      },
      {
        type: 'custom', advanced: true, when: modesOn,
        render: (el) => { el.innerHTML = '<div class="s-label"><div class="s-title">Extra modes</div><div class="s-hint">Up to 5 modes in total, each with its own apps, wallpaper and widgets</div></div><div class="mode-list" id="modeList"></div>'; },
        refresh: renderModeList,
      },
      {
        type: 'toggle', label: 'Separate setups', advanced: true, when: modesOn,
        hint: 'Each mode keeps its own app bar, weather and night mode. Wallpapers and the clock are always separate.',
        get: () => !!state.settings.splitModes,
        set: (v) => { setSplitModes(v); syncAdvanced(); },
      },
    ],
  },
  {
    id: 'data',
    title: 'Backup',
    icon: ICON.data,
    advanced: true,
    summary: () => 'Save or restore your apps and settings',
    items: [
      {
        type: 'buttons', label: 'Backup file', hint: 'Apps, modes and settings (not wallpapers)',
        buttons: [
          { label: 'Export', onClick: exportBackup },
          { label: 'Import', file: true, accept: 'application/json', onFile: importBackup },
        ],
      },
      {
        type: 'buttons', label: 'Start over', hint: 'Apps, modes, widgets, notes, wallpapers and settings',
        buttons: [{ label: 'Reset everything', kind: 'danger-ghost', onClick: resetEverything }],
      },
    ],
  },
  {
    id: 'about',
    title: 'About',
    icon: ICON.about,
    summary: () => `BetterTab ${appVersion}${updateFound ? ` · ${updateFound.version} is out` : ''}`,
    items: [
      {
        type: 'toggle', key: 'updateCheck', label: 'Tell me about new versions',
        hint: 'Checks GitHub once a day and shows a small notice',
        onChange: (v) => { if (v) showUpdate(); else hideUpdate(); },
      },
      {
        type: 'buttons', label: 'Updates', hint: () => updateHint,
        buttons: [
          { label: 'Check now', onClick: async () => {
            updateHint = 'Checking…'; settingsUI.refresh();
            try {
              updateFound = await checkForUpdate({ force: true, ignoreDismissed: true });
              updateHint = updateFound ? `BetterTab ${updateFound.version} is out` : `You have the latest version (${appVersion})`;
              if (updateFound) showUpdate({ again: true });
            } catch { updateHint = 'Couldn’t reach GitHub. Try again later.'; }
            settingsUI.refresh();
          } },
          { label: 'Releases', onClick: () => window.open(`https://github.com/${REPO}/releases`, '_blank', 'noopener') },
        ],
      },
      {
        type: 'buttons', label: 'Install here', when: () => canUpdateInPlace(),
        hint: () => (updateFolder ? `Updates install into your “${updateFolder}” folder. Update now installs the latest version from GitHub.` : 'Update now installs the latest version from GitHub. The first time, it asks for the folder BetterTab is installed in.'),
        buttons: [
          { label: 'Update now', kind: 'primary', onClick: async (btn) => {
            btn.disabled = true; btn.textContent = 'Checking…';
            try { updateFound = await checkForUpdate({ force: true, ignoreDismissed: true }); } catch { updateFound = null; }
            if (!updateFound) {
              updateHint = `You have the latest version (${appVersion})`;
              btn.disabled = false; btn.textContent = 'Update now';
              settingsUI.refresh();
              return;
            }
            showUpdate({ again: true, forceShow: true });
            await runUpdate(updateFound, $('#updNote'), btn);
          } },
          { label: 'Forget folder', onClick: async () => { await forgetFolder(); updateFolder = ''; settingsUI.refresh(); } },
        ],
      },
    ],
  },
];

let settingsUI = { refresh() {} };

function setClockTop(v) {
  applyClockTop(v);
  const p = profile();
  const id = wallKey(p);
  p.wallClocks = { ...p.wallClocks, [id]: { ...p.wallClocks?.[id], top: v } };
  save();
}

/** Settings → Clock → Reset: everything in the section back to how it starts, for this mode.
    Position and fade go back to what the current wallpaper comes with. */
async function resetClock() {
  if (!(await uiConfirm({ title: 'Reset the clock?', message: 'Position, size, weight, fade, colour, 24-hour time, date and small clock go back to how they started.', confirmLabel: 'Reset' }))) return;
  const st = state.settings, p = profile();
  const id = wallKey(p);
  for (const k of ['clockScale', 'dateScale', 'wxScale', 'clockX', 'datePos', 'wxPos', 'clockWeight', 'clockColor', 'clockCustom', 'clockMini', 'clock24']) st[k] = DEFAULT_SETTINGS[k];
  delete st.showDate;
  st.clockFade = BUILTINS[id]?.clockFade ?? currentWallRec?.clockFade ?? 0;
  if (p.wallClocks?.[id]) delete p.wallClocks[id].top;
  stashClock();
  setClock24(st.clock24); lastMinute = '';
  applyTypeStyle(); applyClockTop();
  save(); widgets.reset(); settingsUI.refresh();
}

async function exportBackup() {
  const all = await store.getAll();
  for (const k of Object.keys(all)) if (/^(pinterest|gitlab|jira|gacc|upd):/.test(k) || k === POP_KEY) delete all[k]; // sign-in and caches stay on this computer
  // The Events widget's calendar link is a secret address (anyone with it can read the calendar):
  // it stays on this computer too. After a restore, the widget asks to connect again.
  for (const p of all.state?.profiles || []) {
    for (const w of p.widgets || []) if (w.type === 'agenda' && w.data?.url) { w.data = { ...w.data }; delete w.data.url; }
  }
  const blob = new Blob([JSON.stringify({ betterTab: 1, ...all }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'bettertab-backup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function resetEverything() {
  if (!(await uiConfirm({
    title: 'Reset everything?',
    message: 'BetterTab goes back to brand new. Apps, modes, widgets, notes, wallpapers and settings are removed. This can’t be undone.',
    confirmLabel: 'Reset everything',
    danger: true,
  }))) return;
  clearTimeout(saveTimer);
  selfWrite = true;
  await store.clear();
  await clearWallpapers().catch(() => {});
  await removeEngine().catch(() => {});
  location.reload();
}
/**
 * What a backup may restore, checked before anything is saved. Only three things come in: the
 * main state (apps, modes, widgets, settings), notes, and app icons. Everything else in the file
 * (update records, sign-ins, caches) is ignored: those belong to this computer only, and a file
 * from someone else must never be able to set them (e.g. where Update now downloads from).
 * Throws when the file isn't a usable backup, so a broken file can't leave the new tab blank.
 */
function checkBackup(data) {
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(data) || !obj(data.state)) throw new Error('not a backup');
  const st = data.state;
  if (!Array.isArray(st.profiles) || !st.profiles.length || st.profiles.length > 20) throw new Error('no modes');
  for (const p of st.profiles) {
    if (!obj(p) || typeof p.id !== 'string' || !p.id || p.id.length > 60) throw new Error('bad mode');
    if (p.apps != null && !Array.isArray(p.apps)) throw new Error('bad apps');
    if (p.widgets != null && !Array.isArray(p.widgets)) throw new Error('bad widgets');
    p.apps = (p.apps || []).filter((a) => {
      if (!obj(a) || typeof a.id !== 'string' || !a.id || a.id.length > 60 || typeof a.url !== 'string') return false;
      if (a.builtin !== 'notes') {
        const safe = safeHttpUrl(a.url);
        if (!safe) return false;
        a.url = safe;
      }
      if (a.icon != null) {
        if (!obj(a.icon)) a.icon = null;
        else if (a.icon.kind === 'remote') {
          const safe = safeHttpUrl(a.icon.url);
          a.icon = safe ? { ...a.icon, url: safe } : null;
        }
      }
      return true;
    });
    // Unknown widget types are skipped so the rest of the backup still imports.
    p.widgets = (p.widgets || []).filter((w) => obj(w) && typeof w.id === 'string' && w.id && w.id.length <= 60 && typeof w.type === 'string' && isKnownWidget(w.type));
    if (typeof p.name !== 'string') p.name = p.id;
  }
  if (st.settings != null && !obj(st.settings)) throw new Error('bad settings');
  if (!st.profiles.some((p) => p.id === st.activeProfile)) st.activeProfile = st.profiles[0].id;
  const out = { state: st };
  if (obj(data.notes) && Array.isArray(data.notes.list)) {
    out.notes = { ...data.notes, list: data.notes.list.filter((n) => obj(n) && typeof n.id === 'string') };
  }
  for (const [k, v] of Object.entries(data)) {
    if (/^icon:[\w-]{1,60}$/.test(k) && typeof v === 'string' && v.startsWith('data:image/') && v.length < 3e6) out[k] = v;
  }
  return out;
}

async function importBackup(file) {
  let data;
  try {
    data = checkBackup(JSON.parse(await file.text()));
  } catch {
    uiAlert({ title: 'Can’t import this file', message: 'That file isn’t a backup from this new tab page, or it’s damaged. Choose a file made with Export.' });
    return;
  }
  await store.set(data);
  location.reload();
}

function initSettings() {
  settingsUI = buildSettings($('#settingsBody'), SETTINGS, {
    settings: () => state.settings,
    save,
    openSections: () => [],
    setOpenSections: () => {},
  });
  syncAdvanced();
}
function syncAdvanced() {
  $('#showAdvanced').checked = !!state.settings.showAdvanced;
  sdlg.classList.toggle('show-adv', !!state.settings.showAdvanced);
  // With separate setups, show which mode's settings are being edited.
  const chip = $('#spMode');
  chip.hidden = !state.settings.splitModes || !modesOn();
  chip.textContent = `${profile().name} mode`;
}
$('#showAdvanced').addEventListener('change', () => {
  state.settings.showAdvanced = $('#showAdvanced').checked;
  save(); syncAdvanced();
});

/* open / close: slides in from the right, slides back out; outside click closes */
let settingsReturnFocus = null;
function openSettings() {
  if (sdlg.open) return;
  settingsReturnFocus = document.activeElement;
  setDrawer(false);
  settingsUI.refresh();
  sdlg.show();
  requestAnimationFrame(() => requestAnimationFrame(() => { if (sdlg.open) sdlg.classList.add('in'); }));
}
function closeSettings() {
  if (!sdlg.open) return;
  const wasInside = sdlg.contains(document.activeElement);
  sdlg.classList.remove('in');
  const done = () => {
    if (!sdlg.classList.contains('in') && sdlg.open) {
      sdlg.close();
      if (wasInside) (settingsReturnFocus?.isConnected ? settingsReturnFocus : $('#settingsBtn'))?.focus();
    }
  };
  sdlg.addEventListener('transitionend', (e) => { if (e.target === sdlg) done(); }, { once: true });
  setTimeout(done, 480);
}
$('#settingsBtn').addEventListener('click', () => (sdlg.open && sdlg.classList.contains('in') ? closeSettings() : openSettings()));
$('#settingsClose').addEventListener('click', closeSettings);
document.addEventListener('pointerdown', (e) => {
  if (!sdlg.open) return;
  const t = e.target;
  if (sdlg.contains(t) || t.closest('#settingsBtn') || t.closest('dialog[open]:not(#settingsDialog)') || t.closest('#menu')) return;
  if (!$('#engineOverlay').hidden || t.closest('#popupLayer')) return;
  closeSettings();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sdlg.open && !document.querySelector('dialog[open]:not(#settingsDialog)')) closeSettings(); });

const UP_ICO = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 15l6-6 6 6"/></svg>';
const DN_ICO = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>';
function renderBarShortcuts() {
  const box = $('#barAppsList');
  if (!box) return;
  const apps = profile().apps;
  if (!apps.length) {
    box.innerHTML = '<div class="bar-apps-empty">No shortcuts in this mode yet.</div>';
  } else {
    box.replaceChildren(...apps.map((app, i) => {
      const row = document.createElement('div');
      row.className = 'bar-app-row';
      const img = document.createElement('img');
      img.alt = '';
      img.dataset.appIcon = app.id;
      img.src = iconSrc(app);
      const meta = document.createElement('div');
      meta.className = 'bar-app-meta';
      const name = document.createElement('div');
      name.className = 'bar-app-name';
      name.textContent = app.name;
      const url = document.createElement('div');
      url.className = 'bar-app-url';
      url.textContent = app.builtin === 'notes' ? 'Built-in Notes' : (hostOf(app.url) || app.url);
      meta.append(name, url);

      const acts = document.createElement('div');
      acts.className = 'bar-app-acts';
      const mkBtn = (cls, label, html, fn, disabled = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `bar-app-ico ${cls}`.trim();
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = html;
        b.disabled = disabled;
        b.addEventListener('click', fn);
        return b;
      };
      const move = async (dir) => {
        const j = i + dir;
        if (j < 0 || j >= apps.length) return;
        [apps[i], apps[j]] = [apps[j], apps[i]];
        save();
        await renderDock();
        renderBarShortcuts();
      };
      acts.append(
        mkBtn('', `Move ${app.name} up`, UP_ICO, () => move(-1), i === 0),
        mkBtn('', `Move ${app.name} down`, DN_ICO, () => move(1), i === apps.length - 1),
        mkBtn('', `Edit ${app.name}`, EDIT_ICO, () => openEditor(app)),
        mkBtn('danger', `Remove ${app.name}`, DEL_ICO, () => removeApp(app)),
      );
      row.append(img, meta, acts);
      return row;
    }));
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'btn sm ghost';
  add.textContent = '+ Add shortcut';
  add.addEventListener('click', () => openEditor(null));
  box.append(add);
}

function renderModeList() {
  const box = $('#modeList');
  if (!box) return;
  box.innerHTML = '';
  for (const p of state.profiles.filter((x) => !modeMeta(x.id))) {
    const row = document.createElement('div');
    row.className = 'mode-row';
    const input = document.createElement('input');
    input.type = 'text'; input.className = 's-input'; input.maxLength = 16; input.value = p.name;
    input.setAttribute('aria-label', 'Mode name');
    input.addEventListener('change', () => { p.name = input.value.trim() || 'Mode'; save(); renderProfiles(); settingsUI.refresh(); });
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn sm danger-ghost'; del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (switching) return;
      if (!(await uiConfirm({ title: `Delete “${p.name}”?`, message: `${p.apps.length ? `Its ${p.apps.length} app${p.apps.length === 1 ? '' : 's'} and widgets are` : 'Its widgets are'} deleted too. Your other modes aren’t affected.`, confirmLabel: 'Delete mode', danger: true }))) return;
      if (state.activeProfile === p.id) await switchMode('chill');
      if (state.activeProfile === p.id) return;
      state.profiles = state.profiles.filter((x) => x !== p);
      delete state.modeSettings?.[p.id];
      await store.remove(p.apps.map((a) => 'icon:' + a.id));
      save(); renderProfiles(); settingsUI.refresh();
    });
    row.append(input, del);
    box.append(row);
  }
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'btn sm ghost';
  const full = state.profiles.length >= MAX_MODES;
  add.textContent = full ? 'You have 5 modes' : 'Add a mode';
  add.disabled = full;
  add.addEventListener('click', () => {
    const id = 'm_' + uid();
    const n = state.profiles.length + 1;
    state.profiles.push({ id, name: `Mode ${n}`, apps: [], wallpaper: 'builtin', widgets: [] });
    if (state.settings.splitModes) state.modeSettings[id] = { ...state.settings };
    save(); renderProfiles(); settingsUI.refresh();
    box.querySelector('.mode-row:last-of-type input')?.select();
  });
  box.append(add);
}

/* ============================ wallpaper ============================ */

// Built-in wallpapers. fg: a cut-out picture drawn over the clock; mask: the same photo again,
// cut to the mask's shape (white = in front of the clock).
const BUILTINS = {
  builtin: { name: 'Mountains', bg: 'assets/wallpaper.jpg', fg: 'assets/wallpaper-fg.webp', thumb: 'assets/wallpaper-thumb.jpg' },
  dusk: { name: 'Dusk', bg: 'assets/wallpaper-dusk.jpg', fg: 'assets/wallpaper-dusk-fg.webp', thumb: 'assets/wallpaper-dusk-thumb.jpg', clockTop: 20, clockFade: 30 },
  glen: { name: 'Glen', bg: 'assets/wallpaper-glen.jpg', fg: 'assets/wallpaper-glen-fg.webp', thumb: 'assets/wallpaper-glen-thumb.jpg', clockTop: 13.5, clockFade: 20 },
  mist: { name: 'Mist', bg: 'assets/wallpaper-mist.jpg', fg: 'assets/wallpaper-mist-fg.webp', thumb: 'assets/wallpaper-mist-thumb.jpg', clockTop: 10, clockFade: 20 },
};
const DEFAULT_CLOCK_TOP = 14; // vh
let currentWallRec = null;    // the saved record of the wallpaper on screen (null = built-in)

// The mode's own position, else the one saved with its wallpaper.
function currentClockTop() {
  const p = profile();
  const id = wallKey(p);
  const own = p.wallClocks?.[id]?.top;
  if (own != null) return own;
  if (!BUILTINS[id] && currentWallRec) return currentWallRec.clockTop ?? DEFAULT_CLOCK_TOP;
  const b = BUILTINS[id];
  if (b?.clockTop != null) return b.clockTop;
  if (id === 'builtin' && state.settings.builtinClockTop != null) return state.settings.builtinClockTop;
  return DEFAULT_CLOCK_TOP;
}
// A wallpaper you haven't adjusted yet uses the fade it was saved with.
function tuneUnsavedWallClock() {
  const p = profile();
  const id = wallKey(p);
  if (p.wallClocks?.[id] || !currentWallRec || currentWallRec.clockFade == null) return;
  state.settings.clockFade = currentWallRec.clockFade;
  applyClockColor();
}
// The clock's spot is a % of the wallpaper's height, not the window's. The wallpaper fills the
// window and is cropped to fit, so on a wider or taller screen (a 16:10 laptop vs a 16:9 monitor)
// the hills land at a different height in the window. Measuring from the picture keeps the clock
// in the same place in the scene on every screen, and its size follows the picture too.
function applyClockTop(v = currentClockTop()) {
  const root = document.documentElement.style;
  const iw = wallBg.naturalWidth, ih = wallBg.naturalHeight, W = innerWidth, H = innerHeight;
  const p = profile();
  const baseTop = (!BUILTINS[wallKey(p)] && currentWallRec?.clockTop != null) ? currentWallRec.clockTop : DEFAULT_CLOCK_TOP;
  if (!iw || !ih) {
    root.setProperty('--clock-top', v + 'vh');
    root.setProperty('--date-default-top', Math.max(2, baseTop - 3) + 'vh');
    root.removeProperty('--wall-h');
    return;
  }
  const dh = ih * Math.max(W / iw, H / ih);   // the picture's height on screen (object-fit: cover)
  const y = (H - dh) * 0.42;                   // how far it's shifted up (object-position: 50% 42%)
  root.setProperty('--clock-top', (y + (v / 100) * dh) + 'px');
  root.setProperty('--date-default-top', (y + ((Math.max(2, baseTop - 3)) / 100) * dh) + 'px');
  root.setProperty('--wall-h', dh + 'px');
}
addEventListener('resize', () => applyClockTop());
const wallBg = $('#wallBg'), wallFg = $('#wallFg');
let shownWall = null;
let wallUrls = [];
let wallSeq = 0;

function loadImg(el, src) {
  return new Promise((resolve) => {
    el._cancelLoad?.();
    const done = () => {
      el.removeEventListener('load', done);
      el.removeEventListener('error', done);
      if (el._cancelLoad === done) el._cancelLoad = null;
      resolve();
    };
    el._cancelLoad = done;
    el.addEventListener('load', done);
    el.addEventListener('error', done);
    el.src = src;
  });
}

// Text that sits right on the wallpaper (date, clock, "Keep watching") turns dark when the
// picture behind it is light, so it stays readable on a white or pale wallpaper.
function readWallBrightness() {
  try {
    const W = 96, H = Math.max(24, Math.round(96 * innerHeight / innerWidth));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    // Same crop as the page: cover, centred at 50% 42%.
    const iw = wallBg.naturalWidth, ih = wallBg.naturalHeight;
    if (!iw || !ih) return;
    const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k;
    g.drawImage(wallBg, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    if (!wallFg.classList.contains('none') && wallFg.naturalWidth) g.drawImage(wallFg, (W - dw) * 0.5, (H - dh) * 0.42, dw, dh);
    const band = (y0, y1, x0 = 0.2, x1 = 0.8) => {
      const d = g.getImageData(Math.round(W * x0), Math.round(H * y0), Math.max(1, Math.round(W * (x1 - x0))), Math.max(1, Math.round(H * (y1 - y0)))).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      return sum / (d.length / 4);
    };
    document.body.classList.toggle('wall-light-top', band(0.05, 0.55) > 0.68);   // date and clock
    document.body.classList.toggle('wall-light-bottom', band(0.62, 0.86) > 0.68); // Keep watching label
    applyClockColor();
  } catch { /* a picture we can't read: keep the usual white text */ }
}
// Five colours taken from the wallpaper, for the clock's colour choices.
// Picked by how much of the picture they cover (more vivid counts more), kept apart from each
// other, and lifted to a readable brightness.
let wallPalette = [];
function readWallPalette() {
  wallPalette = pictureColors(wallBg);
  applyClockColor();
  if (sdlg.open) settingsUI.refresh();
}

/** The clock's colour: Default (the usual soft white), Dark, a wallpaper colour, or your own. */
function clockFill() {
  return clockFillFor(state.settings.clockColor || 'default', wallPalette, state.settings.clockCustom);
}
/** The colour actually showing: 'white', 'dark', or a colour choice ('w0'–'w4', 'custom').
    Default follows the wallpaper (dark on a light one). The small clock is only ever white or dark. */
function clockTone() {
  const c = state.settings.clockColor || 'default';
  const lightWall = document.body.classList.contains('wall-light-top');
  if (c === 'white' || c === 'dark') return c;
  if (c === 'default' || state.settings.clockMini) return lightWall ? 'dark' : 'white';
  return c;
}
function applyClockColor() {
  const tone = clockTone();
  const fill = tone === 'white' || tone === 'dark' ? null : clockFill();
  document.body.classList.toggle('clock-tint', !!fill);
  document.body.classList.toggle('clock-dark', tone === 'dark'); // clock, date and weather
  if (fill) document.documentElement.style.setProperty('--clock-fill', fill);
  const fade = (state.settings.clockFade ?? 0) / 100;
  document.body.classList.toggle('clock-fade-off', !fade);
  document.documentElement.style.setProperty('--clock-fade', fade);
}

function renderClockColors(el) {
  const st = state.settings;
  const opts = [
    ...BASE_SWATCHES,
    ...wallPalette.map((c, i) => ({ id: 'w' + i, label: `From the wallpaper (${c})`, bg: swatchBg(c) })),
  ];
  const mini = !!st.clockMini;
  el.innerHTML = `<div class="s-label"><div class="s-title">Colour</div><div class="s-hint">${mini ? 'White or dark in the top bar' : 'Five picked from your wallpaper, or choose your own'}</div></div><div class="cc-row" role="radiogroup" aria-label="Clock colour"></div>`;
  const row = el.querySelector('.cc-row');
  // The swatch that's showing is the one ticked, so a clock that turned dark on a light wallpaper shows Dark.
  const mark = () => { const t = clockTone(); row.querySelectorAll('.cc-swatch').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === t))); };
  const pick = (id) => {
    // White or Dark matching what the wallpaper picks anyway stays automatic, so it keeps following the wallpaper.
    const auto = document.body.classList.contains('wall-light-top') ? 'dark' : 'white';
    st.clockColor = (id === 'white' || id === 'dark') && id === auto ? 'default' : id;
    applyClockColor(); save(); mark();
  };
  for (const o of opts) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cc-swatch'; b.dataset.id = o.id; b.title = o.label;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-label', o.label);
    b.style.background = o.bg;
    b.addEventListener('click', () => pick(o.id));
    // the small clock in the top bar is only white or dark
    if (mini && o.id !== 'white' && o.id !== 'dark') { b.disabled = true; b.classList.add('off'); }
    row.append(b);
  }
  // 6th: your own colour
  const lab = document.createElement('label');
  lab.className = 'cc-swatch cc-custom'; lab.dataset.id = 'custom'; lab.title = 'Pick your own colour';
  lab.style.setProperty('--cc', st.clockCustom || '#ffb36b');
  const inp = Object.assign(document.createElement('input'), { type: 'color', value: st.clockCustom || '#ffb36b' });
  inp.setAttribute('aria-label', 'Pick your own colour');
  inp.addEventListener('input', () => { st.clockCustom = inp.value; lab.style.setProperty('--cc', inp.value); pick('custom'); });
  inp.addEventListener('click', () => { if (st.clockColor !== 'custom') pick('custom'); });
  lab.append(inp);
  if (mini) { inp.disabled = true; lab.classList.add('off'); }
  row.append(lab);
  row.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const items = [...row.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
    const cur = items.indexOf(document.activeElement);
    if (cur < 0) return;
    e.preventDefault();
    const next = items[(cur + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    next.focus();
    const sw = next.closest('.cc-swatch');
    if (sw && sw.dataset.id !== 'custom') pick(sw.dataset.id);
  });
  mark();
}

addEventListener('resize', () => { clearTimeout(readWallBrightness.t); readWallBrightness.t = setTimeout(readWallBrightness, 300); });

// Opening a new tab: the clock starts held (hidden, class="time clock-hold" in newtab.html) and
// rises only once it's in its real place: the wallpaper has loaded (its size sets the clock's spot
// and size, its brightness the colour) and the fonts are in. Showing it before then made it jump.
let clockShown = false;
function showClockFirst() {
  if (clockShown) return;
  clockShown = true;
  const time = $('.time');
  const fonts = document.fonts?.ready || Promise.resolve();
  Promise.race([fonts, wait(600)]).then(() => {
    applyClockTop();
    requestAnimationFrame(() => {
      time.classList.remove('clock-hold');
      time.style.animation = 'none'; // start the rise from the top now that it's visible
      void time.offsetWidth;
      time.style.animation = '';
    });
  });
}

// Same entrance as a new tab: the clock rises into its place for this picture.
function replayClockEntrance() {
  const time = $('.time');
  if (!time) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) {
    time.classList.add('clock-hold');
    void time.offsetWidth;
  }
  loadClock();
  tuneUnsavedWallClock();
  lastMinute = '';
  readWallBrightness();
  readWallPalette();
  applyTypeStyle();
  applyClockTop();
  if (sdlg.open) settingsUI.refresh();
  if (reduce) return;
  time.classList.remove('clock-hold');
  time.style.animation = 'none';
  void time.offsetWidth;
  time.style.animation = '';
}

// onShow runs as soon as the new picture starts showing; the promise settles once the blend is done.
// rise: wallpaper choice only. The clock keeps its old look until the crossfade, then rises in.
async function applyWallpaper(onShow, { rise = false } = {}) {
  const seq = ++wallSeq;
  let id = profile().wallpaper || 'builtin';
  let pick = BUILTINS[id] || BUILTINS.builtin, urls = [];
  let rec = null;
  if (!BUILTINS[id]) {
    try {
      const w = await getWallpaper(id);
      if (seq !== wallSeq) return;
      if (w?.bg) {
        rec = w;
        const bg = URL.createObjectURL(w.bg);
        const fg = w.fg ? URL.createObjectURL(w.fg) : null;
        urls = [bg, fg].filter(Boolean);
        pick = { bg, fg };
      } else { id = 'builtin'; pick = BUILTINS.builtin; }
    } catch { id = 'builtin'; pick = BUILTINS.builtin; }
  }
  if (seq !== wallSeq) { urls.forEach(URL.revokeObjectURL); return; }
  currentWallRec = rec;
  if (!rise) tuneUnsavedWallClock();
  if (id === shownWall) { urls.forEach(URL.revokeObjectURL); applyClockTop(); onShow?.(); return; }
  const first = shownWall === null;
  shownWall = id;
  // A copy of the old picture stays on top while the new one loads underneath, then fades away.
  const ghosts = first ? [] : [wallBg, wallFg].filter((el) => !el.classList.contains('none')).map((el) => {
    const g = el.cloneNode();
    g.removeAttribute('id');
    el.after(g);
    return g;
  });
  await Promise.all(ghosts.map((g) => g.decode().catch(() => {})));
  if (seq !== wallSeq) { ghosts.forEach((g) => g.remove()); urls.forEach(URL.revokeObjectURL); return; }
  wallFg.classList.remove('ready');
  const fgSrc = pick.fg || (pick.mask ? pick.bg : null);
  wallFg.style.webkitMaskImage = wallFg.style.maskImage = pick.mask ? `url("${pick.mask}")` : '';
  await Promise.all([
    loadImg(wallBg, pick.bg),
    fgSrc ? loadImg(wallFg, fgSrc) : Promise.resolve(),
  ]);
  if (seq !== wallSeq) { ghosts.forEach((g) => g.remove()); urls.forEach(URL.revokeObjectURL); return; }
  wallFg.classList.toggle('none', !fgSrc);
  if (!rise) {
    readWallBrightness();
    readWallPalette();
    applyClockTop();
    if (sdlg.open) settingsUI.refresh();
    onShow?.();
    showClockFirst(); // first load only: the clock appears now, in its place
  }
  requestAnimationFrame(() => {
    if (seq !== wallSeq) return;
    if (rise) {
      replayClockEntrance();
      save();
      onShow?.();
    }
    wallBg.classList.add('ready'); wallFg.classList.add('ready');
    ghosts.forEach((g) => g.classList.remove('ready'));
  });
  await wait(first ? 0 : 1100);
  ghosts.forEach((g) => g.remove());
  if (seq === wallSeq) {
    wallUrls.forEach(URL.revokeObjectURL);
    wallUrls = urls;
  } else {
    urls.forEach(URL.revokeObjectURL);
  }
}

// Keep the clock you set on this picture. The next picture fades in, and its clock rises
// the way it does when a new tab opens. Nothing else on the page moves.
function useWallpaper(id) {
  const p = profile();
  if ((p.wallpaper || 'builtin') === id) return;
  stashClock();
  p.wallpaper = id;
  applyWallpaper(null, { rise: true });
}

/* wallpaper settings */
let thumbUrls = [];
let wallGridSeq = 0;
async function renderWallGrid() {
  const seq = ++wallGridSeq;
  const grid = $('#wallGrid');
  if (!grid) return;
  let mine = [];
  try { mine = await listWallpapers(); } catch { /* storage unavailable */ }
  if (seq !== wallGridSeq) return;
  thumbUrls.forEach(URL.revokeObjectURL); thumbUrls = [];
  const items = [...['dusk', 'glen', 'mist', 'builtin'].map((id) => ({ id, name: BUILTINS[id].name, thumb: BUILTINS[id].thumb })),
    ...mine.map((w) => { const u = URL.createObjectURL(w.thumb); thumbUrls.push(u); return { id: w.id, name: w.name, thumb: u, mine: true, clockFade: w.clockFade }; })];
  grid.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wall-item';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id));
    b.setAttribute('aria-label', it.name);
    b.title = it.name;
    const im = document.createElement('img'); im.src = it.thumb; im.alt = '';
    const nm = document.createElement('span'); nm.className = 'wi-name'; nm.textContent = it.name;
    b.append(im, nm);
    b.addEventListener('click', () => {
      useWallpaper(it.id);
      grid.querySelectorAll('.wall-item[role="radio"]').forEach((el) => el.setAttribute('aria-checked', String((profile().wallpaper || 'builtin') === it.id && el === b)));
    });
    if (it.mine) {
      const slot = document.createElement('div');
      slot.className = 'wall-slot';
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'wi-x'; x.title = 'Delete';
      x.setAttribute('aria-label', `Delete ${it.name}`);
      x.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener('click', async () => {
        if (!(await uiConfirm({ title: `Delete “${it.name}”?`, message: 'Modes using it switch back to Mountains.', confirmLabel: 'Delete wallpaper', danger: true }))) return;
        await deleteWallpaper(it.id);
        for (const p of state.profiles) if (p.wallpaper === it.id) {
          if (p.wallClocks) delete p.wallClocks[it.id];
          p.wallpaper = 'builtin';
        }
        loadClock();
        applyTypeStyle();
        save(); applyWallpaper();
        renderWallGrid();
      });
      slot.append(b, x);
      grid.append(slot);
    } else {
      grid.append(b);
    }
  }
  if (!grid._keysBound) {
    grid._keysBound = true;
    grid.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const radios = [...grid.querySelectorAll('.wall-item[role="radio"]')];
      const cur = radios.indexOf(document.activeElement);
      if (cur < 0) return;
      e.preventDefault();
      const next = radios[(cur + (e.key === 'ArrowRight' ? 1 : -1) + radios.length) % radios.length];
      next.focus();
      next.click();
    });
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'wall-item wall-add';
  add.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg><span>Add your own</span>';
  add.title = 'Use a photo from your computer';
  add.addEventListener('click', () => wallFile.click());
  grid.append(add);
}

// One file picker for "Add your own" that outlives grid redraws.
const wallFile = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
document.body.append(wallFile);
wallFile.addEventListener('change', async () => {
  const f = wallFile.files?.[0];
  wallFile.value = '';
  if (!f) return;
  const label = $('.wall-add span');
  if (label) label.textContent = 'Adding…';
  try {
    const rec = await photoWallpaper(f);
    await putWallpaper(rec);
    useWallpaper(rec.id);
  } catch {
    uiAlert({ title: 'Can’t use this image', message: 'Choose a JPG, PNG or WebP photo.' });
  }
  renderWallGrid();
});

// A plain photo wallpaper: no cut-out, so the clock sits in front of it.
async function photoWallpaper(f) {
  const bmp = await createImageBitmap(f);
  try {
    const fit = async (max, q) => {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return c.convertToBlob({ type: 'image/jpeg', quality: q });
    };
    const [bg, thumb] = [await fit(3840, 0.9), await fit(360, 0.8)];
    const name = (f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'My photo').slice(0, 24);
    return { id: 'wp_' + Math.random().toString(36).slice(2, 10), name, createdAt: Date.now(), kind: 'photo', bg, fg: null, thumb };
  } finally {
    bmp.close?.();
  }
}

let engineBusy = false;
async function renderEngineRow() {
  const box = $('#engineActions'), sub = $('#engineSub');
  if (engineBusy) return;
  const installed = await engineInstalled();
  $('#engineState').textContent = installed ? 'Installed' : 'Not installed';
  box.innerHTML = '';
  const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; b.addEventListener('click', fn); box.append(b); return b; };
  if (installed) {
    sub.textContent = `Turns your photo into a wallpaper with the clock behind the scene. Uses about ${MODEL_SIZE_MB} MB. Removing it keeps the wallpapers you’ve made.`;
    mk('Open', 'primary sm', openEngine);
    mk('Remove', 'ghost sm engine-remove', async () => {
      if (!(await uiConfirm({ title: 'Remove the 3D Wallpaper Engine?', message: `Frees about ${MODEL_SIZE_MB} MB. Wallpapers you’ve made stay, and you can download it again any time.`, confirmLabel: 'Remove', danger: true }))) return;
      await removeEngine();
      renderEngineRow();
    });
  } else {
    sub.textContent = `Turn your own photos into wallpapers with the clock behind the scene. Optional ${MODEL_SIZE_MB} MB download.`;
    mk('Download', 'primary sm', async (e) => {
      engineBusy = true;
      const btn = e.currentTarget, bar = $('#engineProg');
      btn.disabled = true; bar.hidden = false;
      try {
        await downloadEngine((p) => {
          bar.firstElementChild.style.width = `${(p * 100).toFixed(1)}%`;
          btn.textContent = `${Math.round(p * 100)}%`;
        });
      } catch (err) {
        sub.textContent = `Download failed (${err.message}). Check your connection and try again.`;
        engineBusy = false; bar.hidden = true;
        btn.disabled = false; btn.textContent = 'Retry';
        return;
      }
      engineBusy = false; bar.hidden = true;
      renderEngineRow();
    });
  }
}

/* ============================ engine overlay ============================ */

const engineOverlay = $('#engineOverlay');
const engineFrame = $('#engineFrame');
let engineReturnFocus = null;
let engineCloseTimer = null;
function openEngine() {
  clearTimeout(engineCloseTimer);
  engineCloseTimer = null;
  engineReturnFocus = document.activeElement;
  closeSettings();
  setDrawer(false);
  for (const el of document.body.children) if (el !== engineOverlay) el.inert = true;
  engineFrame.src = 'engine.html?overlay=1';
  engineOverlay.hidden = false;
  engineFrame.addEventListener('load', () => engineFrame.focus(), { once: true });
}
function closeEngine() {
  clearTimeout(engineCloseTimer);
  engineCloseTimer = null;
  if (engineOverlay.hidden) return;
  engineOverlay.hidden = true;
  for (const el of document.body.children) if (el !== engineOverlay) el.inert = false;
  engineFrame.src = 'about:blank'; // frees the model's memory
  if (engineReturnFocus?.isConnected) engineReturnFocus.focus();
  else $('#settingsBtn')?.focus();
}
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== engineFrame.contentWindow) return;
  if (e.data?.type === 'bettertab-engine-close') closeEngine();
  if (e.data?.type === 'bettertab-engine-saved') { applyWallpaper(); engineCloseTimer = setTimeout(closeEngine, 700); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !engineOverlay.hidden) closeEngine(); });
engineOverlay.addEventListener('click', (e) => { if (e.target === engineOverlay) closeEngine(); });

/* ============================ dock multi-window app popups ============================ */

const popupLayer = $('#popupLayer');
const POPUP_MIN_W = 340;
const POPUP_MIN_H = 240;
let popupTopZ = 10;
let nativePopupIdx = 0;

async function openNativeAppPopup(app) {
  const safeUrl = safeHttpUrl(app.url);
  if (!safeUrl) return;
  if (typeof chrome === 'undefined' || !chrome?.windows?.create) {
    openAppPopup(app);
    return;
  }
  const n = nativePopupIdx++ % 6;
  let width = Math.min(1040, Math.round((outerWidth || innerWidth || 1280) * 0.76));
  let height = Math.min(760, Math.round((outerHeight || innerHeight || 860) * 0.8));
  let left = Math.round((window.screenX || 0) + Math.max(0, (outerWidth || 1200) - width) / 2 + (n - 1) * 26);
  let top = Math.round((window.screenY || 0) + Math.max(0, (outerHeight || 820) - height) / 2 + (n - 1) * 22);
  try {
    const cur = await chrome.windows.getCurrent();
    if (cur && cur.width && cur.height) {
      width = Math.max(420, Math.min(1100, Math.round(cur.width * 0.76)));
      height = Math.max(420, Math.min(820, Math.round(cur.height * 0.82)));
      left = Math.round((cur.left ?? 0) + Math.max(0, cur.width - width) / 2 + (n - 1) * 26);
      top = Math.round((cur.top ?? 0) + Math.max(0, cur.height - height) / 2 + (n - 1) * 22);
    }
  } catch { /* fall back to window bounds */ }
  try {
    const win = await chrome.windows.create({
      url: safeUrl,
      type: state.settings.popupMode === 'popup' ? 'popup' : 'normal',
      width,
      height,
      left,
      top,
      focused: true,
    });
    if (win?.id != null) {
      openNativeWindows.set(win.id, app.id);
      syncRunningTiles();
    }
  } catch {
    location.assign(safeUrl);
  }
}

function ensurePopupFrameRule(active = true) {
  try {
    if (!chrome.runtime?.sendMessage) return Promise.resolve();
    return chrome.runtime.sendMessage({ type: 'popup-frame-tab', active: !!active }).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

function focusPopupWin(win) {
  if (!win || !win.isConnected) return;
  popupLayer.querySelectorAll('.ap-win.active').forEach((w) => { if (w !== win) w.classList.remove('active'); });
  win.classList.add('active');
  win.style.zIndex = String(++popupTopZ);
}

function setPopupWinRect(win, r) {
  const vw = Math.max(POPUP_MIN_W, innerWidth || 800);
  const vh = Math.max(POPUP_MIN_H, innerHeight || 600);
  const width = Math.max(POPUP_MIN_W, Math.min(vw, Math.round(r.width)));
  const height = Math.max(POPUP_MIN_H, Math.min(vh, Math.round(r.height)));
  const left = Math.max(-(width - 140), Math.min(vw - 140, Math.round(r.left)));
  const top = Math.max(0, Math.min(vh - 44, Math.round(r.top)));
  win._rect = { left, top, width, height };
  win.style.left = left + 'px';
  win.style.top = top + 'px';
  win.style.width = width + 'px';
  win.style.height = height + 'px';
}

function resolvePopupOriginRect(originEl, fallbackRect) {
  if (originEl?.isConnected) {
    const inClosedDrawer = originEl.closest('.drawer-wrap') && !dock.classList.contains('open');
    const el = inClosedDrawer ? ($('#drawerBtn') || dock) : originEl;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && r.right > 0 && r.left < (innerWidth || 1200) && r.bottom > 0 && r.top < (innerHeight || 800)) {
      return r;
    }
  }
  if (fallbackRect?.width > 4 && fallbackRect?.height > 4) return fallbackRect;
  const dockR = dock?.getBoundingClientRect?.();
  return dockR?.width > 4 ? dockR : null;
}

function popupOriginTransform(winRect, targetRect) {
  if (targetRect && targetRect.width > 4 && targetRect.height > 4) {
    const dx = (targetRect.left + targetRect.width / 2) - (winRect.left + winRect.width / 2);
    const dy = (targetRect.top + targetRect.height / 2) - (winRect.top + winRect.height / 2);
    const sx = Math.max(0.06, Math.min(0.45, targetRect.width / Math.max(1, winRect.width)));
    const sy = Math.max(0.06, Math.min(0.45, targetRect.height / Math.max(1, winRect.height)));
    return `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
  }
  return 'translate3d(0, 18px, 0) scale(0.35)';
}

function closePopupWin(win, { restoreFocus = true } = {}) {
  if (!win || !win.isConnected || win.classList.contains('closing') || win.classList.contains('expanding')) return;
  clearTimeout(win._loadTimer);
  clearTimeout(win._openTimer);
  if (win._onOpenTransEnd) {
    win.removeEventListener('transitionend', win._onOpenTransEnd);
    win._onOpenTransEnd = null;
  }
  win.classList.remove('active');
  const wasFocused = win.contains(document.activeElement);
  const ret = win._returnFocus;
  const topWin = [...popupLayer.querySelectorAll('.ap-win:not(.closing)')]
    .filter((w) => w !== win)
    .sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0))[0];
  if (topWin) focusPopupWin(topWin);
  else if (restoreFocus && wasFocused) (ret?.isConnected ? ret : dock.querySelector('.tile'))?.focus();

  const finalize = () => {
    clearTimeout(win._closeTimer);
    if (win._onCloseTransEnd) {
      win.removeEventListener('transitionend', win._onCloseTransEnd);
      win._onCloseTransEnd = null;
    }
    const frame = win.querySelector('iframe');
    if (frame) frame.src = 'about:blank';
    win.remove();
    if (!popupLayer.querySelector('.ap-win')) ensurePopupFrameRule(false);
  };

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finalize();
    return;
  }

  const cs = getComputedStyle(win);
  if (win.classList.contains('opening')) {
    win.style.transform = cs.transform === 'none' ? 'translate3d(0, 0, 0) scale(1)' : cs.transform;
    win.style.opacity = cs.opacity;
    win.classList.remove('opening');
  }
  const winRect = win.getBoundingClientRect();
  const targetRect = resolvePopupOriginRect(win._originEl, win._originRect);
  win.classList.add('closing');
  win.getBoundingClientRect();
  win.style.transform = popupOriginTransform(winRect, targetRect);
  win.style.opacity = '0';

  win._onCloseTransEnd = (ev) => {
    if (ev.target === win && ev.propertyName === 'transform') finalize();
  };
  win.addEventListener('transitionend', win._onCloseTransEnd);
  win._closeTimer = setTimeout(finalize, 310);
}

const POPUP_ICONS = {
  back: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M15 18l-6-6 6-6"/></svg>',
  forward: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 18l6-6-6-6"/></svg>',
  reload: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5"/></svg>',
  expand: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
  openTab: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14 3h7v7M10 14L21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>',
};

async function openAppPopup(app) {
  const safeUrl = safeHttpUrl(app.url);
  if (!safeUrl || !popupLayer) return;
  const originOpt = arguments[1] || {};
  const originEl = originOpt.originEl || (document.activeElement?.closest?.('.tile') ? (document.activeElement.querySelector('img') || document.activeElement) : null);
  const originRect = originOpt.originRect || null;
  closeSettings();
  const win = document.createElement('section');
  win.className = 'ap-win';
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-label', app.name);
  win._returnFocus = document.activeElement;
  win._originEl = originEl;
  win._originRect = originRect;
  win.innerHTML = `
    <header class="ap-bar">
      <div class="ap-app">
        <img class="ap-ico" alt="">
        <div class="ap-meta"><span class="ap-name"></span><span class="ap-host"></span></div>
      </div>
      <div class="ap-acts">
        <button type="button" class="ap-btn ap-back" title="Back" aria-label="Back" disabled>${POPUP_ICONS.back}</button>
        <button type="button" class="ap-btn ap-fwd" title="Forward" aria-label="Forward" disabled>${POPUP_ICONS.forward}</button>
        <button type="button" class="ap-btn ap-reload" title="Reload" aria-label="Reload">${POPUP_ICONS.reload}</button>
        <button type="button" class="ap-btn ap-full" title="Full screen (open in current tab)" aria-label="Full screen">${POPUP_ICONS.expand}<span>Full screen</span></button>
        <a class="ap-btn ap-tab" target="_blank" rel="noopener" title="Open in new tab" aria-label="Open in new tab">${POPUP_ICONS.openTab}</a>
        <button type="button" class="ap-btn ap-close" title="Close" aria-label="Close">${POPUP_ICONS.close}</button>
      </div>
    </header>
    <div class="ap-body">
      <div class="ap-load"><span class="spinner"></span></div>
      <iframe allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write; accelerometer; gyroscope; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    </div>
    ${['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((d) => `<div class="ap-rz ap-rz-${d}" data-rz="${d}" aria-hidden="true"></div>`).join('')}`;

  win.querySelector('.ap-ico').src = iconSrc(app);
  win.querySelector('.ap-name').textContent = app.name;
  win.querySelector('.ap-host').textContent = hostOf(safeUrl);
  win.querySelector('.ap-tab').href = safeUrl;
  const frame = win.querySelector('iframe');
  frame.title = app.name;
  const loadEl = win.querySelector('.ap-load');
  const backBtn = win.querySelector('.ap-back');
  const fwdBtn = win.querySelector('.ap-fwd');
  const fullBtn = win.querySelector('.ap-full');
  const bar = win.querySelector('.ap-bar');
  win._currentUrl = safeUrl;
  const sendNav = (dir) => {
    try { frame.contentWindow?.postMessage({ type: 'bettertab-popup-nav', dir }, '*'); } catch {}
  };
  backBtn.addEventListener('click', () => sendNav('back'));
  fwdBtn.addEventListener('click', () => sendNav('forward'));

  const n = popupLayer.children.length % 6;
  const initW = Math.min(840, Math.round((innerWidth || 1000) * 0.68));
  const initH = Math.min(600, Math.round((innerHeight || 760) * 0.68));
  const baseLeft = Math.max(16, Math.round(((innerWidth || 1000) - initW) / 2) + (n - 1) * 28);
  const baseTop = Math.max(16, Math.round(((innerHeight || 760) - initH) * 0.36) + n * 24);
  setPopupWinRect(win, {
    left: Math.min(baseLeft, Math.max(16, (innerWidth || 1000) - initW - 16)),
    top: Math.min(baseTop, Math.max(16, (innerHeight || 760) - initH - 16)),
    width: initW,
    height: initH,
  });

  win.addEventListener('pointerdown', () => focusPopupWin(win), true);
  frame.addEventListener('load', () => { clearTimeout(win._loadTimer); loadEl.hidden = true; });
  fullBtn.addEventListener('click', () => {
    if (win.classList.contains('expanding') || win.classList.contains('closing')) return;
    clearTimeout(win._openTimer);
    if (win._onOpenTransEnd) {
      win.removeEventListener('transitionend', win._onOpenTransEnd);
      win._onOpenTransEnd = null;
    }
    win.classList.remove('opening');
    win.style.transform = '';
    win.style.opacity = '';
    let targetUrl = win._currentUrl || safeUrl;
    try {
      const innerHref = safeHttpUrl(frame.contentWindow?.location?.href);
      if (innerHref) targetUrl = innerHref;
    } catch {}
    focusPopupWin(win);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      location.assign(targetUrl);
      return;
    }
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      clearTimeout(fallbackTimer);
      location.assign(targetUrl);
    };
    const fallbackTimer = setTimeout(go, 360);
    win.addEventListener('transitionend', (ev) => {
      if (ev.target === win && (ev.propertyName === 'width' || ev.propertyName === 'height')) go();
    });
    requestAnimationFrame(() => win.classList.add('expanding'));
  });
  win.querySelector('.ap-reload').addEventListener('click', async () => {
    loadEl.hidden = false;
    clearTimeout(win._loadTimer);
    await ensurePopupFrameRule(true);
    if (!win.isConnected || win.classList.contains('closing')) return;
    if (win._hasFrameBridge) sendNav('reload');
    else frame.src = win._currentUrl || safeUrl;
    win._loadTimer = setTimeout(() => { loadEl.hidden = true; }, 4000);
  });
  win.querySelector('.ap-close').addEventListener('click', () => closePopupWin(win));

  // Drag titlebar to move (GPU translate3d on rAF for max FPS)
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.ap-acts, button, a') || win.classList.contains('expanding') || win.classList.contains('closing')) return;
    e.preventDefault();
    focusPopupWin(win);
    const pid = e.pointerId;
    const x0 = e.clientX, y0 = e.clientY;
    const r0 = { ...win._rect };
    const vw = Math.max(POPUP_MIN_W, innerWidth || 800);
    const vh = Math.max(POPUP_MIN_H, innerHeight || 600);
    const minTx = -(r0.width - 140) - r0.left;
    const maxTx = (vw - 140) - r0.left;
    const minTy = -r0.top;
    const maxTy = (vh - 44) - r0.top;
    let tx = 0, ty = 0, dragRaf = 0;
    win.classList.add('dragging');
    bar.setPointerCapture(pid);
    const paintDrag = () => {
      dragRaf = 0;
      win.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    };
    const move = (ev) => {
      if (ev.pointerId !== pid) return;
      tx = Math.round(Math.max(minTx, Math.min(maxTx, ev.clientX - x0)));
      ty = Math.round(Math.max(minTy, Math.min(maxTy, ev.clientY - y0)));
      if (!dragRaf) dragRaf = requestAnimationFrame(paintDrag);
    };
    const stop = (ev) => {
      if (ev && ev.type !== 'blur' && ev.pointerId !== pid) return;
      if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('blur', stop);
      win.style.transform = '';
      win.classList.remove('dragging');
      if (tx || ty) setPopupWinRect(win, { ...r0, left: r0.left + tx, top: r0.top + ty });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('blur', stop);
  });
  // 8-way edge & corner resize (rAF throttled)
  win.querySelectorAll('.ap-rz').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || win.classList.contains('expanding') || win.classList.contains('closing')) return;
      e.preventDefault();
      e.stopPropagation();
      focusPopupWin(win);
      const dir = handle.dataset.rz;
      const pid = e.pointerId;
      const x0 = e.clientX, y0 = e.clientY;
      const r0 = { ...win._rect };
      let lastX = x0, lastY = y0, rzRaf = 0;
      win.classList.add('resizing');
      handle.setPointerCapture(pid);
      const paintResize = () => {
        rzRaf = 0;
        const dx = lastX - x0, dy = lastY - y0;
        let { left, top, width, height } = r0;
        const vw = innerWidth || 1000, vh = innerHeight || 760;
        if (dir.includes('e')) width = Math.min(vw - left, Math.max(POPUP_MIN_W, r0.width + dx));
        if (dir.includes('s')) height = Math.min(vh - top, Math.max(POPUP_MIN_H, r0.height + dy));
        if (dir.includes('w')) {
          const maxLeft = r0.left + r0.width - POPUP_MIN_W;
          left = Math.max(0, Math.min(maxLeft, r0.left + dx));
          width = r0.left + r0.width - left;
        }
        if (dir.includes('n')) {
          const maxTop = r0.top + r0.height - POPUP_MIN_H;
          top = Math.max(0, Math.min(maxTop, r0.top + dy));
          height = r0.top + r0.height - top;
        }
        setPopupWinRect(win, { left, top, width, height });
      };
      const move = (ev) => {
        if (ev.pointerId !== pid) return;
        lastX = ev.clientX;
        lastY = ev.clientY;
        if (!rzRaf) rzRaf = requestAnimationFrame(paintResize);
      };
      const stop = (ev) => {
        if (ev && ev.type !== 'blur' && ev.pointerId !== pid) return;
        if (rzRaf) { cancelAnimationFrame(rzRaf); paintResize(); }
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        removeEventListener('blur', stop);
        win.classList.remove('resizing');
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', stop);
      addEventListener('pointercancel', stop);
      addEventListener('blur', stop);
    });
  });

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const startRect = originRect || resolvePopupOriginRect(originEl);
    win.style.transform = popupOriginTransform(win._rect, startRect);
    win.style.opacity = '0.35';
    popupLayer.append(win);
    focusPopupWin(win);
    win.getBoundingClientRect();
    win.classList.add('opening');
    win.style.transform = 'translate3d(0, 0, 0) scale(1)';
    win.style.opacity = '1';
    const finishOpen = () => {
      if (!win.isConnected || win.classList.contains('closing')) return;
      clearTimeout(win._openTimer);
      if (win._onOpenTransEnd) {
        win.removeEventListener('transitionend', win._onOpenTransEnd);
        win._onOpenTransEnd = null;
      }
      win.classList.remove('opening');
      if (!win.classList.contains('dragging') && !win.classList.contains('expanding')) {
        win.style.transform = '';
        win.style.opacity = '';
      }
    };
    win._onOpenTransEnd = (ev) => {
      if (ev.target === win && ev.propertyName === 'transform') finishOpen();
    };
    win.addEventListener('transitionend', win._onOpenTransEnd);
    win._openTimer = setTimeout(finishOpen, 350);
  } else {
    popupLayer.append(win);
    focusPopupWin(win);
  }
  await ensurePopupFrameRule(true);
  if (!win.isConnected || win.classList.contains('closing')) return;
  frame.src = safeUrl;
  win._loadTimer = setTimeout(() => { loadEl.hidden = true; }, 4000);
  fullBtn.focus({ preventScroll: true });
}

window.addEventListener('pagehide', () => {
  if (popupLayer?.children.length) ensurePopupFrameRule(false);
});
window.addEventListener('message', (e) => {
  if (e.data?.type !== 'bettertab-popup-state' || !popupLayer?.children.length) return;
  const win = [...popupLayer.querySelectorAll('.ap-win:not(.closing)')].find(
    (w) => w.querySelector('iframe')?.contentWindow === e.source,
  );
  if (!win) return;
  win._hasFrameBridge = true;
  const backBtn = win.querySelector('.ap-back');
  const fwdBtn = win.querySelector('.ap-fwd');
  if (backBtn) backBtn.disabled = !e.data.canBack;
  if (fwdBtn) fwdBtn.disabled = !e.data.canForward;
  const liveUrl = safeHttpUrl(e.data.url);
  if (liveUrl) {
    win._currentUrl = liveUrl;
    const tabLink = win.querySelector('.ap-tab');
    const hostEl = win.querySelector('.ap-host');
    if (tabLink) tabLink.href = liveUrl;
    if (hostEl) hostEl.textContent = hostOf(liveUrl);
  }
});

window.addEventListener('blur', () => {
  setTimeout(() => {
    const win = document.activeElement?.closest?.('.ap-win');
    if (win) focusPopupWin(win);
  }, 0);
});
window.addEventListener('resize', () => {
  popupLayer?.querySelectorAll('.ap-win:not(.expanding):not(.closing)').forEach((win) => {
    if (win._rect) setPopupWinRect(win, win._rect);
  });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !popupLayer?.children.length) return;
  const wins = [...popupLayer.querySelectorAll('.ap-win:not(.expanding):not(.closing)')].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0));
  const active = document.activeElement?.closest?.('.ap-win') || wins[0];
  if (active && (active.contains(document.activeElement) || wins.length === 1)) closePopupWin(active);
});

/* ============================ weather ============================ */

const WX_KEY = 'wx:cache';
const WX_TTL = 15 * 60 * 1000;
const wxEl = $('#weather');
let wxBusy = false;
let wxQueued = false;

async function weatherCoords() {
  const loc = state.settings.weatherLoc;
  if (!loc) return null;                  // no location chosen yet: nothing to show, nothing asked
  if (!loc.auto) return { lat: loc.lat, lon: loc.lon, name: loc.name };
  try {
    const pos = await currentPosition();
    await store.set({ 'wx:coords': pos });
    return { ...pos, name: '' };
  } catch {
    const saved = (await store.get('wx:coords'))['wx:coords'];
    return saved ? { ...saved, name: '' } : null;
  }
}

function paintWeather(w) {
  if (!w || !state.settings.weatherOn) { wxEl.hidden = true; return; }
  $('#wxIcon').innerHTML = iconSvg(w.code, w.isDay);
  $('#wxTemp').textContent = `${Math.round(w.temp)}°${w.unit === 'fahrenheit' ? 'F' : 'C'}`;
  wxEl.title = [describe(w.code), w.name].filter(Boolean).join(' · ');
  wxEl.hidden = false;
  fitTopbar();
}

async function refreshWeather(force = false) {
  if (!state.settings.weatherOn) { wxEl.hidden = true; fitTopbar(); return; }
  const unit = state.settings.weatherUnit;
  const loc = state.settings.weatherLoc;
  const locKey = !loc ? 'none' : loc.auto ? 'auto' : `${loc.lat},${loc.lon}`;
  const cached = (await store.get(WX_KEY))[WX_KEY];
  const fits = cached && cached.unit === unit && cached.locKey === locKey;
  if (fits) paintWeather(cached);          // show the last reading straight away
  if (!force && fits && Date.now() - cached.at < WX_TTL) return;
  if (wxBusy) { if (force) wxQueued = true; return; }
  wxBusy = true;
  try {
    const c = await weatherCoords();
    if (!c) { if (!fits) wxEl.hidden = true; return; }
    const now = await fetchCurrent(c.lat, c.lon, unit);
    const w = { ...now, unit, locKey, name: c.name, at: Date.now() };
    await store.set({ [WX_KEY]: w });
    paintWeather(w);
  } catch {
    if (!fits) wxEl.hidden = true;        // offline: keep whatever we had
  } finally {
    wxBusy = false;
    if (wxQueued) { wxQueued = false; refreshWeather(true); }
  }
}
setInterval(() => refreshWeather(), WX_TTL);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshWeather(); });

/* weather location row (rendered inside Settings) */
function renderLocationRow(el) {
  el.innerHTML = `<div class="loc-line">
      <div class="s-label"><div class="s-title">Location</div><div class="s-hint" id="locLabel"></div></div>
      <button type="button" class="btn sm ghost" id="useMyLoc">Use my location</button>
    </div>
    <div class="city-search">
      <input type="text" class="s-input" id="citySearch" placeholder="Search a city" aria-label="Search a city" spellcheck="false">
      <button type="button" class="btn sm ghost" id="citySearchBtn">Search</button>
    </div>
    <div class="city-results" id="cityResults"></div>`;
  el.querySelector('#useMyLoc').addEventListener('click', async () => {
    const btn = el.querySelector('#useMyLoc');
    btn.disabled = true; btn.textContent = 'Finding you…';
    try {
      const pos = await currentPosition();   // the browser asks for permission here
      await store.set({ 'wx:coords': pos });
      state.settings.weatherLoc = { auto: true };
      save(); refreshWeather(true);
    } catch {
      $('#locLabel').textContent = 'Couldn’t get your location. Allow it for this page, or search a city.';
      btn.disabled = false; btn.textContent = 'Use my location';
      return;
    }
    settingsUI.refresh();
  });
  el.querySelector('#citySearchBtn').addEventListener('click', runCitySearch);
  el.querySelector('#citySearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runCitySearch(); } });
}
const locName = () => { const l = state.settings.weatherLoc; return !l ? '' : l.auto ? 'My location' : l.name; };
function refreshLocationRow() {
  const loc = state.settings.weatherLoc, btn = $('#useMyLoc');
  $('#locLabel').textContent = !loc ? 'Not set: use your location or search a city'
    : loc.auto ? 'Your current location' : `${loc.name}${loc.detail ? ', ' + loc.detail : ''}`;
  // Always there; shows when it's the one in use.
  const on = !!loc?.auto;
  btn.disabled = on;
  btn.textContent = on ? 'Using my location' : 'Use my location';
  btn.setAttribute('aria-pressed', String(on));
}
let citySearchSeq = 0;
async function runCitySearch() {
  const seq = ++citySearchSeq;
  const q = $('#citySearch').value.trim();
  const box = $('#cityResults');
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="msg">Searching…</div>';
  try {
    const list = await searchCities(q);
    if (seq !== citySearchSeq) return;
    box.innerHTML = list.length ? '' : '<div class="msg">No places found</div>';
    for (const c of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.name;
      const d = document.createElement('span');
      d.textContent = c.detail;
      b.append(d);
      b.addEventListener('click', () => {
        state.settings.weatherLoc = { name: c.name, detail: c.detail, lat: c.lat, lon: c.lon };
        box.innerHTML = '';
        $('#citySearch').value = '';
        save(); settingsUI.refresh(); refreshWeather(true);
      });
      box.append(b);
    }
  } catch {
    box.innerHTML = '<div class="msg">Couldn’t search right now. Check your connection.</div>';
  }
}

/* ============================ keep watching ============================ */

const WATCH_MAX_AGE = 1000 * 60 * 60 * 24 * 21; // hide after 3 weeks
const MAX_CARDS = 3;
const continueEl = $('#continue');
const continueRow = $('#continueRow');

// Keep watching scrolls sideways when its cards don't fit the bar's width:
// faded edges and arrows show where more cards are; trackpad swipes (sideways or up/down) scroll it.
function updateContinueEdges() {
  const max = continueRow.scrollWidth - continueRow.clientWidth;
  continueEl.classList.toggle('overflow-l', continueRow.scrollLeft > 4);
  continueEl.classList.toggle('overflow-r', continueRow.scrollLeft < max - 4);
  // Fade the cards that cross a scrollable edge (see .watch-card.at-edge in styles.css).
  const row = continueRow.getBoundingClientRect();
  const fl = continueRow.scrollLeft > 4, fr = continueRow.scrollLeft < max - 4;
  for (const card of continueRow.children) {
    const r = card.getBoundingClientRect();
    const a = fl ? row.left - r.left : -9999, b = fr ? row.right - r.left : 9999;
    const edge = a > -72 || b < r.width + 72;
    card.classList.toggle('at-edge', edge);
    if (edge) { card.style.setProperty('--fa', a + 'px'); card.style.setProperty('--fb', b + 'px'); }
  }
}
continueRow.addEventListener('scroll', updateContinueEdges, { passive: true });
new ResizeObserver(updateContinueEdges).observe(continueRow);
new MutationObserver(() => requestAnimationFrame(updateContinueEdges)).observe(continueRow, { childList: true });
continueRow.addEventListener('wheel', (e) => {
  if (continueRow.scrollWidth <= continueRow.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  e.preventDefault();
  continueRow.scrollBy({ left: e.deltaY, behavior: 'auto' });
}, { passive: false });
continueEl.querySelectorAll('.cw-arrow').forEach((b) => b.addEventListener('click', () => {
  const step = Math.max(continueRow.clientWidth * 0.8, 200);
  continueRow.scrollBy({ left: b.classList.contains('left') ? -step : step });
}));

function timeLeft(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m}m left`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m left` : `${h}h left`;
}

function episodeLabel(rec) {
  if (typeof rec.episode === 'string') return rec.episode;          // older saves ("S3 E2")
  if (rec.season && rec.episode) return `S${rec.season} E${rec.episode}`;
  if (rec.episode) return `E${rec.episode}`;
  return '';                                                       // a movie or video
}

function serviceIcon(svc) {
  for (const p of state.profiles) {
    for (const a of p.apps) {
      if (svc.match.test(a.url)) {
        if (a.icon?.kind === 'remote') return a.icon.url;
        if (iconCache.has(a.id)) return iconCache.get(a.id);
      }
    }
  }
  return null;
}

async function renderContinue() {
  const shown = watchShown(); // per mode
  const on = !shown ? [] : WATCH_SERVICES.filter((svc) => state.settings[svc.setting] !== false);
  const got = on.length ? await store.get(on.map((svc) => watchKey(svc.id))) : {};
  const items = on
    .map((svc) => ({ svc, rec: got[watchKey(svc.id)] }))
    .filter(({ rec }) => {
      if (!rec?.url || !rec.duration) return false;
      const pct = rec.position / rec.duration;
      return pct > 0.01 && pct < 0.95
        && Date.now() - rec.updatedAt < WATCH_MAX_AGE
        && !(rec.dismissedAt && rec.dismissedAt >= rec.updatedAt);
    })
    .sort((a, b) => b.rec.updatedAt - a.rec.updatedAt)
    .slice(0, MAX_CARDS);

  const quiet = dockStack.classList.contains('mode-out');
  await flip(() => [searchEl, continueEl, ...continueRow.children],
    () => {
      continueEl.hidden = !items.length;
      continueRow.replaceChildren(...items.map((it) => watchCard(it.svc, it.rec)));
    },
    { key: (el) => el.dataset.key || el.id || el, enter: !quiet && booted });
  continueRow.scrollLeft = 0;
  requestAnimationFrame(updateContinueEdges);
  setTimeout(updateContinueEdges, 450); // after the cards' entrance animation
}

function dockTopWithoutWatch() {
  if (continueEl.hidden) return dockStack.getBoundingClientRect().top;
  continueEl.hidden = true;
  const top = dockStack.getBoundingClientRect().top;
  continueEl.hidden = false;
  return top;
}

// Would the widgets still fit with Keep watching showing? Measured by showing a stand-in card for
// a moment (and putting things back) in the same frame, so nothing flashes on screen.
function roomForWatch() {
  let top;
  if (!continueEl.hidden) top = dockStack.getBoundingClientRect().top;
  else {
    const kids = [...continueRow.children];
    continueEl.hidden = false;
    continueRow.replaceChildren(watchCard(WATCH_SERVICES[0], { url: '#', title: ' ', position: 1, duration: 2, updatedAt: Date.now() }));
    top = dockStack.getBoundingClientRect().top;
    continueRow.replaceChildren(...kids);
    continueEl.hidden = true;
  }
  return widgets.fitsAbove(top - 14); // same 14px gap as getBounds
}

function watchCard(svc, rec) {
  const pct = rec.position / rec.duration;
  const card = document.createElement('a');
  card.className = 'watch-card';
  card.dataset.key = svc.id;
  const safeUrl = safeHttpUrl(rec.url);
  if (safeUrl) card.href = safeUrl;
  card.title = `Continue ${rec.title}${episodeLabel(rec) ? ' — ' + episodeLabel(rec) : ''}${rec.episodeTitle ? ': ' + rec.episodeTitle : ''}`;

  const thumb = document.createElement('div');
  thumb.className = 'wc-thumb';
  const play = '<svg class="wc-play" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  const safePoster = safeHttpUrl(rec.poster);
  if (safePoster) {
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = safePoster;
    img.onerror = () => { thumb.innerHTML = play; };
    thumb.append(img);
  } else {
    thumb.innerHTML = play;
  }

  const body = document.createElement('div');
  body.className = 'wc-body';
  const service = document.createElement('div');
  service.className = 'wc-service';
  const badge = document.createElement('span');
  badge.className = 'wc-badge';
  badge.style.background = svc.color;
  const icon = serviceIcon(svc);
  if (icon) { const i = document.createElement('img'); i.alt = ''; i.src = icon; badge.append(i); }
  else badge.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true"><path fill="#fff" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  service.append(badge, document.createTextNode(svc.name));

  const title = document.createElement('div');
  title.className = 'wc-title';
  title.textContent = rec.title;
  const ep = document.createElement('div');
  ep.className = 'wc-ep';
  ep.textContent = [episodeLabel(rec) || rec.sub, timeLeft(rec.duration - rec.position)].filter(Boolean).join(' · ');
  const bar = document.createElement('div');
  bar.className = 'wc-bar';
  bar.innerHTML = `<span style="width:${(pct * 100).toFixed(1)}%"></span>`;
  body.append(service, title, ep, bar);

  const x = document.createElement('button');
  x.className = 'wc-x';
  x.type = 'button';
  x.setAttribute('aria-label', 'Dismiss');
  x.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
  x.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    card.style.pointerEvents = 'none';
    await exit(card);
    await store.set({ [watchKey(svc.id)]: { ...rec, dismissedAt: Date.now() } });
    renderContinue();
  });

  card.append(thumb, body, x);
  return card;
}

/* ============================ search ============================ */

const searchEl = $('#search');
let tabEngine = null;
const searchUI = createSearch({
  root: searchEl,
  // Apps from every mode, the current mode's first, without duplicates.
  getApps: () => {
    const seen = new Set();
    const order = [profile(), ...state.profiles.filter((p) => p !== profile())];
    return order.flatMap((p) => p.apps).filter((a) => (seen.has(a.url) ? false : seen.add(a.url)));
  },
  iconFor: (a) => iconSrc(a),
  // With "Remember last service" off, a pick in the bar lasts for this tab only.
  getEngine: () => tabEngine || state?.settings?.searchEngine || 'google',
  setEngine: (id) => { if (state.settings.searchRemember === false) tabEngine = id; else { tabEngine = null; state.settings.searchEngine = id; save(); } },
  getOptions: () => ({
    apps: state?.settings?.searchApps !== false,
    newTab: !!state?.settings?.searchNewTab,
    anywhere: state?.settings?.searchAnywhere !== false,
    hints: state?.settings?.searchHints !== false,
  }),
});
function applySearchOn() {
  const hide = !searchShown(); // per mode
  if (searchEl.hidden === hide) return;
  flip(() => [searchEl, continueEl], () => { searchEl.hidden = hide; }, { enter: booted });
}

/* ============================ widgets ============================ */

const widgetLayer = $('#widgetLayer');
// Edge stacks stop just above the bar and the Keep watching cards.
function updateWidgetBounds() {
  const top = dockStack.getBoundingClientRect().top;
  widgetLayer.style.setProperty('--w-bottom', Math.max(120, innerHeight - top + 14) + 'px');
  if (state) widgets.render(); // the grid ends just above the bar
}
addEventListener('resize', updateWidgetBounds);
new ResizeObserver(updateWidgetBounds).observe(dockStack);
// Opening a tab: the widgets are placed once, with everything around them ready, then fade in.
let widgetsShown = false;
function showWidgetsFirst() {
  if (widgetsShown) return;
  widgetsShown = true;
  updateWidgetBounds(); // measures the bar and Keep watching, then lays the widgets out
  requestAnimationFrame(() => {
    widgetLayer.classList.add('w-enter');
    widgetLayer.classList.remove('w-hold');
    setTimeout(() => widgetLayer.classList.remove('w-enter'), 600);
  });
}
const widgets = createWidgetLayer({
  layer: widgetLayer,
  getList: () => (profile().widgets = profile().widgets || []),
  save,
  getSettings: () => state.settings,
  apps: { all: () => profile().apps, onBar: barApps, icon: iconSrc, changed: () => renderDock() },
  // The other modes, for a widget's right-click "Move to …".
  modes: {
    others: () => (modesOn() ? state.profiles.filter((p) => p.id !== state.activeProfile).map((p) => ({ id: p.id, name: p.name })) : []),
    listOf: (id) => { const p = state.profiles.find((x) => x.id === id); return p ? (p.widgets = p.widgets || []) : null; },
  },
  // Imaginary rounded rectangle: under the mode switcher, above the Keep watching cards and bar.
  // Left and right edges line up with the mode switcher and the night button.
  // { noWatch: true } measures as if Keep watching were off (hidden for a moment in the same
  // frame, so nothing flashes): the widget limit never counts its space.
  getBounds: ({ noWatch = false } = {}) => {
    const topEl = $('#profiles').hidden ? $('#nightBtn') : $('#profiles');
    const right = $('#nightBtn').getBoundingClientRect().right || innerWidth - 16;
    const left = $('#profiles').hidden ? innerWidth - right : $('#profiles').getBoundingClientRect().left;
    return {
      left,
      right,
      top: topEl.getBoundingClientRect().bottom + 14,
      bottom: (noWatch ? dockTopWithoutWatch() : dockStack.getBoundingClientRect().top) - 14,
    };
  },
});

/* ============================ boot ============================ */

// Look again when you come back to the tab (e.g. after opening Gmail).
document.addEventListener('visibilitychange', () => { if (!document.hidden && state) addGoogleFolder(); });
// The first time Gmail accounts are found on this browser, a "Gmail accounts" widget is added
// for them (once; remove it and it stays gone, and it's always in + → Widgets).
async function addGoogleFolder() {
  if (state.gaccAdded) return;
  const list = await loadGoogleAccounts().catch(() => []);
  if (!list.length) return; // not signed in to Gmail yet: try again later
  state.gaccAdded = true;
  save();
  if (!state.profiles.some((p) => (p.widgets || []).some((w) => w.type === 'gaccounts'))) {
    if (state.settings.widgetsShown === false) { state.settings.widgetsShown = true; applyWidgetsShown(); }
    widgets.add('gaccounts');
  }
}

/* ---------- "A new version is out" (js/updates.js) ---------- */
let appVersion = '', updateFound = null, updateHint = 'Checks for a new version once a day', updateFolder = '';
folderName().then((n) => { updateFolder = n; }).catch(() => {});
currentVersion().then((v) => { appVersion = v; });
function hideUpdate() {
  const el = $('#updNote');
  if (!el) return;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 300);
}
const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
const NOTE_SUB = (inPlace) => (inPlace
  ? 'Installs in a few seconds. Your settings, notes and wallpapers stay.'
  : 'Download it, unzip it over your BetterTab folder, then press ↻ on the extensions page.');

/** The update card: BetterTab's icon, the version change, a progress bar while it installs. */
async function showUpdate({ again = false, forceShow = false } = {}) {
  if (!forceShow && state.settings.updateCheck === false) return;
  const rel = again ? updateFound : await checkForUpdate().catch(() => null);
  if (!rel) return;
  updateFound = rel;
  $('#updNote')?.remove();
  const el = document.createElement('div');
  el.id = 'updNote';
  el.className = 'upd-note';
  el.setAttribute('role', 'status');
  const inPlace = canUpdateInPlace();
  el.innerHTML = `
    <div class="upd-top">
      <img class="upd-logo" src="assets/icon48.png" alt="">
      <div class="upd-titles"><span class="upd-kicker">Update available</span><b class="upd-title"></b><span class="upd-ver"></span></div>
      <button type="button" class="upd-x" aria-label="Dismiss until the next version" title="Dismiss until the next version">${X_ICON}</button>
    </div>
    <p class="upd-sub"></p>
    <div class="upd-bar" hidden><span></span></div>
    <div class="upd-btns">${inPlace ? '<button type="button" class="upd-btn primary wide" data-k="go">Update now</button>' : ''}<a class="upd-btn" target="_blank" rel="noopener" data-k="notes">What’s new</a><a class="upd-btn${inPlace ? '' : ' primary'}" target="_blank" rel="noopener" data-k="dl">Download</a></div>`;
  el.querySelector('.upd-title').textContent = `BetterTab ${rel.version}`;
  el.querySelector('.upd-ver').textContent = appVersion ? `You have ${appVersion}` : '';
  el.querySelector('.upd-sub').textContent = NOTE_SUB(inPlace);
  el.querySelector('[data-k="notes"]').href = rel.notes;
  el.querySelector('[data-k="dl"]').href = rel.download;
  el.querySelector('[data-k="go"]')?.addEventListener('click', (e) => runUpdate(rel, el, e.currentTarget));
  el.querySelector('.upd-x').addEventListener('click', () => { dismissUpdate(rel.version); hideUpdate(); });
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}

// Before the folder picker opens (first time only): say exactly which folder to choose.
const askForFolder = () => uiConfirm({
  title: 'Choose your BetterTab folder',
  message: 'Next, pick the folder BetterTab is installed in: the one you chose with “Load unpacked”, with manifest.json inside. Then allow BetterTab to edit it.\n\nNot sure where it is? Open chrome://extensions, click Details on BetterTab and look at “Loaded from”.',
  confirmLabel: 'Choose folder',
});

// "Update now" (js/updater.js): writes the new release into the BetterTab folder, then reloads.
async function runUpdate(rel, note, btn) {
  const sub = note?.querySelector('.upd-sub'), bar = note?.querySelector('.upd-bar');
  const noteBtn = note?.querySelector('[data-k="go"]');
  const btns = [...new Set([btn, noteBtn].filter(Boolean))];
  const say = (t, bad = false) => { if (sub) { sub.textContent = t; sub.classList.toggle('upd-err', bad); } else if (bad) uiAlert({ title: 'Couldn’t update', message: t }); };
  const progress = (f) => {
    if (!bar) return;
    bar.hidden = f == null;
    if (f != null) bar.firstElementChild.style.width = `${Math.round(f * 100)}%`;
  };
  for (const b of btns) { b.disabled = true; b.textContent = 'Updating…'; }
  note?.classList.add('busy');
  try {
    await installUpdate(rel, (t, f) => { say(t); progress(f); }, { beforePick: askForFolder });
    updateFolder = await folderName().catch(() => updateFolder);
    note?.classList.add('done');
  } catch (e) {
    note?.classList.remove('busy');
    progress(null);
    for (const b of btns) { b.disabled = false; b.textContent = 'Update now'; }
    if (e?.name === 'AbortError') { say(NOTE_SUB(true)); return; } // closed the folder picker
    say(`${e?.message || 'The update didn’t finish.'} You can also use Download.`, true);
  }
}
// After an update: a short confirmation on the next new tab.
async function sayUpdated() {
  const v = (await store.get(JUST_UPDATED))[JUST_UPDATED];
  if (!v) return;
  await store.remove(JUST_UPDATED);
  if (v !== appVersion && v !== (await currentVersion())) return; // didn't take (e.g. not reloaded from that folder)
  const el = document.createElement('div');
  el.className = 'upd-note upd-done';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div class="upd-top"><img class="upd-logo" src="assets/icon48.png" alt=""><div class="upd-titles"><span class="upd-kicker upd-ok">Updated</span><b class="upd-title"></b><span class="upd-ver">Your settings, notes and wallpapers are all here.</span></div></div>`;
  el.querySelector('.upd-title').textContent = `BetterTab ${v}`;
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); }, 5000);
}

async function boot() {
  store.remove('watch:youtube'); // Keep watching no longer supports YouTube
  store.remove('gacc:seen');     // the old Gmail-page account list (accounts now come from Gmail's feed)
  const got = await store.get('state');
  const firstNotes = !got.state?.notesAdded; // Notes was just added to the bar: keep that
  state = normalize(got.state?.profiles ? got.state : freshState());
  if (state !== got.state || firstNotes) await store.set({ state });
  // Load every mode's icons before widgets draw, so app folders show real icons, not letters.
  await loadIcons(state.profiles.flatMap((p) => p.apps));
  document.body.dataset.mode = state.activeProfile;
  applyTypeStyle();
  initSettings();
  applyWallpaper();
  applyNight();
  applyWidgetsShown();
  applySearchOn(); searchUI.refresh();
  tick();
  renderProfiles();
  await renderDock();
  // The widgets' area ends above the bar and Keep watching: lay them out once those are drawn.
  await renderContinue().catch(() => {});
  showWidgetsFirst();
  refreshWeather();
  addGoogleFolder();
  setTimeout(showClockFirst, 1500); // a wallpaper that never loads still gets its clock
  setTimeout(showWidgetsFirst, 1500); // and widgets show even if something above got stuck
  setTimeout(() => showUpdate(), 1500); // after the page has settled
  setTimeout(() => sayUpdated(), 900);

  setTimeout(() => { booted = true; }, 600);
  // Notes opens from its tile, search or a folder via #notes.
  const notesFromHash = () => {
    if (location.hash !== '#notes') return;
    history.replaceState(null, '', location.pathname + location.search);
    openNotes();
  };
  addEventListener('hashchange', notesFromHash);
  notesFromHash();
  // Keep several open tabs in sync, and pick up Prime Video progress live.
  store.onChange(async (changes) => {
    if (Object.keys(changes).some((k) => k.startsWith('watch:') && k !== 'watch:netflix-art')) renderContinue();
    if (!changes.state || selfWrite) return;
    const fresh = (await store.get('state')).state;
    if (!fresh) return;
    state = normalize(fresh);
    applyTypeStyle();
    renderContinue();
    refreshWeather();
    applyWallpaper();
    syncAdvanced();
    if (sdlg.open) settingsUI.refresh();
    document.body.dataset.mode = state.activeProfile;
    iconCache.clear();
    applyNight();
    applyWidgetsShown();
    applySearchOn();
    searchUI.refresh();
    renderProfiles();
    if (!document.activeElement?.closest?.('.widget')) widgets.reset();
    if (!document.querySelector('dialog[open]')) renderDock();
    loadIcons(state.profiles.flatMap((p) => p.apps)); // folders in other spots catch up too
  });
}
// If BetterTab can't start (saved data damaged in some unexpected way), show a way out instead of
// a blank new tab: save a copy of what's there, or start fresh. Notes and wallpapers are kept.
function showRecovery(err) {
  note('BetterTab could not start', err);
  if (document.getElementById('btRecover')) return;
  const box = document.createElement('dialog');
  box.id = 'btRecover';
  box.className = 'bt-recover';
  box.setAttribute('aria-labelledby', 'btRecoverTitle');
  box.innerHTML = `<h2 id="btRecoverTitle">BetterTab couldn’t start</h2>
      <p>Your saved setup looks damaged. You can keep a copy of it, then start fresh. Your notes and wallpapers stay.</p>
      <div class="bt-recover-btns"><button type="button" data-k="save">Save a copy</button><button type="button" class="primary" data-k="fresh">Start fresh</button></div>`;
  box.addEventListener('cancel', (e) => e.preventDefault());
  box.querySelector('[data-k="save"]').addEventListener('click', async () => {
    const all = await store.getAll().catch(() => ({}));
    const url = URL.createObjectURL(new Blob([JSON.stringify(all, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bettertab-damaged-setup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  box.querySelector('[data-k="fresh"]').addEventListener('click', async () => {
    const old = (await store.get('state').catch(() => ({}))).state;
    await store.set({ 'broken:state': old ?? null, state: freshState() });
    location.reload();
  });
  document.body.append(box);
  box.showModal();
  box.querySelector('.primary')?.focus();
}

boot().catch(showRecovery);
