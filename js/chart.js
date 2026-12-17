// Gráfico de linha simples em SVG. points: [{date:'AAAA-MM-DD', v:number}]
import { esc, fmtDateShort } from './util.js';

export function lineChart(points, { unit = '', meta = null, menosMelhor = false, color = 'var(--green)', h = 150 } = {}) {
  if (!points.length) return '<p class="muted chart-empty">Sem registos ainda.</p>';
  const W = 340, H = h, pl = 34, pr = 10, pt = 14, pb = 22;
  const vals = points.map(p => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (meta != null) { lo = Math.min(lo, meta); hi = Math.max(hi, meta); }
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const t0 = Date.parse(points[0].date), t1 = Date.parse(points[points.length - 1].date);
  const x = (d) => points.length === 1 ? (pl + W - pr) / 2 : pl + (Date.parse(d) - t0) / Math.max(1, t1 - t0) * (W - pl - pr);
  const y = (v) => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${path}L${x(points[points.length - 1].date).toFixed(1)},${H - pb}L${x(points[0].date).toFixed(1)},${H - pb}Z`;
  const fmt = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('pt-PT');
  const last = points[points.length - 1];
  const best = points.reduce((a, p) => (menosMelhor ? p.v < a.v : p.v > a.v) ? p : a, points[0]);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução: último ${esc(fmt(last.v))} ${esc(unit)}">
    <defs><linearGradient id="cg${points.length}${Math.round(last.v)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <g style="color:${color}">
      ${[hi - pad, lo + pad].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid"/><text x="${pl - 6}" y="${(y(v) + 4).toFixed(1)}" class="ax" text-anchor="end">${fmt(v)}</text>`).join('')}
      ${meta != null ? `<line x1="${pl}" x2="${W - pr}" y1="${y(meta).toFixed(1)}" y2="${y(meta).toFixed(1)}" class="goal"/><text x="${W - pr}" y="${(y(meta) - 5).toFixed(1)}" class="ax goal-t" text-anchor="end">meta ${fmt(meta)}</text>` : ''}
      ${points.length > 1 ? `<path d="${area}" fill="url(#cg${points.length}${Math.round(last.v)})"/><path d="${path}" class="ln"/>` : ''}
      ${points.map(p => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${p === best ? 4.5 : 3}" class="pt ${p === best ? 'best' : ''}"/>`).join('')}
      <text x="${pl}" y="${H - 5}" class="ax">${fmtDateShort(points[0].date)}</text>
      ${points.length > 1 ? `<text x="${W - pr}" y="${H - 5}" class="ax" text-anchor="end">${fmtDateShort(last.date)}</text>` : ''}
    </g></svg>`;
}
