import { IDBFactory } from 'fake-indexeddb';
import * as DB from '../js/db.js';
import fs from 'node:fs';
const seed = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url),'utf8'));
let fails=0; const ok=(c,m)=>{ console.log(c?'ok  ':'FAIL',m); if(!c) fails++; };
const idb = new IDBFactory();

// 1) base nova v1, importar plano, registar um dia
let { db, migrated } = await DB.openDatabase({ idb, version: 1 });
ok(db.version===1 && !migrated, 'cria v1 sem migração');
await DB.applyImport(db, seed, idb);
ok((await DB.getAll(db,'calendar')).length===36, 'plano importado: 36 dias');
await DB.put(db,'days',{date:'2026-12-17',checks:{rua:'done'},studyMin:60});
let copies = await DB.listLocalCopies(idb);
ok(copies.some(c=>c.tipo==='pre-importacao'), 'cópia antes de importar');

// 2) migração para v2 (simulada): só acrescenta; cópia antes
const MIG2 = { ...DB.MIGRATIONS, 2: (d, tx) => { d.createObjectStore('investimentos',{keyPath:'id'}); tx.objectStore('days').createIndex('mes','mes'); } };
db.close();
({ db, migrated } = await DB.openDatabase({ idb, version: 2, migrations: MIG2 }));
ok(db.version===2 && migrated?.from===1, 'migrou v1 → v2');
ok((await DB.get(db,'days','2026-12-17'))?.studyMin===60, 'dados intactos depois da migração');
copies = await DB.listLocalCopies(idb);
const pre = copies.find(c=>c.tipo==='pre-migracao');
ok(pre && pre.dias===1, 'cópia pré-migração com o dia registado');
ok((await DB.get(db,'meta','migracoes'))?.lista?.length===1, 'migração registada em meta');

// 3) migração que falha não perde dados
db.close();
const BAD = { ...MIG2, 3: () => { throw new Error('bug'); } };
let threw=false; try { await DB.openDatabase({ idb, version: 3, migrations: BAD }); } catch { threw=true; }
ok(threw, 'migração com erro é recusada');
({ db } = await DB.openDatabase({ idb, version: 2, migrations: MIG2 }));
ok(db.version===2 && (await DB.get(db,'days','2026-12-17'))?.studyMin===60, 'base continua v2 com dados');

// 4) exportar e restaurar completo
const snap = await DB.snapshot(db);
await DB.put(db,'days',{date:'2026-12-18',checks:{},studyMin:5});
await DB.applyImport(db, JSON.parse(JSON.stringify(snap)), idb);
ok(!(await DB.get(db,'days','2026-12-18')) && (await DB.get(db,'days','2026-12-17')), 'restauro repõe exatamente a cópia');
ok((await DB.listLocalCopies(idb)).some(c=>c.tipo==='pre-restauro'), 'cópia antes de restaurar');

// 5) cópia de versão mais nova é recusada; ficheiro estranho também
let e1=false; try { DB.inspectImport({...snap, dbVersion:99}, db); } catch { e1=true; } ok(e1,'recusa cópia de versão mais nova');
let e2=false; try { DB.inspectImport({foo:1}, db); } catch { e2=true; } ok(e2,'recusa ficheiro que não é do Rumo');

// 6) base mais nova que a app → erro, não apaga
db.close();
let e3=false; try { await DB.openDatabase({ idb, version: 1 }); } catch(e) { e3=/mais nova/.test(e.message); } ok(e3,'app antiga não abre base nova (sem apagar)');

// 7) diárias: guarda só 3
for (let i=0;i<5;i++) await DB.saveLocalCopy(idb,'diaria',snap);
ok((await DB.listLocalCopies(idb)).filter(c=>c.tipo==='diaria').length===3, 'mantém 3 cópias diárias');
// 8) reimportar o plano atualiza o valor do plano e mantém as tuas alterações por cima
({ db } = await DB.openDatabase({ idb, version: 2, migrations: MIG2 }));
const c0 = seed.stores.calendar[0];
await DB.put(db, 'calendar', { ...c0, notas: 'nota antiga do plano', override: { treino: 'Descanso' }, compromissos: [{ texto: 'Consulta', inicio: '15h00', fim: '16h00' }], editadoEm: Date.now() });
const info = await DB.applyImport(db, seed, idb);
const after = await DB.get(db, 'calendar', c0.date);
ok(after.override?.treino === 'Descanso' && after.compromissos?.length === 1 && info.keptEdited === 1, 'reimportar mantém as tuas alterações e compromissos');
ok(after.notas === c0.notas, 'reimportar atualiza o valor do plano por baixo');
ok((await DB.get(db, 'calendar', seed.stores.calendar[1].date)).notas === seed.stores.calendar[1].notas, 'os outros dias vêm do plano');
await DB.put(db, 'people', { ...seed.stores.people[0], cadaDias: 3, desde: '2027-12-01' });
const info2 = await DB.applyImport(db, seed, idb);
const pp = await DB.get(db, 'people', seed.stores.people[0].id);
ok(pp.cadaDias === 3 && pp.desde === '2027-12-01' && info2.keptPeople === 1, 'reimportar o plano não mexe nas pessoas que já editaste');
db.close();

// 9) migração real v1 → v2: dias editados no formato antigo passam a alterações por campo
const idb2 = new IDBFactory();
let r1 = await DB.openDatabase({ idb: idb2, version: 1 });
const old = { date: '2027-12-21', acordar: '9h30', estudo: 'Disciplina A', poker: 'Folga', treino: 'Força A', notas: 'Consulta', compromissos: [{ texto: 'Consulta', inicio: '15h00', fim: '16h00' }], editadoEm: 1,
  original: { acordar: '9h30', estudo: 'Disciplina A', poker: '22h30–0h30', treino: 'Força A', notas: 'Nota do plano', compromissos: null } };
await DB.put(r1.db, 'calendar', old);
await DB.put(r1.db, 'calendar', { date: '2027-12-22', acordar: '9h30', estudo: 'X', poker: '22h30–0h30', treino: 'Força B' });
await DB.put(r1.db, 'days', { date: '2027-12-21', checks: { rua: 'done' }, studyMin: 60 });
r1.db.close();
let r2 = await DB.openDatabase({ idb: idb2 });
ok(r2.db.version === DB.LATEST_VERSION && r2.migrated?.from === 1, 'migra a base real para v' + DB.LATEST_VERSION);
const m = await DB.get(r2.db, 'calendar', '2027-12-21');
ok(m.poker === '22h30–0h30' && m.notas === 'Nota do plano' && !m.original, 'valor do plano reposto por baixo');
ok(JSON.stringify(m.override) === JSON.stringify({ poker: 'Folga', notas: 'Consulta' }), 'só os campos alterados ficam como alteração');
ok(m.compromissos.length === 1, 'compromissos mantêm-se');
ok(!(await DB.get(r2.db, 'calendar', '2027-12-22')).override, 'dias não editados ficam iguais');
ok((await DB.get(r2.db, 'days', '2027-12-21')).studyMin === 60, 'checklist e estudo intactos depois da migração');
ok((await DB.listLocalCopies(idb2)).some(c => c.tipo === 'pre-migracao' && c.dias === 1), 'cópia antes da migração v2');
process.exit(fails?1:0);
