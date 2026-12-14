// node test.mjs — self-check for logic.js
import assert from 'node:assert/strict';
import * as L from './logic.js';

const W = [...Array(21)].map((_, i) => ({ date: L.nd(L.dn('2026-01-01') + i), kg: 120 - i * 0.2 })); // -1.4 kg/wk
assert.ok(Math.abs(L.ma7(W, '2026-01-21') - (120 - 17 * 0.2)) < 1e-9);
assert.ok(Math.abs(L.slope(W) + 0.2) < 1e-9);

let p = L.projection(W, { targetWeight: 105, targetDate: '2026-04-01' }, '2026-01-21');
assert.ok(p.ok && !p.reached && p.eta);                       // needs -11.6 kg / 70 days = -0.17/day, trend -0.2 -> on track
p = L.projection(W, { targetWeight: 105, targetDate: '2026-02-15' }, '2026-01-21');
assert.ok(!p.ok);                                             // 11.6 kg in 25 days -> behind
assert.ok(L.projection(W, { targetWeight: 118, targetDate: '2026-02-15' }, '2026-01-21').reached);

assert.deepEqual(L.parseReps('8-12'), [8, 12]);
assert.deepEqual(L.parseReps('10'), [10, 10]);
assert.deepEqual(L.parseReps(''), [8, 12]);

const s12 = { w: 60, reps: 12 };
assert.equal(L.hint([s12, s12, s12], 8, 12, 3).w, 62.5);       // all 3 target sets at top -> +2.5 kg
assert.equal(L.hint([s12, s12], 8, 12, 3).w, 60);              // only 2 of 3 sets done -> stay
assert.equal(L.hint([s12, { w: 60, reps: 10 }], 8, 12, 2).reps, 11);
assert.equal(L.hint([], 6, 10, 3).w, null);
assert.equal(L.e1rm({ w: 100, reps: 10 }), 100 * (1 + 10 / 30));

for (const [s, n] of [['12,345', 12345], ['12.345', 12345], ['12345.6', 12345], ['12345', 12345], ['', 0]]) assert.equal(L.parseSteps(s), n, s);

assert.deepEqual(L.parseCSV('a,"b,""c"""\r\n1,2\n'), [['a', 'b,"c"'], ['1', '2']]);
const c = L.cronometer('Day,Group,Food Name,Amount,Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sodium (mg)\n2026-01-02,Breakfast,"Eggs, whole",3 large,215,19,1,14,0,210\n');
assert.equal(c.log[0].name, 'Eggs, whole (3 large)');
assert.deepEqual([c.log[0].kcal, c.log[0].p, c.log[0].meal, c.log[0].micros], [215, 19, 'Breakfast', { 'Sodium (mg)': 210 }]);
assert.deepEqual(L.cronometer('Day,Group,Metric,Unit,Amount\n2026-01-02,,Weight,lbs,220.5\n').weights, [{ date: '2026-01-02', kg: 100 }]);
assert.deepEqual(L.cronometer('Day,Group,Metric,Unit,Amount\n2026-01-02,,Weight,kg,100\n').weights, [{ date: '2026-01-02', kg: 100 }]);

const t = L.deriveTargets({ kg: 118, goalKg: 100, daysLeft: 90, heightCm: 194, age: 30, sex: 'm' });
assert.ok(t.kcal >= 2100 && t.kcal <= 3000 && t.protein === 220, JSON.stringify(t));
console.log('ok', t);
