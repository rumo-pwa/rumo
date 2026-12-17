// Bonecos animados dos exercícios (desenhos originais, em SVG, funcionam offline).
// Cada pose diz onde está a anca, a direção do tronco e onde estão mãos e pés; cotovelos e joelhos
// calculam-se (cinemática inversa), por isso os ossos mantêm sempre o mesmo comprimento.

const L = { torso: 18, neck: 2.5, head: 4, ua: 9, fa: 8, th: 11, sh: 11 };
const FLOOR = 56;
const D2R = Math.PI / 180;

function ik(P, T, a, b, bend) {
  const dx = T[0] - P[0], dy = T[1] - P[1];
  let d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  if (d >= a + b - 0.01) {
    return [[P[0] + a * Math.cos(base), P[1] + a * Math.sin(base)], [P[0] + (a + b) * Math.cos(base), P[1] + (a + b) * Math.sin(base)]];
  }
  d = Math.max(d, Math.abs(a - b) + 0.01);
  const off = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
  const ang = base + bend * off;
  return [[P[0] + a * Math.cos(ang), P[1] + a * Math.sin(ang)], T];
}

const DEF = { t: -90, c: 0, hd: 0, hx: 0, ab: 1, lb: -1 };
function full(p) {
  const q = { ...DEF, ...p };
  q.ha2 = p.ha2 || q.ha; q.fo2 = p.fo2 || q.fo;
  q.ab2 = p.ab2 ?? q.ab; q.lb2 = p.lb2 ?? q.lb;
  return q;
}

function lerp(a, b, k) {
  if (Array.isArray(a)) return a.map((v, i) => lerp(v, b[i], k));
  if (typeof a === 'number') return a + (b - a) * k;
  return k < 0.5 ? a : b;
}
function mix(p, q, k) {
  const o = {};
  for (const key of Object.keys(p)) o[key] = (key in q) ? lerp(p[key], q[key], k) : p[key];
  return o;
}

const f1 = (n) => n.toFixed(1);
const line = (a, b, cls = '') => `<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" class="${cls}"/>`;

function figure(p, props) {
  const hip = p.hip, tr = p.t * D2R;
  const S = [hip[0] + L.torso * Math.cos(tr), hip[1] + L.torso * Math.sin(tr)];
  const mid = [(hip[0] + S[0]) / 2, (hip[1] + S[1]) / 2];
  const C = [mid[0] - Math.sin(tr) * p.c, mid[1] + Math.cos(tr) * p.c];
  const hr = (p.t + p.hd) * D2R;
  const N = [S[0] + L.neck * Math.cos(hr) + p.hx * 0.5, S[1] + L.neck * Math.sin(hr)];
  const H = [S[0] + (L.neck + L.head) * Math.cos(hr) + p.hx, S[1] + (L.neck + L.head) * Math.sin(hr)];
  const [E, Hd] = ik(S, p.ha, L.ua, L.fa, p.ab);
  const [E2, Hd2] = ik(S, p.ha2, L.ua, L.fa, p.ab2);
  const [K, A] = ik(hip, p.fo, L.th, L.sh, p.lb);
  const [K2, A2] = ik(hip, p.fo2, L.th, L.sh, p.lb2);
  const toe = (Kn, An, t) => {
    if (t) return t;
    const v = [(An[0] - Kn[0]) / L.sh, (An[1] - Kn[1]) / L.sh];
    return [An[0] + 3.5 * v[1], An[1] - 3.5 * v[0]];
  };
  const T1 = toe(K, A, p.to), T2 = toe(K2, A2, p.to2);
  let dyn = '';
  if (props.towel) dyn += line(props.towel, Hd, 'towel');
  if (props.towelFoot) dyn += line(Hd, A, 'towel');
  if (props.pack) dyn += `<rect x="${f1(Hd[0] - 3)}" y="${f1(Hd[1] - 5)}" width="7" height="9" rx="2" class="pack"/>`;
  return `<g class="back">${line(S, E2)}${line(E2, Hd2)}${line(hip, K2)}${line(K2, A2)}${line(A2, T2, 'foot')}</g>
    <path d="M${f1(hip[0])},${f1(hip[1])} Q${f1(C[0])},${f1(C[1])} ${f1(S[0])},${f1(S[1])}" class="torso"/>
    ${line(S, N)}<circle cx="${f1(H[0])}" cy="${f1(H[1])}" r="${L.head}" class="head"/>
    <g class="front">${line(hip, K)}${line(K, A)}${line(A, T1, 'foot')}${line(S, E)}${line(E, Hd)}</g>${dyn}`;
}

