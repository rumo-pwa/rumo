// Leitura do "Polarize Rail.xlsx": um separador por mês ("Dezembro" = ano corrente do ficheiro,
// "Dezembro 2025" = ano indicado) com as colunas Dia, Número de mãos, Número de horas, Grind, RB Rail,
// e o separador "Splits" (Data, …, Minha parte €). Só lê: nunca altera o ficheiro.

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const norm = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const n = Number(v.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; }
  return 0;
};
// Horas: o Excel guarda durações como fração de dia; aceita também "2:15".
const hours = (v) => {
  if (typeof v === 'number') return v * 24;
  const m = String(v ?? '').match(/^(\d+):(\d{2})/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : 0;
};
const serialToISO = (s) => {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(s * 86400000));
  return d.toISOString().slice(0, 10);
};

// sheets: { nomeDoSeparador: linhas[][] } (valores brutos)
export function parseRail(sheets, fallbackYear) {
  const names = Object.keys(sheets);
  const suffixed = names.map(n => n.match(/^\S+\s+(\d{4})$/)).filter(Boolean).map(m => Number(m[1]));
  const baseYear = suffixed.length ? Math.max(...suffixed) + 1 : fallbackYear;
  const months = {};
  const warnings = [];
  for (const name of names) {
    const m = name.trim().match(/^(\S+)(?:\s+(\d{4}))?$/);
    if (!m) continue;
    const mi = MESES.indexOf(norm(m[1]));
    if (mi < 0) continue;
    const year = m[2] ? Number(m[2]) : baseYear;
    const rows = sheets[name] || [];
    const head = (rows[0] || []).map(norm);
    const col = (label) => head.indexOf(label);
    const c = { dia: col('dia'), maos: col('número de mãos'), horas: col('número de horas'), grind: col('grind'), rb: col('rb rail') };
    if (c.dia < 0 || c.maos < 0 || c.grind < 0) { warnings.push(`Separador "${name}" sem as colunas esperadas`); continue; }
    const acc = { maos: 0, horas: 0, grind: 0, rb: 0, dias: 0 };
    for (const r of rows.slice(1)) {
      const dia = r[c.dia];
      if (typeof dia !== 'number' || dia < 1 || dia > 31) continue; // ignora TOTAL, Split, Dias…
      const has = [c.maos, c.horas, c.grind, c.rb].some(i => i >= 0 && r[i] != null && r[i] !== '');
      if (!has) continue;
      acc.maos += num(r[c.maos]);
      if (c.horas >= 0) acc.horas += hours(r[c.horas]);
      acc.grind += num(r[c.grind]);
      if (c.rb >= 0) acc.rb += num(r[c.rb]);
      acc.dias++;
    }
    months[`${year}-${String(mi + 1).padStart(2, '0')}`] = acc;
  }
  const splits = [];
  const sp = sheets['Splits'];
  if (sp) {
    const head = (sp[0] || []).map(norm);
    const cd = head.indexOf('data'), cv = head.indexOf('minha parte €');
    if (cd < 0 || cv < 0) warnings.push('Separador "Splits" sem as colunas Data / Minha parte €');
    else for (const r of sp.slice(1)) {
      if (typeof r[cd] !== 'number' || r[cv] == null || r[cv] === '') continue;
      splits.push({ date: serialToISO(r[cd]), eur: num(r[cv]) });
    }
  } else warnings.push('Não encontrei o separador "Splits"');
  return { months, splits, warnings, baseYear };
}

const round2 = (n) => Math.round(n * 100) / 100;

// Resumo para o painel: este mês e este ano.
export function railSummary(rail, today, metaMaos = 30000) {
  const ym = today.slice(0, 7), y = today.slice(0, 4);
  const empty = { maos: 0, horas: 0, grind: 0, rb: 0, dias: 0 };
  const mes = { ...empty, ...(rail.months[ym] || {}) };
  const ano = Object.entries(rail.months).filter(([k]) => k.startsWith(y)).reduce((a, [, v]) => {
    for (const k of Object.keys(empty)) a[k] += v[k]; return a;
  }, { ...empty });
  const parte = (pref) => round2(rail.splits.filter(s => s.date.startsWith(pref)).reduce((a, s) => a + s.eur, 0));
  const fmt = (o, pref) => ({ ...o, horas: round2(o.horas), grind: round2(o.grind), rb: round2(o.rb), mesa: round2(o.grind + o.rb), minhaParte: parte(pref) });
  return { mes: fmt(mes, ym), ano: fmt(ano, y), metaMaos, temMes: !!rail.months[ym] };
}

// Converte um livro do SheetJS em { nome: linhas }.
export function sheetsFromWorkbook(XLSX, wb) {
  const out = {};
  for (const n of wb.SheetNames) {
    if (n === 'Splits' || /^\S+(\s+\d{4})?$/.test(n.trim())) out[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
  }
  return out;
}
