// Lógica do dia: horário semanal + exceções do calendário → blocos, checklist, % e streak.
// Sem acesso à base de dados: recebe os dados e devolve resultados (fácil de testar).

import { VIRAGEM_MIN, weekdayIdx, addDays } from './util.js';

// "9h30" → 570 · "9h" → 540 · "15" → 900
export function parseTime(s) {
  const m = String(s).trim().match(/^(\d{1,2})(?:h(\d{2})?)?$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2] || 0);
}

// Minutos no "dia lógico": antes das 5h conta como depois da meia-noite.
function norm(m) { return m < VIRAGEM_MIN ? m + 1440 : m; }

// "9h30–9h45" → {start, end} em minutos do dia lógico
export function parseRange(s) {
  const m = String(s).match(/(\d{1,2}(?:h\d{0,2})?)\s*[–-]\s*(\d{1,2}(?:h\d{0,2})?)/);
  if (!m) return null;
  const a = parseTime(m[1]), b = parseTime(m[2]);
  if (a == null || b == null) return null;
  let start = norm(a), end = norm(b);
  if (end <= start) end += 1440;
  return { start, end };
}

// Todos os intervalos de um texto como "15–17h + 22h30–0h30"
export function parseRanges(s) {
  return String(s).split('+').map(parseRange).filter(Boolean);
}

export const CHECKS = [
  ['acordei', 'Acordei à hora'],
  ['rua', 'Rua + treino'],
  ['bloco1', 'Bloco 1'],
  ['bloco2', 'Bloco 2'],
  ['estudoPoker', 'Estudo de poker'],
  ['sessao', 'Sessão'],
  ['mobilidade', 'Mobilidade diária'],
  ['desliguei', 'Desliguei a tempo'],
];

export const DIA_VALIDO = 0.8;

// Versão do horário em vigor numa data (a mais recente com início ≤ data).
export function scheduleFor(date, schedules) {
  return [...schedules].filter(s => s.inicio <= date).sort((a, b) => a.inicio < b.inicio ? 1 : -1)[0] || null;
}

// Campos do dia que o plano define e que podes alterar na app.
export const DAY_FIELDS = ['acordar', 'estudo', 'poker', 'treino', 'notas'];

// Registo do calendário com as tuas alterações por cima (override). Um campo sem alteração herda do plano.
export function effectiveCal(rec) {
  if (!rec) return null;
  const o = rec.override || {};
  if (!Object.keys(o).length) return rec;
  const out = { ...rec };
  for (const k of DAY_FIELDS) if (k in o) out[k] = o[k];
  return out;
}

export function resolveDay(date, { schedules, calendarByDate }) {
  const version = scheduleFor(date, schedules);
  const cal = effectiveCal(calendarByDate[date] || null);
  const idx = weekdayIdx(date);
  const flags = {
    aulas: !!cal && /aulas/i.test(cal.acordar || ''),
    livre: !!cal && /^livre/i.test(cal.acordar || ''),
    semEstudo: !!cal && /^sem estudo/i.test(cal.estudo || ''),
    exame: !!cal && /\bEXAME\b/.test(cal.estudo || ''),
    pokerFolga: !!cal && /folga/i.test(cal.poker || ''),
    pokerOpcional: !!cal && /opcional/i.test(cal.poker || ''),
    semHorario: !version,
  };
  if (!version) return { date, version: null, cal, blocks: [], flags, shift: 0, auto: autoApplicable([], cal, flags) };

  let blocks = version.linhas.map((l, i) => {
    const r = parseRange(l.hora);
    const label = l.dias[idx];
    let kind = l.kind || null;
    if (label === 'Poker') kind = 'poker';
    const fixed = /ténis/i.test(label);
    return { id: `l${i}`, start: r.start, end: r.end, label, kind, fixed };
  });

  // Hora de acordar do calendário desloca tudo menos o que é fixo (ténis).
  let shift = 0;
  const wake = cal && parseTime(String(cal.acordar || '').trim());
  const base = parseTime(version.acordarBase || '9h30');
  if (wake != null && base != null) shift = norm(wake) - norm(base);
  if (shift) blocks = blocks.map(b => b.fixed ? b : { ...b, start: b.start + shift, end: b.end + shift });

  // Poker: o calendário diz as horas exatas.
  if (cal && cal.poker) {
    const ranges = parseRanges(cal.poker);
    if (flags.pokerFolga || ranges.length) {
      blocks = blocks.filter(b => b.kind !== 'poker');
      ranges.forEach((r, i) => blocks.push({
        id: `p${i}`, start: r.start, end: r.end, kind: 'poker', fixed: false,
        label: flags.pokerOpcional ? 'Poker (opcional)' : 'Poker',
      }));
    }
  }

  // Treino: o calendário diz qual.
  if (cal && cal.treino) {
    blocks = blocks.map(b => b.kind === 'treino'
      ? { ...b, label: /^(caminhada|descanso)/i.test(cal.treino) ? cal.treino : `Treino: ${cal.treino}` }
      : b);
  }

  // Compromissos do dia (consulta, etc.): ficam fixos; os blocos que coincidem ficam marcados.
  const events = (cal?.compromissos || []).map((c, i) => {
    const r = parseRange(`${c.inicio}–${c.fim}`);
    return r && { id: `e${i}`, start: r.start, end: r.end, label: c.texto || 'Compromisso', kind: 'evento', fixed: true };
  }).filter(Boolean);
  if (events.length) {
    blocks = blocks.map(b => events.some(e => e.start < b.end && e.end > b.start) ? { ...b, conflito: true } : b);
    blocks.push(...events);
  }

  blocks.sort((a, b) => a.start - b.start || a.end - b.end);
  return { date, version, cal, blocks, flags, shift, auto: autoApplicable(blocks.filter(b => !b.conflito), cal, flags) };
}

