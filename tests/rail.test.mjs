// Leitor do Polarize Rail, com um ficheiro de exemplo (números inventados, mesma estrutura).
import XLSX from 'xlsx';
import fs from 'node:fs';
import { parseRail, railSummary, sheetsFromWorkbook } from '../js/rail.js';
let fails = 0; const eq = (a, b, m) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'ok  ' : 'FAIL', m, ok ? '' : `${JSON.stringify(a)} != ${JSON.stringify(b)}`); if (!ok) fails++; };
const wb = XLSX.read(fs.readFileSync(new URL('./rail-exemplo.xlsx', import.meta.url)), { type: 'buffer', cellDates: false });
const rail = parseRail(sheetsFromWorkbook(XLSX, wb), 2027);
eq(rail.baseYear, 2027, 'separadores sem ano = ano seguinte ao último com ano');
eq(rail.warnings, [], 'sem avisos');
eq(rail.months['2026-12'].maos, 9999, '"Dezembro 2026" fica em 2026');
const s = railSummary(rail, '2027-12-18');
eq([s.mes.maos, s.mes.horas, s.mes.grind, s.mes.rb, s.mes.mesa, s.mes.dias], [3000, 5.5, 30.25, 10, 40.25, 2], 'dezembro: mãos, horas (hora e duração), grind, RB; ignora TOTAL');
eq(s.mes.minhaParte, 150, 'minha parte do mês = splits do mês (coluna Minha parte €)');
eq([s.ano.maos, s.ano.horas, s.ano.mesa, s.ano.minhaParte], [8000, 15.5, 340.25, 350], 'ano: soma só 2027');
eq(railSummary(rail, '2028-01-05').temMes, false, 'mês que o ficheiro ainda não tem');
const bad = parseRail({ Janeiro: [['x', 'y']], Splits: [['a']] }, 2027);
eq(bad.warnings.length, 2, 'avisa se faltarem colunas, sem rebentar');
process.exit(fails ? 1 : 0);
