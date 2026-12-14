import * as L from './logic.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const r0 = n => n == null || isNaN(n) ? '–' : Math.round(n).toLocaleString('en-US');
const r1 = n => n == null || isNaN(n) ? '–' : (Math.round(n * 10) / 10).toLocaleString('en-US');
const fmt = d => new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const MEALS = ['Meal 1', 'Meal 2', 'Snack'];

// ---------- storage: IndexedDB, mirrored in memory (S) ----------
// ponytail: everything is loaded into memory; fine for years of one person's logs.
const STORES = { exercises: 'id', workouts: 'id', sets: 'id', foods: 'id', log: 'id', weights: 'date', steps: 'date', photos: 'id', kv: 'k' };
let db, S = {}, tab = 'home', nutDate = L.today();

const req = (store, mode, op) => new Promise((res, rej) => {
  const r = op(db.transaction(store, mode).objectStore(store));
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function save(store, o) {
  const key = STORES[store];
  o[key] = await req(store, 'readwrite', s => s.put(o));
  S[store] = S[store].filter(x => x[key] !== o[key]).concat(o);
  return o;
}
async function remove(store, k) {
  await req(store, 'readwrite', s => s.delete(k));
  S[store] = S[store].filter(x => x[STORES[store]] !== k);
}
// one atomic transaction: clear (optional) + puts + deletes
const bulk = (ops, clear = false) => new Promise((res, rej) => {
  const t = db.transaction(Object.keys(ops), 'readwrite');
  for (const [s, { put = [], del = [] }] of Object.entries(ops)) {
    const os = t.objectStore(s);
    if (clear) os.clear();
    del.forEach(k => os.delete(k)); put.forEach(r => os.put(r));
  }
  t.oncomplete = res; t.onerror = () => rej(t.error);
});
async function load() { for (const s in STORES) S[s] = await req(s, 'readonly', os => os.getAll()); }
const kv = k => S.kv.find(x => x.k === k) || { k };
const goals = () => ({ kcal: 2200, protein: 190, carbs: 200, fat: 70, steps: 15000, heightCm: 194, ...kv('goals') });
const weights = () => [...S.weights].sort((a, b) => a.date.localeCompare(b.date));

// ---------- small UI helpers ----------
function bar(v, max, label, unit = '', cls = '') {
  const pct = max ? Math.min(100, v / max * 100) : 0;
  return `<div class="bar ${cls}"><div class="row"><span>${label}</span><span><b>${r0(v)}</b> / ${r0(max)}${unit}</span></div>
    <div class="track"><i style="width:${pct}%" class="${v > max ? 'over' : ''}"></i></div></div>`;
}
function chart(lines, h = 110) {
  const all = lines.flatMap(l => l.pts);
  if (all.length < 2) return '<p class="muted small">Chart appears after a few entries.</p>';
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = x => 4 + (x - x0) / (x1 - x0 || 1) * 292, Y = y => h - 6 - (y - y0) / (y1 - y0 || 1) * (h - 24);
  return `<svg viewBox="0 0 300 ${h}" class="chart">${lines.map(l => l.dots
    ? l.pts.map(p => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="2.2" class="${l.cls}"/>`).join('')
    : `<polyline class="${l.cls}" points="${l.pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}"/>`).join('')}
    <text x="296" y="11" text-anchor="end">${r1(y1)}</text><text x="296" y="${h - 1}" text-anchor="end">${r1(y0)}</text></svg>`;
}
const weightChart = (W, days) => {
  const from = L.dn(L.today()) - days, w = W.filter(x => L.dn(x.date) > from);
  return chart([{ pts: w.map(x => [L.dn(x.date), x.lb]), dots: true, cls: 'raw' },
                { pts: w.map(x => [L.dn(x.date), L.ma7(W, x.date)]), cls: 'ma' }]);
};
function projLine(W, g) {
  if (!g.targetWeight || !g.targetDate) return '<p class="muted small">Set a goal weight and date in Settings.</p>';
  const p = L.projection(W, g, L.today());
  if (!p) return '<p class="muted small">Log a weigh-in to see your projection.</p>';
  if (p.reached) return `<p class="good">Goal of ${r1(g.targetWeight)} lb reached.</p>`;
  if (p.left <= 0) return `<p class="bad">Target date passed · ${r1(Math.abs(p.cur - g.targetWeight))} lb to go</p>`;
  const trend = p.slope == null ? 'trend after 3+ weigh-ins' : `trend ${r1(p.slope * 7)} lb/wk`;
  return `<p class="${p.slope == null ? 'muted' : p.ok ? 'good' : 'bad'} small">${p.slope == null ? '' : p.ok ? 'On track · ' : 'Behind · '}need ${r1(p.need * 7)} lb/wk, ${trend}${p.eta ? ` · ETA ${fmt(p.eta)}` : ''}</p>
    <p class="muted small">Goal ${r1(g.targetWeight)} lb by ${fmt(g.targetDate)} · ${Math.ceil(p.left / 7)} wk left</p>`;
}
function dayTotals(date) {
  const t = { kcal: 0, p: 0, c: 0, f: 0, micros: {} };
  for (const e of S.log.filter(e => e.date === date)) {
    for (const k of ['kcal', 'p', 'c', 'f']) t[k] += e[k] || 0;
    for (const [k, v] of Object.entries(e.micros || {})) t.micros[k] = (t.micros[k] || 0) + v;
  }
  return t;
}
const macroBars = (t, g) => bar(t.p, g.protein, 'Protein', ' g', 'p') + bar(t.c, g.carbs, 'Carbs', ' g', 'c') + bar(t.f, g.fat, 'Fat', ' g', 'f');

// ---------- views ----------
const V = {
  home() {
    const g = goals(), t = L.today(), W = weights(), last = W.at(-1), tot = dayTotals(t);
    const steps = S.steps.find(s => s.date === t)?.count || 0, left = g.kcal - tot.kcal;
    const wk = last && L.ma7(W, last.date) - L.ma7(W, L.nd(L.dn(last.date) - 7));
    const tip = kv('tip');
    return `<h1>${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
    <section class="card">
      <div class="label">Weight</div>
      <div class="big">${last ? r1(last.lb) : '–'}<small> lb</small></div>
      <div class="row muted small"><span>7-day avg <b>${last ? r1(L.ma7(W, last.date)) : '–'}</b></span>
        <span>${isNaN(wk) || wk == null ? '' : `${wk > 0 ? '+' : ''}${r1(wk)} lb vs last week`}</span></div>
      ${projLine(W, g)}
      ${weightChart(W, 30)}
      <form class="inline" onsubmit="A.weigh(event)">
        <input name="lb" type="number" step="0.1" inputmode="decimal" placeholder="Today's weight (lb)" required>
        <button>Log</button></form>
    </section>
    <section class="card">
      <div class="label">Calories</div>
      <div class="big ${left < 0 ? 'bad' : ''}">${r0(Math.abs(left))}<small> kcal ${left < 0 ? 'over' : 'left'}</small></div>
      ${bar(tot.kcal, g.kcal, 'Eaten', ' kcal', 'k')}${macroBars(tot, g)}
      <button class="ghost" onclick="A.go('nutrition')">Log food</button>
    </section>
    <section class="card">
      <div class="label">Steps</div>
      <div class="big">${r0(steps)}<small> / ${r0(g.steps)}</small></div>
      ${bar(steps, g.steps, '', '', 's')}
      <form class="inline" onsubmit="A.steps(event)">
        <input name="n" type="number" inputmode="numeric" placeholder="Steps today" required>
        <button>Save</button><button type="button" class="ghost" onclick="A.pasteSteps()">Paste</button></form>
    </section>
    <section class="card">
      <div class="label">Evidence of the week</div>
      ${tip.pmid ? `<p class="tiptitle">${esc(tip.title)}</p><p>${esc(tip.text)}</p>
        <a href="https://pubmed.ncbi.nlm.nih.gov/${esc(tip.pmid)}/" target="_blank" rel="noopener">${esc(tip.journal)} · PMID ${esc(tip.pmid)}</a>`
        : '<p class="muted small">Fetched from PubMed once a week when online.</p>'}
    </section>`;
  },

  workout() {
    const act = S.workouts.find(w => !w.done);
    if (act) return session(act);
    const hist = [...S.workouts].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 8);
    return `<h1>Workout</h1>
    <div class="grid2"><button class="hero" onclick="A.start('Upper')">Start Upper</button><button class="hero" onclick="A.start('Lower')">Start Lower</button></div>
    ${hist.length ? `<section class="card"><div class="label">Recent</div>${hist.map(w => {
      const s = S.sets.filter(x => x.workoutId === w.id);
      return `<div class="row line"><span>${fmt(w.date)} · ${esc(w.tpl)}</span><span class="muted">${s.length} sets · ${r0(s.reduce((a, x) => a + x.w * x.reps, 0))} lb</span></div>`;
    }).join('')}</section>` : ''}
    <section class="card"><div class="label">Exercises · PRs</div>
    ${[...S.exercises].sort((a, b) => (a.tpl || 'z').localeCompare(b.tpl || 'z') || a.id - b.id).map(e => {
      const sets = S.sets.filter(s => s.exId === e.id), best = sets.reduce((b, s) => L.e1rm(s) > L.e1rm(b || { w: 0, reps: 0 }) ? s : b, null);
      const byW = {}; for (const s of sets) byW[s.workoutId] = Math.max(byW[s.workoutId] || 0, L.e1rm(s));
      const pts = Object.entries(byW).map(([wid, v]) => [L.dn(S.workouts.find(w => w.id === +wid)?.date || L.today()), v]).sort((a, b) => a[0] - b[0]);
      return `<details><summary><span>${esc(e.name)}</span><span class="muted small">${best ? `${r1(best.w)}×${best.reps} · e1RM ${r0(L.e1rm(best))}` : 'no sets'}</span></summary>
        ${chart([{ pts, cls: 'ma' }], 90)}
        <div class="row"><select onchange="A.setTpl(${e.id}, this.value)">${['Upper', 'Lower', ''].map(t => `<option value="${t}" ${e.tpl === t ? 'selected' : ''}>${t || 'Not in a template'}</option>`).join('')}</select>
        <span class="muted small">${esc(e.muscle)} · ${e.lo}–${e.hi} reps</span><button class="danger" onclick="A.delEx(${e.id})">Delete</button></div></details>`;
    }).join('')}
    <form onsubmit="A.addEx(event)" class="stack">
      <input name="name" placeholder="New exercise" required>
      <div class="grid3"><input name="muscle" placeholder="Muscle"><input name="lo" type="number" inputmode="numeric" placeholder="Min reps" value="8"><input name="hi" type="number" inputmode="numeric" placeholder="Max reps" value="12"></div>
      <div class="inline"><select name="tpl"><option>Upper</option><option>Lower</option><option value="">No template</option></select><button>Add</button></div>
    </form></section>`;
  },

  nutrition() {
    const g = goals(), d = nutDate, entries = S.log.filter(e => e.date === d), tot = dayTotals(d);
    const groups = [...new Set([...MEALS, ...entries.map(e => e.meal)])];
    const micros = Object.entries(tot.micros).sort();
    return `<div class="row"><button class="ghost" onclick="A.day(-1)">‹</button><h1>${d === L.today() ? 'Today' : fmt(d)}</h1><button class="ghost" onclick="A.day(1)">›</button></div>
    <section class="card">
      <div class="big">${r0(tot.kcal)}<small> / ${r0(g.kcal)} kcal</small></div>
      ${macroBars(tot, g)}
      ${micros.length ? `<details><summary>Micronutrients</summary>${micros.map(([k, v]) => `<div class="row line small"><span>${esc(k)}</span><span>${r1(v)}</span></div>`).join('')}</details>` : ''}
    </section>
    ${groups.map(m => {
      const es = entries.filter(e => e.meal === m);
      if (!es.length && !MEALS.includes(m)) return '';
      const k = es.reduce((a, e) => a + (e.kcal || 0), 0), p = es.reduce((a, e) => a + (e.p || 0), 0);
      return `<section class="card"><div class="row"><div class="label">${esc(m)}</div><span class="muted small">${r0(k)} kcal · ${r0(p)} g P</span></div>
        ${es.map(e => `<div class="row line"><span>${esc(e.name)}${e.qty !== 1 ? ` <span class="muted">×${e.qty}</span>` : ''}</span>
          <span class="muted small">${r0(e.kcal)} · ${r0(e.p)}P <button class="x" onclick="A.delLog(${e.id})" aria-label="Delete">✕</button></span></div>`).join('')}
        ${es.length > 1 ? `<button class="ghost small" data-m="${esc(m)}" onclick="A.saveMeal(this.dataset.m)">Save as one meal</button>` : ''}</section>`;
    }).join('')}
    <section class="card"><div class="label">Saved meals · tap to log</div>
      <div class="inline"><select id="slot">${MEALS.map(m => `<option>${m}</option>`).join('')}</select>
        <input id="qty" type="number" step="0.25" inputmode="decimal" value="1" aria-label="Servings"></div>
      ${S.foods.length ? [...S.foods].sort((a, b) => (b.used || 0) - (a.used || 0)).map(f => `<div class="row line">
        <button class="food" onclick="A.logFood(${f.id})"><b>${esc(f.name)}</b><span class="muted small">${r0(f.kcal)} kcal · ${r0(f.p)}P ${r0(f.c)}C ${r0(f.f)}F</span></button>
        <button class="x" onclick="A.delFood(${f.id})" aria-label="Delete">✕</button></div>`).join('')
        : '<p class="muted small">Log something with "Save to library" ticked, or tap "Save as one meal".</p>'}
    </section>
    <section class="card"><div class="label">Add entry</div>
      <form onsubmit="A.addLog(event)" class="stack">
        <input name="name" placeholder="Food or meal" required>
        <div class="grid4"><input name="kcal" type="number" inputmode="decimal" placeholder="kcal" required>
          <input name="p" type="number" step="any" inputmode="decimal" placeholder="Protein">
          <input name="c" type="number" step="any" inputmode="decimal" placeholder="Carbs">
          <input name="f" type="number" step="any" inputmode="decimal" placeholder="Fat"></div>
        <div class="grid2"><input name="fiber" type="number" step="any" inputmode="decimal" placeholder="Fiber g">
          <input name="sodium" type="number" step="any" inputmode="decimal" placeholder="Sodium mg"></div>
        <div class="inline"><select name="meal">${MEALS.map(m => `<option>${m}</option>`).join('')}</select>
          <label class="check"><input type="checkbox" name="keep" checked> Save to library</label><button>Add</button></div>
      </form></section>`;
  },

  body() {
    const W = weights(), g = goals();
    return `<h1>Body</h1>
    <section class="card"><div class="label">Weigh-in</div>
      <form class="inline" onsubmit="A.weigh(event)">
        <input name="date" type="date" value="${L.today()}" max="${L.today()}">
        <input name="lb" type="number" step="0.1" inputmode="decimal" placeholder="lb" required><button>Log</button></form>
      ${projLine(W, g)}
      ${weightChart(W, 90)}
      <div class="muted small legend"><i class="dot raw"></i> weigh-in <i class="dot ma"></i> 7-day avg</div>
      ${W.slice(-14).reverse().map(w => `<div class="row line"><span>${fmt(w.date)}</span>
        <span>${r1(w.lb)} <span class="muted small">avg ${r1(L.ma7(W, w.date))}</span> <button class="x" onclick="A.delWeight('${w.date}')" aria-label="Delete">✕</button></span></div>`).join('')}
    </section>
    <section class="card"><div class="row"><div class="label">Progress photos</div>
      <label class="btn ghost small">Add photo<input type="file" accept="image/*" hidden onchange="A.addPhoto(this)"></label></div>
      <p class="muted small">Stored only on this device.</p>
      <div class="photos">${[...S.photos].sort((a, b) => b.date.localeCompare(a.date)).map(p =>
        `<button onclick="A.viewPhoto(${p.id})"><img src="${photoURL(p)}" alt="Progress photo ${p.date}"><span>${fmt(p.date)}</span></button>`).join('')}</div>
    </section>`;
  },

  settings() {
    const g = goals();
    const f = (name, label, type = 'number', extra = '') => `<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${type === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(g[name] ?? '')}" ${extra}></label>`;
    return `<h1>Settings</h1>
    <section class="card"><div class="label">Goal</div>
      <form onsubmit="A.saveGoals(event)" class="stack">
        ${f('targetWeight', 'Target weight (lb)')}${f('targetDate', 'Target date', 'date')}
        <div class="label sub">Daily targets</div>
        ${f('kcal', 'Calories')}${f('protein', 'Protein (g)')}${f('carbs', 'Carbs (g)')}${f('fat', 'Fat (g)')}${f('steps', 'Steps')}
        <div class="label sub">For “Derive targets”</div>
        ${f('heightCm', 'Height (cm)')}${f('age', 'Age')}
        <label class="field"><span>Sex</span><select name="sex"><option value="m" ${g.sex !== 'f' ? 'selected' : ''}>Male</option><option value="f" ${g.sex === 'f' ? 'selected' : ''}>Female</option></select></label>
        <div class="grid2"><button type="button" class="ghost" onclick="A.derive(this.form)">Derive targets</button><button>Save</button></div>
      </form></section>
    <section class="card"><div class="label">Backup</div>
      <p class="muted small">iOS can clear web-app data after weeks unused. Export regularly (includes photos).</p>
      <div class="grid2"><button onclick="A.exportJSON()">Export JSON</button>
        <label class="btn ghost">Restore JSON<input type="file" accept="application/json,.json" hidden onchange="A.importJSON(this)"></label></div>
      <p class="muted small" id="persist"></p></section>
    <section class="card"><div class="label">Cronometer import</div>
      <p class="muted small">Cronometer → Settings → Export Data. Pick <b>Food &amp; Recipe Entries</b> (servings.csv) <i>or</i> Daily Nutrition (not both), plus Biometrics for weigh-ins. Re-importing replaces earlier imported days.</p>
      <label class="btn ghost">Choose CSV files<input type="file" accept=".csv,text/csv" multiple hidden onchange="A.importCSV(this)"></label></section>
    <section class="card"><div class="label">Steps from Apple Health (Shortcut)</div>
      <ol class="small">
        <li>Shortcuts → new shortcut: <b>Find Health Samples</b> (Type: Steps, Start Date is Today).</li>
        <li><b>Calculate Statistics</b> → Sum. Then <b>Round Number</b>, then <b>Copy to Clipboard</b>.</li>
        <li>Optional: Automation → Time of Day (e.g. 9 pm) → Run Immediately.</li>
        <li>Open FitCrew → Home → <b>Paste</b>.</li></ol>
      <p class="muted small">Opening <code>${esc(location.origin + location.pathname)}?steps=12345</code> also logs steps, but on iOS a link opens Safari, whose storage is separate from the Home Screen app, so Paste is the reliable path.</p></section>
    <p class="muted small center">FitCrew · data stays on this device</p>`;
  },
};

