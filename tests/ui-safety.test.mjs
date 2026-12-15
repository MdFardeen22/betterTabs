import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => {};
if (typeof globalThis.window === 'undefined') globalThis.window = { addEventListener() {} };
if (typeof globalThis.matchMedia !== 'function') globalThis.matchMedia = () => ({ matches: false });

test('newtab.html and styles.css align on tab aria-selected and recovery modal', () => {
  const html = readFileSync(new URL('../newtab.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(html, /id="addTabs"[\s\S]*role="tab" data-tab="apps" aria-selected="true"/);
  assert.match(html, /id="addTabs"[\s\S]*role="tab" data-tab="widgets" aria-selected="false"/);
  assert.match(html, /id="asMine"[\s\S]*id="asMineList"/);
  assert.match(html, /id="dockSep"[^>]*role="separator"/);
  assert.match(html, /class="popup-layer"[^>]*id="popupLayer"/);
  assert.match(html, /id="engineOverlay"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(css, /\.s-seg button\[aria-checked="true"\],\s*\.s-seg button\[aria-selected="true"\]/);
  assert.match(css, /\.wall-slot \.wi-x/);
  assert.match(css, /dialog\.bt-recover/);
});

test('settings-ui renders accessible file buttons, labeled text inputs, and safe sliders', async () => {
  const created = [];
  function makeEl(tag) {
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      className: '',
      attrs: {},
      style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
      listeners: {},
      dataset: {},
      classList: {
        set: new Set(),
        add(...cs) { cs.forEach((c) => this.set.add(c)); },
        remove(...cs) { cs.forEach((c) => this.set.delete(c)); },
        toggle(c, on) { if (on === undefined) on = !this.set.has(c); if (on) this.set.add(c); else this.set.delete(c); },
        contains(c) { return this.set.has(c); },
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      append(...nodes) {
        for (const n of nodes) {
          this.children.push(n);
          if (!this.firstChild) this.firstChild = n;
        }
      },
      querySelector(sel) {
        if (sel === '.s-head-title') return this._title ||= makeEl('span');
        if (sel === '.s-head-sum') return this._sum ||= makeEl('span');
        return null;
      },
      querySelectorAll() { return []; },
      set innerHTML(v) { this._html = v; },
      get innerHTML() { return this._html || ''; },
    };
    created.push(el);
    return el;
  }

  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.document = {
    createElement: makeEl,
    activeElement: null,
    addEventListener() {},
  };

  try {
    const { buildSettings } = await import('../js/settings-ui.js?test=1');
    const container = makeEl('div');
    const state = { name: '', sliderVal: undefined };
    let clickedFile = false;
    buildSettings(container, [
      {
        id: 'sec',
        title: 'Test',
        items: [
          { type: 'text', key: 'name', label: 'Brandfetch key' },
          { type: 'slider', key: 'sliderVal', label: 'Scale', min: 10, max: 10 },
          { type: 'buttons', label: 'Backup', buttons: [{ label: 'Import', file: true, accept: 'application/json', onFile() { clickedFile = true; } }] },
        ],
      },
    ], {
      settings: () => state,
      save: () => {},
    });

    const textInput = created.find((e) => e.tagName === 'INPUT' && e.type === 'text');
    assert.equal(textInput.getAttribute('aria-label'), 'Brandfetch key');

    const sliderInput = created.find((e) => e.tagName === 'INPUT' && e.type === 'range');
    assert.equal(sliderInput.value, 10);
    assert.equal(sliderInput.style.props['--fill'], '0%');

    const importBtn = created.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Import');
    assert.ok(importBtn, 'Import control must be a focusable <button>, not a <label>');
    const fileInput = created.find((e) => e.tagName === 'INPUT' && e.type === 'file');
    assert.ok(fileInput);
    let fileOpened = false;
    fileInput.click = () => { fileOpened = true; };
    importBtn.listeners.click[0]();
    assert.equal(fileOpened, true);
    assert.equal(clickedFile, false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.ResizeObserver = prevRO;
  }
});

test('app.js, widgets.js, and engine.js enforce URL/DOM safety and resize guards', () => {
  const appSrc = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const widgetsSrc = readFileSync(new URL('../js/widgets.js', import.meta.url), 'utf8');
  const moreSrc = readFileSync(new URL('../js/widgets-more.js', import.meta.url), 'utf8');
  const teamSrc = readFileSync(new URL('../js/team-widgets.js', import.meta.url), 'utf8');
  const engineSrc = readFileSync(new URL('../js/engine.js', import.meta.url), 'utf8');

  assert.match(appSrc, /img\.dataset\.appIcon\s*=\s*app\.id/);
  assert.match(appSrc, /safeHttpUrl\(a\.url\)/);
  assert.match(appSrc, /safeHttpUrl\(rec\.url\)/);
  assert.match(appSrc, /Object\.hasOwn\(p\.wallClocks,\s*id\)/);
  assert.match(appSrc, /function renderMyShortcuts\(\)/);
  assert.match(appSrc, /function renderBarShortcuts\(\)/);
  assert.match(appSrc, /const isNotes = app\?\.builtin === 'notes'/);
  assert.match(appSrc, /async function openAppPopup\(app\)/);

  assert.doesNotMatch(widgetsSrc, /data-mode="\$\{others\[0\]\.id\}"/);
  assert.doesNotMatch(widgetsSrc, /list\.splice\(i,\s*1\)/);
  assert.match(widgetsSrc, /if \(idx < 0\) return;\s*\n\s*list\.splice\(idx, 1\)/);

  assert.doesNotMatch(moreSrc, /title="\$\{x\.date\}"/);
  assert.match(moreSrc, /Number\.isFinite\(run\.endsAt\)/);

  assert.match(teamSrc, /new TextEncoder\(\)\.encode\(s\)/);
  assert.match(teamSrc, /\[A-Z\]\[A-Z0-9_\]\*/);

  assert.match(engineSrc, /if \(!W \|\| !H \|\| !img\) return false/);
  assert.match(engineSrc, /addEventListener\('pointercancel', stopPaint\)/);
});
