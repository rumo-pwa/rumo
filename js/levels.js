// Níveis 0–1000 (separador "App (plano)"):
//   p = (atual − inicial)/(meta − inicial), limitado a 0–1; menos é melhor: p = (inicial − atual)/(inicial − meta)
//   N = 1000 · p^1,3, por objetivo, antes da média
//   área = média dos objetivos · geral = média das áreas calibradas
//   valor inicial = primeiro registo, fixo · Força, Corrida e Mobilidade nunca descem (usa-se o melhor valor)

import { dayScore } from './schedule.js';
import { addDays, weekdayIdx } from './util.js';

export const EXP = 1.3;
export const DIST_TOL = 1.05;

export function levelOf(p) {
  if (p == null || Number.isNaN(p)) return 0;
  return Math.round(1000 * Math.pow(Math.max(0, Math.min(1, p)), EXP));
}

export function progressOf(inicial, atual, meta, menosMelhor = false) {
  if (inicial == null || atual == null || meta == null) return null;
  if (menosMelhor) {
    if (inicial <= meta) return atual <= meta ? 1 : 0;
    return (inicial - atual) / (inicial - meta);
  }
  if (meta <= inicial) return atual >= meta ? 1 : 0;
  return (atual - inicial) / (meta - inicial);
}

// De onde vem cada objetivo. Exercícios: melhor série desse dia. Testes: valor registado.
export const SOURCES = {
  flexoes: { ex: 'Flexões' },
  'flexao-1braco': { teste: 'flexao-1braco' },
  remos: { ex: 'Remo com toalha' },
  pike: { teste: 'pike' },
  pistol: { teste: 'pistol' },
  dips: { ex: 'Dips' },
  prancha: { ex: 'Prancha (s)' },
  hollow: { ex: 'Hollow hold (s)' },
  '5k': { corrida: 5 },
  '10k': { corrida: 10 },
  meia: { distancia: true },
};

// Testes de força que não têm exercício no plano (registam-se à parte).
export const STRENGTH_TESTS = [
  { id: 'flexao-1braco', nome: 'Flexões a um braço (por lado)', unidade: 'reps' },
  { id: 'pike', nome: 'Pike push-ups com pés elevados', unidade: 'reps' },
  { id: 'pistol', nome: 'Pistol squats (por perna)', unidade: 'reps' },
];

// Série temporal [{date, v}] de um objetivo, um valor por dia (o melhor desse dia), por ordem de data.
export function seriesFor(goal, { workouts, tests }) {
  const src = SOURCES[goal.id] || (goal.teste ? { teste: goal.teste } : null);
  if (!src) return [];
  let pts = [];
  const better = (a, b) => goal.menosMelhor ? Math.min(a, b) : Math.max(a, b);
  if (src.ex) {
    pts = workouts.filter(w => w.ex === src.ex && w.sets?.length).map(w => ({ date: w.date, v: Math.max(...w.sets.filter(x => x != null)) }));
  } else if (src.teste) {
    pts = tests.filter(t => t.teste === src.teste && t.valor != null).map(t => ({ date: t.date, v: typeof t.valor === 'boolean' ? (t.valor ? 1 : 0) : t.valor }));
  } else if (src.corrida) {
    // Só conta uma corrida da distância do objetivo (até +5% pela margem do GPS), com o tempo real.
    // Um ritmo médio numa corrida mais longa não prova o tempo nessa distância.
    pts = workouts.filter(w => w.ex === 'Corrida' && w.km >= src.corrida && w.km <= src.corrida * DIST_TOL && w.min > 0).map(w => ({ date: w.date, v: w.min }));
  } else if (src.distancia) {
    pts = workouts.filter(w => w.ex === 'Corrida' && w.km > 0).map(w => ({ date: w.date, v: w.km }));
  }
  const byDay = {};
  for (const p of pts) byDay[p.date] = byDay[p.date] == null ? p.v : better(byDay[p.date], p.v);
  return Object.keys(byDay).sort().map(d => ({ date: d, v: byDay[d] }));
}