// ---------------- adereços ----------------
const rect = (x, y, w, h, cls = 'prop') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" class="${cls}"/>`;
const CHAIR = (x, seat) => rect(x, seat, 14, 2.5) + rect(x + 1, seat, 2, FLOOR - seat) + rect(x + 11, seat, 2, FLOOR - seat);
const TABLE = rect(40, 19, 56, 3) + rect(90, 19, 3, FLOOR - 19);
const WALL = (x) => rect(x, 2, 4, FLOOR - 2, 'wall');
const STEP = rect(36, 50, 20, 6);

// ---------------- exercícios ----------------
// f: poses; ms: duração de cada transição (número ou lista); hold: pausa em cada pose (lista)
const POSES = {
  'flexões': {
    f: [{ hip: [33.9, 46.6], t: -25.2, ha: [50, 56], fo: [14, 56], ab: 1 },
        { hip: [35.8, 52.7], t: -8.6, ha: [50, 56], fo: [14, 56], ab: 1 }],
    ms: 900, hold: [300, 200],
  },
  'agachamento lento': {
    f: [{ hip: [50, 34], t: -90, ha: [67, 17], fo: [50, 56], fo2: [51, 56], ab: -1 },
        { hip: [42, 46], t: -60, ha: [68, 31], fo: [50, 56], fo2: [51, 56], ab: -1 }],
    ms: [3000, 1000], hold: [400, 200],
  },
  'remo invertido': {
    props: TABLE,
    f: [{ hip: [45.2, 47.2], t: -23.6, ha: [62, 23], fo: [25, 56], ab: -1, lb: 1 },
        { hip: [41.7, 41.7], t: -40.5, ha: [62, 23], fo: [25, 56], ab: -1, lb: 1 }],
    ms: 1000, hold: [200, 400],
  },
  'remo curvado com mochila': {
    pack: true,
    f: [{ hip: [47, 35], t: -35, ha: [61, 41], fo: [50, 56], fo2: [51, 56], ab: -1, lb: -1 },
        { hip: [47, 35], t: -35, ha: [53, 33], fo: [50, 56], fo2: [51, 56], ab: 1, lb: -1 }],
    ms: 900, hold: [300, 400],
  },
  'lunge para trás': {
    f: [{ hip: [50, 34], t: -90, ha: [52, 33], fo: [50, 56], fo2: [50, 56] },
        { hip: [45, 44.5], t: -88, ha: [52, 43], fo: [56, 56], fo2: [31, 56], lb2: 1 }],
    ms: 1100, hold: [300, 300],
  },
  'prancha': {
    f: [{ hip: [33.4, 51], t: -13, ha: [59, 56], fo: [12, 56], ab: 1 },
        { hip: [33.4, 50.5], t: -13.3, ha: [59, 56], fo: [12, 56], ab: 1 }],
    ms: 1600,
  },
  'corrida leve': {
    f: [{ hip: [50, 32], t: -80, ha: [61, 26], ha2: [44, 34], fo: [60, 49], fo2: [38, 54], ab: -1, ab2: 1, lb: -1, lb2: 1 },
        { hip: [50, 34], t: -80, ha: [44, 34], ha2: [61, 26], fo: [38, 54], fo2: [60, 49], ab: 1, ab2: -1, lb: 1, lb2: -1 }],
    ms: 380,
  },
  'caminhada': {
    f: [{ hip: [50, 34], t: -88, ha: [56, 32], ha2: [45, 32], fo: [57, 56], fo2: [42, 56] },
        { hip: [50, 34.5], t: -88, ha: [45, 32], ha2: [56, 32], fo: [42, 56], fo2: [57, 56] }],
    ms: 650,
  },
  'dead bug': {
    f: [{ hip: [56, 53], t: 180, ha: [38, 36], fo: [67, 42], lb: -1, ab: 1 },
        { hip: [56, 53], t: 180, ha: [21, 49], ha2: [38, 36], fo: [67, 42], fo2: [77, 50], lb: -1, ab: 1 },
        { hip: [56, 53], t: 180, ha: [38, 36], fo: [67, 42], lb: -1, ab: 1 },
        { hip: [56, 53], t: 180, ha: [38, 36], ha2: [21, 49], fo: [77, 50], fo2: [67, 42], lb: -1, ab: 1 }],
    ms: 1000, hold: [200, 300, 200, 300],
  },
  'prancha lateral': {
    f: [{ hip: [33.4, 49], t: -17, ha: [59, 56], ha2: [42, 47], fo: [12, 56], ab: -1, ab2: 1 },
        { hip: [33.4, 48.4], t: -17.5, ha: [59, 56], ha2: [42, 46.5], fo: [12, 56], ab: -1, ab2: 1 }],
    ms: 1600,
  },
  'pike push-ups': {
    f: [{ hip: [34, 37], t: 8.5, ha: [58, 56], fo: [24, 56], ab: -1, lb: 1, hd: 30 },
        { hip: [35, 36], t: 40.6, ha: [58, 56], fo: [24, 56], ab: -1, lb: 1, hd: 20 }],
    ms: 1000, hold: [300, 200],
  },
  'agachamento búlgaro': {
    props: CHAIR(16, 38),
    f: [{ hip: [47, 35], t: -90, ha: [49, 52], fo: [54, 56], fo2: [28, 38], to2: [25, 38.5], lb2: 1 },
        { hip: [42, 45], t: -84, ha: [45, 60], fo: [54, 56], fo2: [28, 38], to2: [25, 38.5], lb2: 1 }],
    ms: [1600, 1000], hold: [300, 300],
  },
  'remo com toalha': {
    props: rect(90, 2, 4, FLOOR - 2, 'wall') + `<circle cx="90" cy="20" r="1.2" class="prop"/>`,
    towel: [90, 20],
    f: [{ hip: [73, 34.6], t: -102.8, ha: [86, 20], fo: [78, 56], ab: 1 },
        { hip: [76.1, 34.1], t: -95, ha: [84, 20], fo: [78, 56], ab: 1 }],
    ms: 1000, hold: [200, 400],
  },
  'dips': {
    props: CHAIR(38, 30),
    f: [{ hip: [47, 31], t: -90, ha: [46, 30], fo: [38, 44], ab: 1, lb: -1 },
        { hip: [49, 41], t: -82, ha: [46, 30], fo: [40, 53], ab: 1, lb: -1 }],
    ms: 1100, hold: [300, 200],
  },
  'ponte de glúteos a uma perna': {
    f: [{ hip: [48, 53], t: 180, ha: [42, 55], fo: [60, 56], fo2: [68, 40], lb: -1, lb2: -1, ab: -1 },
        { hip: [48, 44], t: 153.4, ha: [42, 55], fo: [60, 56], fo2: [69, 33], lb: -1, lb2: -1, ab: -1 }],
    ms: 900, hold: [200, 600],
  },
  'hollow hold': {
    f: [{ hip: [52, 52], t: 168, ha: [18, 45], fo: [73, 46], ab: 1 },
        { hip: [52, 52.4], t: 167, ha: [18, 45.5], fo: [73, 46.5], ab: 1 }],
    ms: 1500,
  },
  'flexões com pausa em baixo': null, // igual às flexões, com pausa em baixo (ver abaixo)
  'agachamento com mochila': {
    pack: true,
    f: [{ hip: [50, 34], t: -90, ha: [56, 22], fo: [50, 56], fo2: [51, 56], ab: 1 },
        { hip: [42, 46], t: -62, ha: [57, 35], fo: [50, 56], fo2: [51, 56], ab: 1 }],
    ms: [1800, 1000], hold: [300, 200],
  },
  'elevação de gémeos a uma perna': {
    props: STEP,
    f: [{ hip: [52, 29.5], t: -90, ha: [55, 40], fo: [52, 51.5], to: [56, 50], fo2: [44, 40], lb2: 1 },
        { hip: [53, 24.5], t: -90, ha: [56, 35], fo: [53, 46.5], to: [56.5, 50], fo2: [45, 35], lb2: 1 }],
    ms: 900, hold: [200, 500],
  },
  'superman': {
    f: [{ hip: [52, 53], t: 180, ha: [17, 54], fo: [74, 55], ab: 1 },
        { hip: [52, 53], t: 187, ha: [17, 46], fo: [73, 48], ab: 1, hd: 8 }],
    ms: 1000, hold: [200, 700],
  },

  // ---------------- mobilidade ----------------
  'gato-vaca': {
    f: [{ hip: [40, 44], t: -15.5, ha: [58, 56], fo: [29, 56], to: [26, 56], lb: 1, c: -5, hd: 55, ab: 1 },
        { hip: [40, 44], t: -15.5, ha: [58, 56], fo: [29, 56], to: [26, 56], lb: 1, c: 4, hd: -35, ab: 1 }],
    ms: 1800, hold: [400, 400],
  },
  '90/90 de anca': {
    f: [{ hip: [50, 52], t: -90, ha: [40, 54], fo: [63, 55], fo2: [57, 55], lb: -1, lb2: -1, ab: 1 },
        { hip: [50, 52], t: -90, ha: [40, 54], fo: [37, 55], fo2: [43, 55], lb: 1, lb2: 1, ab: 1 }],
    ms: 1400, hold: [400, 400],
  },
  'couch stretch': {
    props: WALL(14),
    f: [{ hip: [40, 45], t: -90, ha: [44, 40], fo: [58, 56], fo2: [24, 46], to2: [20, 44], lb2: -1 },
        { hip: [42, 46], t: -98, ha: [44, 41], fo: [58, 56], fo2: [24, 46], to2: [20, 44], lb2: -1 }],
    ms: 2000, hold: [500, 1200],
  },
  "world's greatest stretch": {
    f: [{ hip: [42, 45], t: -25, ha: [56, 55], ha2: [50, 56], fo: [60, 56], fo2: [24, 56], lb2: 1, ab: 1 },
        { hip: [42, 45], t: -40, ha: [50, 14], ha2: [52, 56], fo: [60, 56], fo2: [24, 56], lb2: 1, ab: -1, hd: -40 }],
    ms: 1400, hold: [500, 700],
  },
  'agachamento profundo parado': {
    f: [{ hip: [44, 50], t: -72, ha: [57, 40], fo: [52, 56], fo2: [53, 56], ab: -1 },
        { hip: [44, 50.4], t: -73, ha: [57, 40.4], fo: [52, 56], fo2: [53, 56], ab: -1 }],
    ms: 1800,
  },
  'posterior da coxa com toalha': {
    towelFoot: true,
    f: [{ hip: [50, 53], t: 180, ha: [43, 40], fo: [56, 32], fo2: [72, 55], lb: 1, ab: -1 },
        { hip: [50, 53], t: 180, ha: [41, 42], fo: [50, 32], fo2: [72, 55], lb: 1, ab: -1 }],
    ms: 1800, hold: [400, 1000],
  },
  'joelho à parede': {
    props: WALL(76),
    f: [{ hip: [46, 44], t: -90, ha: [76, 30], fo: [64, 56], fo2: [32, 56], lb: -1, lb2: 1, ab: -1 },
        { hip: [52, 43], t: -85, ha: [76, 30], fo: [64, 56], fo2: [35, 56], lb: -1, lb2: 1, ab: -1 }],
    ms: 1000, hold: [300, 500],
  },
  'wall angels': { // de frente, encostado à parede
    props: rect(30, 2, 40, FLOOR - 2, 'wallbg'),
    f: [{ hip: [50, 34], t: -90, ha: [40, 8], ha2: [60, 8], fo: [46, 56], fo2: [54, 56], ab: -1, ab2: 1, lb: 1, lb2: -1 },
        { hip: [50, 34], t: -90, ha: [46, 0], ha2: [54, 0], fo: [46, 56], fo2: [54, 56], ab: -1, ab2: 1, lb: 1, lb2: -1 }],
    ms: 1500, hold: [300, 300],
  },
  'rotação torácica': {
    f: [{ hip: [50, 50], t: 180, ha: [48, 54], ha2: [48, 54], fo: [62, 44], lb: 1, ab: -1, c: 0 },
        { hip: [50, 50], t: 180, ha: [20, 44], ha2: [48, 54], fo: [62, 44], lb: 1, ab: 1, hd: -40 }],
    ms: 1800, hold: [400, 800],
  },
  'alongamento do peito na porta': {
    props: rect(60, 2, 4, FLOOR - 2, 'wall'),
    f: [{ hip: [48, 34], t: -90, ha: [60, 8], fo: [48, 56], fo2: [44, 56], ab: -1 },
        { hip: [52, 34], t: -80, ha: [60, 8], fo: [50, 56], fo2: [44, 56], ab: -1 }],
    ms: 1600, hold: [400, 1200],
  },
  'thread the needle': {
    f: [{ hip: [40, 44], t: -15.5, ha: [58, 56], ha2: [56, 22], fo: [29, 56], to: [26, 56], lb: 1, ab: 1, ab2: -1 },
        { hip: [40, 45], t: 0, ha: [58, 56], ha2: [32, 54], fo: [29, 56], to: [26, 56], lb: 1, ab: 1, ab2: 1, hd: 60 }],
    ms: 1500, hold: [300, 900],
  },
  'chin tucks': {
    f: [{ hip: [50, 34], t: -90, ha: [52, 52], fo: [50, 56], fo2: [50, 56], hx: 1.5 },
        { hip: [50, 34], t: -90, ha: [52, 52], fo: [50, 56], fo2: [50, 56], hx: -2.5 }],
    ms: 700, hold: [400, 1200],
  },
  'y-t-w deitado de barriga': {
    f: [{ hip: [52, 53], t: 180, ha: [17, 47], fo: [74, 55], ab: 1, hd: 5 },
        { hip: [52, 53], t: 180, ha: [34, 38], fo: [74, 55], ab: 1, hd: 5 },
        { hip: [52, 53], t: 180, ha: [36, 47], fo: [74, 55], ab: -1, hd: 5 }],
    ms: 900, hold: [600, 600, 600],
  },
  'posição da criança com alcance lateral': {
    f: [{ hip: [36, 47], t: 20, ha: [70, 56], fo: [34, 56], to: [30, 56], lb: -1, ab: 1, hd: 0 },
        { hip: [36, 47], t: 22, ha: [68, 50], fo: [34, 56], to: [30, 56], lb: -1, ab: 1, hd: 0 }],
    ms: 1800, hold: [600, 1000],
  },
  'extensão torácica na cadeira': {
    props: CHAIR(38, 40) + rect(37, 24, 2.5, 18),
    f: [{ hip: [46, 38], t: -90, ha: [45, 12], fo: [59, 56], ab: -1 },
        { hip: [46, 38], t: -112, ha: [37, 14], fo: [59, 56], ab: -1, c: -2, hd: -25 }],
    ms: 1500, hold: [300, 900],
  },
  'posição da criança': {
    f: [{ hip: [36, 47], t: 20, ha: [70, 56], fo: [34, 56], to: [30, 56], lb: -1, ab: 1, hd: 0 },
        { hip: [36, 46.6], t: 19, ha: [70, 56], fo: [34, 56], to: [30, 56], lb: -1, ab: 1, hd: 0 }],
    ms: 2200,
  },
  'torção deitado': {
    f: [{ hip: [52, 53], t: 180, ha: [34, 56], fo: [62, 44], lb: 1, ab: 1 },
        { hip: [52, 53], t: 180, ha: [34, 56], fo: [66, 55], lb: 1, ab: 1, hd: 30 }],
    ms: 1800, hold: [400, 1200],
  },
  'pernas na parede': {
    props: WALL(80),
    f: [{ hip: [76, 53], t: 180, ha: [60, 55], fo: [78, 31], to: [80, 28], ab: 1 },
        { hip: [76, 53.3], t: 180, ha: [60, 55], fo: [78, 31.3], to: [80, 28.3], ab: 1 }],
    ms: 2500,
  },
};
POSES['flexões com pausa em baixo'] = { ...POSES['flexões'], hold: [300, 1600] };

