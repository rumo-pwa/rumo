import * as DB from './db.js';
import { resolveDay, dayScore, streak, CHECKS, trainingFor, DAY_FIELDS, parseRange } from './schedule.js';
import { todayISO, addDays, diffDays, fmtDateShort, fmtDateTime, fmtMin, nowMinutes, esc, uid, weekdayIdx, fromISO, DIAS_LONG, MESES_LONG } from './util.js';
import { icon } from './icons.js';
import { renderTreino, renderProgresso, applyGoalOverrides } from './treino.js';
import { howTo, hasAnim, wireAnims } from './anim.js';
import * as G from './google.js';
import { renderPessoas, dueToday, logContact, statusText } from './pessoas.js';
import { renderHorario } from './horario.js';
import { renderPoker, googleSection, bindGoogleSection, driveBackupDue, backupNow, restoreFromDrive } from './poker.js';

const APP_VERSION = self.RUMO_VERSION || '?';
const S = {
  db: null, schedules: [], calendarByDate: {}, plan: [], days: {},
  workouts: [], tests: [], weights: [], mobility: [], goals: [], metaMap: {}, people: [], contacts: [],
  editChecks: false, persisted: null, lastLocalCopy: null, copyError: null, lastExport: null,
};
const $ = (s, el = document) => el.querySelector(s);
const view = () => $('#view');

// ---------------- arranque ----------------

async function boot() {
  registerSW();
  try {
    const { db, migrated } = await DB.openDatabase({ appVersion: APP_VERSION });
    S.db = db;
    db.onversionchange = () => { db.close(); location.reload(); };
    if (migrated) toast(`Dados atualizados (v${migrated.from} → v${migrated.to}). Cópia feita antes.`);
  } catch (err) {
    console.error(err);
    return renderRecovery(err);
  }
  await loadAll();
  await dailyLocalCopy();
  await refreshPersist();
  offerDriveBackup();
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { route(); offerDriveBackup(); } });
  setInterval(() => { if (!document.hidden && currentTab() === 'hoje') route(); }, 60000);
  route();
}

// Cópia semanal no Drive: com a sessão do Google ligada faz-se sozinha; sem sessão, o Google só deixa
// pedir login depois de um toque, por isso aparece um aviso com um botão (o token nunca é guardado).
let autoBackupBusy = false;
async function offerDriveBackup() {
  const g = S.metaMap.google || {};
  if (!hasPlan() || !G.configured() || !(g.railId || g.folderId || g.lastDriveBackup) || !driveBackupDue(S) || autoBackupBusy) return;
  const run = async () => {
    autoBackupBusy = true; $('#banner').hidden = true;
    try { await backupNow(ctx); toast('Cópia semanal guardada e confirmada no Drive.'); }
    catch (e) { toast(e.message, null, null, 6000); }
    finally { autoBackupBusy = false; }
  };
  if (G.hasToken()) return run();
  if ($('#banner').hidden) showBanner('Cópia semanal no Drive por fazer.', 'Fazer agora', run);
}

async function loadAll() {
  const [schedules, calendar, plan, days, meta, workouts, tests, weights, mobility, goals] = await Promise.all(
    ['schedules', 'calendar', 'trainingPlan', 'days', 'meta', 'workouts', 'tests', 'weights', 'mobility', 'goals'].map(n => DB.getAll(S.db, n)));
  Object.assign(S, { workouts, tests, weights, mobility, goals });
  [S.people, S.contacts] = await Promise.all([DB.getAll(S.db, 'people'), DB.getAll(S.db, 'contacts')]);
  // Quem ainda não tem data de entrada conta a partir de hoje (a 1.ª vez que a app o vê).
  for (const p of S.people) if (!p.desde) { p.desde = todayISO(); await DB.put(S.db, 'people', p); }
  S.rail = await DB.get(S.db, 'poker', 'rail');
  S.schedules = schedules;
  S.calendarByDate = Object.fromEntries(calendar.map(c => [c.date, c]));
  S.plan = plan;
  S.days = Object.fromEntries(days.map(d => [d.date, d]));
  const m = Object.fromEntries(meta.map(x => [x.key, x]));
  S.metaMap = m;
  applyGoalOverrides(S);
  S.lastLocalCopy = m.ultimaCopiaLocal?.at || null;
  S.lastExport = m.ultimaExportacao?.at || null;
}

const hasPlan = () => S.schedules.length > 0;

// 3 cópias locais diárias numa base separada.
async function dailyLocalCopy() {
  if (!hasPlan()) return;
  const today = todayISO();
  const meta = await DB.get(S.db, 'meta', 'ultimaCopiaLocal');
  if (meta && meta.date === today) return;
  try {
    await DB.saveLocalCopy(indexedDB, 'diaria', await DB.snapshot(S.db, { appVersion: APP_VERSION }));
    await DB.put(S.db, 'meta', { key: 'ultimaCopiaLocal', date: today, at: Date.now() });
    S.lastLocalCopy = Date.now(); S.copyError = null;
  } catch (e) { S.copyError = String(e.message || e); }
}

async function refreshPersist(ask = false) {
  if (!navigator.storage?.persisted) { S.persisted = null; return; }
  S.persisted = await navigator.storage.persisted();
  if (!S.persisted && (ask || hasPlan())) {
    try { S.persisted = await navigator.storage.persist(); } catch { /* fica false */ }
  }
}

// ---------------- service worker e "nova versão" ----------------

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const offer = (w) => showBanner(`Nova versão disponível.`, 'Atualizar', async () => {
      try { if (S.db) await DB.saveLocalCopy(indexedDB, 'pre-atualizacao', await DB.snapshot(S.db, { appVersion: APP_VERSION })); } catch { }
      w.postMessage('skipWaiting');
    });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    const check = () => reg.update().catch(() => { });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 60 * 60 * 1000);
  }).catch(() => { /* sem service worker (ex.: pré-visualização): a app funciona na mesma */ });
  // Só recarrega numa atualização (já havia uma versão a controlar a página); na 1.ª instalação não.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
}

function showBanner(text, btn, onClick) {
  const b = $('#banner');
  b.innerHTML = `<span>${esc(text)}</span><button>${esc(btn)}</button>`;
  b.hidden = false;
  $('button', b).onclick = onClick;
}


// Diálogo próprio (em vez de confirm/prompt). Devolve true/false, ou o texto escrito, ou null.
function ask(text, { ok = 'Continuar', cancel = 'Cancelar', input = null, danger = false, text: isText = false } = {}) {
  return new Promise(resolve => {
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><p>${esc(text).replace(/\n/g, '<br>')}</p>
      ${input != null ? `<input id="askIn" ${isText ? '' : 'inputmode="numeric"'} value="${esc(input)}">` : ''}
      <div class="row"><button class="btn" data-r="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button></div></div>`;
    document.body.appendChild(d);
    const inp = $('#askIn', d);
    if (inp) { inp.focus(); inp.select(); }
    const done = (r) => { d.remove(); resolve(r ? (inp ? inp.value : true) : (inp ? null : false)); };
    d.querySelectorAll('[data-r]').forEach(b => b.onclick = () => done(b.dataset.r === '1'));
    d.onclick = (e) => { if (e.target === d) done(false); };
    inp?.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); });
  });
}

