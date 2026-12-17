// Base de dados local (IndexedDB), migrações e cópias de segurança locais.
//
// Regras que este ficheiro garante:
// - Uma migração só ACRESCENTA (stores, índices, campos). Nunca há deleteObjectStore nem clear numa migração.
// - Antes de qualquer migração de uma base que já existe, grava-se uma cópia completa numa base separada.
// - As cópias locais ficam numa base à parte ("rumo-copias"), para sobreviverem a um problema na principal.

export const DB_NAME = 'rumo';
export const COPIES_DB = 'rumo-copias';
export const BACKUP_FORMAT = 1;

// Versão 1: todas as stores previstas no plano (fases 1 a 4), para evitar migrações cedo.
export const MIGRATIONS = {
  1: (db) => {
    const make = (name, keyPath) => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath }); };
    make('meta', 'key');          // definições e estado
    make('schedules', 'id');      // versões do horário semanal (com data de início)
    make('calendar', 'date');     // exceções por dia
    make('days', 'date');         // checklist, estudo de poker
    make('trainingPlan', 'id');   // sessões de treino
    make('mobility', 'id');       // rotinas e testes de mobilidade
    make('goals', 'id');          // objetivos dos níveis
    make('workouts', 'id');       // registos de treino (fase 2)
    make('weights', 'id');        // peso semanal
    make('tests', 'id');          // testes de mobilidade (fase 2)
    make('people', 'id');         // pessoas (fase 4)
    make('contacts', 'id');       // contactos feitos (fase 4)
    make('levels', 'id');         // histórico de níveis e descidas (fase 2/4)
    make('poker', 'id');          // cache do Polarize Rail (fase 3)
  },
};

// Versão 2: dias editados no formato antigo (campos substituídos + "original") passam a
// "valor do plano + alterações por campo" (override). Só transforma; não apaga nada.
const FIELDS = ['acordar', 'estudo', 'poker', 'treino', 'notas'];
export function convertEditedDay(rec) {
  if (!rec || !rec.original) return rec;
  const o = rec.original, out = { date: rec.date };
  const override = {};
  for (const k of FIELDS) {
    const base = o.vazio ? null : (o[k] ?? null);
    if (base != null) out[k] = base;
    const cur = rec[k] ?? null;
    if (cur !== base) override[k] = cur;
  }
  if (Object.keys(override).length) out.override = override;
  if (rec.compromissos?.length) out.compromissos = rec.compromissos;
  if (rec.editadoEm) out.editadoEm = rec.editadoEm;
  return out;
}
MIGRATIONS[2] = (db, tx) => {
  const st = tx.objectStore('calendar');
  st.openCursor().onsuccess = (e) => {
    const c = e.target.result;
    if (!c) return;
    if (c.value.original) c.update(convertEditedDay(c.value));
    c.continue();
  };
};

export const LATEST_VERSION = Math.max(...Object.keys(MIGRATIONS).map(Number));

// Stores do "plano" (vêm da folha) vs. registos do dia a dia.
export const PLAN_STORES = ['schedules', 'calendar', 'trainingPlan', 'mobility', 'goals', 'people', 'weights'];