// Nomes do plano → animação
const ALIAS = {
  'remo invertido debaixo da mesa': 'remo invertido',
  'pike push-ups (ombros)': 'pike push-ups',
  'remo com toalha na porta': 'remo com toalha',
  'remo com toalha a um braço': 'remo com toalha',
  'remo com mochila': 'remo curvado com mochila',
  'dips entre duas cadeiras': 'dips',
  'flexões com pausa': 'flexões com pausa em baixo',
  'elevação de gémeos': 'elevação de gémeos a uma perna',
  'prancha (s)': 'prancha', 'prancha lateral (s)': 'prancha lateral', 'hollow hold (s)': 'hollow hold',
  'corrida': 'corrida leve',
  '90/90 de anca (trocas)': '90/90 de anca',
  'couch stretch (flexor da anca)': 'couch stretch',
  'joelho à parede (tornozelo)': 'joelho à parede',
  'rotação torácica (livro aberto)': 'rotação torácica',
  'agachamento profundo': 'agachamento profundo parado',
};

export function animKey(name) {
  const n = String(name || '').trim().toLowerCase();
  const k = POSES[n] ? n : ALIAS[n];
  return k && POSES[k] ? k : null;
}
export function hasAnim(name) { return !!animKey(name); }
export const ANIM_NAMES = Object.keys(POSES);