let toastTimer;
function toast(text, action, onAction, ms = 4000) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  t.hidden = false;
  if (action) $('button', t).onclick = () => { t.hidden = true; onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------------- rotas ----------------

function currentTab() { return (location.hash.slice(1).split('/')[0]) || 'hoje'; }

const TABS = [['hoje', 'Hoje', 'today'], ['progresso', 'Progresso', 'levels'], ['treino', 'Treino', 'dumbbell'], ['pessoas', 'Pessoas', 'people'], ['poker', 'Poker', 'spade']];
const OTHER = ['dia', 'dados', 'calendario', 'horario'];
const ctx = { S, DB, render: (h, k) => render(h, k), ask: (...x) => ask(...x), toast: (...x) => toast(...x), view, route: () => route(), pageHead: (...x) => pageHead(...x) };

function drawTabs(t) {
  const nav = $('#tabs');
  nav.hidden = !hasPlan();
  nav.innerHTML = TABS.map(([id, label, ic]) => `<a href="#${id}" class="${id === t ? 'on' : ''}">${icon(ic)}<span>${label}</span></a>`).join('');
}

function route() {
  if (guardLeave()) return;
  const [tab, arg, arg2] = location.hash.slice(1).split('/');
  const t = TABS.some(x => x[0] === tab) || OTHER.includes(tab) ? tab : 'hoje';
  drawTabs(OTHER.includes(t) ? 'hoje' : t);
  if (!hasPlan() && t !== 'dados') return renderWelcome();
  if (t === 'hoje') return renderHoje(arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : todayISO());
  if (t === 'dia' && arg && /^\d{4}-\d{2}-\d{2}$/.test(arg)) return renderEditDay(arg);
  if (t === 'progresso') return renderProgresso(ctx);
  if (t === 'poker') return renderPoker(ctx);
  if (t === 'pessoas') return renderPessoas(ctx, arg && decodeURIComponent(arg));
  if (t === 'horario') return renderHorario(ctx, arg);
  if (t === 'treino') return renderTreino(ctx, arg || 'forca', arg2);
  if (t === 'calendario') return renderCalendario(arg && /^\d{4}-\d{2}$/.test(arg) ? arg : todayISO().slice(0, 7));
  return renderDados();
}

// Re-desenhar o mesmo ecrã mantém o scroll e o foco (marcar uma tarefa não salta para o topo).
let lastKey = null;
function render(html, key = location.hash) {
  const same = key === lastKey;
  const y = window.scrollY;
  const focusKey = document.activeElement?.dataset?.f;
  // painéis "como se faz" abertos ficam abertos ao redesenhar
  const openHow = same ? [...view().querySelectorAll('details[data-how][open]')].map(d => d.dataset.how) : [];
  view().innerHTML = html;
  lastKey = key;
  openHow.forEach(k => { const d = view().querySelector(`details[data-how="${CSS.escape(k)}"]`); if (d) d.open = true; });
  view().querySelectorAll('details.more[data-keep]').forEach(d => { if (S.openMore?.[d.dataset.keep]) d.open = true; d.addEventListener('toggle', () => { S.openMore = { ...(S.openMore || {}), [d.dataset.keep]: d.open }; }); });
  wireAnims(view());
  if (same) {
    window.scrollTo(0, y);
    if (focusKey) view().querySelector(`[data-f="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  } else window.scrollTo(0, 0);
}

function pageHead(title, sub = '') {
  return `<header class="head"><h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</header>`;
}

// ---------------- Hoje ----------------

function dayRec(date) {
  return S.days[date] || { date, checks: {}, studyMin: 0, studyEntries: [] };
}

async function saveDay(rec, resolved) {
  // Dias passados ficam congelados: guarda-se o que se aplicava nesse dia e não se recalcula.
  if (!rec.auto || rec.date >= todayISO()) rec.auto = resolved.auto;
  rec.updatedAt = Date.now();
  await DB.put(S.db, 'days', rec);
  S.days[rec.date] = rec;
}

function relLabel(date) {
  const d = diffDays(date, todayISO());
  return d === 0 ? 'Hoje' : d === -1 ? 'Ontem' : d === 1 ? 'Amanhã' : d < 0 ? `Há ${-d} dias` : `Daqui a ${d} dias`;
}

function fmtDur(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h && m ? `${h} h ${m}` : h ? `${h} h` : `${m} min`;
}

// Bloco de foco: junta a disciplina do calendário ("Manhã: X · Tarde: Y").
function studyFor(block, cal) {
  if (!cal?.estudo || !/^Foco/.test(block.label)) return '';
  const parts = cal.estudo.split('·').map(s => s.trim());
  const want = /^Foco 1/.test(block.label) ? /^manhã/i : /^tarde/i;
  const hit = parts.find(p => want.test(p));
  return hit ? hit.replace(/^(manhã|tarde):\s*/i, '') : cal.estudo;
}

function blockTitle(b) {
  return b.label.replace(/^Foco 1: estudo \/ trabalho$/, 'Bloco 1').replace(/^Foco 2: estudo \/ trabalho$|^Foco 2 \(continuação\)$/, 'Bloco 2');
}

function ringSVG(pct) {
  const r = 52, c = 2 * Math.PI * r, off = c * (1 - Math.min(1, pct));
  return `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
    <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6ff3b"/><stop offset="1" stop-color="#2ee06f"/></linearGradient></defs>
    <circle cx="60" cy="60" r="${r}" class="track"/>
    <circle cx="60" cy="60" r="${r}" class="fill" stroke="url(#rg)" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 60 60)"/>
  </svg>`;
}

function renderHoje(date) {
  const r = resolveDay(date, S);
  const rec = S.days[date];
  const sc = dayScore(rec, rec?.auto || r.auto);
  const isToday = date === todayISO();
  const st = streak(todayISO(), S.days);
  const cal = r.cal;
  const d = fromISO(date);

  const pills = [];
  if (r.flags.exame) pills.push(['exam', 'alert', esc(cal.estudo.match(/EXAME[^·]*/)?.[0].trim() || 'Exame')]);
  for (const l of cal?.lembretes || []) pills.push(['gift', 'gift', esc(l.texto)]);
  if (cal?.notas) pills.push(['note', 'info', esc(cal.notas)]);
  if (r.flags.aulas) pills.push(['plain', 'info', 'Dia de aulas']);
  if (r.flags.livre) pills.push(['plain', 'info', 'Dia livre']);
  if (r.shift) pills.push(['plain', 'clock', `Acordar às ${esc(cal.acordar)}`]);
  if (r.flags.semHorario) pills.push(['exam', 'alert', 'Sem horário para esta data']);
  for (const e of r.blocks.filter(b => b.kind === 'evento')) pills.unshift(['event', 'clock', `${esc(e.label)} · ${fmtMin(e.start)}–${fmtMin(e.end)}`]);

  // Agora / Próximo
  const now = isToday ? nowMinutes() : null;
  const live = r.blocks.filter(b => !b.conflito);
  const cur = now != null ? live.find(b => now >= b.start && now < b.end) : null;
  const next = now != null ? live.find(b => b.start > now) : null;
  const blockLine = (b) => {
    const sub = studyFor(b, cal);
    return `<div class="bt">${esc(blockTitle(b))}</div><div class="bs">${fmtMin(b.start)}–${fmtMin(b.end)}${sub ? ` · ${esc(sub)}` : ''}</div>`;
  };
  const agora = isToday && (cur || next) ? `<section class="now">
      ${cur ? `<div class="lab live">Agora</div>${blockLine(cur)}` : ''}
      ${next ? `<div class="nx"><div class="lab">Próximo · ${fmtMin(next.start)}</div><div class="bt sm">${esc(blockTitle(next))}${studyFor(next, cal) ? ` · ${esc(studyFor(next, cal))}` : ''}</div></div>` : ''}
    </section>` : '';

  // Checklist
  const edit = S.editChecks;
  const rows = CHECKS.map(([k, label]) => {
    const s = sc.states[k];
    const mark = `<span class="box">${s === 'done' ? icon('check') : s === 'na' ? icon('dash') : ''}</span>`;
    let extra = '';
    if (k === 'estudoPoker' && !edit && s !== 'na') {
      const min = rec?.studyMin || 0;
      extra = `${min ? `<button class="dur" data-act="editStudy" data-f="ed-${k}" aria-label="Editar minutos">${fmtDur(min)}</button>` : ''}
        <button class="add" data-act="addStudy" data-f="add-${k}" aria-label="Somar 60 minutos">${icon('plus')}60</button>`;
    }
    if (edit) extra = `<button class="na-t ${s === 'na' ? 'on' : ''}" data-act="na" data-f="na-${k}">${s === 'na' ? 'Não se aplica' : 'Aplica-se'}</button>`;
    return `<li class="chk ${s}" data-k="${k}">
      <button class="row" data-act="${edit ? 'na' : 'toggle'}" data-f="t-${k}" aria-pressed="${s === 'done'}">${mark}<span class="lbl">${esc(label)}</span></button>${extra}</li>`;
  }).join('');

  // Estudo e treino
  const tBlock = r.blocks.find(b => b.kind === 'treino');
  const tText = cal?.treino || (tBlock ? tBlock.label.replace(/^Treino:\s*/, '') : '');
  const sess = trainingFor(tText, S.plan);
  const estudo = cal?.estudo ? esc(cal.estudo).replace(/(EXAME[^·]*)/g, '<b class="ex-hl">$1</b>') : '<span class="muted">Nada marcado no calendário</span>';
  const treinoDetails = sess ? `<details class="more" data-keep="hoje-treino"><summary>${sess.exercicios.length} exercício${sess.exercicios.length > 1 ? 's' : ''} ${icon('chevron')}</summary><ul class="exl">${sess.exercicios.map(e =>
    `<li><div><span>${esc(e.nome)}</span>${e.notas ? `<small>${esc(e.notas)}</small>` : ''}${hasAnim(e.nome) ? howTo(e.nome) : ''}</div><b>${esc(e.series)}</b></li>`).join('')}</ul></details>` : '';

  // Horário completo
  const horario = r.blocks.map(b => {
    const cls = now == null ? '' : now >= b.end ? 'past' : now >= b.start ? 'cur' : '';
    return `<li class="${cls} ${b.kind || ''} ${b.conflito ? 'conf' : ''}"><span class="t">${fmtMin(b.start)}</span><span class="l">${esc(b.label)}${b.kind === 'evento' ? ` <small>até ${fmtMin(b.end)}</small>` : b.fixed ? ' <small>fixo</small>' : ''}</span></li>`;
  }).join('');

  const due = isToday ? dueToday(S, date) : [];
  const ligar = due.length ? `<section class="sec"><h2>Hoje liga a</h2><ul class="people">${due.map(({ p, o }) => `<li class="${o > 0 ? 'late' : 'due'}">
      <a href="#pessoas/${encodeURIComponent(p.id)}" class="pp"><b>${esc(p.nome)}</b><small>${statusText(o)}</small></a>
      <button class="add" data-talk="${esc(p.id)}" aria-label="Falei hoje com ${esc(p.nome)}">${icon('check')}Falei</button></li>`).join('')}</ul></section>` : '';
  const pct = Math.round(sc.pct * 100);
  render(`
    <header class="dayhead">
      <div class="dh-t">
        <p class="rel">${relLabel(date)}${isToday ? '' : ` · <a href="#hoje">voltar a hoje</a>`}</p>
        <h1>${DIAS_LONG[weekdayIdx(date)]}</h1>
        <p class="date">${d.getDate()} ${MESES_LONG[d.getMonth()]}</p>
      </div>
      <div class="dh-nav">
        <button class="circ" data-go="-1" aria-label="Dia anterior">${icon('left')}</button>
        <button class="circ" data-go="1" aria-label="Dia seguinte">${icon('right')}</button>
        <a class="circ" href="#dia/${date}" aria-label="Editar este dia">${icon('edit')}</a>
        <a class="circ" href="#calendario" aria-label="Calendário">${icon('calendar')}</a>
      </div>
    </header>

    <section class="hero">
      <div class="ringwrap">${ringSVG(sc.pct)}<div class="ringval"><b>${pct}<small>%</small></b>${sc.valid ? `<span class="ok">${icon('check')}válido</span>` : ''}</div></div>
      <div class="stats">
        <div class="stat"><b class="big">${st}</b><span>${st === 1 ? 'dia seguido' : 'dias seguidos'}</span></div>
        <div class="stat"><b>${sc.done}<small>/${sc.applicable}</small></b><span>tarefas</span></div>
      </div>
    </section>

    ${pills.length ? `<div class="pills">${pills.map(([k, ic, t]) => `<div class="pill ${k}">${icon(ic)}<span>${t}</span></div>`).join('')}</div>` : ''}

    ${agora}
    ${ligar}

    <section class="sec">
      <div class="sec-h"><h2>Checklist</h2><button class="link" id="editChecks" data-f="editChecks">${edit ? 'Concluir' : 'Editar'}</button></div>
      <ul class="checks">${rows}</ul>
    </section>

    <section class="duo">
      <div class="mini"><div class="mi-h">${icon('book')}Estudar</div><p>${estudo}</p></div>
      <div class="mini"><div class="mi-h">${icon('dumbbell')}Treino</div><p>${tText ? esc(tText) : '<span class="muted">Sem treino</span>'}</p>${treinoDetails}${isToday && sess ? `<a class="reg" href="#treino/${sess.tipo === 'mobilidade' ? 'mobilidade' : sess.id === 'caminhada' ? 'corrida' : 'forca'}">Registar</a>` : ''}</div>
    </section>

    <details class="sec sched-d">
      <summary><h2>Horário completo</h2><span class="muted">${r.blocks.length} blocos ${icon('chevron')}</span></summary>
      <ul class="sched">${horario}</ul>
      ${r.version?.notas?.length ? `<ul class="foot">${r.version.notas.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    </details>
  `, `hoje/${date}`);

  view().querySelectorAll('[data-go]').forEach(b => b.onclick = () => { location.hash = `#hoje/${addDays(date, Number(b.dataset.go))}`; });
  $('#editChecks').onclick = () => { S.editChecks = !S.editChecks; renderHoje(date); };
  view().querySelectorAll('[data-talk]').forEach(b => b.onclick = async () => { await logContact(ctx, b.dataset.talk); route(); });
  view().querySelectorAll('.chk [data-act]').forEach(el => el.onclick = (e) => {
    e.stopPropagation();
    onCheck(date, r, el.closest('.chk').dataset.k, el.dataset.act);
  });
}

async function onCheck(date, r, k, act) {
  const rec = dayRec(date);
  rec.checks = rec.checks || {};
  const s = dayScore(rec, rec.auto || r.auto).states[k];
  if (act === 'na') {
    rec.checks[k] = s === 'na' ? 'todo' : 'na';
  } else if (act === 'toggle') {
    if (k === 'estudoPoker') {
      if (s === 'na') rec.checks[k] = 'todo';
      else if ((rec.studyMin || 0) === 0) return onCheck(date, r, k, 'addStudy');
      else return onCheck(date, r, k, 'editStudy');
    } else rec.checks[k] = s === 'done' ? 'todo' : 'done';
  } else if (act === 'addStudy') {
    const entry = { id: uid(), at: Date.now(), min: 60 };
    rec.studyEntries = [...(rec.studyEntries || []), entry];
    rec.studyMin = (rec.studyMin || 0) + 60;
    if (rec.checks.estudoPoker === 'na' || rec.checks.estudoPoker === 'todo') delete rec.checks.estudoPoker;
    await saveDay(rec, r);
    route();
    toast('+60 min de estudo de poker', 'Desfazer', async () => {
      const c = dayRec(date);
      if (!(c.studyEntries || []).some(e => e.id === entry.id)) return;
      c.studyEntries = c.studyEntries.filter(e => e.id !== entry.id);
      c.studyMin = Math.max(0, (c.studyMin || 0) - 60);
      await saveDay(c, r);
      route();
    }, 10000);
    return;
  } else if (act === 'editStudy') {
    const v = await ask('Minutos de estudo de poker neste dia', { ok: 'Guardar', input: String(rec.studyMin || 0) });
    if (v == null) return;
    const n = Math.round(Number(String(v).replace(',', '.')));
    if (!Number.isFinite(n) || n < 0 || n > 1440) return toast('Valor inválido.');
    rec.studyEntries = [...(rec.studyEntries || []), { id: uid(), at: Date.now(), min: n - (rec.studyMin || 0), editado: true }];
    rec.studyMin = n;
    if (n > 0 && rec.checks.estudoPoker === 'todo') delete rec.checks.estudoPoker;
  }
  await saveDay(rec, r);
  route();
}

// ---------------- Personalizar dia ----------------
// Três camadas: horário semanal → calendário do plano (folha) → as tuas alterações (override, por campo).
// "Como no plano" apaga a tua alteração desse campo; nunca grava uma cópia do plano.

const toTimeInput = (s) => { const m = String(s || '').match(/^(\d{1,2})(?:h(\d{2})?)?$/); return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : ''; };
const fromTimeInput = (s) => { const [h, m] = String(s).split(':').map(Number); return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`; };
const rangeText = (a, b) => `${fromTimeInput(a)}–${fromTimeInput(b)}`;
const CATS = [['acordar', 'Acordar'], ['estudo', 'Estudo'], ['poker', 'Poker'], ['treino', 'Treino'], ['notas', 'Notas']];

function stripStudy(t) {
  return String(t || '').replace(/^(manhã|tarde):\s*/i, '').replace(/\s*\((só manhã|dia todo)\)$/i, '').replace(/,\s*dia todo$/i, '').split('·')[0].trim();
}
function studyMode(t) {
  if (t == null) return 'plano';
  if (/^sem estudo/i.test(t)) return 'sem';
  if (/só manhã/i.test(t)) return 'manha';
  if (/^tarde:/i.test(t) && !/manhã/i.test(t)) return 'tarde';
  if (/dia todo/i.test(t)) return 'dia';
  return 'outro';
}
function pokerMode(t) {
  if (t == null) return 'plano';
  if (/folga/i.test(t)) return 'folga';
  if (/opcional/i.test(t)) return 'opcional';
  return 'horario';
}
function pokerRanges(t) {
  return String(t || '').split('+').map(x => x.match(/(\d{1,2}(?:h\d{0,2})?)\s*[–-]\s*(\d{1,2}(?:h\d{0,2})?)/)).filter(Boolean).map(m => [toTimeInput(m[1]), toTimeInput(m[2])]);
}

function draftRecord(d) {
  const rec = { ...(d.base || {}), date: d.date };
  if (Object.keys(d.override).length) rec.override = { ...d.override };
  if (d.compromissos.length) rec.compromissos = d.compromissos.map(c => ({ ...c }));
  if (d.lembretes.length) rec.lembretes = d.lembretes.map(c => ({ ...c }));
  return rec;
}

function openDraft(date) {
  const saved = S.calendarByDate[date] || null;
  const base = saved ? Object.fromEntries(DAY_FIELDS.filter(k => saved[k] != null).map(k => [k, saved[k]])) : {};
  const d = { date, base, override: { ...(saved?.override || {}) }, compromissos: (saved?.compromissos || []).map(c => ({ ...c })), lembretes: (saved?.lembretes || []).map(c => ({ ...c })), open: null, evOpen: false };
  d.savedJSON = JSON.stringify([d.override, d.compromissos, d.lembretes]);
  return d;
}
const isDirty = (d) => !!d && JSON.stringify([d.override, d.compromissos, d.lembretes]) !== d.savedJSON;

// Valor de cada categoria: o efetivo e de onde vem.
function catInfo(k, d, weekly) {
  if (k in d.override) return { value: d.override[k], src: 'Alterado por ti', changed: true };
  if (d.base[k] != null) return { value: d.base[k], src: 'Calendário do plano' };
  return { value: weekly[k], src: 'Horário semanal' };
}

function weeklyValues(date) {
  const r = resolveDay(date, { ...S, calendarByDate: {} });
  const poker = r.blocks.filter(b => b.kind === 'poker').map(b => `${fmtMin(b.start)}–${fmtMin(b.end)}`).join(' + ');
  const tb = r.blocks.find(b => b.kind === 'treino');
  const foco = r.blocks.filter(b => /^Foco [12]:/.test(b.label)).map(b => b.label.split(':')[0]).join(' + ');
  return { acordar: r.version?.acordarBase || null, estudo: foco || null, poker: poker || null, treino: tb ? tb.label.replace(/^Treino:\s*/, '') : null, notas: null };
}

function renderEditDay(date) {
  if (!S.dayDraft || S.dayDraft.date !== date) S.dayDraft = openDraft(date);
  const d = S.dayDraft;
  const weekly = weeklyValues(date);
  const rec = draftRecord(d);
  const r = resolveDay(date, { ...S, calendarByDate: { ...S.calendarByDate, [date]: rec } });
  const dt = fromISO(date);
  const opt = (k, v, label, on) => `<button class="opt ${on ? 'on' : ''}" data-cat="${k}" data-v="${v}">${label}</button>`;

  const panel = (k, info) => {
    const cur = k in d.override ? d.override[k] : null;
    if (k === 'acordar') {
      const m = cur == null ? 'plano' : /^aulas/i.test(cur) ? 'aulas' : /^livre/i.test(cur) ? 'livre' : 'hora';
      return `<div class="opts">${opt(k, 'plano', 'Como no plano', m === 'plano')}${opt(k, 'hora', 'Outra hora', m === 'hora')}${opt(k, 'aulas', 'Aulas', m === 'aulas')}${opt(k, 'livre', 'Dia livre', m === 'livre')}</div>
        ${m === 'hora' ? `<label class="fld inl"><span>Hora</span><input type="time" data-in="acordar" value="${toTimeInput(cur) || '09:30'}"></label>` : ''}`;
    }
    if (k === 'estudo') {
      const m = studyMode(cur);
      const subj = stripStudy(cur ?? info.value ?? '');
      return `<div class="opts">${opt(k, 'plano', 'Como no plano', m === 'plano')}${opt(k, 'manha', 'Só manhã', m === 'manha')}${opt(k, 'tarde', 'Só tarde', m === 'tarde')}${opt(k, 'dia', 'Dia inteiro', m === 'dia')}${opt(k, 'sem', 'Sem estudo', m === 'sem')}${opt(k, 'outro', 'Personalizado', m === 'outro')}</div>
        ${['manha', 'tarde', 'dia'].includes(m) ? `<label class="fld inl"><span>Disciplina</span><input data-in="subj" value="${esc(subj)}" placeholder="Ex.: Redes"></label>` : ''}
        ${m === 'outro' ? `<label class="fld inl"><span>Texto</span><input data-in="estudoTxt" value="${esc(cur || '')}"></label>` : ''}`;
    }
    if (k === 'poker') {
      const m = pokerMode(cur);
      let rs = pokerRanges(cur ?? info.value);
      if (!rs.length) rs = [['22:30', '00:30']];
      const rows = (m === 'horario' ? rs : rs.slice(0, 1)).map((x, i) => `<div class="rng"><input type="time" data-rg="${i}" data-e="0" value="${x[0]}" aria-label="Início"><span>até</span><input type="time" data-rg="${i}" data-e="1" value="${x[1]}" aria-label="Fim">${i ? `<button class="x" data-rmrg="${i}" aria-label="Remover sessão">×</button>` : ''}</div>`).join('');
      return `<div class="opts">${opt(k, 'plano', 'Como no plano', m === 'plano')}${opt(k, 'folga', 'Folga', m === 'folga')}${opt(k, 'horario', 'Outro horário', m === 'horario')}${opt(k, 'opcional', 'Opcional', m === 'opcional')}</div>
        ${m === 'horario' || m === 'opcional' ? `${rows}${m === 'horario' && rs.length < 2 ? '<button class="link" data-addrg>+ segunda sessão</button>' : ''}` : ''}`;
    }
    if (k === 'treino') {
      const sess = S.plan.filter(p => p.chaves && p.id !== 'caminhada').map(p => p.nome);
      return `<div class="opts">${opt(k, 'plano', 'Como no plano', cur == null)}${opt(k, 'Descanso', 'Descanso', cur === 'Descanso')}${sess.map(n => opt(k, n, n, cur === n)).join('')}${opt(k, 'Caminhada 30 min', 'Caminhada', cur === 'Caminhada 30 min')}</div>`;
    }
    return `<div class="opts">${opt(k, 'plano', 'Como no plano', cur == null)}${opt(k, 'texto', 'Escrever nota', cur != null)}</div>
      ${cur != null ? `<label class="fld inl"><span>Nota</span><input data-in="notas" value="${esc(cur)}" maxlength="120"></label>` : ''}`;
  };

  const cards = CATS.map(([k, label]) => {
    const info = catInfo(k, d, weekly);
    const shown = info.value == null || info.value === '' ? '—' : info.value;
    return `<section class="cat ${info.changed ? 'changed' : ''}" data-cat-sec="${k}">
      <div class="cat-h"><div><span class="lab">${label}</span><b>${esc(shown)}</b><small>${info.src}</small></div>
        <button class="chip" data-toggle="${k}" aria-expanded="${d.open === k}">${d.open === k ? 'Fechar' : 'Alterar'}</button></div>
      ${d.open === k ? `<div class="cat-p">${panel(k, info)}</div>` : ''}
    </section>`;
  }).join('');

  const evs = d.compromissos.map((c, i) => `<li><span class="t">${esc(c.inicio)}–${esc(c.fim)}</span><span>${esc(c.texto)}</span><button class="x" data-rm="${i}" aria-label="Remover ${esc(c.texto)}">×</button></li>`).join('');
  const conf = r.blocks.filter(b => b.conflito);
  const preview = r.blocks.map(b => `<li class="${b.kind || ''} ${b.conflito ? 'conf' : ''}"><span class="t">${fmtMin(b.start)}</span><span class="l">${esc(b.label)}${b.kind === 'evento' ? ` <small>até ${fmtMin(b.end)}</small>` : ''}</span></li>`).join('');
  const sc = dayScore(null, r.auto);

  render(`
    <header class="head"><a href="#hoje/${date}" class="back" id="backDay">${icon('left')}${DIAS_LONG[weekdayIdx(date)]}, ${dt.getDate()} de ${MESES_LONG[dt.getMonth()]}</a>
      <h1>Personalizar dia</h1></header>
    <section class="sec"><h2>O teu plano</h2>${cards}</section>
    <section class="sec"><div class="sec-h"><h2>Lembretes</h2><button class="link" id="lbAdd">Adicionar</button></div>
      ${d.lembretes.length ? `<ul class="evlist">${d.lembretes.map((c, i) => `<li><span class="t">${icon('gift')}</span><span>${esc(c.texto)}</span><button class="x" data-rmlb="${i}" aria-label="Remover ${esc(c.texto)}">×</button></li>`).join('')}</ul>` : ''}
    </section>
    <section class="sec"><div class="sec-h"><h2>Compromissos</h2>${d.evOpen ? '' : '<button class="link" id="evAdd">Adicionar</button>'}</div>
      ${evs ? `<ul class="evlist">${evs}</ul>` : ''}
      ${d.evOpen ? `<form class="card" id="evForm">
        <label class="fld inl"><span>O quê</span><input name="texto" placeholder="Consulta" maxlength="60"></label>
        <div class="rng"><input name="inicio" type="time" aria-label="Início" value="15:00"><span>até</span><input name="fim" type="time" aria-label="Fim" value="16:00"></div>
        <div class="row2"><button type="button" class="btn ghost" id="evCancel">Cancelar</button><button class="btn primary">Adicionar</button></div>
      </form>` : ''}
    </section>
    <section class="sec"><div class="sec-h"><h2>O teu dia vai ficar assim</h2><span class="muted">${sc.applicable} tarefas</span></div>
      ${conf.length ? `<p class="warnline">${icon('alert')}${conf.length} bloco${conf.length > 1 ? 's' : ''} riscado${conf.length > 1 ? 's' : ''}</p>` : ''}
      <ul class="sched prev">${preview}</ul></section>
    ${Object.keys(d.override).length || d.compromissos.length || d.lembretes.length ? '<button class="btn danger" id="resetAll">Repor o dia como no plano</button>' : ''}
    ${isDirty(d) ? '<div class="savebar"><button class="btn ghost" id="discard">Cancelar</button><button class="btn primary" id="saveDay">Guardar alterações</button></div>' : ''}
  `, `dia/${date}`);

  const rerender = () => renderEditDay(date);
  view().querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => { d.open = d.open === b.dataset.toggle ? null : b.dataset.toggle; rerender(); });
  view().querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    const k = b.dataset.cat, v = b.dataset.v;
    const info = catInfo(k, d, weekly);
    if (v === 'plano') { delete d.override[k]; return rerender(); }
    if (k === 'acordar') d.override.acordar = v === 'aulas' ? 'Aulas' : v === 'livre' ? 'Livre' : (fromTimeInput(toTimeInput(d.override.acordar) || toTimeInput(info.value) || '09:30'));
    if (k === 'estudo') {
      const subj = stripStudy(d.override.estudo ?? info.value ?? '') || 'Estudo';
      d.override.estudo = { manha: `${subj} (só manhã)`, tarde: `Tarde: ${subj}`, dia: `${subj} (dia todo)`, sem: 'Sem estudo', outro: d.override.estudo ?? info.value ?? '' }[v];
    }
    if (k === 'poker') {
      const rs = pokerRanges(d.override.poker ?? info.value);
      const first = rs[0] || ['22:30', '00:30'];
      d.override.poker = v === 'folga' ? 'Folga' : v === 'opcional' ? `Opcional ${rangeText(...first)}` : (rs.length ? rs.map(x => rangeText(...x)).join(' + ') : rangeText(...first));
    }
    if (k === 'treino') d.override.treino = v;
    if (k === 'notas') d.override.notas = d.override.notas ?? info.value ?? '';
    rerender();
  });
  view().querySelectorAll('[data-in]').forEach(i => i.onchange = () => {
    const k = i.dataset.in, v = i.value.trim();
    if (k === 'acordar' && v) d.override.acordar = fromTimeInput(v);
    if (k === 'subj') { const m = studyMode(d.override.estudo); const s = v || 'Estudo'; d.override.estudo = { manha: `${s} (só manhã)`, tarde: `Tarde: ${s}`, dia: `${s} (dia todo)` }[m]; }
    if (k === 'estudoTxt') d.override.estudo = v;
    if (k === 'notas') d.override.notas = v;
    rerender();
  });
  const pokerFromInputs = () => {
    const rs = [...view().querySelectorAll('.rng input[data-rg]')].reduce((a, inp) => { (a[inp.dataset.rg] ||= [])[inp.dataset.e] = inp.value; return a; }, []);
    const bad = rs.find(x => !x[0] || !x[1] || x[0] === x[1]);
    if (bad) return toast('O fim da sessão tem de ser diferente do início.');
    const txt = rs.sort((a, b) => toTimeInput(a[0]) < toTimeInput(b[0]) ? -1 : 1).map(x => rangeText(...x)).join(' + ');
    d.override.poker = pokerMode(d.override.poker) === 'opcional' ? `Opcional ${txt}` : txt;
    rerender();
  };
  view().querySelectorAll('.cat .rng input').forEach(i => i.onchange = pokerFromInputs);
  view().querySelector('[data-addrg]')?.addEventListener('click', () => { d.override.poker = `${d.override.poker || '22h30–0h30'} + 15h–17h`; rerender(); });
  view().querySelectorAll('[data-rmrg]').forEach(b => b.onclick = () => { const rs = pokerRanges(d.override.poker); rs.splice(Number(b.dataset.rmrg), 1); d.override.poker = rs.map(x => rangeText(...x)).join(' + '); rerender(); });

  $('#evAdd')?.addEventListener('click', () => { d.evOpen = true; rerender(); view().querySelector('#evForm input[name="texto"]')?.focus(); });
  $('#evCancel')?.addEventListener('click', () => { d.evOpen = false; rerender(); });
  $('#evForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const texto = f.texto.value.trim();
    if (!texto) return toast('Escreve o que é.');
    if (!f.inicio.value || !f.fim.value || f.inicio.value === f.fim.value) return toast('O fim tem de ser diferente do início.');
    const c = { texto, inicio: fromTimeInput(f.inicio.value), fim: fromTimeInput(f.fim.value) };
    const nr = parseRange(`${c.inicio}–${c.fim}`);
    const clash = d.compromissos.find(o => { const orr = parseRange(`${o.inicio}–${o.fim}`); return orr && nr && orr.start < nr.end && orr.end > nr.start; });
    d.compromissos.push(c);
    d.compromissos.sort((x, y) => (parseRange(`${x.inicio}–${x.fim}`)?.start ?? 0) - (parseRange(`${y.inicio}–${y.fim}`)?.start ?? 0));
    d.evOpen = false;
    rerender();
    if (clash) toast(`Atenção: coincide com "${clash.texto}".`, null, null, 5000);
  });
  view().querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { d.compromissos.splice(Number(b.dataset.rm), 1); rerender(); });

  $('#saveDay')?.addEventListener('click', async () => {
    if (!isDirty(d)) return;
    const out = draftRecord(d);
    if (out.override || out.compromissos || out.lembretes) out.editadoEm = Date.now();
    const hasAny = DAY_FIELDS.some(k => out[k] != null) || out.override || out.compromissos || out.lembretes;
    if (hasAny) { await DB.put(S.db, 'calendar', out); S.calendarByDate[date] = out; }
    else { await DB.del(S.db, 'calendar', date); delete S.calendarByDate[date]; }
    S.dayDraft = null;
    toast('Alterações guardadas.');
    location.hash = `#hoje/${date}`;
  });
  $('#discard')?.addEventListener('click', () => { S.dayDraft = null; location.hash = `#hoje/${date}`; });
  view().querySelectorAll('[data-rmlb]').forEach(b => b.onclick = () => { d.lembretes.splice(Number(b.dataset.rmlb), 1); rerender(); });
  $('#lbAdd')?.addEventListener('click', async () => { const t = await ask('Lembrete para este dia', { ok: 'Adicionar', input: '', text: true }); if (t && t.trim()) { d.lembretes.push({ texto: t.trim().slice(0, 80) }); rerender(); } });
  $('#resetAll')?.addEventListener('click', () => { d.override = {}; d.compromissos = []; d.lembretes = []; d.open = null; rerender(); toast('Tudo como no plano. Guarda para confirmar.'); });
}

