import { animSVG, hasAnim, ANIM_NAMES, animKey } from '../js/anim.js';
import fs from 'node:fs';
const seed = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
let fails = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const strength = seed.stores.trainingPlan.filter(p => p.exercicios).flatMap(p => p.exercicios.map(e => e.nome)).filter(n => !/^Mobilidade/.test(n));
const mob = seed.stores.mobility[0].exercicios.map(e => e.nome);
const missing = [...strength, ...mob].filter(n => !hasAnim(n));
ok(missing.length === 0, `todos os exercícios do plano têm boneco${missing.length ? ': faltam ' + missing.join(', ') : ''}`);
// ossos com comprimento constante em todas as poses (nada estica)
let bad = [];
for (const k of ANIM_NAMES) for (let f = 0; f < 4; f++) {
  const s = animSVG(k, f); if (!s) continue;
  const nums = [...s.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)" class="(?!floor|towel|foot)/g)];
  for (const m of nums) { const d = Math.hypot(m[3] - m[1], m[4] - m[2]); if (d > 11.3) bad.push(`${k}#${f}:${d.toFixed(1)}`); }
  if (/NaN/.test(s)) bad.push(`${k}#${f}:NaN`);
}
ok(bad.length === 0, `nenhum osso estica nem dá NaN ${bad.slice(0, 5).join(' ')}`);
ok(animKey('Remo invertido debaixo da mesa') === 'remo invertido' && animKey('Couch stretch (flexor da anca)') === 'couch stretch', 'nomes do plano encontram o boneco');
process.exit(fails ? 1 : 0);
