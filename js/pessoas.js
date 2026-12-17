// Ecrã Pessoas e "Hoje liga a…".
import { overdue, lastContact, dueDate } from './levels.js';
import { icon } from './icons.js';
import { todayISO, fmtDateShort, esc, uid, diffDays } from './util.js';

export function statusText(o) {
  if (o > 0) return `atrasado ${o} dia${o > 1 ? 's' : ''}`;
  if (o === 0) return 'hoje';
  return `daqui a ${-o} dia${o < -1 ? 's' : ''}`;
}

// Pessoas a contactar hoje (em atraso primeiro).
export function dueToday(S, date = todayISO()) {
  return S.people.map(p => ({ p, o: overdue(p, S.contacts, date) })).filter(x => x.o >= 0).sort((a, b) => b.o - a.o);
}

export async function logContact(ctx, personId, date = todayISO()) {
  const c = { id: uid(), personId, date, at: Date.now() };
  await ctx.DB.put(ctx.S.db, 'contacts', c);
  ctx.S.contacts.push(c);
  const p = ctx.S.people.find(x => x.id === personId);
  ctx.toast(`Falaste com ${p?.nome || ''}.`, 'Desfazer', async () => {
    await ctx.DB.del(ctx.S.db, 'contacts', c.id);
    ctx.S.contacts = ctx.S.contacts.filter(x => x.id !== c.id);
    ctx.route();
  }, 10000);
}

export function renderPessoas(ctx, arg) {
  const { S } = ctx;
  if (arg === 'nova' || (arg && S.people.some(p => p.id === arg))) return renderPerson(ctx, arg === 'nova' ? null : arg);
  const today = todayISO();
  const rows = S.people.map(p => ({ p, o: overdue(p, S.contacts, today), last: lastContact(p, S.contacts, today) }))
    .sort((a, b) => b.o - a.o || a.p.nome.localeCompare(b.p.nome));
  ctx.render(`${ctx.pageHead('Pessoas')}
    <ul class="people">${rows.map(({ p, o, last }) => `<li class="${o > 0 ? 'late' : o === 0 ? 'due' : ''}">
      <a href="#pessoas/${encodeURIComponent(p.id)}" class="pp"><b>${esc(p.nome)}</b>
        <small>${statusText(o)} · a cada ${p.cadaDias} dias${last ? ` · último ${fmtDateShort(last)}` : ''}</small></a>
      <button class="add" data-talk="${esc(p.id)}" aria-label="Falei hoje com ${esc(p.nome)}">${icon('check')}Falei</button></li>`).join('')}</ul>
    <a class="btn" href="#pessoas/nova">${icon('plus')} Adicionar pessoa</a>`, 'pessoas');
  ctx.view().querySelectorAll('[data-talk]').forEach(b => b.onclick = async () => { await logContact(ctx, b.dataset.talk); ctx.route(); });
}

function renderPerson(ctx, id) {
  const { S } = ctx;
  const p = id ? S.people.find(x => x.id === id) : null;
  const hist = p ? S.contacts.filter(c => c.personId === p.id).sort((a, b) => a.date < b.date ? 1 : -1) : [];
  const today = todayISO();
  ctx.render(`
    <header class="head"><a href="#pessoas" class="back">${icon('left')}Pessoas</a><h1>${p ? esc(p.nome) : 'Nova pessoa'}</h1>
      ${p ? `<p class="sub">${statusText(overdue(p, S.contacts, today))} · próximo ${fmtDateShort(dueDate(p, S.contacts, today))}</p>` : ''}</header>
    <form class="card" id="pForm">
      <label class="fld inl"><span>Nome</span><input name="nome" value="${esc(p?.nome || '')}" maxlength="40" required></label>
      <label class="fld inl"><span>De quanto em quanto tempo (dias)</span><input name="cada" type="number" inputmode="numeric" min="1" max="365" value="${p?.cadaDias || 14}" required></label>
      <label class="fld inl"><span>Notas</span><input name="notas" value="${esc(p?.notas || '')}" maxlength="120"></label>
      <button class="btn primary">${p ? 'Guardar' : 'Adicionar'}</button>
    </form>
    ${p ? `<section class="sec"><div class="sec-h"><h2>Contactos</h2><button class="link" id="addPast">Registar outro dia</button></div>
      <ul class="hist">${hist.map(c => `<li><span class="d">${fmtDateShort(c.date)}</span><span>${diffDays(today, c.date) === 0 ? 'hoje' : `há ${diffDays(today, c.date)} dias`}</span><button class="x" data-delc="${c.id}" aria-label="Apagar contacto">×</button></li>`).join('')}
        ${p.ultimo ? `<li><span class="d">${fmtDateShort(p.ultimo)}</span><span class="muted">do plano</span></li>` : ''}</ul>
      ${!hist.length && !p.ultimo ? '<p class="hint">Ainda sem contactos.</p>' : ''}
    </section>
    <button class="btn danger" id="delP">Remover ${esc(p.nome)}</button>` : ''}
  `, `pessoas/${id || 'nova'}`);
  const v = ctx.view();
  v.querySelector('#pForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const nome = f.nome.value.trim(), cada = Math.round(Number(f.cada.value));
    if (!nome) return ctx.toast('Escreve o nome.');
    if (!(cada >= 1 && cada <= 365)) return ctx.toast('Frequência entre 1 e 365 dias.');
    const rec = { ...(p || { id: uid(), ultimo: null, desde: today }), nome, cadaDias: cada, notas: f.notas.value.trim() || null };
    await ctx.DB.put(S.db, 'people', rec);
    const i = S.people.findIndex(x => x.id === rec.id);
    if (i >= 0) S.people[i] = rec; else S.people.push(rec);
    ctx.toast(p ? 'Guardado.' : `${nome} adicionado.`);
    location.hash = '#pessoas';
  };
  v.querySelector('#addPast')?.addEventListener('click', async () => {
    const d = await ctx.ask('Em que dia falaste? (AAAA-MM-DD)', { ok: 'Registar', input: today });
    if (!d) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today) return ctx.toast('Data inválida.');
    await logContact(ctx, p.id, d); ctx.route();
  });
  v.querySelectorAll('[data-delc]').forEach(b => b.onclick = async () => {
    await ctx.DB.del(S.db, 'contacts', b.dataset.delc);
    S.contacts = S.contacts.filter(c => c.id !== b.dataset.delc); ctx.route();
  });
  v.querySelector('#delP')?.addEventListener('click', async () => {
    if (!(await ctx.ask(`Remover ${p.nome}? Os contactos registados com esta pessoa também saem.`, { ok: 'Remover', danger: true }))) return;
    await ctx.DB.del(S.db, 'people', p.id);
    for (const c of S.contacts.filter(c => c.personId === p.id)) await ctx.DB.del(S.db, 'contacts', c.id);
    S.people = S.people.filter(x => x.id !== p.id);
    S.contacts = S.contacts.filter(c => c.personId !== p.id);
    location.hash = '#pessoas';
  });
}
