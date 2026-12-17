// Editor do horário semanal: cada mudança é uma versão nova com data de início.
// Versões já em vigor (início ≤ hoje) nunca são alteradas, por isso os dias passados ficam como estavam.
import { parseRange, scheduleFor } from './schedule.js';
import { icon } from './icons.js';
import { todayISO, addDays, fmtDateShort, esc, weekdayIdx, DIAS } from './util.js';

const toTime = (s) => { const m = String(s || '').match(/^(\d{1,2})(?:h(\d{2})?)?$/); return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : ''; };
const fromTime = (s) => { const [h, m] = String(s).split(':').map(Number); return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`; };
const split = (hora) => { const m = String(hora).split(/[–-]/); return [toTime(m[0].trim()), toTime((m[1] || '').trim())]; };

export function renderHorario(ctx, arg) {
  const { S } = ctx;
  const today = todayISO();
  if (arg === 'novo' || (arg && S.horarioDraft && S.horarioDraft.key === arg)) return renderEditor(ctx);
  const cur = scheduleFor(today, S.schedules);
  const list = [...S.schedules].sort((a, b) => a.inicio < b.inicio ? 1 : -1);
  ctx.render(`
    <header class="head"><a href="#calendario" class="back">${icon('left')}Calendário</a><h1>Horário semanal</h1></header>
    <ul class="navlist">${list.map(v => {
      const future = v.inicio > today, inUse = cur && v.id === cur.id;
      return `<li><a href="#horario/${future ? 'v-' + encodeURIComponent(v.id) : ''}" data-v="${esc(v.id)}" class="${future ? 'fut' : ''}"><span>${esc(v.nome || 'Horário')}<small> desde ${fmtDateShort(v.inicio)}</small></span>
        <span class="r">${inUse ? '<small class="ok">em uso</small>' : future ? '<small>futuro</small>' : '<small>anterior</small>'}</span>${future ? icon('right') : ''}</a></li>`;
    }).join('')}</ul>
    <button class="btn primary" id="newV">${icon('plus')} Nova versão do horário</button>`, 'horario');
  ctx.view().querySelectorAll('a[data-v]').forEach(a => a.onclick = (e) => {
    const v = S.schedules.find(x => x.id === a.dataset.v);
    if (!v || v.inicio <= today) { e.preventDefault(); return; }
    S.horarioDraft = draftFrom(v, v.inicio, v.id); S.horarioDraft.key = a.getAttribute('href').slice('#horario/'.length);
  });
  ctx.view().querySelector('#newV').onclick = async () => {
    let start = addDays(today, 1); while (weekdayIdx(start) !== 0) start = addDays(start, 1);
    const d = await ctx.ask('A partir de que dia? (AAAA-MM-DD)', { ok: 'Continuar', input: start });
    if (!d) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= today) return ctx.toast('Escolhe um dia a partir de amanhã.');
    const base = scheduleFor(d, S.schedules) || scheduleFor(today, S.schedules);
    S.horarioDraft = draftFrom(base, d, null); S.horarioDraft.key = 'novo';
    location.hash = '#horario/novo';
  };
}

function draftFrom(v, inicio, id) {
  return {
    id, inicio, nome: id ? v.nome : '', dia: 0,
    linhas: (v?.linhas || []).map(l => ({ ...l, dias: [...l.dias] })),
    notas: v?.notas || [],
  };
}

function renderEditor(ctx) {
  const { S } = ctx;
  const d = S.horarioDraft;
  if (!d) { location.hash = '#horario'; return; }
  const day = d.dia;
  const rows = d.linhas.map((l, i) => {
    const [a, b] = split(l.hora);
    return `<li class="hrow" data-i="${i}">
      <div class="rng"><input type="time" data-e="0" value="${a}" aria-label="Início"><span>até</span><input type="time" data-e="1" value="${b}" aria-label="Fim"><button class="x" data-rm="${i}" aria-label="Remover linha">×</button></div>
      <input class="hlabel" data-lbl value="${esc(l.dias[day])}" aria-label="O que fazes neste bloco">
      ${l.kind === 'treino' ? '<small class="muted">bloco do treino do dia</small>' : ''}</li>`;
  }).join('');
  ctx.render(`
    <header class="head"><a href="#horario" class="back">${icon('left')}Horário semanal</a><h1>${d.id ? 'Editar versão' : 'Nova versão'}</h1>
      <p class="sub">A partir de ${fmtDateShort(d.inicio)}</p></header>
    <label class="fld inl"><span>Nome</span><input id="hName" value="${esc(d.nome)}" placeholder="ex.: Aulas 2.º semestre"></label>
    <nav class="seg seven">${DIAS.map((n, i) => `<button class="${i === day ? 'on' : ''}" data-day="${i}">${n.slice(0, 3)}</button>`).join('')}</nav>
    <ul class="hrows">${rows}</ul>
    <button class="btn" id="addRow">${icon('plus')} Linha</button>
    ${day < 5 ? `<button class="btn ghost" id="copyWeek">Copiar ${DIAS[day].toLowerCase()} para os outros dias úteis</button>` : ''}
    <div class="savebar"><button class="btn ghost" id="hCancel">Cancelar</button><button class="btn primary" id="hSave">Guardar versão</button></div>
    ${d.id ? '<button class="btn danger" id="hDel">Apagar esta versão futura</button>' : ''}
  `, `horario/${d.key}`);
  const v = ctx.view();
  const sync = () => {
    d.nome = v.querySelector('#hName').value.trim();
    v.querySelectorAll('.hrow').forEach(li => {
      const l = d.linhas[Number(li.dataset.i)];
      const [a, b] = [...li.querySelectorAll('input[type=time]')].map(x => x.value);
      if (a && b) l.hora = `${fromTime(a)}–${fromTime(b)}`;
      l.dias[day] = li.querySelector('[data-lbl]').value.trim();
    });
  };
  const re = () => renderEditor(ctx);
  v.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { sync(); d.dia = Number(b.dataset.day); re(); });
  v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { sync(); d.linhas.splice(Number(b.dataset.rm), 1); re(); });
  v.querySelector('#addRow').onclick = () => { sync(); d.linhas.push({ hora: '15h–16h', dias: Array(7).fill('') }); re(); };
  v.querySelector('#copyWeek')?.addEventListener('click', () => { sync(); d.linhas.forEach(l => { for (let k = 0; k < 5; k++) l.dias[k] = l.dias[day]; }); ctx.toast('Copiado para segunda a sexta.'); re(); });
  v.querySelector('#hCancel').onclick = () => { S.horarioDraft = null; location.hash = '#horario'; };
  v.querySelector('#hDel')?.addEventListener('click', async () => {
    if (d.inicio <= todayISO()) return;
    if (!(await ctx.ask('Apagar esta versão futura do horário?', { ok: 'Apagar', danger: true }))) return;
    await ctx.DB.del(S.db, 'schedules', d.id);
    S.schedules = S.schedules.filter(x => x.id !== d.id); S.horarioDraft = null; location.hash = '#horario';
  });
  v.querySelector('#hSave').onclick = async () => {
    sync();
    if (d.inicio <= todayISO()) return ctx.toast('Só se guardam versões que começam a partir de amanhã.');
    const bad = d.linhas.find(l => { const r = parseRange(l.hora); return !r || r.end <= r.start; });
    if (bad) return ctx.toast(`Horas inválidas: ${bad.hora}`);
    for (const l of d.linhas) l.dias = l.dias.map(x => x || 'Livre');
    d.linhas.sort((a, b) => parseRange(a.hora).start - parseRange(b.hora).start);
    const id = d.id || `horario-${d.inicio}`;
    const first = d.linhas[0] ? d.linhas[0].hora.split('–')[0] : '9h30';
    const rec = { id, nome: d.nome || `Horário desde ${fmtDateShort(d.inicio)}`, inicio: d.inicio, acordarBase: first, linhas: d.linhas, notas: d.notas, criadoEm: Date.now() };
    await ctx.DB.put(S.db, 'schedules', rec);
    const i = S.schedules.findIndex(x => x.id === id);
    if (i >= 0) S.schedules[i] = rec; else S.schedules.push(rec);
    S.horarioDraft = null;
    ctx.toast('Horário guardado.');
    location.hash = '#horario';
  };
}
