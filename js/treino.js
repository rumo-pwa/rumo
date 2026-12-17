// Ecrãs Treino (força, corrida, mobilidade, peso) e Progresso (níveis).
import { resolveDay, trainingFor } from './schedule.js';
import { computeLevels, STRENGTH_TESTS, levelOf, fmtPace, nextTestDate } from './levels.js';
import { lineChart } from './chart.js';
import { icon } from './icons.js';
import { howTo, hasAnim } from './anim.js';
import { todayISO, addDays, diffDays, fmtDateShort, esc, uid, weekdayIdx } from './util.js';

const DIF = [['facil', 'Fácil'], ['normal', 'Normal'], ['dificil', 'Difícil']];
const isSec = (name) => /\(s\)$/.test(name);
const unitOf = (name) => isSec(name) ? 's' : 'reps';
const nSets = (series) => { const m = String(series).match(/^(\d+)\s*×/); return m ? Number(m[1]) : 3; };
const num = (v) => { const n = Number(String(v).replace(',', '.')); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
const fmtN = (v) => v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('pt-PT');
const ago = (d) => { const n = diffDays(todayISO(), d); return n === 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`; };
const pace = fmtPace;

// ---------------- Treino ----------------

export function renderTreino(ctx, sub = 'forca', arg) {
  const { S } = ctx;
  S.treinoDate = S.treinoDate || todayISO();
  const tabs = [['forca', 'Força'], ['corrida', 'Corrida'], ['mobilidade', 'Mobilidade'], ['peso', 'Peso']];
  if (sub === 'ex' && arg) return renderExercise(ctx, decodeURIComponent(arg));
  const seg = `<nav class="seg">${tabs.map(([id, l]) => `<a href="#treino/${id}" class="${id === sub ? 'on' : ''}">${l}</a>`).join('')}</nav>`;
  const dateRow = `<label class="daterow">${icon('calendar')}<span>Dia</span><input type="date" id="tDate" value="${S.treinoDate}" max="${todayISO()}">${S.treinoDate !== todayISO() ? `<button class="link" id="tToday">hoje</button>` : ''}</label>`;
  let body = '';
  if (sub === 'corrida') body = corridaView(ctx);
  else if (sub === 'mobilidade') body = mobilidadeView(ctx);
  else if (sub === 'peso') body = pesoView(ctx);
  else { sub = 'forca'; body = forcaView(ctx); }
  ctx.render(`${ctx.pageHead('Treino')}${seg}${dateRow}${body}`, `treino/${sub}`);
  const v = ctx.view();
  v.querySelector('#tDate').onchange = (e) => { if (e.target.value) { S.treinoDate = e.target.value; ctx.route(); } };
  v.querySelector('#tToday')?.addEventListener('click', () => { S.treinoDate = todayISO(); ctx.route(); });
  bindCommon(ctx);
  if (sub === 'forca') bindForca(ctx);
  if (sub === 'corrida') bindCorrida(ctx);
  if (sub === 'mobilidade') bindMobilidade(ctx);
  if (sub === 'peso') bindPeso(ctx);
}

function difChips(name, cur = 'normal') {
  return `<div class="difs" role="radiogroup">${DIF.map(([k, l]) => `<label class="dif ${k}"><input type="radio" name="${name}" value="${k}" ${k === cur ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
}

function lastOf(S, ex, before) {
  return S.workouts.filter(w => w.ex === ex && w.date < before).sort((a, b) => a.date < b.date ? 1 : -1)[0] || null;
}

function sessionFor(S, date) {
  if (S.treinoSessao && S.treinoSessao.date === date) return S.plan.find(p => p.id === S.treinoSessao.id) || null;
  const r = resolveDay(date, S);
  const t = r.cal?.treino || (r.blocks.find(b => b.kind === 'treino')?.label || '').replace(/^Treino:\s*/, '');
  return trainingFor(t, S.plan);
}

function forcaView(ctx) {
  const { S } = ctx;
  const date = S.treinoDate;
  const sessions = S.plan.filter(p => p.tipo === 'forca' || p.id === 'corrida-core');
  let sess = sessionFor(S, date);
  const planned = sess;
  if (!sess || (sess.tipo !== 'forca' && sess.id !== 'corrida-core')) sess = null;
  const chips = `<div class="chips">${sessions.map(s => `<button class="chip ${sess?.id === s.id ? 'on' : ''}" data-sess="${s.id}">${esc(s.nome)}</button>`).join('')}</div>`;
  const exs = sess ? sess.exercicios.filter(e => e.registo !== 'Corrida') : [];
  const rows = exs.map(e => {
    const done = S.workouts.find(w => w.date === date && w.ex === e.registo);
    const last = lastOf(S, e.registo, date);
    const n = done?.sets?.length || nSets(e.series);
    const u = unitOf(e.registo);
    const editing = S.editEx === `${date}|${e.registo}`;
    if (done && !editing) {
      return `<li class="exrow done"><div class="exh"><span class="box">${icon('check')}</span><div><b>${esc(e.nome)}</b><small>${done.sets.map(fmtN).join(' · ')} ${u} · ${DIF.find(d => d[0] === done.dif)?.[1] || ''}</small></div>
        <button class="link" data-editex="${esc(e.registo)}">Editar</button></div></li>`;
    }
    return `<li class="exrow"><form class="exf" data-ex="${esc(e.registo)}">
      <div class="exh"><div><b>${esc(e.nome)}</b><small>${esc(e.series)} · descanso ${esc(e.descanso)}${last ? ` · última ${last.sets.map(fmtN).join('·')} (${ago(last.date)})` : ''}</small>${e.notas ? `<small class="tip">${esc(e.notas)}</small>` : ''}${hasAnim(e.nome) ? howTo(e.nome) : ''}</div></div>
      <div class="sets">${Array.from({ length: n }, (_, i) => `<label><span>S${i + 1}</span><input inputmode="numeric" pattern="[0-9]*" name="s${i}" value="${done?.sets?.[i] ?? ''}" placeholder="${last?.sets?.[i] ?? ''}" aria-label="Série ${i + 1} (${u})"></label>`).join('')}<span class="u">${u}</span></div>
      ${difChips(`dif-${e.registo}`, done?.dif || 'normal')}
      <div class="exa">${last && !done ? `<button type="button" class="btn sm ghost" data-repeat="${last.sets.join(',')}">Repetir última</button>` : ''}${done ? `<button type="button" class="btn sm ghost" data-delex="${done.id}">Apagar</button>` : ''}<button class="btn sm primary">${done ? 'Guardar' : 'Registar'}</button></div>
    </form></li>`;
  }).join('');

  // evolução por exercício
  const names = [...new Set(S.plan.filter(p => p.tipo === 'forca' || p.id === 'corrida-core').flatMap(p => p.exercicios.map(e => e.registo)).filter(n => n !== 'Corrida'))];
  const evo = names.map(n => {
    const s = S.workouts.filter(w => w.ex === n).sort((a, b) => a.date < b.date ? -1 : 1);
    const best = s.length ? Math.max(...s.flatMap(w => w.sets)) : null;
    const lastW = s[s.length - 1];
    return `<li><a href="#treino/ex/${encodeURIComponent(n)}"><span>${esc(n)}</span><span class="r">${s.length ? `${fmtN(Math.max(...lastW.sets))} <small>melhor ${fmtN(best)}</small>` : '<small>—</small>'}</span>${icon('right')}</a></li>`;
  }).join('');

  return `
    <section class="sec">
      <div class="sec-h"><h2>${sess ? esc(sess.nome) : 'Sem treino de força'}</h2>${planned && planned !== sess ? `<span class="muted">plano: ${esc(planned.nome)}</span>` : ''}</div>
      ${chips}
      ${sess ? `<ul class="exlist">${rows}</ul>` : ''}
    </section>
    <section class="sec"><h2>Evolução</h2><ul class="navlist">${evo}</ul></section>
    <button class="btn" id="copyClaude">${icon('book')} Copiar resumo de treino para o Claude</button>`;
}

function bindForca(ctx) {
  const { S, DB } = ctx; const v = ctx.view(); const date = S.treinoDate;
  v.querySelectorAll('[data-sess]').forEach(b => b.onclick = () => { S.treinoSessao = { date, id: b.dataset.sess }; ctx.route(); });
  v.querySelectorAll('[data-editex]').forEach(b => b.onclick = () => { S.editEx = `${date}|${b.dataset.editex}`; ctx.route(); });
  v.querySelectorAll('[data-repeat]').forEach(b => b.onclick = () => {
    const vals = b.dataset.repeat.split(',');
    const f = b.closest('form');
    f.querySelectorAll('.sets input').forEach((i, k) => { if (vals[k] != null) i.value = vals[k]; });
    f.querySelector('.sets input')?.focus();
  });
  v.querySelectorAll('[data-delex]').forEach(b => b.onclick = async () => {
    if (!(await ctx.ask('Apagar este registo?', { ok: 'Apagar', danger: true }))) return;
    await deleteRec(ctx, 'workouts', b.dataset.delex); S.editEx = null; ctx.route();
  });
  v.querySelectorAll('form.exf').forEach(f => f.onsubmit = async (e) => {
    e.preventDefault();
    const ex = f.dataset.ex;
    const sets = [...f.querySelectorAll('.sets input')].map(i => num(i.value)).filter(x => x != null && x >= 0);
    if (!sets.length) return ctx.toast('Escreve pelo menos uma série.');
    const dif = f.querySelector('input[type=radio]:checked')?.value || 'normal';
    const prev = S.workouts.find(w => w.date === date && w.ex === ex);
    const rec = { id: prev?.id || uid(), date, ex, tipo: 'forca', sets, dif, at: prev?.at || Date.now(), editadoEm: prev ? Date.now() : undefined };
    await saveRec(ctx, 'workouts', rec);
    S.editEx = null;
    ctx.route();
    ctx.toast(`${ex}: ${sets.join(' · ')}`);
  });
}

function corridaView(ctx) {
  const { S } = ctx;
  const runs = S.workouts.filter(w => (w.ex === 'Corrida' || w.ex === 'Caminhada') && w.km > 0).sort((a, b) => a.date < b.date ? 1 : -1);
  const only = runs.filter(r => r.ex === 'Corrida');
  const km = only.reduce((a, r) => a + r.km, 0);
  const bestPace = only.filter(r => r.min > 0).reduce((a, r) => !a || r.min / r.km < a.min / a.km ? r : a, null);
  const longest = only.reduce((a, r) => !a || r.km > a.km ? r : a, null);
  const pts = only.filter(r => r.min > 0).map(r => ({ date: r.date, v: Math.round(r.min / r.km * 100) / 100 })).sort((a, b) => a.date < b.date ? -1 : 1);
  return `
    <form class="card runf" id="runForm">
      <div class="chips" role="radiogroup"><label class="chip"><input type="radio" name="kind" value="Corrida" checked><span>Corrida</span></label><label class="chip"><input type="radio" name="kind" value="Caminhada"><span>Caminhada</span></label></div>
      <div class="two"><label class="fld"><span>Km</span><input name="km" inputmode="decimal" placeholder="5,0"></label><label class="fld"><span>Minutos <em>obrigatório na corrida</em></span><input name="min" inputmode="decimal" placeholder="28"></label></div>
      ${difChips('difRun')}
      <button class="btn primary">Registar</button>
    </form>
    <section class="kpis">
      <div><b>${only.length}</b><span>corridas</span></div>
      <div><b>${fmtN(km)}</b><span>km totais</span></div>
      <div><b>${bestPace ? pace(bestPace.min, bestPace.km).replace('/km', '') : '—'}</b><span>melhor ritmo</span></div>
      <div><b>${longest ? fmtN(longest.km) : '—'}</b><span>mais longa (km)</span></div>
    </section>
    <section class="sec"><h2>Ritmo (min/km)</h2><div class="chartbox">${lineChart(pts, { unit: 'min/km', menosMelhor: true, color: 'var(--orange)' })}</div></section>
    <section class="sec"><h2>Registos</h2><ul class="hist">${runs.slice(0, 30).map(r => `<li><span class="d">${fmtDateShort(r.date)}</span><span>${r.ex === 'Caminhada' ? 'Caminhada · ' : ''}${fmtN(r.km)} km · ${fmtN(r.min)} min${r.min ? ` · ${pace(r.min, r.km)}` : ''}</span><button class="x" data-del="${r.id}" aria-label="Apagar">×</button></li>`).join('') || '<li class="muted">Ainda nada.</li>'}</ul></section>`;
}

function bindCorrida(ctx) {
  const { S } = ctx; const v = ctx.view();
  v.querySelector('#runForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const km = num(f.km.value), min = num(f.min.value);
    const kind = f.kind.value;
    if (!km || km <= 0 || km > 100) return ctx.toast('Distância inválida (0–100 km).');
    if (kind === 'Corrida' && (min == null || min <= 0)) return ctx.toast('Numa corrida, a duração é obrigatória.');
    if (min != null && (min <= 0 || min > 600)) return ctx.toast('Duração inválida (até 600 min).');
    if (kind === 'Corrida' && min / km < 2.5) return ctx.toast('Ritmo abaixo de 2:30/km: confirma os valores.');
    await saveRec(ctx, 'workouts', { id: uid(), date: S.treinoDate, ex: kind, tipo: 'corrida', km, min: min || 0, dif: f.difRun.value, at: Date.now() });
    ctx.route(); ctx.toast('Registado.');
  };
  v.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!(await ctx.ask('Apagar este registo?', { ok: 'Apagar', danger: true }))) return;
    await deleteRec(ctx, 'workouts', b.dataset.del); ctx.route();
  });
}

// Mobilidade: fase escolhida à mão (sugere subir ao fim de 2 semanas), rotinas e testes.
function mobState(S) {
  return S.metaMap.mobFase || { key: 'mobFase', fase: 0, desde: null };
}

function mobilidadeView(ctx) {
  const { S } = ctx;
  const mob = S.mobility[0];
  if (!mob) return '<p class="hint">Sem rotinas de mobilidade no plano.</p>';
  const st = mobState(S);
  const fase = st.fase || 0;
  const faseLabels = ['Sem. 1–2', 'Sem. 3–4', 'Sem. 5–6', 'Sem. 7–8'];
  const dias = st.desde ? diffDays(todayISO(), st.desde) : null;
  const date = S.treinoDate;
  const rotinas = ['A', 'B', 'DP', 'DD'].map(k => {
    const exs = mob.exercicios.filter(e => e.rotina === k);
    const name = { A: 'Mobilidade A', B: 'Mobilidade B' }[k];
    const done = name && S.workouts.find(w => w.date === date && w.ex === name);
    return `<details class="rot" ${k === suggestRot(S, date) ? 'open' : ''}><summary><b>${esc(mob.rotinas[k])}</b>${done ? `<span class="okp">${icon('check')}feita</span>` : ''}${icon('chevron')}</summary>
      <ul class="exl">${exs.map(e => `<li><div><span>${esc(e.nome)}</span>${e.como ? `<small>${esc(e.como)}</small>` : ''}${hasAnim(e.nome) ? howTo(e.nome) : ''}</div><b>${esc(e.fases[fase])}</b></li>`).join('')}</ul>
      ${name ? `<button class="btn sm ${done ? 'ghost' : 'primary'}" data-rot="${name}">${done ? 'Desmarcar' : 'Marcar como feita'}</button>` : ''}</details>`;
  }).join('');

  // testes
  const lastTest = S.tests.filter(t => mob.testes.some(x => x.id === t.teste)).map(t => t.date).sort().pop();
  const next = nextTestDate(lastTest, todayISO());
  const testsToday = Object.fromEntries(S.tests.filter(t => t.date === date).map(t => [t.teste, t]));
  const form = mob.testes.map(t => {
    const cur = testsToday[t.id]?.valor;
    if (t.unidade === 'sim/não') return `<label class="fld tst"><span>${esc(t.nome)}<small>${esc(t.como)}</small></span>
      <select name="${t.id}"><option value="">—</option><option value="1" ${cur === true ? 'selected' : ''}>Sim</option><option value="0" ${cur === false ? 'selected' : ''}>Não</option></select></label>`;
    return `<label class="fld tst"><span>${esc(t.nome)} <em>${esc(t.unidade)}</em><small>${esc(t.como)}</small></span><input name="${t.id}" inputmode="decimal" value="${cur ?? ''}"></label>`;
  }).join('');
  const charts = mob.testes.filter(t => t.unidade !== 'sim/não').map(t => {
    const pts = S.tests.filter(x => x.teste === t.id && typeof x.valor === 'number').map(x => ({ date: x.date, v: x.valor })).sort((a, b) => a.date < b.date ? -1 : 1);
    const g = S.goals.flatMap(a => a.objetivos || []).find(o => o.teste === t.id);
    return pts.length ? `<div class="mchart"><h3>${esc(t.nome)}</h3>${lineChart(pts, { unit: t.unidade, meta: g?.meta ?? null, menosMelhor: !!g?.menosMelhor, color: 'var(--blue)', h: 120 })}</div>` : '';
  }).join('');

  return `
    <section class="card fase">
      <div><span class="lab">Fase atual</span><b>${faseLabels[fase]}</b><small>${dias != null ? `há ${dias} dias nesta fase` : 'ainda sem data de início'}${dias >= 14 && fase < 3 ? ' · já podes subir' : ''}</small></div>
      <div class="fbtn"><button class="circ" data-fase="-1" aria-label="Fase anterior" ${fase === 0 ? 'disabled' : ''}>${icon('left')}</button><button class="circ" data-fase="1" aria-label="Fase seguinte" ${fase === 3 ? 'disabled' : ''}>${icon('right')}</button></div>
    </section>
    <p class="hint">${esc(mob.regras.join(' '))}</p>
    <section class="sec">${rotinas}</section>
    <section class="sec"><div class="sec-h"><h2>Testes</h2><span class="muted">próximo: ${next === todayISO() ? 'hoje' : `domingo ${fmtDateShort(next)}`}</span></div>
      <form class="card" id="testForm">${form}<button class="btn primary">Guardar testes de ${fmtDateShort(date)}</button></form>
      ${charts}
    </section>`;
}

function suggestRot(S, date) {
  const r = resolveDay(date, S);
  const t = r.cal?.treino || '';
  return /Mobilidade A/.test(t) ? 'A' : /Mobilidade B/.test(t) ? 'B' : weekdayIdx(date) === 3 ? 'A' : weekdayIdx(date) === 4 ? 'B' : 'DP';
}

function bindMobilidade(ctx) {
  const { S } = ctx; const v = ctx.view(); const date = S.treinoDate;
  v.querySelectorAll('[data-fase]').forEach(b => b.onclick = async () => {
    const st = { ...mobState(S) };
    st.fase = Math.max(0, Math.min(3, (st.fase || 0) + Number(b.dataset.fase)));
    st.desde = todayISO();
    await ctx.DB.put(S.db, 'meta', st); S.metaMap.mobFase = st; ctx.route();
  });
  v.querySelectorAll('[data-rot]').forEach(b => b.onclick = async () => {
    const name = b.dataset.rot;
    const done = S.workouts.find(w => w.date === date && w.ex === name);
    if (done) await deleteRec(ctx, 'workouts', done.id);
    else await saveRec(ctx, 'workouts', { id: uid(), date, ex: name, tipo: 'mobilidade', fase: mobState(S).fase || 0, at: Date.now() });
    ctx.route();
  });
  v.querySelector('#testForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mob = S.mobility[0]; let n = 0;
    for (const t of mob.testes) {
      const el = e.target.elements[t.id]; const raw = el.value;
      const id = `${date}|${t.id}`;
      if (raw === '') continue;
      const valor = t.unidade === 'sim/não' ? raw === '1' : num(raw);
      if (valor == null) return ctx.toast(`Valor inválido em ${t.nome}.`);
      await saveRec(ctx, 'tests', { id, date, teste: t.id, valor, at: Date.now() }); n++;
    }
    if (!n) return ctx.toast('Preenche pelo menos um teste.');
    if (!mobState(S).desde) { const st = { key: 'mobFase', fase: 0, desde: date }; await ctx.DB.put(S.db, 'meta', st); S.metaMap.mobFase = st; }
    ctx.route(); ctx.toast(`${n} teste${n > 1 ? 's' : ''} guardado${n > 1 ? 's' : ''}.`);
  });
}

function pesoView(ctx) {
  const { S } = ctx;
  const ws = [...S.weights].sort((a, b) => a.date < b.date ? -1 : 1);
  const last = ws[ws.length - 1], first = ws[0];
  const dias = last ? diffDays(todayISO(), last.date) : null;
  return `
    <form class="card" id="wForm"><div class="two"><label class="fld"><span>Peso (kg)</span><input name="kg" inputmode="decimal" placeholder="${last ? fmtN(last.kg) : '73,0'}"></label>
      <div class="fld info"><span>Último</span><b>${last ? `${fmtN(last.kg)} kg` : '—'}</b><small>${last ? ago(last.date) : ''}${dias != null && dias >= 7 ? ' · já toca pesar' : ''}</small></div></div>
      <p class="hint">1 vez por semana, de manhã em jejum.</p><button class="btn primary">Guardar</button></form>
    <section class="kpis three"><div><b>${first ? fmtN(first.kg) : '—'}</b><span>início</span></div><div><b>${last ? fmtN(last.kg) : '—'}</b><span>atual</span></div><div><b>${first && last ? (last.kg - first.kg >= 0 ? '+' : '') + fmtN(last.kg - first.kg) : '—'}</b><span>diferença</span></div></section>
    <section class="sec"><h2>Evolução</h2><div class="chartbox">${lineChart(ws.map(w => ({ date: w.date, v: w.kg })), { unit: 'kg', color: 'var(--blue)' })}</div></section>
    <section class="sec"><h2>Registos</h2><ul class="hist">${[...ws].reverse().slice(0, 20).map(w => `<li><span class="d">${fmtDateShort(w.date)}</span><span>${fmtN(w.kg)} kg</span><button class="x" data-del="${w.id}" aria-label="Apagar">×</button></li>`).join('')}</ul></section>`;
}

function bindPeso(ctx) {
  const { S } = ctx; const v = ctx.view();
  v.querySelector('#wForm').onsubmit = async (e) => {
    e.preventDefault();
    const kg = num(e.target.kg.value);
    if (!kg || kg < 30 || kg > 250) return ctx.toast('Peso inválido.');
    await saveRec(ctx, 'weights', { id: S.treinoDate, date: S.treinoDate, kg, at: Date.now() });
    ctx.route(); ctx.toast('Peso guardado.');
  };
  v.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!(await ctx.ask('Apagar este registo?', { ok: 'Apagar', danger: true }))) return;
    await deleteRec(ctx, 'weights', b.dataset.del); ctx.route();
  });
}

function renderExercise(ctx, name) {
  const { S } = ctx;
  const ws = S.workouts.filter(w => w.ex === name).sort((a, b) => a.date < b.date ? -1 : 1);
  const best = ws.map(w => ({ date: w.date, v: Math.max(...w.sets) }));
  const tot = ws.map(w => ({ date: w.date, v: w.sets.reduce((a, x) => a + x, 0) }));
  const g = S.goals.flatMap(a => a.objetivos || []).find(o => ({ 'Flexões': 'flexoes', 'Remo com toalha': 'remos', 'Dips': 'dips', 'Prancha (s)': 'prancha', 'Hollow hold (s)': 'hollow' })[name] === o.id);
  ctx.render(`
    <header class="head"><a href="#treino/forca" class="back">${icon('left')}Treino</a><h1>${esc(name)}</h1><p class="sub">${ws.length} registo${ws.length === 1 ? '' : 's'}${g ? ` · objetivo: ${esc(g.texto)}` : ''}</p></header>
    <section class="sec"><h2>Melhor série</h2><div class="chartbox">${lineChart(best, { unit: unitOf(name), meta: g?.meta ?? null })}</div></section>
    <section class="sec"><h2>Total da sessão</h2><div class="chartbox">${lineChart(tot, { unit: unitOf(name), color: 'var(--lime)', h: 120 })}</div></section>
    <section class="sec"><h2>Registos</h2><ul class="hist">${[...ws].reverse().map(w => `<li><span class="d">${fmtDateShort(w.date)}</span><span>${w.sets.map(fmtN).join(' · ')} <small>${DIF.find(d => d[0] === w.dif)?.[1] || ''}</small></span><button class="x" data-del="${w.id}" aria-label="Apagar">×</button></li>`).join('') || '<li class="muted">Ainda nada.</li>'}</ul></section>
  `, `treino/ex/${name}`);
  ctx.view().querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!(await ctx.ask('Apagar este registo?', { ok: 'Apagar', danger: true }))) return;
    await deleteRec(ctx, 'workouts', b.dataset.del); ctx.route();
  });
}

// ---------------- Progresso ----------------

export function renderProgresso(ctx) {
  const { S } = ctx;
  const L = computeLevels({ goals: S.goals, workouts: S.workouts, tests: S.tests, days: S.days, today: todayISO(), people: S.people, contacts: S.contacts });
  const colors = { forca: 'var(--green)', corrida: 'var(--orange)', mobilidade: 'var(--blue)', disciplina: 'var(--lime)', estudo: '#c58bff', social: '#ff6fa8', corpo: 'var(--muted)' };
  const r = 52, c = 2 * Math.PI * r;
  const areas = L.areas.map(a => {
    const col = colors[a.area.id] || 'var(--green)';
    if (!a.calibrada) {
      const w = a.area.id === 'corpo' ? [...S.weights].sort((x, y) => x.date < y.date ? -1 : 1).pop() : null;
      return `<section class="area off"><div class="ah"><h2>${esc(a.area.nome)}</h2><span class="muted">${esc(a.nota)}</span></div>${w ? `<p class="hint">Último peso: ${fmtN(w.kg)} kg (${ago(w.date)})</p>` : ''}</section>`;
    }
    const goals = a.goals.map(g => {
      const go = g.goal;
      const atual = go.unidade === 'sim/não' ? (g.atual == null ? '—' : g.atual >= 1 ? 'sim' : 'não') : go.id === 'horas' ? `${fmtN(g.atual)} de ${go.meta} meses` : go.id === 'atempo' ? `todos a tempo há ${g.atual} dias · melhor ${g.extra?.best ?? 0}${g.extra?.descidas ? ` · ${g.extra.descidas} semana${g.extra.descidas > 1 ? 's' : ''} com descida` : ''}` : go.id === 'dias80' ? `sequência atual ${g.atual} dias · melhor ${g.extra?.best ?? 0}${g.extra?.descidas ? ` · ${g.extra.descidas} semana${g.extra.descidas > 1 ? 's' : ''} com descida` : ''}` : `${fmtN(g.atual)} → ${fmtN(go.meta)} ${esc(go.unidade)}`;
      const testBtn = STRENGTH_TESTS.find(t => t.id === go.id) ? `<button class="link sm" data-test="${go.id}">Registar teste</button>` : '';
      const defBtn = g.porDefinir ? `<button class="link sm" data-meta="${go.id}">Definir meta</button>` : '';
      const ch = g.serie?.length > 1 ? `<details class="more"><summary>gráfico ${icon('chevron')}</summary>${lineChart(g.serie, { unit: go.unidade, meta: go.meta, menosMelhor: !!go.menosMelhor, color: col, h: 120 })}</details>` : '';
      return `<li><div class="gt"><span>${esc(go.texto)}</span><b>${g.porDefinir ? '—' : g.level}</b></div>
        <div class="bar"><i style="width:${(g.level / 10).toFixed(1)}%;background:${col}"></i></div>
        <div class="gs"><small>${g.porDefinir ? 'meta por definir' : g.atual == null ? 'por medir' : atual}${g.inicial != null && !['horas', 'dias80', 'atempo'].includes(go.id) && go.unidade !== 'sim/não' ? ` · início ${fmtN(g.inicial)}` : ''}</small>${testBtn}${defBtn}</div>${ch}</li>`;
    }).join('');
    return `<section class="area"><div class="ah"><h2>${esc(a.area.nome)}</h2><b style="color:${col}">${a.level}</b></div>
      <div class="bar big"><i style="width:${(a.level / 10).toFixed(1)}%;background:${col}"></i></div>
      <ul class="goals">${goals}</ul></section>`;
  }).join('');
  ctx.render(`
    ${ctx.pageHead('Progresso')}
    <section class="hero lv">
      <div class="ringwrap"><svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" class="track"/><circle cx="60" cy="60" r="${r}" class="fill" stroke="url(#rg2)" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - L.geral / 1000)).toFixed(1)}" transform="rotate(-90 60 60)"/>
        <defs><linearGradient id="rg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6ff3b"/><stop offset="1" stop-color="#2ee06f"/></linearGradient></defs></svg>
        <div class="ringval"><b>${L.geral}</b><span class="muted sm">de 1000</span></div></div>
      <div class="stats"><div class="stat"><b>Nível geral</b></div></div>
    </section>
    ${areas}
    <button class="btn" id="copyClaude">${icon('book')} Copiar resumo para o Claude</button>`, 'progresso');
  const v = ctx.view();
  v.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    const t = STRENGTH_TESTS.find(x => x.id === b.dataset.test);
    const val = await ctx.ask(`${t.nome}: quantas conseguiste hoje?`, { ok: 'Guardar', input: '' });
    const n = num(val);
    if (n == null || n < 0) return;
    await saveRec(ctx, 'tests', { id: `${todayISO()}|${t.id}`, date: todayISO(), teste: t.id, valor: n, at: Date.now() });
    ctx.route();
  });
  v.querySelectorAll('[data-meta]').forEach(b => b.onclick = async () => {
    const val = await ctx.ask('Meta em cm (negativo = as mãos sobrepõem-se). Ex.: −5', { ok: 'Guardar', input: '' });
    const n = num(String(val ?? '').replace('−', '-'));
    if (n == null) return;
    const over = { ...(S.metaMap.metasDefinidas || { key: 'metasDefinidas' }), [b.dataset.meta]: n };
    await ctx.DB.put(S.db, 'meta', over); S.metaMap.metasDefinidas = over;
    applyGoalOverrides(S); ctx.route();
  });
  bindCommon(ctx);
}

// Metas definidas na app (por exemplo "mãos sobrepostas") sobrepõem-se às do plano.
export function applyGoalOverrides(S) {
  const over = S.metaMap.metasDefinidas || {};
  for (const a of S.goals) for (const g of a.objetivos || []) if (over[g.id] != null) g.meta = over[g.id];
}

// ---------------- resumo para o Claude ----------------

function claudeSummary(S) {
  const since = addDays(todayISO(), -28);
  const L = computeLevels({ goals: S.goals, workouts: S.workouts, tests: S.tests, days: S.days, today: todayISO(), people: S.people, contacts: S.contacts });
  const lines = [`Resumo de treino do Rumo (${fmtDateShort(since)} – ${fmtDateShort(todayISO())}). Ajuda-me a ajustar a dificuldade.`, ''];
  const ws = S.workouts.filter(w => w.date >= since).sort((a, b) => a.date < b.date ? -1 : 1);
  for (const w of ws) {
    if (w.sets) lines.push(`${w.date} ${w.ex}: ${w.sets.join('/')} ${unitOf(w.ex)} (${w.dif})`);
    else if (w.km) lines.push(`${w.date} ${w.ex}: ${w.km} km em ${w.min} min (${w.dif})`);
    else lines.push(`${w.date} ${w.ex} feita (fase ${(w.fase || 0) + 1})`);
  }
  const ts = S.tests.filter(t => t.date >= since);
  if (ts.length) { lines.push('', 'Testes:'); ts.forEach(t => lines.push(`${t.date} ${t.teste}: ${t.valor}`)); }
  const wts = S.weights.filter(w => w.date >= since);
  if (wts.length) { lines.push('', 'Peso:'); wts.forEach(w => lines.push(`${w.date} ${w.kg} kg`)); }
  lines.push('', `Níveis: geral ${L.geral}; ` + L.areas.filter(a => a.calibrada).map(a => `${a.area.nome} ${a.level}`).join(', '));
  return lines.join('\n');
}

function bindCommon(ctx) {
  ctx.view().querySelector('#copyClaude')?.addEventListener('click', async () => {
    const text = claudeSummary(ctx.S);
    try { await navigator.clipboard.writeText(text); ctx.toast('Resumo copiado. Cola-o numa conversa com o Claude.'); }
    catch { await ctx.ask(text, { ok: 'Fechar', cancel: 'Fechar' }); }
  });
}

// ---------------- gravar ----------------

const STORE_KEY = { workouts: 'workouts', tests: 'tests', weights: 'weights' };
async function saveRec(ctx, store, rec) {
  if (rec.editadoEm === undefined) delete rec.editadoEm;
  await ctx.DB.put(ctx.S.db, store, rec);
  const arr = ctx.S[STORE_KEY[store]];
  const i = arr.findIndex(x => x.id === rec.id);
  if (i >= 0) arr[i] = rec; else arr.push(rec);
}
async function deleteRec(ctx, store, id) {
  await ctx.DB.del(ctx.S.db, store, id);
  ctx.S[STORE_KEY[store]] = ctx.S[STORE_KEY[store]].filter(x => x.id !== id);
}

export { levelOf };
