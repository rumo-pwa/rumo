// Ecrã Poker e ligação ao Google (Rail + cópias no Drive).
import * as G from './google.js';
import { parseRail, railSummary, sheetsFromWorkbook } from './rail.js';
import { icon } from './icons.js';
import { todayISO, fmtDateTime, esc } from './util.js';

const META = 'google';
const META_MAOS = 30000;
const eur = (n) => `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('pt-PT', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`;
const int = (n) => Math.round(n).toLocaleString('pt-PT');
const hrs = (n) => `${(Math.round(n * 10) / 10).toLocaleString('pt-PT')} h`;

export function gState(S) { return S.metaMap[META] || { key: META }; }
async function saveG(ctx, patch) {
  const st = { ...gState(ctx.S), ...patch, key: META };
  await ctx.DB.put(ctx.S.db, 'meta', st);
  ctx.S.metaMap[META] = st;
  return st;
}

let xlsxLoading = null;
function loadXLSX() {
  if (self.XLSX) return Promise.resolve(self.XLSX);
  return xlsxLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/xlsx.mini.min.js';
    s.onload = () => res(self.XLSX); s.onerror = () => { xlsxLoading = null; rej(new Error('Não consegui carregar o leitor de xlsx')); };
    document.head.appendChild(s);
  });
}

export async function syncRail(ctx) {
  const st = gState(ctx.S);
  if (!st.railId) throw new Error('Escolhe primeiro o Polarize Rail');
  try {
    const [buf, XLSX] = await Promise.all([G.downloadFile(st.railId), loadXLSX()]);
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
    const rail = parseRail(sheetsFromWorkbook(XLSX, wb), Number(todayISO().slice(0, 4)));
    if (!Object.keys(rail.months).length) throw new Error('Não encontrei separadores de meses no ficheiro');
    await ctx.DB.put(ctx.S.db, 'poker', { id: 'rail', ...rail, at: Date.now() });
    ctx.S.rail = { id: 'rail', ...rail, at: Date.now() };
    await saveG(ctx, { lastRailSync: Date.now(), railError: null });
    return rail;
  } catch (e) {
    await saveG(ctx, { railError: String(e.message || e), railErrorAt: Date.now() });
    throw e;
  }
}

// Cópia semanal no Drive (só se tiver passado 7 dias, ou se for pedida).
export function driveBackupDue(S) {
  const st = gState(S);
  return G.configured() && (!st.lastDriveBackup || Date.now() - st.lastDriveBackup > 7 * 86400000);
}

export async function backupNow(ctx) {
  try {
    const snap = await ctx.DB.snapshot(ctx.S.db, { appVersion: self.RUMO_VERSION });
    const r = await G.backupToDrive(snap, gState(ctx.S).folderId);
    await saveG(ctx, { folderId: r.folderId, lastDriveBackup: Date.now(), lastDriveName: r.file.name, driveError: null });
    return r;
  } catch (e) {
    await saveG(ctx, { driveError: String(e.message || e), driveErrorAt: Date.now() });
    throw e;
  }
}

function studyMonthHours(S) {
  const ym = todayISO().slice(0, 7);
  return Object.values(S.days).filter(d => d.date.startsWith(ym)).reduce((a, d) => a + (d.studyMin || 0), 0) / 60;
}

export function renderPoker(ctx) {
  const { S } = ctx;
  const st = gState(S);
  const head = ctx.pageHead('Poker', st.lastRailSync ? `Atualizado ${fmtDateTime(st.lastRailSync)}` : '');
  if (!G.configured()) {
    return ctx.render(`${head}<section class="card"><p>Falta ligar o Google: põe o Client ID no <b>config.js</b> (ver LEIA-ME).</p></section>`, 'poker');
  }
  if (!st.railId) {
    ctx.render(`${head}<section class="card"><p>Escolhe o ficheiro do Polarize Rail no teu Drive. A app só o lê.</p>
      <button class="btn primary" id="pickRail">Escolher o Polarize Rail</button></section>`, 'poker');
    ctx.view().querySelector('#pickRail').onclick = () => pick(ctx);
    return;
  }
  const rail = S.rail;
  const sync = `<button class="btn" id="syncRail">${icon('clock')} Atualizar</button>`;
  if (!rail) {
    ctx.render(`${head}<section class="card"><p><b>${esc(st.railName || 'Polarize Rail')}</b></p>${st.railError ? `<div class="alert warn">${esc(st.railError)}</div>` : ''}${sync}</section>`, 'poker');
    bind(ctx); return;
  }
  const s = railSummary(rail, todayISO(), META_MAOS);
  const pct = Math.min(100, s.mes.maos / META_MAOS * 100);
  const estudo = studyMonthHours(S);
  const block = (t, o, extra = '', hands = true) => `<section class="pk">
    <h2>${t}</h2>
    <div class="pk-big"><b class="${o.minhaParte < 0 ? 'neg' : ''}">${eur(o.minhaParte)}</b><span>a minha parte (splits)</span></div>
    <div class="kpis ${hands ? 'three' : 'two'}">
      <div><b class="${o.mesa < 0 ? 'neg' : ''}">${eur(o.mesa)}</b><span>mesa (grind + RB)</span></div>
      <div><b>${hrs(o.horas)}</b><span>horas</span></div>
      ${hands ? `<div><b>${int(o.maos)}</b><span>mãos</span></div>` : ''}
    </div>${extra}</section>`;
  const vol = `<div class="vol"><div class="vol-h"><span>Mãos este mês</span><b>${int(s.mes.maos)} <small>/ ${int(META_MAOS)}</small></b></div>
    <div class="bar big"><i style="width:${pct.toFixed(1)}%;background:var(--orange)"></i></div></div>
    <div class="vol-h"><span>Estudo este mês</span><b>${hrs(estudo)}</b></div>`;
  ctx.render(`${head}
    ${st.railError ? `<div class="alert warn">Última atualização falhou: ${esc(st.railError)}</div>` : ''}
    ${!s.temMes ? '<div class="alert">O ficheiro ainda não tem este mês.</div>' : ''}
    ${block('Este mês', s.mes, vol, false)}
    ${block(`Este ano`, s.ano)}
    ${rail.warnings?.length ? `<p class="hint">${rail.warnings.map(esc).join(' · ')}</p>` : ''}
    ${sync}`, 'poker');
  bind(ctx);
  // Se já houver sessão do Google e os dados tiverem mais de 1 h, atualiza sozinho.
  if (G.hasToken() && Date.now() - (rail.at || 0) > 3600000 && navigator.onLine) doSync(ctx, true);
}

