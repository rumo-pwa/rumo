// Google: login no browser (Google Identity Services, sem client_secret), scope drive.file + Google Picker.
// O token fica só em memória e pede-se outra vez quando expira. Nada aqui pode bloquear os registos locais.

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UP = 'https://www.googleapis.com/upload/drive/v3';
export const KEEP_DRIVE = 8;
export const FOLDER_NAME = 'Rumo — cópias';

let token = null, tokenExp = 0;

// Mensagens do Google em português.
export function googleError(code, fallback) {
  const m = {
    popup_closed: 'Fechaste a janela do Google antes de terminar.',
    popup_failed_to_open: 'O browser bloqueou a janela do Google. Permite pop-ups para este site.',
    access_denied: 'O Google recusou o acesso. Confirma que o teu Gmail está nos utilizadores de teste do projeto.',
    invalid_client: 'Client ID do Google inválido (config.js).',
    origin_mismatch: 'Este endereço não está nas origens autorizadas do Google Cloud.',
  };
  return m[code] || fallback || 'Não foi possível ligar ao Google.';
}
const cfg = () => self.RUMO_CONFIG || {};
export const configured = () => !!cfg().googleClientId;
export const hasToken = () => !!token && Date.now() < tokenExp - 60000;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('Sem ligação ao Google'));
    document.head.appendChild(s);
  });
}

// Pede um token (abre a janela do Google na 1.ª vez). Chamar a partir de um toque do utilizador.
export async function getToken() {
  if (hasToken()) return token;
  if (!configured()) throw new Error('Falta o Client ID do Google (config.js)');
  if (!navigator.onLine) throw new Error('Sem ligação à internet');
  await loadScript('https://accounts.google.com/gsi/client');
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: cfg().googleClientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error(googleError(r.error, r.error_description)));
        token = r.access_token; tokenExp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        resolve(token);
      },
      error_callback: (e) => reject(new Error(googleError(e?.type, e?.message))),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export function forgetToken() {
  if (token && self.google?.accounts?.oauth2?.revoke) try { google.accounts.oauth2.revoke(token, () => { }); } catch { }
  token = null; tokenExp = 0;
}

async function api(url, opts = {}, retry = true) {
  const t = await getToken();
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${t}` } });
  if (res.status === 401 && retry) { token = null; return api(url, opts, false); }
  if (!res.ok) {
    let msg = `Erro do Google (${res.status})`;
    try { const j = await res.json(); if (j.error?.message) msg = `${msg}: ${j.error.message}`; } catch { }
    throw new Error(msg);
  }
  return res;
}

// ---------- escolher o Polarize Rail (Google Picker) ----------
export async function pickRail() {
  const t = await getToken();
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise((res) => gapi.load('picker', res));
  return new Promise((resolve, reject) => {
    const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
      .setMimeTypes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setQuery('Polarize Rail').setMode(google.picker.DocsViewMode.LIST);
    const picker = new google.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(t)
      .setDeveloperKey(cfg().googleApiKey || '')
      .setAppId(cfg().googleAppId || '')
      .setLocale('pt-PT')
      .setTitle('Escolhe o Polarize Rail')
      .setCallback((d) => {
        if (d.action === google.picker.Action.PICKED) { const f = d.docs[0]; resolve({ id: f.id, name: f.name }); }
        else if (d.action === google.picker.Action.CANCEL) reject(new Error('Cancelado'));
      })
      .build();
    picker.setVisible(true);
  });
}

// Descarrega o ficheiro (só leitura).
export async function downloadFile(id) {
  const res = await api(`${API}/files/${encodeURIComponent(id)}?alt=media`);
  return res.arrayBuffer();
}

export async function fileMeta(id) {
  const res = await api(`${API}/files/${encodeURIComponent(id)}?fields=id,name,modifiedTime`);
  return res.json();
}

// ---------- cópias no Drive ----------
async function findOrCreateFolder(knownId) {
  if (knownId) {
    try { const m = await (await api(`${API}/files/${knownId}?fields=id,trashed`)).json(); if (!m.trashed) return m.id; } catch { }
  }
  const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${FOLDER_NAME}' and trashed=false and appProperties has { key='rumo' and value='pasta' }`);
  const list = await (await api(`${API}/files?q=${q}&fields=files(id)`)).json();
  if (list.files?.length) return list.files[0].id;
  const res = await api(`${API}/files?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { rumo: 'pasta' } }),
  });
  return (await res.json()).id;
}

export async function listDriveCopies(folderId) {
  const fid = await findOrCreateFolder(folderId);
  const q = encodeURIComponent(`'${fid}' in parents and trashed=false and appProperties has { key='rumo' and value='copia' }`);
  const list = await (await api(`${API}/files?q=${q}&orderBy=createdTime desc&fields=files(id,name,createdTime,size)&pageSize=100`)).json();
  return { folderId: fid, files: list.files || [] };
}

// Grava a cópia, confirma que ficou gravada e se lê, e só depois apaga as antigas (só as criadas pelo Rumo).
export async function backupToDrive(snapshot, folderId) {
  const fid = await findOrCreateFolder(folderId);
  const body = JSON.stringify(snapshot);
  const name = `rumo-copia-${snapshot.exportedAt.slice(0, 10)}.json`;
  const boundary = 'rumo' + Math.random().toString(36).slice(2);
  const meta = { name, parents: [fid], mimeType: 'application/json', appProperties: { rumo: 'copia' } };
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const created = await (await api(`${UP}/files?uploadType=multipart&fields=id,name,createdTime`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart,
  })).json();
  // confirmar
  const back = await (await api(`${API}/files/${created.id}?alt=media`)).text();
  let ok = false;
  try { const j = JSON.parse(back); ok = j.app === 'rumo' && j.exportedAt === snapshot.exportedAt && back.length === body.length; } catch { }
  if (!ok) {
    // a cópia falhada vai para o lixo, para nunca aparecer como cópia boa
    try { await api(`${API}/files/${created.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch { }
    throw new Error('A cópia no Drive não ficou confirmada; as antigas não foram apagadas');
  }
  // só agora apaga (para o lixo) as que passam das 8 mais recentes
  const { files } = await listDriveCopies(fid);
  const old = files.slice(KEEP_DRIVE);
  for (const f of old) {
    await api(`${API}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  }
  return { folderId: fid, file: created, removed: old.length };
}

export async function readDriveCopy(id) {
  const txt = await (await api(`${API}/files/${encodeURIComponent(id)}?alt=media`)).text();
  try { return JSON.parse(txt); } catch { throw new Error('Esta cópia está estragada; escolhe outra.'); }
}