export function goalLevel(goal, data) {
  if (goal.meta == null) return { goal, porDefinir: true, level: 0, p: null, inicial: null, atual: null, serie: [] };
  const serie = seriesFor(goal, data);
  if (!serie.length) return { goal, level: 0, p: null, inicial: null, atual: null, serie };
  const inicial = serie[0].v;
  const atual = serie.reduce((a, x) => goal.menosMelhor ? Math.min(a, x.v) : Math.max(a, x.v), serie[0].v); // nunca desce
  let p;
  if (goal.unidade === 'sim/não') p = atual >= 1 ? 1 : 0;
  else p = progressOf(inicial, atual, goal.meta, goal.menosMelhor);
  return { goal, level: levelOf(p), p, inicial, atual, serie };
}

// Meses seguidos (até ao mês passado) com ≥ horasMes, mais a fração do mês atual.
export function studyMonths(days, today, horasMes = 25) {
  const byMonth = {};
  for (const d of Object.values(days)) if (d.studyMin) byMonth[d.date.slice(0, 7)] = (byMonth[d.date.slice(0, 7)] || 0) + d.studyMin;
  const ym = today.slice(0, 7);
  const prev = (s) => { const [y, m] = s.split('-').map(Number); const t = new Date(y, m - 2, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
  let full = 0, k = prev(ym);
  while ((byMonth[k] || 0) >= horasMes * 60) { full++; k = prev(k); }
  const curH = (byMonth[ym] || 0) / 60;
  const curFrac = Math.min(1, curH / horasMes);
  return { full, curH, curFrac, value: curFrac >= 1 ? full + 1 : full + curFrac, byMonth };
}

const ORDER = ['forca', 'corrida', 'mobilidade', 'corpo', 'disciplina', 'estudo', 'social'];
const ord = (id) => { const i = ORDER.indexOf(id); return i < 0 ? 99 : i; };

export function computeLevels({ goals, workouts, tests, days, today, people, contacts }) {
  const data = { workouts, tests };
  const areas = [...goals].sort((a, b) => ord(a.id) - ord(b.id)).map(area => {
    if (area.porCalibrar) return { area, calibrada: false, level: null, goals: [], nota: 'Por calibrar' };
    if (area.id === 'social') {
      const g = area.objetivos[0];
      const sl = socialLevel(people || [], contacts || [], today);
      if (!(people || []).length) return { area, calibrada: false, level: null, goals: [], nota: 'Sem pessoas' };
      return { area, calibrada: true, level: sl.level, goals: [{ goal: g, level: sl.level, p: null, atual: sl.streak, inicial: 0, extra: sl }] };
    }
    if (area.id === 'disciplina') {
      const g = area.objetivos[0];
      const dl = disciplineLevel(days, today);
      return { area, calibrada: true, level: dl.level, goals: [{ goal: g, level: dl.level, p: null, atual: dl.streak, inicial: 0, extra: dl }] };
    }
    if (area.id === 'estudo') {
      const g = area.objetivos[0];
      const sm = studyMonths(days, today, g.horasMes || 25);
      const p = sm.value / g.meta;
      return { area, calibrada: true, level: levelOf(p), goals: [{ goal: g, level: levelOf(p), p, atual: sm.value, inicial: 0, extra: sm }] };
    }
    const gl = area.objetivos.map(g => goalLevel(g, data));
    const counted = gl.filter(x => !x.porDefinir);
    const level = counted.length ? Math.round(counted.reduce((a, x) => a + x.level, 0) / counted.length) : 0;
    return { area, calibrada: true, level, goals: gl };
  });
  const cal = areas.filter(a => a.calibrada);
  const geral = cal.length ? Math.round(cal.reduce((a, x) => a + x.level, 0) / cal.length) : 0;
  return { areas, geral };
}

// Disciplina (folha: "descem devagar"; avaliação à segunda sobre a semana seg–dom anterior;
// perde 10 se essa semana tiver menos de 5 dias válidos; começa na 1.ª semana completa de uso).
// O nível é o máximo atingido pela sequência (1000·(dias/90)^1,3), menos as descidas. Falhar um dia
// zera a sequência visível, mas não o nível.
export function disciplineLevel(days, today) {
  const recs = Object.values(days);
  if (!recs.length) return { level: 0, streak: 0, best: 0, descidas: 0 };
  const isValid = (d) => { const r = days[d]; return !!(r && r.auto && dayScore(r, r.auto).valid); };
  const first = recs.map(r => r.date).sort()[0];
  let firstMon = first; while (weekdayIdx(firstMon) !== 0) firstMon = addDays(firstMon, 1);
  let L = 0, run = 0, best = 0, descidas = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (weekdayIdx(d) === 0 && addDays(d, -7) >= firstMon) {
      let n = 0; for (let i = 1; i <= 7; i++) if (isValid(addDays(d, -i))) n++;
      if (n < 5) { L = Math.max(0, L - 10); descidas++; }
    }
    if (isValid(d)) run++;
    else if (d !== today) run = 0;  // hoje ainda está a decorrer
    best = Math.max(best, run);
    L = Math.max(L, levelOf(run / 90));
  }
  return { level: L, streak: run, best, descidas };
}

// Próximo teste de mobilidade: de 14 em 14 dias, ao domingo.
export function nextTestDate(lastTest, today) {
  let next = lastTest ? addDays(lastTest, 14) : today;
  if (next < today) next = today;
  while (weekdayIdx(next) !== 6) next = addDays(next, 1);
  return next;
}

// Dia válido? (para o resumo semanal)
export function validDays(days) {
  return Object.values(days).filter(d => d.auto && dayScore(d, d.auto).valid).map(d => d.date);
}

// "5:35/km"; nunca mostra 60 segundos.
export function fmtPace(min, km) {
  const tot = Math.round(min / km * 60);
  return `${Math.floor(tot / 60)}:${String(tot % 60).padStart(2, '0')}/km`;
}

// ---------------- Pessoas e Social ----------------
// Uma pessoa está "a tempo" num dia se esse dia não passou da data em que devia ser contactada
// (último contacto + frequência; quem nunca foi contactado conta desde o dia em que entrou na app).

export function lastContact(person, contacts, date) {
  let last = person.ultimo && person.ultimo <= date ? person.ultimo : null;
  for (const c of contacts) if (c.personId === person.id && c.date <= date && (!last || c.date > last)) last = c.date;
  return last;
}

export function dueDate(person, contacts, date) {
  const last = lastContact(person, contacts, date);
  return last ? addDays(last, person.cadaDias) : (person.desde || date);
}

// Dias de atraso nessa data (≤ 0 = a tempo; 0 = é hoje).
export function overdue(person, contacts, date) {
  const due = dueDate(person, contacts, date);
  return Math.round((Date.parse(date) - Date.parse(due)) / 86400000);
}

// Social (folha: "todas as pessoas contactadas a tempo durante 3 meses"; desce 10 se no domingo
// alguém estiver em atraso há mais de 7 dias; avaliação à segunda; começa na 1.ª semana completa).
export function socialLevel(people, contacts, today) {
  const active = people.filter(p => p.desde && p.desde <= today);
  if (!active.length) return { level: 0, streak: 0, best: 0, descidas: 0 };
  const first = active.map(p => p.desde).sort()[0];
  let firstMon = first; while (weekdayIdx(firstMon) !== 0) firstMon = addDays(firstMon, 1);
  let L = 0, run = 0, best = 0, descidas = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (weekdayIdx(d) === 0 && addDays(d, -7) >= firstMon) {
      const sun = addDays(d, -1);
      if (active.some(p => p.desde <= sun && overdue(p, contacts, sun) > 7)) { L = Math.max(0, L - 10); descidas++; }
    }
    const ok = active.filter(p => p.desde <= d).every(p => overdue(p, contacts, d) <= 0);
    if (ok) run++;
    else if (d !== today) run = 0;
    best = Math.max(best, run);
    L = Math.max(L, levelOf(run / 90));
  }
  return { level: L, streak: run, best, descidas };
}
