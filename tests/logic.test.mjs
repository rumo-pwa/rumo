import { resolveDay, dayScore, streak, parseRange, trainingFor, effectiveCal } from '../js/schedule.js';
import fs from 'node:fs';
// Dados de exemplo (tests/fixture.json): o calendário da folha com datas +364 dias e nomes genéricos.
const seed = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
const D = iso => { const [y,m,d]=iso.split('-').map(Number); const t=new Date(y,m-1,d+364); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; };
const S = { schedules: seed.stores.schedules, calendarByDate: Object.fromEntries(seed.stores.calendar.map(c=>[c.date,c])) };
let fails=0; const eq=(a,b,m)=>{ if(JSON.stringify(a)!==JSON.stringify(b)){fails++;console.log('FAIL',m,JSON.stringify(a),'!=',JSON.stringify(b));} else console.log('ok  ',m); };
const f=m=>{m=((m%1440)+1440)%1440;return `${Math.floor(m/60)}h${String(m%60).padStart(2,'0')}`};
const show=(d)=>resolveDay(d,S).blocks.map(b=>`${f(b.start)}-${f(b.end)} ${b.label}`);
eq(parseRange('22h30–0h30'),{start:1350,end:1470},'range passa meia-noite');
eq(parseRange('1h30–9h30'),{start:1530,end:2010},'dormir');
// 17 dez (quinta, aulas): sem deslocar, ténis fixo
let r=resolveDay(D('2026-12-17'),S); eq(r.shift,0,'17 dez sem desvio'); eq(r.flags.aulas,true,'17 dez aulas');
eq(r.blocks.find(b=>b.kind==='treino').label,'Treino: Mobilidade A + ténis 18–19h','17 dez treino do calendário');
// 29 dez acordar 9h00 → -30; poker 22h–0h
r=resolveDay(D('2026-12-29'),S); eq(r.shift,-30,'29 dez desvio -30');
eq(r.blocks.filter(b=>b.kind==='poker').map(b=>[f(b.start),f(b.end)]),[['22h00','0h00']],'29 dez poker 22–0h');
eq(f(r.blocks[0].start),'9h00','29 dez acordar 9h');
// 7 jan quinta acordar 7h30 → ténis fixo às 18h
r=resolveDay(D('2027-01-07'),S); eq(r.shift,-120,'7 jan -120');
eq(r.blocks.filter(b=>b.fixed).map(b=>f(b.start)+' '+b.label),['17h30 Sair para o ténis (18h–19h)','18h30 Ténis até 19h, depois livre'],'7 jan ténis fixo');
eq(r.blocks.filter(b=>b.kind==='poker').map(b=>f(b.start)),['20h30'],'7 jan poker 20h30');
// sábado 19 dez: dois pokers 15–17h e 22h30
r=resolveDay(D('2026-12-19'),S); eq(r.blocks.filter(b=>b.kind==='poker').map(b=>f(b.start)+'-'+f(b.end)),['15h00-17h00','22h30-0h30'],'19 dez dois pokers');
eq(r.auto,{acordei:true,rua:true,bloco1:true,bloco2:false,estudoPoker:true,sessao:true,mobilidade:true,desliguei:true},'19 dez aplicáveis');
// 24 dez folga e sem estudo
r=resolveDay(D('2026-12-24'),S); eq([r.auto.sessao,r.auto.bloco1,r.auto.bloco2],[false,false,false],'24 dez folga + sem estudo');
// 20 dez domingo só manhã
r=resolveDay(D('2026-12-20'),S); eq([r.auto.bloco1,r.auto.bloco2,r.auto.mobilidade],[true,false,false],'20 dez domingo');
// 1 jan livre, poker opcional
r=resolveDay(D('2027-01-01'),S); eq([r.auto.acordei,r.auto.sessao,r.flags.pokerOpcional],[false,false,true],'1 jan livre');
// 17 jan domingo revisão sem marcadores → bloco1
r=resolveDay(D('2027-01-17'),S); eq([r.auto.bloco1,r.auto.bloco2],[true,false],'17 jan domingo estudo');
// 3 jan domingo manhã+tarde
r=resolveDay(D('2027-01-03'),S); eq([r.auto.bloco1,r.auto.bloco2],[true,true],'3 jan manhã+tarde');
// dia fora do calendário (fev): horário semanal
r=resolveDay(D('2027-02-02'),S); eq([r.shift,r.cal,r.blocks.length],[0,null,18],'fevereiro só horário');
// pontuação
r=resolveDay(D('2026-12-19'),S);
const rec={date:D('2026-12-19'),checks:{acordei:'done',rua:'done',bloco1:'done',sessao:'done',mobilidade:'done',desliguei:'done'},studyMin:60,auto:r.auto};
let sc=dayScore(rec,r.auto); eq([sc.done,sc.applicable,sc.valid],[7,7,true],'19 dez 7/7');
rec.checks.desliguei='todo'; rec.checks.rua='todo'; sc=dayScore(rec,r.auto); eq([sc.done,sc.applicable,sc.valid],[5,7,false],'5/7 = 71% não válido');
rec.checks.rua='na'; sc=dayScore(rec,r.auto); eq([sc.done,sc.applicable,Math.round(sc.pct*100),sc.valid],[5,6,83,true],'n/a não conta: 5/6 válido');
// streak
const mk=(d,ok)=>{const a=resolveDay(d,S).auto; const ch={}; for(const k in a) ch[k]=ok?'done':'todo'; return {date:d,checks:ch,studyMin:ok?60:0,auto:a};};
const days={[D('2026-12-17')]:mk(D('2026-12-17'),true),[D('2026-12-18')]:mk(D('2026-12-18'),true),[D('2026-12-19')]:mk(D('2026-12-19'),false)};
eq(streak(D('2026-12-19'),days),2,'streak conta a partir de ontem se hoje ainda não válido');
days[D('2026-12-19')]=mk(D('2026-12-19'),true); eq(streak(D('2026-12-19'),days),3,'streak inclui hoje');
eq(trainingFor('Corrida (Ecopista) + core',seed.stores.trainingPlan)?.id,'corrida-core','treino corrida');
eq(trainingFor('Mobilidade (10 min)',seed.stores.trainingPlan),null,'mobilidade 10 min sem sessão');
eq(resolveDay(D('2027-01-02'),S).flags.exame,false,'"exames antigos" não é dia de exame');
eq(resolveDay(D('2027-01-06'),S).flags.exame,true,'6 jan é dia de exame');
// compromissos
{ const d=D('2026-12-21'); const cal={...S.calendarByDate[d], compromissos:[{texto:'Consulta',inicio:'14h30',fim:'17h30'}]};
  const r=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:cal}});
  const ev=r.blocks.find(b=>b.kind==='evento'); eq([f(ev.start),f(ev.end),ev.label],['14h30','17h30','Consulta'],'compromisso entra no horário');
  eq(r.blocks.filter(b=>b.conflito).map(b=>b.label),['Foco 2: estudo / trabalho','Foco 2 (continuação)'],'blocos que coincidem ficam marcados');
  eq(r.auto.bloco2,false,'bloco 2 tapado pelo compromisso deixa de contar');
  const c2={...cal, acordar:'8h30'}; const r2=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:c2}});
  eq([f(r2.blocks.find(b=>b.kind==='evento').start), r2.shift],['14h30',-60],'acordar mais cedo não mexe no compromisso'); }
