// Additional offline-ready widgets: Habit tracker, Countdown, Calculator, and Daily quote.

const uid = () => Math.random().toString(36).slice(2, 10);
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const I = {
  habits: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12l2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="4"/></svg>',
  countdown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4h11M6.5 20h11M8 4v3.5a4 4 0 0 0 4 4 4 4 0 0 0 4-4V4M8 20v-3.5a4 4 0 0 1 4-4 4 4 0 0 1 4 4V20"/></svg>',
  calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 7.5h7M8.5 12h1.5M14 12h1.5M8.5 16h1.5M14 16h1.5"/></svg>',
  quote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 11H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3a1 1 0 0 1 1 1v5c0 2.5-1.2 4.3-3.5 5.5M20 11h-4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3a1 1 0 0 1 1 1v5c0 2.5-1.2 4.3-3.5 5.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  del: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

/* ---------------- Habit tracker ---------------- */

function habitStreak(log = {}) {
  const d = new Date();
  const today = dayKey(d);
  let n = 0;
  if (log[today]) n++;
  d.setDate(d.getDate() - 1);
  while (log[dayKey(d)]) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function lastDays(count = 7) {
  const list = [];
  const d = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    list.push({ key: dayKey(x), label: x.toLocaleDateString([], { weekday: 'narrow' }) });
  }
  return list;
}

/* ---------------- Countdown ---------------- */

function defaultTargetDate() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return dayKey(d);
}

function parseTarget(dateStr, timeStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const tm = String(timeStr || '09:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  const hh = tm ? Math.min(23, Math.max(0, +tm[1])) : 9;
  const mm = tm ? Math.min(59, Math.max(0, +tm[2])) : 0;
  const dt = new Date(+m[1], +m[2] - 1, +m[3], hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime()) || dt.getMonth() !== +m[2] - 1 || dt.getDate() !== +m[3]) return null;
  return dt;
}

/* ---------------- Calculator engine (no eval) ---------------- */

function fmtNum(n) {
  if (!Number.isFinite(n)) return 'Error';
  if (Math.abs(n) >= 1e10 || (n !== 0 && Math.abs(n) < 1e-7)) return n.toExponential(4).replace(/\.?0+e/, 'e');
  const s = String(Number(n.toPrecision(10)));
  return s.length > 12 ? n.toPrecision(8) : s;
}

function applyOp(a, op, b) {
  if (op === '+') return a + b;
  if (op === '−') return a - b;
  if (op === '×') return a * b;
  if (op === '÷') return b === 0 ? NaN : a / b;
  return b;
}

/* ---------------- Curated quotes ---------------- */

const QUOTES = [
  ['Simplicity is about subtracting the obvious and adding the meaningful.', 'John Maeda'],
  ['Well begun is half done.', 'Aristotle'],
  ['Focus is saying no to the hundred other good ideas.', 'Steve Jobs'],
  ['You have power over your mind—not outside events. Realize this, and you will find strength.', 'Marcus Aurelius'],
  ['Small daily improvements over time lead to stunning results.', 'Robin Sharma'],
  ['It does not matter how slowly you go as long as you do not stop.', 'Confucius'],
  ['Do the hard things while they are easy and the great things while they are small.', 'Lao Tzu'],
  ['Less, but better.', 'Dieter Rams'],
  ['Action is the foundational key to all success.', 'Pablo Picasso'],
  ['Discipline is choosing between what you want now and what you want most.', 'Abraham Lincoln'],
  ['Luck is what happens when preparation meets opportunity.', 'Seneca'],
  ['Be like water making its way through cracks.', 'Bruce Lee'],
  ['We are what we repeatedly do. Excellence, then, is not an act, but a habit.', 'Will Durant'],
  ['Quality is never an accident; it is always the result of intelligent effort.', 'John Ruskin'],
  ['Start where you are. Use what you have. Do what you can.', 'Arthur Ashe'],
  ['Stay hungry, stay foolish.', 'Whole Earth Catalog'],
];

function dailyQuoteIndex() {
  const now = new Date();
  const days = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 86400000);
  return ((days % QUOTES.length) + QUOTES.length) % QUOTES.length;
}