function req2p(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

function tx2p(tx) {
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abortada')); });
}

// Versão atual da base sem a criar nem a alterar. 0 = não existe.
async function peekVersion(idb, name) {
  return new Promise((resolve, reject) => {
    let created = false;
    const r = idb.open(name);
    r.onupgradeneeded = (e) => { created = true; e.target.transaction.abort(); };
    r.onsuccess = () => { const v = r.result.version; r.result.close(); resolve(v); };
    r.onerror = (e) => { if (created) { e.preventDefault(); resolve(0); } else reject(r.error); };
  });
}

function openRaw(idb, name, version, migrations) {
  return new Promise((resolve, reject) => {
    const r = idb.open(name, version);
    r.onupgradeneeded = (e) => {
      const db = r.result;
      for (let v = e.oldVersion + 1; v <= version; v++) {
        if (!migrations[v]) throw new Error(`Falta a migração ${v}`);
        migrations[v](db, r.transaction, e.oldVersion);
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('A base está aberta noutro separador. Fecha os outros separadores do Rumo.'));
  });
}

// ---------- cópias locais ----------

async function openCopies(idb) {
  return new Promise((resolve, reject) => {
    const r = idb.open(COPIES_DB, 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore('copias', { keyPath: 'id', autoIncrement: true });
      s.createIndex('tipo', 'tipo');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const KEEP = { diaria: 3, 'pre-migracao': 5, 'pre-importacao': 5, 'pre-atualizacao': 3, 'pre-restauro': 3 };

export async function saveLocalCopy(idb, tipo, snapshot) {
  const db = await openCopies(idb);
  try {
    const tx = db.transaction('copias', 'readwrite');
    const st = tx.objectStore('copias');
    const id = await req2p(st.add({ tipo, createdAt: Date.now(), data: snapshot }));
    await tx2p(tx);
    // Confirma que a cópia ficou gravada e se lê, e só depois apaga as antigas desse tipo.
    const check = await req2p(db.transaction('copias').objectStore('copias').get(id));
    if (!check || !check.data || check.data.app !== 'rumo') throw new Error('Cópia local não confirmada');
    const all = await req2p(db.transaction('copias').objectStore('copias').index('tipo').getAll(tipo));
    const keep = KEEP[tipo] ?? 3;
    const old = all.sort((a, b) => b.createdAt - a.createdAt).slice(keep);
    if (old.length) {
      const t2 = db.transaction('copias', 'readwrite');
      old.forEach(o => t2.objectStore('copias').delete(o.id));
      await tx2p(t2);
    }
    return id;
  } finally { db.close(); }
}

export async function listLocalCopies(idb) {
  const db = await openCopies(idb);
  try {
    const all = await req2p(db.transaction('copias').objectStore('copias').getAll());
    return all.map(c => ({ id: c.id, tipo: c.tipo, createdAt: c.createdAt, dias: c.data?.stores?.days?.length ?? 0 }))
      .sort((a, b) => b.createdAt - a.createdAt);
  } finally { db.close(); }
}

export async function getLocalCopy(idb, id) {
  const db = await openCopies(idb);
  try { return (await req2p(db.transaction('copias').objectStore('copias').get(id)))?.data; }
  finally { db.close(); }
}

// ---------- abrir ----------

export async function snapshot(db, extra = {}) {
  const names = [...db.objectStoreNames];
  const stores = {};
  if (names.length) {
    const tx = db.transaction(names);
    await Promise.all(names.map(async n => { stores[n] = await req2p(tx.objectStore(n).getAll()); }));
  }
  return { app: 'rumo', kind: 'backup', format: BACKUP_FORMAT, dbVersion: db.version, exportedAt: new Date().toISOString(), ...extra, stores };
}

// Abre a base; se for preciso migrar, grava antes uma cópia completa.
export async function openDatabase({ idb = globalThis.indexedDB, name = DB_NAME, version = LATEST_VERSION, migrations = MIGRATIONS, appVersion = '' } = {}) {
  const current = await peekVersion(idb, name);
  if (current > version) throw new Error(`Os dados são de uma versão mais nova da app (base v${current}). Atualiza a app.`);
  let migrated = null;
  if (current > 0 && current < version) {
    const old = await openRaw(idb, name, current, migrations);
    const snap = await snapshot(old, { appVersion, motivo: `antes da migração v${current} → v${version}` });
    old.close();
    await saveLocalCopy(idb, 'pre-migracao', snap); // se falhar, não migra
    migrated = { from: current, to: version };
  }
  const db = await openRaw(idb, name, version, migrations);
  if (migrated) await logMigration(db, migrated);
  return { db, migrated };
}

async function logMigration(db, m) {
  const tx = db.transaction('meta', 'readwrite');
  const st = tx.objectStore('meta');
  const cur = (await req2p(st.get('migracoes'))) || { key: 'migracoes', lista: [] };
  cur.lista.push({ ...m, at: Date.now() });
  st.put(cur);
  await tx2p(tx);
}

// ---------- leitura/escrita simples ----------

export function getAll(db, store) { return req2p(db.transaction(store).objectStore(store).getAll()); }
export function get(db, store, key) { return req2p(db.transaction(store).objectStore(store).get(key)); }
export async function put(db, store, value) {
  const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); await tx2p(tx); return value;
}

export async function del(db, store, key) {
  const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await tx2p(tx);
}

// ---------- importar ----------

// Eventos de outro calendário (ex.: Google Calendar): com hora → compromissos; de dia inteiro → lembretes.
// Ficam como alterações tuas (não mexem no plano) e não se repetem se importares outra vez (gid).
async function applyEvents(db, obj, info, idb) {
  await saveLocalCopy(idb, 'pre-importacao', await snapshot(db));
  const recs = Object.fromEntries((await getAll(db, 'calendar')).map(c => [c.date, c]));
  let added = 0, dup = 0;
  for (const e of obj.eventos) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !e.texto) continue;
    const rec = recs[e.date] || (recs[e.date] = { date: e.date });
    const key = e.inicio && e.fim ? 'compromissos' : 'lembretes';
    const list = rec[key] || (rec[key] = []);
    if (list.some(x => (e.gid && x.gid === e.gid) || (x.texto === e.texto && x.inicio === e.inicio))) { dup++; continue; }
    list.push(key === 'compromissos' ? { texto: e.texto, inicio: e.inicio, fim: e.fim, gid: e.gid } : { texto: e.texto, gid: e.gid });
    rec.editadoEm = Date.now(); added++;
  }
  const tx = db.transaction('calendar', 'readwrite');
  for (const r of Object.values(recs)) if (r.editadoEm) tx.objectStore('calendar').put(r);
  await tx2p(tx);
  return { ...info, added, dup };
}

// Valida um ficheiro e diz o que faria, sem mexer em nada.
export function inspectImport(obj, db) {
  if (obj && obj.app === 'rumo' && obj.kind === 'eventos') {
    if (!Array.isArray(obj.eventos)) throw new Error('Ficheiro de eventos inválido.');
    const comp = obj.eventos.filter(e => e.inicio && e.fim).length;
    return { kind: 'eventos', stores: ['calendar'], ignored: [], counts: { compromissos: comp, lembretes: obj.eventos.length - comp } };
  }
  if (!obj || obj.app !== 'rumo' || !obj.stores || typeof obj.stores !== 'object') throw new Error('Este ficheiro não é do Rumo.');
  if (obj.format > BACKUP_FORMAT) throw new Error('Ficheiro de uma versão mais nova da app. Atualiza a app primeiro.');
  if (obj.kind === 'backup' && obj.dbVersion > db.version) throw new Error('Cópia de uma versão mais nova da app. Atualiza a app primeiro.');
  const known = [...db.objectStoreNames];
  const stores = Object.keys(obj.stores).filter(s => known.includes(s));
  const ignored = Object.keys(obj.stores).filter(s => !known.includes(s));
  const counts = Object.fromEntries(stores.map(s => [s, (obj.stores[s] || []).length]));
  return { kind: obj.kind, stores, ignored, counts };
}

// Plano inicial: junta (substitui só registos com o mesmo id). Cópia completa: substitui as stores que traz.
// Em ambos os casos grava antes uma cópia local de tudo.
export async function applyImport(db, obj, idb = globalThis.indexedDB) {
  const info = inspectImport(obj, db);
  if (obj.kind === 'eventos') return applyEvents(db, obj, info, idb);
  await saveLocalCopy(idb, obj.kind === 'backup' ? 'pre-restauro' : 'pre-importacao', await snapshot(db));
  // Ao importar um plano, o valor do plano de cada dia é atualizado, mas as tuas alterações
  // (override) e compromissos desse dia ficam.
  const mine = {};
  if (obj.kind !== 'backup' && info.stores.includes('calendar')) {
    for (const c of await getAll(db, 'calendar')) {
      const cc = convertEditedDay(c);
      if (cc.override || cc.compromissos || c.lembretes) mine[c.date] = { ...cc, lembretes: c.lembretes };
    }
  }
  info.keptEdited = 0;
  const existingPeople = new Set(obj.kind !== 'backup' && info.stores.includes('people') ? (await getAll(db, 'people')).map(p => p.id) : []);
  const tx = db.transaction(info.stores, 'readwrite');
  for (const s of info.stores) {
    const st = tx.objectStore(s);
    if (obj.kind === 'backup') st.clear();
    for (let rec of obj.stores[s]) {
      // pessoas que já existem ficam como as deixaste (nome, frequência, data de entrada)
      if (s === 'people' && obj.kind !== 'backup' && existingPeople.has(rec.id)) { info.keptPeople = (info.keptPeople || 0) + 1; continue; }
      if (s === 'calendar' && mine[rec.date]) {
        const m = mine[rec.date];
        rec = { ...rec, ...(m.override ? { override: m.override } : {}), ...(m.compromissos ? { compromissos: m.compromissos } : {}), ...(m.lembretes ? { lembretes: m.lembretes } : {}), editadoEm: m.editadoEm };
        info.keptEdited++;
      }
      st.put(rec);
    }
  }
  await tx2p(tx);
  return info;
}