// Sair do ecrã com alterações por guardar pede confirmação.
function guardLeave() {
  const d = S.dayDraft;
  if (!d) return false;
  if (location.hash === `#dia/${d.date}`) return false;
  if (!isDirty(d)) { S.dayDraft = null; return false; }
  const target = location.hash;
  history.replaceState(null, '', `#dia/${d.date}`);
  ask('Tens alterações por guardar neste dia. Sair sem guardar?', { ok: 'Sair sem guardar', cancel: 'Continuar a editar', danger: true }).then(yes => {
    if (yes) { S.dayDraft = null; location.hash = target; }
  });
  return true;
}

// ---------------- Calendário (mês) ----------------

function renderCalendario(ym) {
  const today = todayISO();
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const daysIn = new Date(y, m, 0).getDate();
  const lead = weekdayIdx(first);

  // Cumprimento até hoje (todos os dias do calendário ou com registo, até hoje)
  const all = [...new Set([...Object.keys(S.calendarByDate), ...Object.keys(S.days)])].filter(x => x <= today);
  const avg = all.length ? Math.round(all.reduce((a, x) => { const rr = resolveDay(x, S); const rec = S.days[x]; return a + dayScore(rec, rec?.auto || rr.auto).pct; }, 0) / all.length * 100) : 0;

  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="cell empty"></span>';
  for (let day = 1; day <= daysIn; day++) {
    const iso = `${ym}-${String(day).padStart(2, '0')}`;
    const rr = resolveDay(iso, S);
    const rec = S.days[iso];
    const sc = dayScore(rec, rec?.auto || rr.auto);
    const c = rr.cal;
    const marks = [
      rr.flags.exame && '<i class="mk exam"></i>',
      c && (rr.flags.pokerFolga || rr.flags.semEstudo || rr.flags.livre) && '<i class="mk off"></i>',
      c?.lembretes?.length && '<i class="mk gift"></i>',
      c?.notas && !rr.flags.exame && '<i class="mk note"></i>',
    ].filter(Boolean).join('');
    const showPct = iso <= today && (rec || c);
    cells += `<a class="cell ${iso === today ? 'today' : ''} ${iso < today ? 'past' : ''} ${sc.valid ? 'valid' : ''}" href="#hoje/${iso}" style="--p:${showPct ? Math.round(sc.pct * 100) : 0}">
      <span class="n">${day}</span><span class="bar"></span><span class="mks">${marks}</span></a>`;
  }

  // Lista do mês: só dias com alguma coisa especial
  const list = Object.values(S.calendarByDate).filter(c => c.date.startsWith(ym) && (c.notas || c.lembretes?.length || /\bEXAME\b/.test(c.estudo || ''))).sort((a, b) => a.date < b.date ? -1 : 1);

  const prev = new Date(y, m - 2, 1), next = new Date(y, m, 1);
  const ymOf = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  render(`
    <header class="head row"><div><h1>Calendário</h1><p class="sub">Cumprimento até hoje <b>${avg}%</b></p></div>
      <a class="circ" href="#horario" aria-label="Horário semanal">${icon('clock')}</a><a class="circ" href="#dados" aria-label="Dados e cópias">${icon('data')}</a></header>
    <section class="month">
      <div class="mh">
        <button class="circ" data-ym="${ymOf(prev)}" aria-label="Mês anterior">${icon('left')}</button>
        <h2>${MESES_LONG[m - 1]} ${y}</h2>
        <button class="circ" data-ym="${ymOf(next)}" aria-label="Mês seguinte">${icon('right')}</button>
      </div>
      <div class="wd">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div>
      <div class="grid">${cells}</div>
      <p class="key"><i class="mk exam"></i>exame <i class="mk off"></i>folga ou sem estudo <i class="mk note"></i>nota <i class="mk gift"></i>aniversário</p>
    </section>
    ${list.length ? `<section class="sec"><h2>Este mês</h2><ul class="evl">${list.map(c => `<li><a href="#hoje/${c.date}"><span class="d">${fmtDateShort(c.date)}</span><span class="${/\bEXAME\b/.test(c.estudo || '') ? 'exam' : ''}">${esc([/\bEXAME\b/.test(c.estudo || '') && c.estudo.match(/EXAME[^·]*/)[0].trim(), ...(c.lembretes || []).map(l => l.texto), c.notas].filter(Boolean).join(' · '))}</span></a></li>`).join('')}</ul></section>` : ''}
  `, `calendario/${ym}`);
  view().querySelectorAll('[data-ym]').forEach(b => b.onclick = () => { location.hash = `#calendario/${b.dataset.ym}`; });
}