function frameAt(spec, tms) {
  const n = spec.f.length;
  const ms = (i) => Array.isArray(spec.ms) ? spec.ms[i % spec.ms.length] : spec.ms;
  const hold = (i) => spec.hold ? spec.hold[i % spec.hold.length] : 0;
  let total = 0; for (let i = 0; i < n; i++) total += hold(i) + ms(i);
  let t = tms % total;
  for (let i = 0; i < n; i++) {
    if (t < hold(i)) return full(spec.f[i]);
    t -= hold(i);
    if (t < ms(i)) { const k = t / ms(i); const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; return mix(full(spec.f[i]), full(spec.f[(i + 1) % n]), e); }
    t -= ms(i);
  }
  return full(spec.f[0]);
}

function drawFrame(spec, tms) {
  const p = frameAt(spec, tms);
  return figure(p, { towel: spec.towel, towelFoot: spec.towelFoot, pack: spec.pack });
}

export function animSVG(name, frame = 0) {
  const k = animKey(name);
  if (!k) return '';
  const spec = POSES[k];
  const p = full(spec.f[frame] || spec.f[0]);
  return `<svg class="anim" viewBox="0 0 100 60" data-anim="${k}" role="img" aria-label="Boneco a fazer ${k}">
    <line x1="2" y1="${FLOOR + 0.8}" x2="98" y2="${FLOOR + 0.8}" class="floor"/>${spec.props || ''}<g class="fig">${figure(p, { towel: spec.towel, towelFoot: spec.towelFoot, pack: spec.pack })}</g></svg>`;
}

