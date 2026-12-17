import { levelOf, progressOf, computeLevels, studyMonths, seriesFor, disciplineLevel, nextTestDate, fmtPace, socialLevel, overdue, dueDate } from '../js/levels.js';
import { resolveDay } from '../js/schedule.js';
import { addDays, weekdayIdx } from '../js/util.js';
import fs from 'node:fs';
const seed = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
let fails = 0; const eq = (a, b, m) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'ok  ' : 'FAIL', m, ok ? '' : `${JSON.stringify(a)} != ${JSON.stringify(b)}`); if (!ok) fails++; };
const goals = JSON.parse(JSON.stringify(seed.stores.goals));

eq(levelOf(0), 0, 'p=0 → 0'); eq(levelOf(1), 1000, 'p=1 → 1000'); eq(levelOf(0.5), 406, 'p=0,5 → 406 (perto do topo custa mais)');
eq(levelOf(1.4), 1000, 'limitado a 1000'); eq(levelOf(-0.2), 0, 'limitado a 0');
eq(progressOf(20, 40, 60), 0.5, 'flexões 20 → 40 de 60 = 0,5');
eq(progressOf(30, 25.5, 21, true), 0.5, '5 km: 30 → 25,5 de 21 = 0,5 (menos é melhor)');
eq(progressOf(60, 60, 60), 1, 'já na meta no 1.º registo');

const W = (date, ex, sets) => ({ id: date + ex, date, ex, tipo: 'forca', sets, dif: 'normal' });
const workouts = [
  W('2028-01-01', 'Flexões', [20, 18, 15, 12]), W('2028-01-08', 'Flexões', [30, 25, 20]), W('2028-01-15', 'Flexões', [28, 26]),
  { id: 'r1', date: '2028-01-02', ex: 'Corrida', km: 5, min: 30 }, { id: 'r2', date: '2028-01-09', ex: 'Corrida', km: 6, min: 30.6 },
  { id: 'r3', date: '2028-01-10', ex: 'Caminhada', km: 8, min: 90 },
];
const tests = [{ id: 't1', date: '2028-01-02', teste: 'wallangel', valor: false }, { id: 't2', date: '2028-01-16', teste: 'wallangel', valor: true },
  { id: 't3', date: '2028-01-02', teste: 'joelho', valor: 6 }, { id: 't4', date: '2028-01-16', teste: 'joelho', valor: 9 }];