// ---------------- Dados (cópias, exportar, importar) ----------------

async function renderDados() {
  let copies = [];
  try { copies = await DB.listLocalCopies(indexedDB); } catch (e) { S.copyError = String(e.message || e); }
  const persist = S.persisted == null ? 'não suportado' : S.persisted ? 'sim' : 'não';
  const nomes = { diaria: 'diária', 'pre-migracao': 'antes de migração', 'pre-importacao': 'antes de importar', 'pre-atualizacao': 'antes de atualizar', 'pre-restauro': 'antes de restaurar' };
  render(`${pageHead('Dados')}
    <section class="card"><h2>Estado</h2><ul class="status">
      <li><span>Armazenamento persistente</span><b class="${S.persisted ? 'ok' : 'bad'}">${persist}</b></li>
      <li><span>Ligação</span><b>${navigator.onLine ? 'online' : 'offline'}</b></li>
      <li><span>Última cópia local</span><b>${S.lastLocalCopy ? fmtDateTime(S.lastLocalCopy) : '—'}</b></li>
      <li><span>Última exportação (JSON)</span><b>${S.lastExport ? fmtDateTime(S.lastExport) : 'nunca'}</b></li>
      <li><span>Versão da app · base</span><b>${esc(APP_VERSION)} · v${S.db ? S.db.version : '?'}</b></li>
    </ul>
    ${S.copyError ? `<div class="alert warn">Falhou a cópia local: ${esc(S.copyError)}</div>` : ''}
    ${S.persisted === false ? `<button class="btn" id="persist">Pedir armazenamento persistente</button>` : ''}
    </section>
    ${googleSection(ctx)}
    <section class="card"><h2>Exportar e importar</h2>
      <button class="btn primary" id="export">Exportar tudo (JSON)</button>
      <button class="btn" id="import">Importar ficheiro…</button>
      <button class="btn" id="seedSite2" hidden>Atualizar o plano (ficheiro deste site)</button>
    </section>
    <section class="card"><h2>Cópias locais</h2>
      <ul class="copies">${copies.map(c => `<li><span>${fmtDateTime(c.createdAt)}<small>${esc(nomes[c.tipo] || c.tipo)} · ${c.dias} dias registados</small></span>
        <button class="chip" data-dl="${c.id}">Descarregar</button><button class="chip" data-restore="${c.id}">Restaurar</button></li>`).join('') || '<li class="muted">Ainda nenhuma.</li>'}</ul>
    </section>`);
  bindGoogleSection(ctx, { onImport: doImport, rerender: () => renderDados() });
  $('#export').onclick = exportAll;
  $('#import').onclick = pickImport;
  fetch('plano-inicial.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(obj => {
    const b = $('#seedSite2');
    if (obj && b) { b.hidden = false; b.onclick = () => doImport(obj); }
  }).catch(() => { });
  $('#persist')?.addEventListener('click', async () => { await refreshPersist(true); renderDados(); toast(S.persisted ? 'Armazenamento persistente ativo.' : 'O Chrome recusou por agora. Costuma aceitar depois de uns dias a usar a app.', null, null, 5000); });
  view().querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => download(await DB.getLocalCopy(indexedDB, Number(b.dataset.dl)), 'rumo-copia-local'));
  view().querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
    const data = await DB.getLocalCopy(indexedDB, Number(b.dataset.restore));
    await doImport(data);
  });
}