function bind(ctx) { ctx.view().querySelector('#syncRail')?.addEventListener('click', () => doSync(ctx)); }

let syncing = false;
async function doSync(ctx, quiet = false) {
  if (syncing) return;
  syncing = true;
  const b = ctx.view().querySelector('#syncRail');
  if (b) { b.disabled = true; b.textContent = 'A atualizar…'; }
  try {
    await syncRail(ctx);
    if (!quiet) ctx.toast('Poker atualizado.');
    if (driveBackupDue(ctx.S)) await backupNow(ctx).then(() => ctx.toast('Cópia semanal guardada no Drive.')).catch(() => { });
  } catch (e) { if (!quiet) ctx.toast(e.message, null, null, 6000); }
  finally { syncing = false; if (location.hash.startsWith('#poker')) renderPoker(ctx); }
}

async function pick(ctx) {
  try {
    const f = await G.pickRail();
    await saveG(ctx, { railId: f.id, railName: f.name });
    await doSync(ctx);
  } catch (e) { if (e.message !== 'Cancelado') ctx.toast(e.message, null, null, 6000); }
}

// ---------- secção Google no ecrã Dados ----------
export function googleSection(ctx) {
  const st = gState(ctx.S);
  if (!G.configured()) return `<section class="card"><h2>Google</h2><p class="muted">Sem Client ID no config.js.</p></section>`;
  const late = driveBackupDue(ctx.S);
  return `<section class="card"><h2>Google</h2><ul class="status">
      <li><span>Sessão</span><b class="${G.hasToken() ? 'ok' : ''}">${G.hasToken() ? 'ligada' : 'desligada'}</b></li>
      <li><span>Polarize Rail</span><b>${esc(st.railName || '—')}</b></li>
      <li><span>Última sincronização do poker</span><b>${st.lastRailSync ? fmtDateTime(st.lastRailSync) : '—'}</b></li>
      <li><span>Última cópia no Drive</span><b class="${late ? 'bad' : 'ok'}">${st.lastDriveBackup ? fmtDateTime(st.lastDriveBackup) : 'nunca'}${late && st.lastDriveBackup ? ' · atrasada' : ''}</b></li>
    </ul>
    ${st.driveError && !(st.lastDriveBackup >= (st.driveErrorAt || 0)) ? `<div class="alert warn">Falhou a última cópia no Drive: ${esc(st.driveError)}</div>` : ''}
    <button class="btn primary" id="gBackup">Fazer cópia no Drive agora</button>
    <button class="btn" id="gRestore">Restaurar do Drive…</button>
    <button class="btn" id="gPick">${st.railId ? 'Trocar o ficheiro do Rail' : 'Escolher o Polarize Rail'}</button>
    ${G.hasToken() ? '<button class="btn ghost" id="gOut">Terminar sessão do Google</button>' : ''}
  </section>`;
}

export function bindGoogleSection(ctx, { onImport, rerender }) {
  const v = ctx.view();
  v.querySelector('#gBackup')?.addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'A copiar…';
    try { const r = await backupNow(ctx); ctx.toast(`Cópia guardada e confirmada no Drive${r.removed ? ` (${r.removed} antiga${r.removed > 1 ? 's' : ''} para o lixo)` : ''}.`); }
    catch (err) { ctx.toast(err.message, null, null, 6000); }
    rerender();
  });
  v.querySelector('#gRestore')?.addEventListener('click', () => restoreFromDrive(ctx, onImport));
  v.querySelector('#gPick')?.addEventListener('click', () => pick(ctx).then(rerender));
  v.querySelector('#gOut')?.addEventListener('click', () => { G.forgetToken(); rerender(); });
}

export async function restoreFromDrive(ctx, onImport) {
  try {
    const { files, folderId } = await G.listDriveCopies(gState(ctx.S).folderId);
    if (!files.length) return ctx.toast('Não há cópias no Drive.');
    await saveG(ctx, { folderId });
    const list = files.map((f, i) => `${i + 1}. ${fmtDateTime(Date.parse(f.createdTime))}`).join('\n');
    const n = await ctx.ask(`Cópias no Drive (mais recente primeiro):\n${list}\n\nQue número queres restaurar?`, { ok: 'Continuar', input: '1' });
    const i = Number(n) - 1;
    if (!(i >= 0 && i < files.length)) return;
    const data = await G.readDriveCopy(files[i].id);
    await onImport(data);
  } catch (e) { ctx.toast(e.message, null, null, 6000); }
}