function session(w) {
  const exs = S.exercises.filter(e => e.tpl === w.tpl || S.sets.some(s => s.workoutId === w.id && s.exId === e.id));
  const doneIds = new Set(S.workouts.filter(x => x.done).map(x => x.id));
  return `<div class="row"><h1>${esc(w.tpl)}</h1><button onclick="A.finish(${w.id})">Finish</button></div>
  ${exs.map(e => {
    const prevW = S.sets.filter(s => s.exId === e.id && doneIds.has(s.workoutId)).sort((a, b) => b.id - a.id)[0]?.workoutId;
    const prev = S.sets.filter(s => s.workoutId === prevW && s.exId === e.id);
    const cur = S.sets.filter(s => s.workoutId === w.id && s.exId === e.id).sort((a, b) => a.id - b.id);
    const h = L.hint(prev, e.lo, e.hi), best = Math.max(0, ...S.sets.filter(s => s.exId === e.id && s.workoutId !== w.id).map(L.e1rm));
    return `<section class="card"><div class="row"><b>${esc(e.name)}</b><span class="muted small">${e.lo}–${e.hi}</span></div>
      <p class="muted small">${prev.length ? 'Last: ' + prev.map(s => `${r1(s.w)}×${s.reps}`).join(' · ') : 'No previous session'}</p>
      <p class="hint small">${esc(h.text)}</p>
      ${cur.map((s, i) => `<div class="row line"><span>${i + 1}. <b>${r1(s.w)}</b> lb × <b>${s.reps}</b>${L.e1rm(s) > best && best ? ' <span class="pr">PR</span>' : ''}</span>
        <button class="x" onclick="A.delSet(${s.id})" aria-label="Delete set">✕</button></div>`).join('')}
      <form class="inline" onsubmit="A.addSet(event, ${w.id}, ${e.id})">
        <input name="w" type="number" step="any" inputmode="decimal" placeholder="lb" value="${cur.at(-1)?.w ?? h.w ?? ''}" required>
        <input name="reps" type="number" inputmode="numeric" placeholder="reps (${h.reps})" required>
        <button>+ Set</button></form></section>`;
  }).join('') || '<p class="muted">No exercises in this template. Add some on the Workout tab.</p>'}`;
}