function download(obj, prefix) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${prefix}-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function exportAll() {
  const snap = await DB.snapshot(S.db, { appVersion: APP_VERSION });
  download(snap, 'rumo-copia');
  const at = Date.now();
  await DB.put(S.db, 'meta', { key: 'ultimaExportacao', at });
  S.lastExport = at;
  toast('Cópia exportada.');
  if (currentTab() === 'dados') renderDados();
}

function pickImport() {
  const f = $('#file');
  f.value = '';
  f.onchange = async () => {
    const file = f.files[0];
    if (!file) return;
    let obj;
    try { obj = JSON.parse(await file.text()); } catch { return toast('O ficheiro não é JSON válido.'); }
    await doImport(obj);
  };
  f.click();
}

async function doImport(obj) {
  let info;
  try { info = DB.inspectImport(obj, S.db); } catch (e) { return toast(e.message, null, null, 6000); }
  const c = info.counts;
  if (info.kind === 'eventos') {
    if (!(await ask(`Juntar ${c.compromissos} compromissos e ${c.lembretes} lembretes ao calendário?\n\nO que já lá estiver não se repete. Antes fica uma cópia local.`, { ok: 'Juntar' }))) return;
    let r;
    try { r = await DB.applyImport(S.db, obj, indexedDB); } catch (e) { return toast(`Não importou: ${e.message}`, null, null, 6000); }
    await loadAll();
    toast(`${r.added} adicionados${r.dup ? `, ${r.dup} já existiam` : ''}.`);
    return route();
  }
  const resumo = [
    c.calendar != null && `${c.calendar} dias de calendário`,
    c.days != null && `${c.days} dias registados`,
    c.schedules != null && `${c.schedules} horário(s)`,
    c.trainingPlan != null && `${c.trainingPlan - (obj.stores.trainingPlan.some(x => x.id === '_notas') ? 1 : 0)} treinos`,
    c.people != null && `${c.people} pessoas`,
  ].filter(Boolean).join(', ');
  const msg = obj.kind === 'backup'
    ? `Restaurar a cópia de ${obj.exportedAt ? fmtDateTime(Date.parse(obj.exportedAt)) : '?'} (${resumo})?\n\nSubstitui os dados atuais. Antes disso fica uma cópia local do que tens agora.`
    : `Importar o plano (${resumo})?\n\nJunta-se aos teus dados; os teus registos diários ficam como estão. Antes fica uma cópia local.`;
  if (!(await ask(msg, { ok: obj.kind === 'backup' ? 'Restaurar' : 'Importar' }))) return;
  try {
    await DB.applyImport(S.db, obj, indexedDB);
    // um erro de cópia guardado dentro da própria cópia já não diz respeito a este aparelho
    const g = obj.kind === 'backup' && await DB.get(S.db, 'meta', 'google');
    if (g?.driveError) { delete g.driveError; delete g.driveErrorAt; await DB.put(S.db, 'meta', g); }
  } catch (e) { return toast(`Não importou: ${e.message}`, null, null, 6000); }
  await loadAll();
  await refreshPersist(true);
  await dailyLocalCopy();
  toast(obj.kind === 'backup' ? 'Cópia restaurada.' : 'Plano importado.');
  location.hash = '#hoje';
  route();
}