// Que itens da checklist se aplicam, por defeito. O Gonçalo pode sempre marcar "não se aplica" à mão.
function autoApplicable(blocks, cal, flags) {
  const has = re => blocks.some(b => re.test(b.label));
  let b1 = has(/^Foco 1/), b2 = has(/^Foco 2/);
  const estudo = cal ? String(cal.estudo || '') : '';
  if (flags.semEstudo) { b1 = b2 = false; }
  else if (/só manhã/i.test(estudo)) { b1 = true; b2 = false; }
  else if (/dia todo/i.test(estudo)) { b1 = b2 = true; }
  else if (/manhã|tarde/i.test(estudo)) { b1 = /manhã/i.test(estudo); b2 = /tarde/i.test(estudo); }
  else if (estudo && !b1 && !b2) { b1 = true; }
  return {
    acordei: !flags.livre,
    rua: true,
    bloco1: b1,
    bloco2: b2,
    estudoPoker: has(/estudo de poker/i),
    sessao: !flags.pokerFolga && !flags.pokerOpcional && blocks.some(b => b.kind === 'poker'),
    mobilidade: has(/mobilidade diária/i),
    desliguei: true,
  };
}

// Estado de cada item: 'done' | 'todo' | 'na'
export function checkStates(rec, auto) {
  const out = {};
  const base = (rec && rec.auto) || auto;
  for (const [k] of CHECKS) {
    const user = rec && rec.checks && rec.checks[k];
    if (user) { out[k] = user; continue; }
    if (!base[k]) { out[k] = 'na'; continue; }
    if (k === 'estudoPoker') { out[k] = rec && rec.studyMin > 0 ? 'done' : 'todo'; continue; }
    out[k] = 'todo';
  }
  return out;
}

// % = concluídas / aplicáveis. Não aplicável ≠ esquecida.
export function dayScore(rec, auto) {
  const st = checkStates(rec, auto);
  const vals = Object.values(st);
  const applicable = vals.filter(v => v !== 'na').length;
  const done = vals.filter(v => v === 'done').length;
  const pct = applicable ? done / applicable : 0;
  return { done, applicable, pct, valid: applicable > 0 && pct >= DIA_VALIDO, states: st };
}

// Dias seguidos válidos. Se hoje ainda não está válido, conta a partir de ontem.
export function streak(today, recsByDate) {
  const isValid = d => { const r = recsByDate[d]; return !!(r && r.auto && dayScore(r, r.auto).valid); };
  let d = isValid(today) ? today : addDays(today, -1);
  let n = 0;
  while (isValid(d)) { n++; d = addDays(d, -1); }
  return n;
}

// Sessão de treino (separador Treino) que corresponde ao texto do calendário.
export function trainingFor(text, plan) {
  if (!text) return null;
  const sessions = plan.filter(p => p.chaves);
  return sessions.find(s => s.chaves.some(k => text.toLowerCase().includes(k.toLowerCase()))) || null;
}