export const customWidgets = {
  /* ---------- Habit tracker ---------- */
  habits: {
    showName: true,
    name: 'Habits',
    description: 'Daily check-ins with streaks and a 7-day dot strip.',
    icon: I.habits,
    size: '4x2',
    sizes: ['2x2', '2x4', '4x2', '4x4'],
    theme: {},
    create: () => ({
      title: 'Habits',
      dots: true,
      habits: [
        { id: uid(), name: 'Hydrate', log: {} },
        { id: uid(), name: 'Move 20m', log: {} },
        { id: uid(), name: 'Read 15m', log: {} },
      ],
    }),
    mount(body, w, api) {
      const d = w.data;
      if (!Array.isArray(d.habits)) d.habits = [];
      body.innerHTML = `
        <div class="hb">
          <div class="hb-list"></div>
          <form class="hb-add" autocomplete="off">
            <input type="text" maxlength="42" placeholder="Add a habit…" aria-label="New habit">
            <button type="submit" aria-label="Add habit">+</button>
          </form>
        </div>`;
      const listEl = body.querySelector('.hb-list');
      const form = body.querySelector('.hb-add');
      const input = form.querySelector('input');

      function draw() {
        const today = dayKey();
        const days = lastDays(7);
        const showDots = d.dots !== false;
        let doneToday = 0;
        listEl.innerHTML = '';

        for (const h of d.habits) {
          if (!h.log) h.log = {};
          const checked = !!h.log[today];
          if (checked) doneToday++;
          const streak = habitStreak(h.log);

          const row = document.createElement('div');
          row.className = 'hb-row' + (checked ? ' done' : '');

          const check = document.createElement('button');
          check.type = 'button';
          check.className = 'hb-chk';
          check.setAttribute('aria-pressed', String(checked));
          check.setAttribute('aria-label', `${h.name}: ${checked ? 'done' : 'not done'} today`);
          check.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
          check.addEventListener('click', () => {
            if (h.log[today]) delete h.log[today];
            else h.log[today] = true;
            api.save();
            draw();
          });

          const name = document.createElement('span');
          name.className = 'hb-name';
          name.textContent = h.name;

          const meta = document.createElement('div');
          meta.className = 'hb-meta';
          if (showDots) {
            const strip = document.createElement('div');
            strip.className = 'hb-dots';
            strip.setAttribute('aria-hidden', 'true');
            for (const day of days) {
              const dot = document.createElement('i');
              dot.title = day.key;
              if (h.log[day.key]) dot.classList.add('on');
              if (day.key === today) dot.classList.add('today');
              strip.append(dot);
            }
            meta.append(strip);
          }
          if (streak > 0) {
            const st = document.createElement('span');
            st.className = 'hb-streak';
            st.textContent = `${streak}d`;
            st.title = `${streak}-day streak`;
            meta.append(st);
          }

          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'hb-del';
          del.setAttribute('aria-label', `Remove ${h.name}`);
          del.innerHTML = I.del;
          del.addEventListener('click', () => {
            d.habits = d.habits.filter((x) => x !== h);
            api.save();
            draw();
          });

          row.append(check, name, meta, del);
          listEl.append(row);
        }
        api.setCount(d.habits.length ? `${doneToday}/${d.habits.length}` : '');
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        d.habits.push({ id: uid(), name, log: {} });
        input.value = '';
        api.save();
        draw();
      });

      draw();
    },
    settings: (w) => [
      { label: '7-day dots', title: 'Show the past week of check-ins on each row', get: () => w.data.dots !== false, set: (v) => { w.data.dots = v; } },
      {
        label: 'Clear today',
        disabled: () => !(w.data.habits || []).some((h) => h.log?.[dayKey()]),
        run: () => {
          const today = dayKey();
          for (const h of w.data.habits || []) if (h.log) delete h.log[today];
        },
      },
    ],
  },

  /* ---------- Countdown ---------- */
  countdown: {
    name: 'Countdown',
    description: 'Count down days, hours, and minutes to an upcoming event.',
    icon: I.countdown,
    size: '2x2',
    sizes: ['2x2', '2x4', '4x2', '4x4'],
    theme: {},
    create: () => ({ label: 'Launch day', date: defaultTargetDate(), time: '09:00', seconds: true, countUp: true }),
    mount(body, w) {
      const d = w.data;
      if (!d.date) d.date = defaultTargetDate();
      body.innerHTML = `
        <div class="cd">
          <div class="cd-top">
            <span class="cd-label"></span>
            <span class="cd-badge"></span>
          </div>
          <div class="cd-hero"></div>
          <div class="cd-grid"></div>
          <div class="cd-date"></div>
        </div>`;
      const labelEl = body.querySelector('.cd-label');
      const badgeEl = body.querySelector('.cd-badge');
      const heroEl = body.querySelector('.cd-hero');
      const gridEl = body.querySelector('.cd-grid');
      const dateEl = body.querySelector('.cd-date');

      function paint() {
        labelEl.textContent = d.label || 'Countdown';
        const target = parseTarget(d.date, d.time);
        if (!target) {
          badgeEl.textContent = 'Set date';
          heroEl.textContent = '—';
          gridEl.innerHTML = '';
          dateEl.textContent = 'Right-click → Settings to set YYYY-MM-DD';
          return;
        }
        const diffMs = target.getTime() - Date.now();
        const past = diffMs <= 0;
        const abs = Math.abs(diffMs);
        const secTotal = Math.floor(abs / 1000);
        const days = Math.floor(secTotal / 86400);
        const hrs = Math.floor((secTotal % 86400) / 3600);
        const mins = Math.floor((secTotal % 3600) / 60);
        const secs = secTotal % 60;

        const showSec = d.seconds !== false;
        const showClock = past && !d.countUp ? [0, 0, 0, 0] : [days, hrs, mins, secs];
        const [dd, hh, mm, ss] = showClock;

        badgeEl.textContent = past ? (d.countUp !== false ? 'Elapsed' : 'Arrived') : 'Left';
        badgeEl.classList.toggle('past', past);

        if (past && d.countUp === false) {
          heroEl.textContent = 'Today!';
        } else if (dd > 0) {
          heroEl.textContent = `${dd}d`;
        } else {
          heroEl.textContent = showSec
            ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
            : `${hh}h ${mm}m`;
        }

        const parts = [
          [String(dd), dd === 1 ? 'Day' : 'Days'],
          [String(hh).padStart(2, '0'), 'Hrs'],
          [String(mm).padStart(2, '0'), 'Min'],
          ...(showSec ? [[String(ss).padStart(2, '0'), 'Sec']] : []),
        ];
        gridEl.innerHTML = '';
        for (const [val, unit] of parts) {
          const cell = document.createElement('div');
          cell.className = 'cd-cell';
          cell.innerHTML = '<b></b><span></span>';
          cell.firstChild.textContent = val;
          cell.lastChild.textContent = unit;
          gridEl.append(cell);
        }

        dateEl.textContent = target.toLocaleString([], {
          month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
        });
      }

      paint();
      const timer = setInterval(() => {
        if (!body.isConnected) return clearInterval(timer);
        paint();
      }, d.seconds === false ? 15000 : 1000);
    },
    settings: (w) => [
      { label: 'Event', text: true, max: 40, placeholder: 'Trip, Launch, Exam…', get: () => w.data.label || '', set: (v) => { w.data.label = v || 'Countdown'; } },
      { label: 'Date', text: true, max: 10, placeholder: 'YYYY-MM-DD', hint: 'Format: YYYY-MM-DD', get: () => w.data.date || '', set: (v) => { if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(v)) w.data.date = v; } },
      { label: 'Time', text: true, max: 5, placeholder: '09:00', hint: '24h format: HH:MM', get: () => w.data.time || '09:00', set: (v) => { if (/^\d{1,2}:\d{2}$/.test(v)) w.data.time = v; } },
      { label: 'Show seconds', get: () => w.data.seconds !== false, set: (v) => { w.data.seconds = v; } },
      { label: 'Count up after', get: () => w.data.countUp !== false, set: (v) => { w.data.countUp = v; } },
    ],
  },

  /* ---------- Calculator ---------- */
  calc: {
    name: 'Calculator',
    description: 'Quick keyboard-ready calculator with click-to-copy.',
    icon: I.calc,
    size: '2x2',
    sizes: ['2x2', '2x4', '4x4'],
    theme: {},
    create: () => ({}),
    mount(body, w, api) {
      const calc = { display: '0', acc: null, op: null, fresh: true, expr: '' };
      if (w.data.last && Number.isFinite(+w.data.last)) calc.display = String(w.data.last);

      const keys = [
        ['AC', 'fn', 'clear'], ['±', 'fn', 'sign'], ['%', 'fn', 'pct'], ['÷', 'op', '÷'],
        ['7', 'num', '7'], ['8', 'num', '8'], ['9', 'num', '9'], ['×', 'op', '×'],
        ['4', 'num', '4'], ['5', 'num', '5'], ['6', 'num', '6'], ['−', 'op', '−'],
        ['1', 'num', '1'], ['2', 'num', '2'], ['3', 'num', '3'], ['+', 'op', '+'],
        ['0', 'num zero', '0'], ['.', 'num', '.'], ['=', 'op eq', '='],
      ];

      body.innerHTML = `
        <div class="cc" tabindex="0" role="region" aria-label="Calculator">
          <button type="button" class="cc-screen" title="Click to copy result">
            <span class="cc-expr"></span>
            <span class="cc-val">0</span>
          </button>
          <div class="cc-keys"></div>
        </div>`;

      const root = body.querySelector('.cc');
      const screen = body.querySelector('.cc-screen');
      const exprEl = body.querySelector('.cc-expr');
      const valEl = body.querySelector('.cc-val');
      const keysEl = body.querySelector('.cc-keys');

      for (const [label, cls, action] of keys) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `cc-key ${cls}`;
        b.dataset.act = action;
        b.textContent = label;
        b.addEventListener('click', () => press(action));
        keysEl.append(b);
      }

      function render() {
        valEl.textContent = calc.display;
        exprEl.textContent = calc.expr;
        const clearBtn = keysEl.querySelector('[data-act="clear"]');
        if (clearBtn) clearBtn.textContent = calc.display !== '0' || calc.acc !== null ? 'C' : 'AC';
        keysEl.querySelectorAll('.cc-key.op:not(.eq)').forEach((btn) => {
          btn.classList.toggle('active', calc.fresh && calc.op === btn.dataset.act);
        });
      }

      function press(act) {
        if (/^[0-9]$/.test(act)) {
          if (calc.display === 'Error' || calc.fresh) {
            calc.display = act;
            calc.fresh = false;
          } else if (calc.display.replace('-', '').length < 11) {
            calc.display = calc.display === '0' ? act : calc.display + act;
          }
        } else if (act === '.') {
          if (calc.display === 'Error' || calc.fresh) {
            calc.display = '0.';
            calc.fresh = false;
          } else if (!calc.display.includes('.')) {
            calc.display += '.';
          }
        } else if (act === 'clear') {
          if (calc.display !== '0' && !calc.fresh) {
            calc.display = '0';
            calc.fresh = true;
          } else {
            calc.display = '0';
            calc.acc = null;
            calc.op = null;
            calc.fresh = true;
            calc.expr = '';
          }
        } else if (act === 'sign') {
          if (calc.display !== '0' && calc.display !== 'Error') {
            calc.display = calc.display.startsWith('-') ? calc.display.slice(1) : '-' + calc.display;
          }
        } else if (act === 'pct') {
          const v = parseFloat(calc.display);
          if (Number.isFinite(v)) calc.display = fmtNum(v / 100);
          calc.fresh = true;
        } else if (act === 'back') {
          if (!calc.fresh && calc.display !== 'Error') {
            calc.display = calc.display.length > 1 && !(calc.display.length === 2 && calc.display[0] === '-') ? calc.display.slice(0, -1) : '0';
          }
        } else if (['+', '−', '×', '÷'].includes(act)) {
          const cur = parseFloat(calc.display);
          if (calc.acc !== null && calc.op && !calc.fresh && Number.isFinite(cur)) {
            calc.acc = applyOp(calc.acc, calc.op, cur);
            calc.display = fmtNum(calc.acc);
          } else if (Number.isFinite(cur)) {
            calc.acc = cur;
          }
          calc.op = act;
          calc.fresh = true;
          calc.expr = Number.isFinite(calc.acc) ? `${fmtNum(calc.acc)} ${act}` : '';
        } else if (act === '=') {
          const cur = parseFloat(calc.display);
          if (calc.acc !== null && calc.op && Number.isFinite(cur)) {
            const res = applyOp(calc.acc, calc.op, cur);
            calc.expr = `${fmtNum(calc.acc)} ${calc.op} ${fmtNum(cur)} =`;
            calc.display = fmtNum(res);
            calc.acc = null;
            calc.op = null;
            calc.fresh = true;
            if (Number.isFinite(res)) { w.data.last = calc.display; api.save(); }
          }
        }
        render();
      }

      screen.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(calc.display);
          const prev = exprEl.textContent;
          exprEl.textContent = 'Copied';
          setTimeout(() => { if (body.isConnected) exprEl.textContent = prev; }, 900);
        } catch { /* clipboard unavailable */ }
      });

      root.addEventListener('keydown', (e) => {
        const map = { '+': '+', '-': '−', '*': '×', '/': '÷', '%': 'pct', '.': '.', ',': '.', Enter: '=', '=': '=', Escape: 'clear', Backspace: 'back' };
        const act = /^[0-9]$/.test(e.key) ? e.key : map[e.key];
        if (!act) return;
        e.preventDefault();
        e.stopPropagation();
        press(act);
      });

      render();
    },
  },

  /* ---------- Daily quote ---------- */
  quote: {
    name: 'Daily quote',
    description: 'Curated daily inspiration or your own personal motto.',
    icon: I.quote,
    size: '4x2',
    sizes: ['2x2', '2x4', '4x2', '4x4'],
    theme: {},
    create: () => ({ daily: true, idx: dailyQuoteIndex(), custom: '', author: '' }),
    mount(body, w, api) {
      const d = w.data;
      body.innerHTML = `
        <div class="qt">
          <blockquote class="qt-text"></blockquote>
          <div class="qt-foot">
            <span class="qt-author"></span>
            <div class="qt-acts">
              <button type="button" class="qt-btn qt-copy" title="Copy quote" aria-label="Copy quote">${I.copy}</button>
              <button type="button" class="qt-btn qt-next" title="Next quote" aria-label="Next quote">${I.refresh}</button>
            </div>
          </div>
        </div>`;
      const textEl = body.querySelector('.qt-text');
      const authorEl = body.querySelector('.qt-author');
      const nextBtn = body.querySelector('.qt-next');
      const copyBtn = body.querySelector('.qt-copy');

      function activeQuote() {
        if (d.custom) return [d.custom, d.author || 'Personal note'];
        const i = d.daily !== false && d.manualDay !== dayKey() ? dailyQuoteIndex() : ((d.idx || 0) % QUOTES.length + QUOTES.length) % QUOTES.length;
        return QUOTES[i];
      }

      function paint() {
        const [q, a] = activeQuote();
        textEl.textContent = `“${q}”`;
        authorEl.textContent = `— ${a}`;
        nextBtn.hidden = !!d.custom;
      }

      nextBtn.addEventListener('click', () => {
        const cur = activeQuote()[0];
        let next = ((d.idx || 0) + 1) % QUOTES.length;
        if (QUOTES[next][0] === cur) next = (next + 1) % QUOTES.length;
        d.idx = next;
        d.manualDay = dayKey();
        api.save();
        paint();
      });

      copyBtn.addEventListener('click', async () => {
        const [q, a] = activeQuote();
        try {
          await navigator.clipboard.writeText(`"${q}" — ${a}`);
          authorEl.textContent = 'Copied to clipboard';
          setTimeout(() => { if (body.isConnected) paint(); }, 1000);
        } catch { /* clipboard unavailable */ }
      });

      paint();
    },
    settings: (w) => [
      { label: 'Custom quote', text: true, max: 180, placeholder: 'Leave empty for curated quotes', get: () => w.data.custom || '', set: (v) => { w.data.custom = v; } },
      { label: 'Author', text: true, max: 40, placeholder: 'Optional author', get: () => w.data.author || '', set: (v) => { w.data.author = v; } },
      { label: 'New quote daily', get: () => w.data.daily !== false, set: (v) => { w.data.daily = v; delete w.data.manualDay; } },
    ],
  },
};