const urls = new Map();
const photoURL = p => urls.get(p.id) || (urls.set(p.id, URL.createObjectURL(p.blob)), urls.get(p.id));

// ---------- actions ----------
const form = e => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
const num = v => v === '' || v == null ? 0 : +v;
const setSteps = (count, source) => save('steps', { date: L.today(), count, source });

window.A = {
  go(t) { tab = t; render(true); },
  day(d) { nutDate = L.nd(L.dn(nutDate) + d); render(); },
  async weigh(e) { const f = form(e); await save('weights', { date: f.date || L.today(), lb: +f.lb }); render(); },
  async delWeight(d) { if (confirm(`Delete weigh-in for ${fmt(d)}?`)) { await remove('weights', d); render(); } },
  async steps(e) { await setSteps(num(form(e).n), 'manual'); render(); },
  async pasteSteps() {
    try { const n = L.parseSteps(await navigator.clipboard.readText()); if (!n) throw 0; await setSteps(n, 'shortcut'); render(); }
    catch { alert('No step count on the clipboard. Run the steps Shortcut first.'); }
  },

  async start(tpl) { await save('workouts', { date: L.today(), tpl, done: false }); render(); },
  async addSet(e, workoutId, exId) { const f = form(e); await save('sets', { workoutId, exId, w: num(f.w), reps: num(f.reps) }); render(); },
  async delSet(id) { await remove('sets', id); render(); },
  async finish(id) {
    const w = S.workouts.find(x => x.id === id);
    if (S.sets.some(s => s.workoutId === id)) await save('workouts', { ...w, done: true });
    else await remove('workouts', id);
    render();
  },
  async addEx(e) { const f = form(e); await save('exercises', { name: f.name.trim(), muscle: f.muscle, tpl: f.tpl, lo: num(f.lo) || 8, hi: num(f.hi) || 12 }); render(); },
  async setTpl(id, tpl) { await save('exercises', { ...S.exercises.find(x => x.id === id), tpl }); render(); },
  async delEx(id) {
    if (!confirm('Delete this exercise and all its logged sets?')) return;
    await bulk({ exercises: { del: [id] }, sets: { del: S.sets.filter(s => s.exId === id).map(s => s.id) } });
    await load(); render();
  },

  async addLog(e) {
    const f = form(e), micros = {};
    if (f.fiber) micros['Fiber (g)'] = +f.fiber;
    if (f.sodium) micros['Sodium (mg)'] = +f.sodium;
    const item = { name: f.name.trim(), kcal: num(f.kcal), p: num(f.p), c: num(f.c), f: num(f.f), micros };
    await save('log', { ...item, date: nutDate, meal: f.meal, qty: 1 });
    if (f.keep) await save('foods', { ...item, used: 1 });
    render();
  },
  async logFood(id) {
    const fd = S.foods.find(x => x.id === id), q = +$('#qty').value || 1, m = $('#slot').value;
    const micros = Object.fromEntries(Object.entries(fd.micros || {}).map(([k, v]) => [k, v * q]));
    await save('log', { date: nutDate, meal: m, name: fd.name, qty: q, kcal: fd.kcal * q, p: fd.p * q, c: fd.c * q, f: fd.f * q, micros });
    await save('foods', { ...fd, used: (fd.used || 0) + 1 });
    render(); $('#slot').value = m;
  },
  async delLog(id) { await remove('log', id); render(); },
  async delFood(id) { if (confirm('Remove from saved meals?')) { await remove('foods', id); render(); } },
  async saveMeal(meal) {
    const es = S.log.filter(e => e.date === nutDate && e.meal === meal), name = prompt('Name this meal', es.map(e => e.name).join(' + ').slice(0, 60));
    if (!name) return;
    const sum = k => es.reduce((a, e) => a + (e[k] || 0), 0), micros = {};
    for (const e of es) for (const [k, v] of Object.entries(e.micros || {})) micros[k] = (micros[k] || 0) + v;
    await save('foods', { name, kcal: sum('kcal'), p: sum('p'), c: sum('c'), f: sum('f'), micros, used: 1 });
    render();
  },

  async addPhoto(input) {
    const file = input.files[0]; if (!file) return;
    const img = await createImageBitmap(file), k = Math.min(1, 1440 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    await save('photos', { date: L.today(), blob }); render();
  },
  viewPhoto(id) {
    const p = S.photos.find(x => x.id === id), d = $('dialog');
    d.innerHTML = `<img src="${photoURL(p)}" alt=""><div class="row"><span>${fmt(p.date)}</span>
      <span><button class="danger" onclick="A.delPhoto(${id})">Delete</button> <button onclick="this.closest('dialog').close()">Close</button></span></div>`;
    d.showModal();
  },
  async delPhoto(id) { if (!confirm('Delete this photo?')) return; $('dialog').close(); await remove('photos', id); render(); },

  async saveGoals(e) {
    const f = form(e), g = { k: 'goals', targetDate: f.targetDate, sex: f.sex };
    for (const k of ['targetWeight', 'kcal', 'protein', 'carbs', 'fat', 'steps', 'heightCm', 'age']) g[k] = f[k] === '' ? null : +f[k];
    await save('kv', g); alert('Saved'); render();
  },
  derive(fm) {
    const f = Object.fromEntries(new FormData(fm)), W = weights();
    if (!W.length || !f.targetWeight || !f.targetDate || !f.age || !f.heightCm) return alert('Needs a weigh-in plus target weight, target date, height and age.');
    const lb = L.ma7(W, W.at(-1).date), daysLeft = Math.max(7, L.dn(f.targetDate) - L.dn(L.today()));
    const t = L.deriveTargets({ lb, goalLb: +f.targetWeight, daysLeft, heightCm: +f.heightCm, age: +f.age, sex: f.sex });
    const wanted = (lb - f.targetWeight) / daysLeft * 7;
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) fm.elements[k].value = t[k];
    alert(`Suggested ${t.kcal} kcal, ${t.protein} g protein. Your goal needs ${r1(wanted)} lb/week; the deficit is capped at 1000 kcal/day (~2 lb/week), so the projection may read "Behind". Review, then Save.`);
  },

  async exportJSON() {
    const out = { app: 'fitcrew', v: 1, at: new Date().toISOString() };
    const dataURL = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
    for (const s in STORES) out[s] = s === 'photos' ? await Promise.all(S.photos.map(async p => ({ ...p, blob: await dataURL(p.blob) }))) : S[s];
    const file = new File([JSON.stringify(out)], `fitcrew-${L.today()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
    Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name }).click();
  },
  async importJSON(input) {
    try {
      const d = JSON.parse(await input.files[0].text());
      if (d.app !== 'fitcrew') throw new Error('Not a FitCrew backup');
      if (!confirm(`Replace ALL data on this device with the backup from ${d.at?.slice(0, 10)}?`)) return;
      d.photos = await Promise.all((d.photos || []).map(async p => ({ ...p, blob: await (await fetch(p.blob)).blob() })));
      await bulk(Object.fromEntries(Object.keys(STORES).map(s => [s, { put: d[s] || [] }])), true);
      urls.clear(); await load(); render(); alert('Restored');
    } catch (err) { alert('Restore failed, nothing changed: ' + err.message); }
    input.value = '';
  },
  async importCSV(input) {
    let log = [], wts = [];
    for (const f of input.files) { const r = L.cronometer(await f.text()); log.push(...r.log); wts.push(...r.weights); }
    if (!log.length && !wts.length) { input.value = ''; return alert('No Cronometer food or weight rows found in that file.'); }
    const days = new Set(log.map(e => e.date));
    await bulk({ log: { put: log, del: S.log.filter(e => e.src === 'cronometer' && days.has(e.date)).map(e => e.id) }, weights: { put: wts } });
    await load(); render(); input.value = '';
    alert(`Imported ${log.length} food entries over ${days.size} days and ${wts.length} weigh-ins.`);
  },
};

// ---------- weekly PubMed tip ----------
const TOPICS = ['protein intake resistance training muscle', 'resistance training volume hypertrophy', 'energy deficit fat loss lean mass preservation', 'dietary macronutrient composition weight loss'];
async function refreshTip() {
  const week = Math.floor(Date.now() / (7 * L.DAY));
  if (kv('tip').week === week || !navigator.onLine) return;
  try {
    const E = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
    const term = encodeURIComponent(`(${TOPICS[week % 4]}) AND (meta-analysis[pt] OR systematic review[pt]) AND hasabstract`);
    const all = (await (await fetch(`${E}esearch.fcgi?db=pubmed&retmode=json&retmax=50&term=${term}`)).json()).esearchresult.idlist;
    if (!all?.length) return;
    const ids = [all[Math.floor(week / 4) % all.length]];
    const x = new DOMParser().parseFromString(await (await fetch(`${E}efetch.fcgi?db=pubmed&id=${ids[0]}&retmode=xml`)).text(), 'text/xml');
    const parts = [...x.querySelectorAll('AbstractText')];
    const concl = parts.find(p => /conclu/i.test(p.getAttribute('Label') || '')) || parts.at(-1);
    let text = concl?.textContent.trim() || '';
    if (text.length > 420) text = text.slice(0, 420).replace(/\s\S*$/, '') + '…';
    await save('kv', { k: 'tip', week, pmid: ids[0], title: x.querySelector('ArticleTitle')?.textContent, journal: x.querySelector('ISOAbbreviation')?.textContent || 'PubMed', text, fetchedAt: Date.now() });
    if (tab === 'home') render();
  } catch { /* offline or rate-limited: keep last cached tip */ }
}

// ---------- seed + boot ----------
const SEED = [
  ['Bench Press', 'Chest', 'Upper', 6, 10], ['Barbell Row', 'Back', 'Upper', 6, 10], ['Overhead Press', 'Shoulders', 'Upper', 6, 10],
  ['Lat Pulldown', 'Back', 'Upper', 8, 12], ['Incline Dumbbell Press', 'Chest', 'Upper', 8, 12], ['Barbell Curl', 'Biceps', 'Upper', 10, 15],
  ['Triceps Pushdown', 'Triceps', 'Upper', 10, 15], ['Back Squat', 'Quads', 'Lower', 6, 10], ['Romanian Deadlift', 'Hamstrings', 'Lower', 6, 10],
  ['Leg Press', 'Quads', 'Lower', 10, 15], ['Leg Curl', 'Hamstrings', 'Lower', 10, 15], ['Standing Calf Raise', 'Calves', 'Lower', 10, 15],
  ['Hanging Leg Raise', 'Core', 'Lower', 10, 15],
];

function render(nav) {
  $('main').innerHTML = V[tab]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (nav) { scrollTo(0, 0); $('main').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' }); }
  if (tab === 'settings') navigator.storage?.persisted?.().then(p => { const el = $('#persist'); if (el) el.textContent = p ? 'Storage is marked persistent.' : 'Storage not marked persistent (iOS decides; installing to Home Screen helps).'; });
}

db = await new Promise((res, rej) => {
  const r = indexedDB.open('fitcrew', 1);
  r.onupgradeneeded = () => { for (const [n, k] of Object.entries(STORES)) r.result.createObjectStore(n, { keyPath: k, autoIncrement: k === 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
await load();
if (!S.kv.some(x => x.k === 'seeded')) {
  await bulk({ exercises: { put: SEED.map(([name, muscle, tpl, lo, hi]) => ({ name, muscle, tpl, lo, hi })) }, kv: { put: [{ k: 'seeded' }] } });
  await load();
}
const qs = new URLSearchParams(location.search);
if (qs.get('steps')) { await setSteps(L.parseSteps(qs.get('steps')), 'shortcut'); history.replaceState(null, '', location.pathname); }
document.querySelectorAll('nav button').forEach(b => b.onclick = () => A.go(b.dataset.tab));
render();
navigator.storage?.persist?.();
refreshTip();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