// Anima os bonecos que estão visíveis; para quando o painel fecha. Respeita "reduzir movimento".
const running = new Set();
let raf = null;
function tick(now) {
  for (const svg of running) {
    if (!svg.isConnected || !svg.closest('details')?.open) { running.delete(svg); continue; }
    const spec = POSES[svg.dataset.anim];
    svg.querySelector('.fig').innerHTML = drawFrame(spec, now - (svg._t0 || (svg._t0 = now)));
  }
  raf = running.size ? requestAnimationFrame(tick) : null;
}
export function wireAnims(root) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('details.how').forEach(d => {
    const go = () => {
      if (!d.open || reduce) return;
      d.querySelectorAll('svg.anim').forEach(s => { s._t0 = 0; running.add(s); });
      if (!raf) raf = requestAnimationFrame(tick);
    };
    d.addEventListener('toggle', go);
    go();
  });
}

// Painel "Ver como se faz": boneco + link para vídeos.
export function howTo(name, label = 'Ver como se faz') {
  const k = animKey(name);
  const q = encodeURIComponent(`${name.replace(/\s*\(.*?\)\s*/g, ' ').trim()} exercício como fazer`);
  return `<details class="how" data-how="${k || name}"><summary>${label}</summary>${k ? animSVG(name) : ''}
    <a class="yt" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">Ver vídeos no YouTube</a></details>`;
}