const forca = goals.find(a => a.id === 'forca'), flex = forca.objetivos.find(o => o.id === 'flexoes');
eq(seriesFor(flex, { workouts, tests }).map(x => x.v), [20, 30, 28], 'flexões: melhor série de cada dia');
const L = computeLevels({ goals, workouts, tests, days: {}, today: '2028-01-16' });
const lv = id => L.areas.find(a => a.area.id === id);
const fg = lv('forca').goals.find(g => g.goal.id === 'flexoes');
eq([fg.inicial, fg.atual, fg.level], [20, 30, levelOf(0.25)], 'flexões: início 20 fixo, melhor 30 (nunca desce)');
const k5 = lv('corrida').goals.find(g => g.goal.id === '5k');
eq([k5.inicial, k5.atual], [30, 30], '5 km: a corrida de 6 km NÃO conta como 5 km (só a de 5 km, 30 min)');
// distâncias: exata, um pouco acima (GPS), muito acima, abaixo
const R = (id, km, min) => ({ id, date: '2028-02-0' + id, ex: 'Corrida', km, min });
const g5 = goals.find(a => a.id === 'corrida').objetivos.find(o => o.id === '5k');
const g10 = goals.find(a => a.id === 'corrida').objetivos.find(o => o.id === '10k');
const runs = [R(1, 5, 27), R(2, 5.2, 26), R(3, 5.4, 25), R(4, 4.9, 20), R(5, 10, 55), R(6, 12, 60)];
eq(seriesFor(g5, { workouts: runs, tests: [] }).map(x => x.v), [27, 26], '5 km: conta 5,0 e 5,2 km (≤ +5%), com o tempo real; não conta 5,4 nem 4,9');
eq(seriesFor(g10, { workouts: runs, tests: [] }).map(x => x.v), [55], '10 km: só a de 10 km; a de 12 km não conta');
eq(fmtPace(29.999, 5), '6:00/km', 'ritmo nunca mostra :60');
eq(fmtPace(28, 5), '5:36/km', 'ritmo 5:36');
eq(lv('corrida').goals.find(g => g.goal.id === 'meia').atual, 6, 'meia: caminhada não conta');
eq(lv('mobilidade').goals.find(g => g.goal.id === 'wallangel').level, 1000, 'wall angel sim = 1000');
eq(lv('mobilidade').goals.find(g => g.goal.id === 'maos').porDefinir, true, 'mãos sobrepostas: meta por definir, fora da média');
const mob = lv('mobilidade'); const counted = mob.goals.filter(g => !g.porDefinir);
eq(mob.level, Math.round(counted.reduce((a, g) => a + g.level, 0) / counted.length), 'área = média dos objetivos (nível por objetivo antes da média)');
eq([lv('corpo').calibrada, lv('social').calibrada], [false, false], 'Corpo e Social fora do geral');
eq(L.geral, Math.round(L.areas.filter(a => a.calibrada).reduce((a, x) => a + x.level, 0) / 5), 'geral = média de 5 áreas calibradas');
// estudo de poker
const days = {}; const add = (d, m) => days[d] = { date: d, studyMin: m };
add('2027-11-10', 25 * 60); add('2027-12-05', 20 * 60); add('2027-12-20', 6 * 60); add('2028-01-03', 10 * 60);
const sm = studyMonths(days, '2028-01-16');
eq([sm.full, Math.round(sm.curFrac * 100)], [2, 40], 'estudo: nov e dez ≥25 h seguidos + 40% de janeiro');
add('2027-11-10', 24 * 60);
eq(studyMonths(days, '2028-01-16').full, 1, 'novembro abaixo de 25 h quebra a sequência');
eq(computeLevels({ goals: [...goals].reverse(), workouts: [], tests: [], days: {}, today: '2028-01-16' }).areas.map(a => a.area.id), ['forca','corrida','mobilidade','corpo','disciplina','estudo','social'], 'áreas pela ordem do plano');

// ---- Disciplina com descida ----
const S0 = { schedules: seed.stores.schedules, calendarByDate: {} };
const mkDay = (d, ok) => { const a = resolveDay(d, S0).auto; const ch = {}; for (const k in a) ch[k] = ok ? 'done' : 'todo'; return { date: d, checks: ch, studyMin: ok ? 60 : 0, auto: a }; };
const start = '2028-03-06'; // segunda-feira
eq(weekdayIdx(start), 0, 'início numa segunda');
const dd = {}; let d = start;
for (let i = 0; i < 60; i++) { dd[d] = mkDay(d, true); d = addDays(d, 1); }
const day60 = addDays(start, 59);
let r1 = disciplineLevel(dd, day60);
eq([r1.streak, r1.level], [60, levelOf(60 / 90)], '60 dias seguidos → nível ' + levelOf(60 / 90));
const miss = addDays(start, 60); dd[miss] = mkDay(miss, false);
let r2 = disciplineLevel(dd, addDays(miss, 1));
eq([r2.streak, r2.level], [0, r1.level], 'falhar 1 dia: sequência volta a 0, nível mantém-se (' + r1.level + ')');
// 3 semanas completas sem usar a app (menos de 5 dias válidos) → 3 descidas de 10
let mon = miss; while (weekdayIdx(mon) !== 0) mon = addDays(mon, 1);
const after3 = addDays(mon, 21);
let r3 = disciplineLevel(dd, after3);
// A semana da falha só tem 4 dias válidos (seg–qui), também conta: 1 + 3 semanas paradas = 4 descidas
eq([r3.level, r3.descidas], [r1.level - 40, 4], 'semana da falha (4 dias válidos) + 3 semanas paradas → −40');
// semana com 5 dias válidos não desce
const dd2 = JSON.parse(JSON.stringify(dd)); let x = after3;
for (let i = 0; i < 7; i++) { dd2[x] = mkDay(x, i < 5); x = addDays(x, 1); }
eq(disciplineLevel(dd2, addDays(after3, 7)).descidas, 4, 'semana com 5 dias válidos não desce (continua em 4)');
// nunca abaixo de 0; 1.ª semana incompleta não conta
eq(disciplineLevel({ '2028-03-08': mkDay('2028-03-08', false) }, '2028-03-13').level, 0, 'sem progresso: 0, nunca negativo');
eq(disciplineLevel({ '2028-03-08': mkDay('2028-03-08', false) }, '2028-03-13').descidas, 0, 'a 1.ª semana incompleta não conta para descer');
eq(disciplineLevel({}, '2028-03-13').level, 0, 'sem registos: 0');