// alterações por campo (override)
{ const d=D('2026-12-23'); const base=S.calendarByDate[d];
  const withO={...base, override:{treino:'Descanso'}};
  const r=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:withO}});
  eq([r.cal.treino, r.cal.estudo, r.cal.poker],['Descanso', base.estudo, base.poker],'alterar só o treino não mexe no estudo nem no poker');
  eq(effectiveCal({...base}).treino, base.treino, 'sem alteração herda do plano');
  const r2=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:{...base, override:{poker:'Folga', acordar:'8h30'}}}});
  eq([r2.flags.pokerFolga, r2.shift, r2.auto.sessao],[true,-60,false],'poker de folga e acordar 8h30 por alteração');
  const r3=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:{...base, override:{estudo:'Redes (só manhã)'}}}});
  eq([r3.auto.bloco1,r3.auto.bloco2],[true,false],'estudo só manhã'); 
  const r4=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:{...base, override:{estudo:'Tarde: Redes'}}}});
  eq([r4.auto.bloco1,r4.auto.bloco2],[false,true],'estudo só tarde');
  const r5=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:{...base, override:{poker:'15h–17h + 22h30–0h30'}}}});
  eq(r5.blocks.filter(b=>b.kind==='poker').length,2,'duas sessões de poker por alteração'); }
{ const d=D('2026-12-23'); const base=S.calendarByDate[d];
  const r=resolveDay(d,{...S,calendarByDate:{...S.calendarByDate,[d]:{...base, override:{treino:'Descanso'}}}});
  eq(r.blocks.find(b=>b.kind==='treino').label,'Descanso','descanso aparece como "Descanso", não como treino'); }
const { googleError } = await import('../js/google.js');
eq([googleError('popup_closed'), googleError('xyz','fallback')],['Fechaste a janela do Google antes de terminar.','fallback'],'erros do Google em português');
process.exit(fails?1:0);
