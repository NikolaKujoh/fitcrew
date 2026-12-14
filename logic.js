// Pure logic, no DOM. Checked by `node test.mjs`.
export const DAY = 864e5;
export const dn = s => Date.parse(s) / DAY;                      // 'YYYY-MM-DD' -> day number (UTC)
export const nd = n => new Date(Math.round(n) * DAY).toISOString().slice(0, 10);
export const today = () => { const t = new Date(); t.setMinutes(t.getMinutes() - t.getTimezoneOffset()); return t.toISOString().slice(0, 10); };
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

// 7-day moving average of weigh-ins ending on `date`
export function ma7(weights, date) {
  const n = dn(date), w = weights.filter(x => dn(x.date) <= n && dn(x.date) > n - 7);
  return w.length ? avg(w.map(x => x.kg)) : null;
}

// least-squares trend, kg/day, over the last `days` of weigh-ins
export function slope(weights, days = 21) {
  if (!weights.length) return null;
  const end = Math.max(...weights.map(w => dn(w.date)));
  const p = weights.filter(w => dn(w.date) > end - days).map(w => [dn(w.date), w.kg]);
  if (p.length < 3) return null;
  const mx = avg(p.map(q => q[0])), my = avg(p.map(q => q[1]));
  let num = 0, den = 0;
  for (const [x, y] of p) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
  return den ? num / den : null;
}

// weights sorted by date; goal {targetWeight, targetDate}
export function projection(weights, goal, now) {
  if (!weights.length || !goal.targetWeight || !goal.targetDate) return null;
  const last = weights.at(-1).date, cur = ma7(weights, last), tw = +goal.targetWeight;
  const dir = Math.sign(tw - weights[0].kg) || -1;                  // -1 = losing
  const left = dn(goal.targetDate) - dn(now), s = slope(weights);
  const reached = dir * (cur - tw) >= 0;
  const need = left > 0 ? (tw - cur) / left : null;
  const ok = reached || (s != null && need != null && dir * (s - need) >= 0);
  const eta = s && Math.sign(s) === Math.sign(tw - cur) ? nd(dn(last) + (tw - cur) / s) : null;
  return { cur, left, slope: s, need, ok, eta, reached };
}

// Mifflin-St Jeor x 1.55 (15k steps + lifting). Deficit capped at 1000 kcal/day, floor at BMR.
// Protein 2.2 g/kg and fat 0.66 g/kg of goal weight, carbs fill the rest.
export function deriveTargets({ kg, goalKg, daysLeft, heightCm, age, sex }) {
  const bmr = 10 * kg + 6.25 * heightCm - 5 * age + (sex === 'f' ? -161 : 5);
  const deficit = Math.min(Math.max((kg - goalKg) / daysLeft * 7700, 0), 1000);
  const kcal = Math.round(Math.max(bmr, bmr * 1.55 - deficit) / 50) * 50;
  const protein = Math.round(goalKg * 2.2), fat = Math.round(goalKg * 0.66);
  return { kcal, protein, fat, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)) };
}

export const e1rm = s => s.reps <= 1 ? s.w : s.w * (1 + s.reps / 30);   // Epley

// "8-12" -> [8, 12], "10" -> [10, 10]
export const parseReps = t => { const [a, b] = String(t).split(/[-–]/).map(n => parseInt(n)); return a ? [a, b || a] : [8, 12]; };

// double progression: all target sets at top weight hit `hi` reps -> add weight, else add a rep
export function hint(last, lo = 8, hi = 12, sets = 1, inc = 2.5) {
  const range = lo === hi ? lo : `${lo}–${hi}`;
  if (!last.length) return { w: null, reps: lo, text: `New: pick a weight for ${sets} × ${range} reps` };
  const w = Math.max(...last.map(s => s.w)), top = last.filter(s => s.w === w);
  if (top.length >= sets && top.every(s => s.reps >= hi)) return { w: w + inc, reps: lo, text: `Hit ${sets} × ${hi} → go ${w + inc} kg × ${lo}+` };
  const r = Math.min(Math.min(...top.map(s => s.reps)) + 1, hi);
  return { w, reps: r, text: `Stay ${w} kg, aim ${sets} × ${r}+` };
}

// "12,345" / "12.345" (thousands) / "12345.6" (fraction) -> 12345
export const parseSteps = t => parseInt(String(t).trim().replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '')) || 0;

export function parseCSV(t) {
  const rows = [[]]; let f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); }
    else if (c !== '\r') f += c;
  }
  rows.at(-1).push(f);
  return rows.filter(r => r.length > 1 || r[0]);
}

// Cronometer export -> { log: [...], weights: [...] }.
// servings.csv (per food) or dailysummary.csv (per day) -> log; biometrics.csv -> weights.
const MAIN = { 'Energy (kcal)': 'kcal', 'Protein (g)': 'p', 'Carbs (g)': 'c', 'Fat (g)': 'f' };
export function cronometer(text) {
  const [h, ...rows] = parseCSV(text), col = n => h.indexOf(n), num = v => parseFloat(v) || 0;
  const di = col('Day') >= 0 ? col('Day') : col('Date'), out = { log: [], weights: [] };
  if (di < 0) return out;
  if (col('Metric') >= 0) {
    for (const r of rows) if (/weight/i.test(r[col('Metric')]))
      out.weights.push({ date: r[di], kg: +(num(r[col('Amount')]) / (/lb/i.test(r[col('Unit')]) ? 2.20462 : 1)).toFixed(1) });
    return out;
  }
  if (col('Energy (kcal)') < 0) return out;
  const fi = col('Food Name'), gi = col('Group'), ai = col('Amount');
  for (const r of rows) {
    const e = { date: r[di], meal: gi >= 0 && r[gi] ? r[gi] : 'Imported', qty: 1, src: 'cronometer', micros: {},
      name: fi >= 0 ? r[fi] + (ai >= 0 && r[ai] ? ` (${r[ai]})` : '') : 'Cronometer day total' };
    h.forEach((k, i) => {
      if (MAIN[k]) e[MAIN[k]] = num(r[i]);
      else if (/\((g|mg|µg|IU)\)$/.test(k) && num(r[i])) e.micros[k] = num(r[i]);
    });
    out.log.push(e);
  }
  return out;
}
