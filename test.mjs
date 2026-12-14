// node test.mjs — self-check for logic.js
import assert from 'node:assert/strict';
import * as L from './logic.js';

const W = [...Array(21)].map((_, i) => ({ date: L.nd(L.dn('2026-01-01') + i), lb: 260 - i * 0.5 })); // -3.5 lb/wk
assert.equal(L.ma7(W, '2026-01-21'), 260 - 17 * 0.5);
assert.ok(Math.abs(L.slope(W) + 0.5) < 1e-9);

let p = L.projection(W, { targetWeight: 220, targetDate: '2026-04-01' }, '2026-01-21');
assert.ok(p.ok && !p.reached && p.eta);                       // needs -31.5 lb / 70 days = -0.45/day, trend -0.5 -> on track
p = L.projection(W, { targetWeight: 220, targetDate: '2026-02-15' }, '2026-01-21');
assert.ok(!p.ok);                                             // 31.5 lb in 25 days -> behind
assert.ok(L.projection(W, { targetWeight: 255, targetDate: '2026-02-15' }, '2026-01-21').reached);

assert.deepEqual(L.hint([{ w: 135, reps: 12 }, { w: 135, reps: 12 }], 8, 12), { w: 140, reps: 8, text: 'Hit 12s → go 140 lb × 8+' });
assert.equal(L.hint([{ w: 135, reps: 12 }, { w: 135, reps: 10 }], 8, 12).reps, 11);
assert.equal(L.hint([], 6, 10).w, null);
assert.equal(L.e1rm({ w: 100, reps: 10 }), 100 * (1 + 10 / 30));

for (const [s, n] of [['12,345', 12345], ['12.345', 12345], ['12345.6', 12345], ['12345', 12345], ['', 0]]) assert.equal(L.parseSteps(s), n, s);

assert.deepEqual(L.parseCSV('a,"b,""c"""\r\n1,2\n'), [['a', 'b,"c"'], ['1', '2']]);
const c = L.cronometer('Day,Group,Food Name,Amount,Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sodium (mg)\n2026-01-02,Breakfast,"Eggs, whole",3 large,215,19,1,14,0,210\n');
assert.equal(c.log[0].name, 'Eggs, whole (3 large)');
assert.deepEqual([c.log[0].kcal, c.log[0].p, c.log[0].meal, c.log[0].micros], [215, 19, 'Breakfast', { 'Sodium (mg)': 210 }]);
assert.deepEqual(L.cronometer('Day,Group,Metric,Unit,Amount\n2026-01-02,,Weight,kg,100\n').weights, [{ date: '2026-01-02', lb: 220.5 }]);

const t = L.deriveTargets({ lb: 260, goalLb: 220, daysLeft: 90, heightCm: 194, age: 30, sex: 'm' });
assert.ok(t.kcal >= 2100 && t.kcal <= 3000 && t.protein === 220, JSON.stringify(t));
console.log('ok', t);