// ---- Mobilidade ----
const mobS = seed.stores.mobility[0];
eq(mobS.testes.map(t => t.id), ['dedos', 'agachamento', 'joelho', 'maos', 'wallangel', 'ponte'], 'os seis testes existem');
const mg = goals.find(a => a.id === 'mobilidade').objetivos;
eq(mg.find(o => o.id === 'ponte').teste, 'ponte', 'objetivo da ponte ligado ao teste da ponte');
eq([mg.find(o => o.id === 'joelho').meta, mg.find(o => o.id === 'joelho').unidade], [12, 'cm'], 'joelho à parede: meta 12 cm');
eq(mobS.testes.every(t => mg.some(o => o.teste === t.id)), true, 'cada teste tem o seu objetivo');
eq(nextTestDate(null, '2028-03-08'), '2028-03-12', 'sem testes: próximo domingo');
eq(nextTestDate('2028-03-12', '2028-03-13'), '2028-03-26', 'depois de um teste a um domingo: 14 dias depois, domingo');
eq(nextTestDate('2028-03-12', '2028-04-03'), '2028-04-09', 'atrasado: o domingo seguinte a hoje');
eq(weekdayIdx(nextTestDate('2028-03-15', '2028-03-15')), 6, 'sempre ao domingo');
const tday = '2028-03-12';
const T6 = mobS.testes.map((t, i) => ({ id: `${tday}|${t.id}`, date: tday, teste: t.id, valor: t.unidade === 'sim/não' ? true : i + 1 }));
eq(new Set(T6.map(t => t.id)).size, 6, 'seis resultados com ids distintos (nenhum substitui outro)');
const L6 = computeLevels({ goals, workouts: [], tests: T6, days: {}, today: tday }).areas.find(a => a.area.id === 'mobilidade');
eq(L6.goals.filter(g => !g.porDefinir).map(g => [g.goal.id, g.atual]), [['dedos', 1], ['agachamento', 2], ['ponte', 6], ['wallangel', 1], ['joelho', 3]], 'cada objetivo lê o seu teste');

// ---- Pessoas e Social ----
const P = { id: 'p', nome: 'X', cadaDias: 7, desde: '2028-03-06', ultimo: null };
eq(overdue(P, [], '2028-03-06'), 0, 'nunca contactado: é para hoje no dia em que entra');
eq(overdue(P, [], '2028-03-08'), 2, 'nunca contactado: 2 dias depois está 2 dias atrasado');
const C = []; for (let k = 0; k < 9; k++) C.push({ id: 'c' + k, personId: 'p', date: addDays('2028-03-06', 7 * k) });
eq(dueDate(P, C, '2028-03-10'), '2028-03-13', 'próximo = último contacto + 7 dias');
const s1 = socialLevel([P], C, addDays('2028-03-06', 59));
eq([s1.streak, s1.level, s1.descidas], [60, levelOf(60 / 90), 0], '60 dias com todos a tempo');
const s2 = socialLevel([P], C, addDays('2028-03-06', 56 + 7 + 21));
eq(s2.level <= levelOf(63 / 90) && s2.level >= levelOf(63 / 90) - 30 && s2.descidas >= 1, true, 'parar de contactar: desce aos poucos (−10 por semana com alguém >7 dias atrasado)');
eq(s2.streak, 0, 'sequência volta a 0 quando alguém fica atrasado');
eq(socialLevel([], [], '2028-03-10').level, 0, 'sem pessoas: 0');
const L2 = computeLevels({ goals, workouts: [], tests: [], days: {}, today: addDays('2028-03-06', 59), people: [P], contacts: C });
eq(L2.areas.find(a => a.area.id === 'social').calibrada, true, 'Social entra no nível geral quando há pessoas');
process.exit(fails ? 1 : 0);