// ---------------- primeira vez ----------------

async function renderWelcome() {
  render(`<section class="welcome">
    <div class="logo">R</div>
    <h1>Rumo</h1>
    <button class="btn primary" id="seedSite" hidden>Carregar plano inicial</button>
    <button class="btn" id="imp">Importar ficheiro…</button>
    ${G.configured() ? '<button class="btn" id="impDrive">Restaurar do Drive…</button>' : ''}
  </section>`);
  $('#imp').onclick = pickImport;
  $('#impDrive')?.addEventListener('click', () => restoreFromDrive(ctx, doImport));
  // Só existe na pré-visualização privada; no GitHub Pages dá 404 (está no .gitignore).
  try {
    const res = await fetch('plano-inicial.json', { cache: 'no-store' });
    if (res.ok) {
      const obj = await res.json();
      const b = $('#seedSite');
      if (b) { b.hidden = false; b.onclick = () => doImport(obj); }
    }
  } catch { }
}

// ---------------- recuperação ----------------

function renderRecovery(err) {
  render(`<section class="card"><h1>Não consegui abrir os dados</h1>
    <div class="alert warn">${esc(err?.message || err)}</div>
    <p>Nada foi apagado. Opções:</p>
    <button class="btn primary" id="retry">Tentar de novo</button>
    <button class="btn" id="dlCopy">Descarregar a cópia local mais recente</button>
    <button class="btn danger" id="reset">Recomeçar a base e restaurar de um ficheiro…</button>
    ${G.configured() ? '<button class="btn" id="resetDrive">Recomeçar a base e restaurar do Drive…</button>' : ''}</section>`);
  $('#resetDrive')?.addEventListener('click', async () => {
    if (!(await ask('Isto apaga a base avariada e cria uma nova a partir de uma cópia no Drive. Já descarregaste a cópia local mais recente?', { ok: 'Continuar', danger: true }))) return;
    await restoreFromDrive({ ...ctx, S: { ...S, metaMap: {} } }, async (obj) => {
      await new Promise(r => { const q = indexedDB.deleteDatabase(DB.DB_NAME); q.onsuccess = q.onerror = q.onblocked = r; });
      const { db } = await DB.openDatabase({ appVersion: APP_VERSION });
      await DB.applyImport(db, { ...obj, kind: 'backup' }, indexedDB);
      location.hash = '#hoje'; location.reload();
    });
  });
  $('#retry').onclick = () => location.reload();
  $('#dlCopy').onclick = async () => {
    try {
      const list = await DB.listLocalCopies(indexedDB);
      if (!list.length) return toast('Não há cópias locais.');
      download(await DB.getLocalCopy(indexedDB, list[0].id), 'rumo-copia-local');
    } catch (e) { toast(`Também falhou: ${e.message}`); }
  };
  $('#reset').onclick = async () => {
    if (!(await ask('Isto apaga a base avariada e cria uma nova a partir de um ficheiro teu. Já descarregaste a cópia local mais recente?', { ok: 'Apagar e restaurar', danger: true }))) return;
    const f = $('#file');
    f.value = '';
    f.onchange = async () => {
      let obj;
      try { obj = JSON.parse(await f.files[0].text()); DB.inspectImport(obj, { objectStoreNames: Object.keys(obj.stores), version: DB.LATEST_VERSION }); }
      catch (e) { return toast(`Ficheiro inválido: ${e.message}`); }
      await new Promise(r => { const q = indexedDB.deleteDatabase(DB.DB_NAME); q.onsuccess = q.onerror = q.onblocked = r; });
      const { db } = await DB.openDatabase({ appVersion: APP_VERSION });
      S.db = db;
      await DB.applyImport(db, { ...obj, kind: 'backup' }, indexedDB);
      location.hash = '#hoje';
      location.reload();
    };
    f.click();
  };
}

boot();
