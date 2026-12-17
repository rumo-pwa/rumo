// Datas sempre como texto 'AAAA-MM-DD' em hora local.

export const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
export const DIAS_LONG = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo'];
export const MESES_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// O dia "vira" às 5h: à 0h45 ainda é o dia anterior (a sessão de poker acaba depois da meia-noite).
export const VIRAGEM_MIN = 5 * 60;

export function pad(n) { return String(n).padStart(2, '0'); }

export function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

export function fromISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }

export function addDays(iso, n) { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); }

export function diffDays(a, b) { return Math.round((fromISO(a) - fromISO(b)) / 86400000); }

// Índice 0 = segunda … 6 = domingo
export function weekdayIdx(iso) { return (fromISO(iso).getDay() + 6) % 7; }

export function nowDate() { return new Date(); }

// Dia "lógico" de agora, com a viragem às 5h.
export function todayISO(now = nowDate()) {
  return toISO(new Date(now.getTime() - VIRAGEM_MIN * 60000));
}

// Minutos desde a meia-noite do dia lógico (depois da meia-noite dá > 1440).
export function nowMinutes(now = nowDate()) {
  const m = now.getHours() * 60 + now.getMinutes();
  return m < VIRAGEM_MIN ? m + 1440 : m;
}

export function fmtMin(m) {
  m = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return mm ? `${h}h${pad(mm)}` : `${h}h`;
}

export function fmtDateLong(iso) {
  const d = fromISO(iso);
  return `${DIAS[weekdayIdx(iso)]}, ${d.getDate()} ${MESES[d.getMonth()]}`;
}

export function fmtDateShort(iso) {
  const d = fromISO(iso);
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
}

export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
