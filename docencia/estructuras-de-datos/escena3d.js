/*
 * escena3d.js · Mundo 3D de «O(livo)» (contrato 3D v2)
 * Estructuras de Datos · Universidad de Jaén · curso 2026/27
 *
 * Maqueta low-poly en estilo Kenney de la cooperativa (campo → báscula → patio → almazara →
 * bodega → depósitos → mercado). Reproduce los eventos del motor del juego, muestra el mapa
 * de lugares y superpone la vista de datos (rayos X) con la estructura viva de cada eslabón.
 * Modelos 3D: Kenney (www.kenney.nl), CC0, servidos desde vendor/modelos/. Lo que no tiene
 * equivalente en los kits (olivos, tolvas, báscula, tuberías, depósitos) se genera por código
 * con la misma familia de formas. Sin red: todo se sirve desde la carpeta de la web.
 * Requiere el importmap de «three» en la página (los addons lo importan por nombre).
 *
 * API (window.Escena3D): ver JUEGO.md, «Escena 3D» y «Contrato 3D v2».
 */
import * as THREE from './vendor/three/three.module.js';
import { SimplexNoise } from './vendor/three/addons/math/SimplexNoise.js';
import { mergeGeometries } from './vendor/three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { GTAOPass } from './vendor/three/addons/postprocessing/GTAOPass.js';

/* ================================================================== */
/* Paleta, utilidades                                                  */
/* ================================================================== */
const P = {
  uja: '#006d38', uja2: '#1a936f', ujaClaro: '#9cc7a8', tinta: '#1f2320', gris: '#4c4345', papel2: '#f4f5f2',
  marco: '#c9cec6', error: '#9b3a26',
  tierraA: '#b98b5e', tierraB: '#9c6b43', grava: '#cbc7bf', solera: '#cfcac2', hormigon: '#bfbab0',
  hojaA: '#56693a', hojaB: '#6d7e43', tronco: '#6a5643', nave: '#ece6da', chapa: '#43574a', teja: '#a65b3c',
  puerta: '#4b4842', acero: '#d3d8da', tractor: '#3d6a48', remolque: '#8b8f88', rueda: '#262422', cristal: '#a9c7d1',
  vuelo: '#2f2838', suelo: '#57463a', degradado: '#9a6a35', botella: '#4f8a3a', aceite: '#b5a51a',
  palet: '#c7a978', cajon: '#d7d2c6', orujo: '#4a3526', hueso: '#cfb28c', polvo: '#d6bf9b', humo: '#efece7',
  parcela: '#a77a4c', parcelaEx: '#f4d27a'
};
const CATEGORIAS = {
  lampante: { nombre: 'Lampante', color: '#8a5a2b', escala: [1.3, 0.78, 1.3] },
  virgen: { nombre: 'Virgen', color: '#b59a26', escala: [1, 1, 1] },
  virgen_extra: { nombre: 'Virgen extra', color: '#5d8c1f', escala: [0.92, 1.12, 0.92] }
};
function catNorm(c) {
  const s = String(c || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (s.startsWith('virgen_extra') || s === 've' || s === 'extra') return 'virgen_extra';
  if (s.startsWith('virgen') || s === 'v') return 'virgen';
  if (s.startsWith('lamp') || s === 'l') return 'lampante';
  return null;
}
const FASES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'final'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const suave = (t) => t * t * (3 - 2 * t);
const inOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const fmt = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const fmt1 = new Intl.NumberFormat('es-ES', { useGrouping: 'always', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const col = (h) => new THREE.Color(h);
const C_ = {};
const cc = (h) => C_[h] || (C_[h] = col(h));
const escHTML = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function numId(id, n) {
  if (id == null) return 0;
  const s = String(id), m = s.match(/(\d+)\s*$/);
  if (m) return parseInt(m[1].slice(-9), 10) % n;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % n;
}
function corto(id) { const s = String(id == null ? '' : id), m = s.match(/(\d+)\s*$/); return m ? m[1].slice(-4) : s.slice(-5); }
function hhmm(t) {
  t = Math.max(0, Math.round(t));
  return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function hayWebGL2() {
  try {
    const c = document.createElement('canvas');
    const gl = window.WebGL2RenderingContext && c.getContext('webgl2');
    if (gl) { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    return !!gl;
  } catch (e) { return false; }
}
const ordinal = (n) => n + '.º';
/* El sistema puede pedir menos movimiento (accesibilidad, escritorio remoto). Se respeta salvo que se active en el juego. */
const CLAVE_MOV = 'olivo-movimiento';
function movForzado() { try { return localStorage.getItem(CLAVE_MOV) === '1'; } catch (e) { return false; } }
function quiereReducido() { return !!(S.mq && S.mq.matches) && !movForzado(); }
function hash01(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/* ================================================================== */
/* Disposición de la maqueta                                           */
/* ================================================================== */
const L = {
  spawnX: -112, colaX0: -24, sepCola: 6.4, basculaX: -14, recepX: -30,
  carriles: { 1: [7], 2: [4, 10] },
  basculasZ: { 1: [7], 2: [4, 10], 3: [1.5, 7, 12.5] },
  patio: { x: -4, z: 0 },
  tolvas: [[19, -1], [19, 3.5], [19, 8], [19, 12.5]],
  nave: { x: 32, z: 5.5, w: 14, d: 17, h: 7 },
  botellas: { x0: 26.2, z: 21, filas: 3, cols: 16, dx: 0.78 },
  dep: { x0: 48, dx: 4.4, z: [-3, 4, 11], n: 24, porFila: 8 },
  muelle: { x: 96, z: 6 },
  archivo: { x: 96, z: -13, filas: 4, cols: 8 },
  campo: { x0: -92, z0: -64, w: 42, d: 28, cols: 13, filas: 8, ukm: 7 },
  recinto: { x0: -42, x1: 110, z0: -28, z1: 31 }
};
const NPAR = L.campo.cols * L.campo.filas;
const NBOT = L.botellas.filas * L.botellas.cols;
const NCAJ = L.archivo.filas * L.archivo.cols;
const NDEP = L.dep.n;

function posDeposito(k) {
  const f = Math.floor(k / L.dep.porFila), c = k % L.dep.porFila;
  return new THREE.Vector3(L.dep.x0 + c * L.dep.dx, 0, L.dep.z[f]);
}
function posParcela(k) {
  const c = k % L.campo.cols, f = Math.floor(k / L.campo.cols);
  const cw = L.campo.w / L.campo.cols, cd = L.campo.d / L.campo.filas;
  const jx = ((k * 37) % 11) / 11 - 0.5, jz = ((k * 53) % 13) / 13 - 0.5;
  return new THREE.Vector3(L.campo.x0 + (c + 0.5) * cw + jx * 0.6, 0, L.campo.z0 + (f + 0.5) * cd + jz * 0.6);
}
const kmAPos = (x, y) => new THREE.Vector3(L.campo.x0 + x * L.campo.ukm, 0, L.campo.z0 + y * L.campo.ukm);
function posBotella(k) {
  const B = L.botellas, f = Math.floor(k / B.cols), c = k % B.cols;
  return new THREE.Vector3(B.x0 + c * B.dx, 0.56 + f * 1.25, B.z);
}
function posCajon(k) {
  const A = L.archivo, f = Math.floor(k / A.cols), c = k % A.cols;
  return new THREE.Vector3(A.x - 4.9 + c * 1.4, 0.75 + f * 1.25, A.z);
}
/* Depósito a partir del nombre del motor ('D-07') o del formato antiguo ('D3'); -1 si no lo es */
function idDeposito(s) {
  if (s == null) return -1;
  const m = String(s).match(/^d(?:ep)?-?0*(\d+)$/i);
  return m ? (parseInt(m[1], 10) - 1 + NDEP * 8) % NDEP : -1;
}
const ARISTAS_DEP = (() => {
  const r = [];
  for (let f = 0; f < 3; f++) for (let c = 0; c < 7; c++) r.push([f * 8 + c, f * 8 + c + 1]);
  for (let c = 0; c < 8; c += 2) { r.push([c, c + 8]); r.push([c + 9, c + 17]); }
  return r;
})();

/* Encuadres: objetivo, distancia, acimut y ángulo polar (desde la vertical) */
const VISTAS = {
  AB: { t: [-31, 2, 5], d: 30, az: -0.55, po: 1.06 },
  B: { t: [-28.5, 2.8, 1.5], d: 29, az: -0.3, po: 0.86 },   // el registro: la hilera de cajones (la lista) en primer plano
  C: { t: [-11, 2, 6], d: 58, az: 0.12, po: 0.98 },   // ronda 1: la cola de tractores entra en cuadro (es la estructura)
  D: { t: [29, 14.8, 6], d: 60, az: -0.62, po: 1.08 },   // ronda 5: franja libre arriba para el montículo y el AVL
  DM: { t: [8.6, 2, 7.2], d: 44, az: -0.16, po: 0.92 },   // D sin la vista de datos: la carretilla y las tolvas trabajando
  FV: { t: [72, 6, -2], d: 72, az: 0.1, po: 0.76 },
  DMV: { t: [4, 2, 5], d: 42, az: -0.1, po: 0.9 },
  E: { t: [33.2, 1, 23.8], d: 29.5, az: 0.04, po: 0.86 },   // ronda 4: casilleros y botellero enteros
  F: { t: [64, 6, -2], d: 58, az: 0.14, po: 0.78 },
  G: { t: [-71, 1, -53], d: 46, az: 0.12, po: 0.78 },
  H: { t: [96, 5.4, -9], d: 31, az: -0.2, po: 1.12 },
  TODO: { t: [22, 0, 3], d: 100, az: -0.12, po: 1.0 },
  MAPA: { t: [20, 0, -4], d: 150, az: 0.0, po: 1.2 }
};
const VISTA_FASE = { A: 'AB', B: 'B', C: 'C', D: 'D', E: 'E', F: 'F', G: 'G', H: 'H', final: 'TODO' };
const RECORRIDO = ['G', 'AB', 'C', 'D', 'E', 'F', 'H', 'TODO'];
const LUGARES = {
  campo: { nombre: 'Campo', rect: [-94, -66, -48, -34], vista: 'G', fase: 'G' },
  bascula: { nombre: 'Báscula', rect: [-50, -6, -10, 16], vista: 'AB', fase: 'C' },
  patio: { nombre: 'Patio', rect: [-10, -2, 14, 16], vista: 'C', fase: 'C' },
  almazara: { nombre: 'Almazara', rect: [15, -4, 40, 15], vista: 'D', fase: 'D' },
  bodega: { nombre: 'Bodega', rect: [24, 17, 41, 25], vista: 'E', fase: 'E' },
  depositos: { nombre: 'Depósitos', rect: [44, -7, 82, 15], vista: 'F', fase: 'F' },
  mercado: { nombre: 'Mercado', rect: [86, -18, 106, 18], vista: 'H', fase: 'H' }
};
const LUGAR_FASE = { A: 'bascula', B: 'bascula', C: 'patio', D: 'almazara', E: 'bodega', F: 'depositos', G: 'campo', H: 'mercado' };
/* letras de las fases de cada lugar, como en la lista A–H del panel */
const FASES_LUGAR = Object.keys(LUGAR_FASE).reduce((o, f) => { (o[LUGAR_FASE[f]] = o[LUGAR_FASE[f]] || []).push(f); return o; }, {});
function centroLugar(l) { const r = LUGARES[l].rect; return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2, Math.max(r[2] - r[0], r[3] - r[1]) / 2]; }
const TITULO = {
  A: 'Recepción: cuadre de socios', B: 'Recepción: registro de lotes', C: 'Báscula y patio',
  D: 'Almazara: orden de molienda', E: 'Bodega: trazabilidad de botellas', F: 'Depósitos y tuberías',
  G: 'Campo: focos de repilo', H: 'Mercado y archivo', final: 'Campaña completa'
};

/* ================================================================== */
/* Estilos (prefijo e3d-)                                              */
/* ================================================================== */
const CSS = `
.escena3d{margin:1.4rem 0}
.e3d{font-family:'Source Sans 3','Segoe UI',Arial,sans-serif;color:${P.tinta};border:1px solid ${P.marco};background:#fff}
.e3d-mont{position:relative;width:100%;height:100%;min-height:240px;overflow:hidden;font-family:'Source Sans 3','Segoe UI',Arial,sans-serif;color:${P.tinta};background:#e9e2d4}
.e3d-mont .e3d-escenario{position:absolute;inset:0;aspect-ratio:auto;min-height:0}
.e3d-barra{display:flex;flex-wrap:wrap;align-items:center;gap:.2rem 1rem;background:${P.papel2};padding:.3rem .85rem;border-bottom:1px solid #dfe2dc}
.e3d-grupo{display:flex;align-items:center;gap:.7rem}
.e3d-rot{font-size:14px;color:${P.gris}}
.e3d-btn{font:inherit;font-size:15px;line-height:1.2;background:none;border:0;padding:.3rem 0;min-height:2.1rem;min-width:1.6rem;color:${P.tinta};text-decoration:underline;text-decoration-color:${P.gris};text-decoration-thickness:1px;text-underline-offset:.28em;cursor:pointer}
.e3d-btn:hover{text-decoration-thickness:2px;text-decoration-color:${P.tinta}}
.e3d-btn[aria-pressed="true"]{font-weight:700;text-decoration-color:${P.uja};text-decoration-thickness:2px}
.e3d-btn--pri{background:${P.uja};color:#fff;text-decoration:none;padding:.3rem .85rem;border-radius:2px;font-weight:600;min-width:7.2rem}
.e3d-btn--pri:hover{background:#00552b}
.e3d-btn:disabled{opacity:.45;cursor:default}
.e3d :focus-visible,.e3d-mont :focus-visible{outline:2px solid ${P.uja};outline-offset:3px}
.e3d-reloj{margin-left:auto;display:flex;align-items:baseline;gap:.45rem}
.e3d-reloj b{font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;font-size:1.3rem;font-weight:600}
.e3d-escenario{position:relative;aspect-ratio:16/9;min-height:200px;background:#e9e2d4;overflow:hidden}
.e3d-escenario canvas,.e3d-escenario img.e3d-foto{display:block;width:100%;height:100%;touch-action:pan-y;object-fit:cover}
.e3d-mont .e3d-escenario canvas{touch-action:none}
.e3d-capa{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.e3d-ficha{position:absolute;left:0;top:0;width:min(288px,calc(100% - 24px));box-sizing:border-box;padding:8px 8px 12px 14px;background:#fffaf0;border:2px solid #cdb27c;border-radius:12px;box-shadow:0 4px 0 #cdb27c,0 10px 24px rgba(60,40,15,.22);color:${P.tinta};font-size:14.5px;line-height:1.4;z-index:3}
.e3d-ficha[hidden],.e3d-recentrar[hidden]{display:none}
.e3d-ficha-c{display:flex;align-items:center;gap:2px}.e3d-ficha-c b{flex:1;font-size:16px;line-height:1.25}
.e3d-ficha button{width:32px;height:32px;padding:0;border:0;border-radius:8px;background:none;color:${P.gris};cursor:pointer;display:grid;place-items:center}
.e3d-ficha button:hover{background:#f1e6cc;color:${P.tinta}}.e3d-ficha svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.e3d-ficha dl{margin:2px 6px 8px 0}.e3d-ficha dl div{display:flex;justify-content:space-between;gap:12px;padding:2px 0}.e3d-ficha dt{color:${P.gris}}.e3d-ficha dd{margin:0;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.e3d-ficha p{margin:0 6px 0 0;padding-top:8px;border-top:1px solid #e6d8b8}
.e3d-recentrar{position:absolute;transform:translateX(-50%);z-index:2;font:inherit;font-size:14px;font-weight:600;padding:7px 14px;border:2px solid #cdb27c;border-radius:10px;background:#fffaf0;box-shadow:0 3px 0 #cdb27c;color:${P.tinta};cursor:pointer;white-space:nowrap}
@media (pointer:coarse){.e3d-ficha button{width:44px;height:44px}.e3d-recentrar{min-height:44px}}
.e3d-etq{position:absolute;left:0;top:0;font-size:13px;line-height:1.25;background:rgba(255,255,255,.92);border:1px solid ${P.marco};padding:2px 7px;white-space:nowrap;color:${P.tinta};will-change:transform}
.e3d-etq .e3d-n{font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;font-size:12.5px}
.e3d-etq--uja{border-color:${P.uja};color:${P.uja};font-weight:600}
.e3d-etq--error{border-color:${P.error};color:${P.error};font-weight:600}
.e3d-etq--sec{color:${P.gris}}
.e3d-lugares{position:absolute;inset:0;pointer-events:none}
.e3d-lugar{position:absolute;left:0;top:0;pointer-events:auto;font:inherit;font-size:14px;font-weight:600;background:rgba(255,255,255,.92);border:1px solid ${P.marco};color:${P.tinta};padding:3px 9px;border-radius:2px;cursor:pointer;white-space:nowrap;transform:translate(-50%,-50%);opacity:.0;transition:opacity .2s}
.e3d-lugar.vis,.e3d-lugar:focus-visible,.e3d-lugar:hover{opacity:1}
.e3d-lugar.e3d-min{font-size:0!important;padding:3px!important;min-width:0!important}.e3d-lugar.e3d-min .e3d-lf{margin:0;font-size:12px}
.e3d-lugar small{font-weight:400;color:${P.gris};margin-left:.35em}
.e3d-lugar[data-estado="superado"]{border-color:${P.uja}}
.e3d-aviso{position:absolute;inset:0;display:grid;place-items:center;padding:1.2rem;text-align:center;background:${P.papel2};font-size:16px;line-height:1.45}
.e3d-aviso p{max-width:34em;margin:0}
.e3d-pie{padding:.55rem .85rem .7rem;border-top:1px solid #dfe2dc;display:grid;gap:.35rem}
.e3d-leyenda{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.2rem 1.1rem;font-size:14.5px;line-height:1.3}
.e3d-leyenda li{display:flex;align-items:center;gap:.4rem}
.e3d-leyenda svg{flex:none}
.e3d-estado{font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;font-size:13.5px;margin:0;color:${P.tinta}}
.e3d-ayuda{font-size:13px;color:${P.gris};margin:0}
.e3d-oculto{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.e3d-carga{position:absolute;inset:0;z-index:4;display:grid;place-items:center;background:linear-gradient(180deg,#bcd6e6 0%,#e9e1cf 62%,#cfae82 100%);transition:opacity .5s ease}
.e3d-carga.fuera{opacity:0;pointer-events:none}
.e3d-carga-c{display:grid;gap:.7rem;justify-items:center;padding:1.1rem 1.6rem;background:rgba(255,255,255,.86);border-radius:14px;box-shadow:0 6px 0 rgba(31,35,32,.12)}
.e3d-carga-t{margin:0;font-size:18px;font-weight:600;color:${P.tinta}}
.e3d-carga-t b{font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;font-weight:600;color:${P.uja}}
.e3d-carga-b{width:min(320px,60vw);height:12px;border-radius:6px;background:#e3e0d6;overflow:hidden}
.e3d-carga-b i{display:block;height:100%;background:${P.uja};border-radius:6px;transform-origin:left;transform:scaleX(0);transition:transform .25s ease}
@media (prefers-reduced-motion:reduce){.e3d-carga,.e3d-carga-b i{transition:none}}
@media (pointer:coarse){.e3d-lugar{min-height:42px;min-width:48px;padding:8px 12px!important}}
@media (max-width:520px){.e3d .e3d-escenario{aspect-ratio:4/3}.e3d-etq{font-size:11px;padding:1px 5px}.e3d-etq .e3d-n{font-size:10.5px}.e3d-lugar{font-size:12px;padding:2px 6px}.e3d-barra{padding:.25rem .6rem;gap:.1rem .8rem}.e3d-btn--pri{min-width:6.4rem}.e3d-leyenda{font-size:13.5px}}
`;
function inyectarCSS() {
  if (document.getElementById('e3d-estilos')) return;
  const s = document.createElement('style');
  s.id = 'e3d-estilos';
  s.textContent = CSS;
  document.head.appendChild(s);
}

/* Iconos de leyenda: la forma acompaña siempre al color */
function icono(tipo, c) {
  const s = (inner) => `<svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">${inner}</svg>`;
  const t = P.tinta;
  switch (tipo) {
    case 'tractor': return s(`<rect x="9" y="4" width="10" height="7" fill="${c}"/><rect x="2" y="6" width="7" height="5" fill="${P.remolque}"/><circle cx="16" cy="12" r="3" fill="${P.rueda}"/>`);
    case 'pico': return s(`<polygon points="4,14 12,3 20,14" fill="${c}"/>`);
    case 'plana': return s(`<rect x="3" y="8" width="18" height="5" fill="${c}"/>`);
    case 'viejo': return s(`<polygon points="2,14 8,8 16,8 22,14" fill="${c}"/>`);
    case 'bascula': return s(`<rect x="2" y="9" width="20" height="4" fill="${c}" stroke="${t}"/><rect x="18" y="2" width="3" height="7" fill="${t}"/>`);
    case 'cubo': return s(`<rect x="7" y="3" width="10" height="10" fill="${c}"/>`);
    case 'losa': return s(`<rect x="3" y="8" width="18" height="5" fill="${c}" stroke="${t}" stroke-width=".8"/>`);
    case 'tolva': return s(`<polygon points="3,2 21,2 14,11 10,11" fill="${c}" stroke="${t}" stroke-width=".7"/><rect x="10.5" y="11" width="3" height="4" fill="${t}"/>`);
    case 'botella': return s(`<rect x="9" y="6" width="6" height="9" fill="${c}" stroke="${t}" stroke-width=".7"/><rect x="10.8" y="1" width="2.4" height="5" fill="${c}" stroke="${t}" stroke-width=".7"/>`);
    case 'botellaAro': return s(`<rect x="9" y="6" width="6" height="9" fill="${c}"/><rect x="10.8" y="2" width="2.4" height="4" fill="${c}"/><ellipse cx="12" cy="2" rx="6" ry="1.6" fill="none" stroke="${P.uja}" stroke-width="1.5"/>`);
    case 'anillo': return s(`<rect x="7" y="5" width="10" height="10" fill="${c}"/><ellipse cx="12" cy="3.5" rx="7" ry="2" fill="none" stroke="${P.uja}" stroke-width="2"/>`);
    case 'aspa': return s(`<rect x="7" y="5" width="10" height="10" fill="${c}"/><path d="M6 1 L18 9 M18 1 L6 9" stroke="${t}" stroke-width="2.4"/>`);
    case 'nivel': return s(`<rect x="7" y="1" width="10" height="14" fill="${P.acero}" stroke="${t}" stroke-width=".7"/><rect x="7" y="8" width="10" height="2" fill="${c}"/>`);
    case 'tuberia': return s(`<line x1="1" y1="8" x2="23" y2="8" stroke="${c}" stroke-width="4"/>`);
    case 'foco': return s(`<polygon points="12,2 21,14 3,14" fill="${c}"/><rect x="11" y="6" width="2" height="4" fill="#fff"/><rect x="11" y="11" width="2" height="2" fill="#fff"/>`);
    case 'parcela': return s(`<rect x="4" y="5" width="16" height="8" fill="${c}" stroke="${t}" stroke-width=".6"/>`);
    case 'bandera': return s(`<rect x="7" y="2" width="1.6" height="13" fill="${t}"/><polygon points="8.6,2 18,5 8.6,8" fill="${c}"/>`);
    case 'circulo': return s(`<circle cx="12" cy="8" r="6.5" fill="none" stroke="${c}" stroke-width="2"/>`);
    case 'malla': return s(`<path d="M2 3H22M2 8H22M2 13H22M6 1V15M12 1V15M18 1V15" stroke="${c}" stroke-width="1" stroke-dasharray="2 1.5"/>`);
    case 'cajon': return s(`<rect x="3" y="3" width="18" height="10" fill="${c}" stroke="${t}" stroke-width=".8"/><rect x="10" y="7" width="4" height="1.6" fill="${t}"/>`);
    case 'palet': return s(`<rect x="4" y="4" width="16" height="8" fill="${c}"/><rect x="4" y="12" width="16" height="2" fill="${P.tronco}"/>`);
    case 'pantalla': return s(`<rect x="2" y="2" width="20" height="11" fill="#fff" stroke="${t}"/><path d="M5 5H17M5 8H14M5 11H16" stroke="${t}" stroke-width="1"/>`);
    case 'perdido': return s(`<rect x="3" y="3" width="10" height="10" fill="none" stroke="${t}"/><path d="M4 4 L12 12 M12 4 L4 12" stroke="${c}" stroke-width="2"/>`);
    case 'holo': return s(`<rect x="5" y="3" width="14" height="9" fill="${c}" fill-opacity=".35" stroke="${c}"/><path d="M19 7.5H23" stroke="${t}"/>`);
    default: return s(`<rect x="6" y="4" width="12" height="8" fill="${c}"/>`);
  }
}

/* ================================================================== */
/* Estado del módulo                                                   */
/* ================================================================== */
const S = {
  listo: false, sinWebGL: false, renderer: null, escena: null, camara: null, M: null,
  fase: null, eventos: [], eventosOriginales: [], dec: {}, cont: null, ui: null, desocultados: new Set(), uis: new Map(),
  montado: null, modo: 'fase', estadosMapa: {}, cbLugar: null, hover: null, irA: null, onTick: null, ultimoTick: -1,
  t0: 0, t1: 1, simT: 0, idx: 0, rate: 10, play: false, vel: 1, fin: false,
  reducido: false, movil: false, visible: true, docVisible: true, raf: 0, ultimo: 0, sucio: true,
  vista: null, trans: null, celeb: null, general: false, usuario: { az: 0, po: 0, zoom: 1 }, puntero: new Map(),
  io: null, ro: null, mq: null, margen: { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 }, fps: 0, cuentaF: 0, marcaF: 0, ultimoAria: 0, D: null, post: null
};
const U_TIEMPO = { value: 0 };

/* ================================================================== */
/* Detalle a 4K: materiales PBR con texturas y relieve hechos por código */
/* ================================================================== */
/* nivel 0: móvil o equipo sin GPU (materiales planos de siempre); 1: gráfica modesta (1024 px); 2: ordenador capaz (2048 px).
   Se puede forzar con ?detalle=0, 1 o 2 en la dirección. */
const CAPA = { liso: 0, hormigon: 1, tierra: 2, pintura: 3, acero: 4, teja: 5, madera: 6, goma: 7, cal: 8, hoja: 9, ondulada: 10, grano: 11 };
const DET = { nivel: 0, rt: null, env: null, tex: { value: null } };
const SEG = (poco, mucho) => (DET.nivel ? mucho : poco);
function elegirDetalle(r) {
  const q = /[?&]detalle=([012])/.exec(location.search); if (q) return +q[1];
  if (S.movil) return 0;
  let n = ''; try { const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); n = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; } catch (e) { /* sin datos: se supone capaz */ }
  if (/swiftshader|llvmpipe|basic render|software/i.test(n)) return 0;
  return /intel|uhd|iris|mali|adreno/i.test(n) || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) < 4 ? 1 : 2;
}
const CAPA_COL = new Map();
/* Material que sugiere cada color: gris = acero, pardo = madera, verde apagado = hoja, resto = pintura */
function capaDe(h) {
  const k = h && h.isColor ? '#' + h.getHexString() : String(h || '#ffffff').toLowerCase();
  if (CAPA_COL.has(k)) return CAPA_COL.get(k);
  const fijas = { [P.hormigon]: 1, '#cfc8bb': 1, '#e8e3da': 1, '#dcd5ca': 1, '#b9bec0': 4, [P.teja]: 5, [GUION.teja]: 5, '#f4f1ea': 8, '#efe9de': 8, '#e9e3d6': 8, [P.nave]: 8, '#2a2a2e': 7, [P.rueda]: 7, [P.chapa]: 10, '#b07d52': 2, [P.orujo]: 11, [P.hueso]: 11, [P.vuelo]: 11, [P.suelo]: 11 };
  let v = fijas[k];
  if (v === undefined) {
    const o = {}; cc(k).getHSL(o, THREE.SRGBColorSpace); const g = o.h * 360;
    v = o.l > 0.9 ? 0 : o.s < 0.16 ? (o.l < 0.2 ? 3 : 4) : g >= 14 && g <= 48 && o.s < 0.62 && o.l < 0.74 ? 6 : g > 48 && g < 100 && o.s < 0.5 && o.l < 0.62 ? 9 : 3;
  }
  CAPA_COL.set(k, v); return v;
}
const GLSL_CAPAS = `
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); vec2 a = mod(i, per), b = mod(i + 1., per);
  return mix(mix(h1(a), h1(vec2(b.x, a.y)), f.x), mix(h1(vec2(a.x, b.y)), h1(b), f.x), f.y); }
float fb(vec2 uv, float n){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vn(uv * n, vec2(n)); n *= 2.; a *= .5; } return s / .9375; }
vec3 vor(vec2 p, float per){ vec2 i = floor(p), f = fract(p); vec3 m = vec3(9.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), c = mod(i + o, per); vec2 d = o + .15 + .7 * vec2(h1(c + 3.1), h1(c + 17.7)) - f; float l = length(d); if (l < m.x) m = vec3(l, h1(c + 41.3), h1(c + 7.9)); } return m; }
vec3 vorE(vec2 p, float per){ vec2 i = floor(p), f = fract(p); vec3 m = vec3(9.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), c = mod(i + o, per); vec2 d = o + .2 + .6 * vec2(h1(c + 3.1), h1(c + 17.7)) - f; float a = h1(c + 5.5) * 3.14; d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d; float l = length(d * vec2(.62, 1.7)); if (l < m.x) m = vec3(l, h1(c + 41.3), h1(c + 7.9)); } return m; }
/* altura en metros, brillo relativo y rugosidad relativa de cada material */
vec3 capa(int k, vec2 uv){ vec3 res = vec3(0.);
  uv = fract(uv);
  if (k == 1) { float f = fb(uv, 6.), g = fb(uv, 128.); vec3 v = vor(uv * 110., 110.); float p = smoothstep(.24, .1, v.x) * step(.8, v.y), ma = smoothstep(.5, .72, fb(uv + .37, 5.));
    vec3 gr = vor(uv * 40., 40.); float gri = smoothstep(.06, .0, abs(fb(uv + .11, 4.) - .5) * 1.2) * smoothstep(.45, .62, fb(uv, 3.));
    res = vec3(.008 * g - .014 * p - .006 * gri, .88 + .2 * f + .14 * (g - .5) - .3 * p - .13 * ma - .16 * gri + .04 * (gr.y - .5), 1. - .25 * ma); }
  else if (k == 2) { vec3 v = vor(uv * 64., 64.), w = vor(uv * 22., 22.); float a = smoothstep(.42, .16, v.x) * step(.66, v.y), b = smoothstep(.34, .1, w.x) * step(.84, w.y), g = fb(uv, 160.), f = fb(uv, 9.);
    res = vec3(.05 * fb(uv, 14.) + .022 * a + .06 * b + .012 * g, .83 + .24 * f + .24 * (g - .5) + a * (v.z - .3) * .42 + b * (.1 + .25 * w.z) - .12 * smoothstep(.5, .75, w.x) , 1.); }
  else if (k == 3) { float s = smoothstep(.93, 1., vn(uv * vec2(5., 180.), vec2(5., 180.))) * smoothstep(.55, .7, fb(uv, 7.)), m = fb(uv, 5.), pol = smoothstep(.5, .8, fb(uv + .3, 12.));
    res = vec3(.0003 * fb(uv, 48.) - .001 * s, .95 + .09 * m - .16 * s - .06 * pol, .8 + .5 * pol); }
  else if (k == 4) { float br = vn(uv * vec2(5., 620.), vec2(5., 620.)), d = abs(uv.y - .5) * 2., dx = abs(uv.x - .5) * 2.; float w = exp(-d * d / .00025) * (.65 + .35 * sin(uv.x * 6.2832 * 90.)), wx = exp(-dx * dx / .00025) * (.65 + .35 * sin(uv.y * 6.2832 * 90.));
    vec2 q = vec2(fract(uv.x * 16.) - .5, (d - .085) * 8.); float rv = smoothstep(.22, .1, length(q)); float ch = h1(floor(uv * 2.) + 2.), m = fb(uv, 7.);
    res = vec3(.0003 * br + .007 * max(w, wx) + .012 * rv, .93 + .06 * br + .09 * (m - .5) + .05 * (ch - .5) - .16 * exp(-d * d / .0012) - .14 * exp(-dx * dx / .0012) + .08 * rv - .12 * smoothstep(.4, .25, length(q)) * (1. - rv), .8 + .5 * m); }
  else if (k == 5) { vec2 t = uv * vec2(9., 5.); float f = floor(t.y); float u = fract(t.x) - .5, c = sqrt(max(0., 1. - 4. * u * u)), v = fract(t.y), id = h1(vec2(floor(t.x), f) + 3.);
    res = vec3(.075 * c + .03 * (1. - v), (.62 + .42 * c) * (.84 + .34 * id) * mix(.72, 1., smoothstep(0., .12, v)) + .1 * (fb(uv, 60.) - .5), 1.); }
  else if (k == 6) { float n = floor(uv.y * 8.), v = fract(uv.y * 8.), id = h1(vec2(n, 4.)); float gr = vn(vec2(uv.x * 6. + id * 6., uv.y * 260.), vec2(6., 260.)), g2 = vn(vec2(uv.x * 3., uv.y * 64. + 2. * vn(uv * 5., vec2(5.))), vec2(3., 64.)); float j = smoothstep(0., .06, v) * smoothstep(1., .94, v);
    res = vec3(.008 * j + .002 * gr, (.8 + .2 * id) * (.82 + .22 * gr * .6 + .2 * g2) * mix(.5, 1., j) + .04, 1.); }
  else if (k == 7) { float g = fb(uv, 90.), m = fb(uv, 9.); res = vec3(.004 * g, .85 + .3 * g + .35 * smoothstep(.5, .8, m), 1.); }
  else if (k == 8) { float f = fb(uv, 7.), g = fb(uv, 46.); res = vec3(.02 * g + .004 * fb(uv, 180.), .93 + .07 * f + .1 * (g - .5) - .07 * smoothstep(.55, .75, fb(uv + .6, 4.)), 1.); }
  else if (k == 9) { vec3 v = vorE(uv * 24., 24.), w = vorE(uv * 24. + 11.3, 24.); float a = 1. - smoothstep(.1, .62, v.x), ner = 1. - smoothstep(.0, .05, abs(v.x - .02)); res = vec3(.06 * a + .02 * (1. - smoothstep(.1, .6, w.x)), .56 + .5 * a * (.55 + .75 * v.y) + .1 * w.y + .06 * ner, .8 + .3 * v.z); }
  else if (k == 10) { float a = sin(uv.x * 6.2832 * 8.), s = abs(fract(uv.y * 2.) - .5); vec2 q = vec2(fract(uv.x * 8. + .75) - .5, (fract(uv.y * 2.) - .5) * 5.); float t = smoothstep(.2, .1, length(q)); res = vec3(.02 * a + .012 * t, .93 + .07 * a + .08 * (fb(uv, 8.) - .5) - .12 * smoothstep(.485, .5, s) - .1 * t, 1.); }
  else if (k == 11) { vec3 v = vor(uv * 13., 13.); float a = sqrt(max(0., 1. - v.x * v.x * 3.4)); res = vec3(.05 * a, .4 + .62 * a + .35 * (v.y - .5) * a, .7 + .5 * v.z); }
  else res = vec3(.001 * fb(uv, 60.), .95 + .08 * fb(uv, 6.), .9 + .2 * fb(uv, 12.));
  return res;
}`;
const CAPA_TAM = [2, 4, 4, 2, 2, 2, 1.6, 1, 4, 1.7, 1.44, 1.1];
const CAPA_RUG = [0.5, 0.9, 0.97, 0.4, 0.34, 0.82, 0.78, 0.86, 0.92, 0.66, 0.42, 0.42];
const CAPA_MET = [0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0, 0.15, 0];
/* Las 12 texturas se calculan en la tarjeta: en cada texel, brillo, pendiente del relieve en x e y, y rugosidad */
function crearTexturas(r) {
  const N = DET.nivel > 1 ? 2048 : 1024, n = CAPA_TAM.length;
  const rt = new THREE.WebGLArrayRenderTarget(N, N, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping; rt.texture.anisotropy = Math.min(16, r.capabilities.getMaxAnisotropy());
  const u = { uK: { value: 0 }, uT: { value: 1 }, uE: { value: 1 / N } };
  const m = new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform int uK; uniform float uT; uniform float uE;\n${GLSL_CAPAS}\nvoid main(){ vec3 c = capa(uK, vUv); vec2 e = vec2(uE, 0.); vec2 g = vec2(capa(uK, vUv + e.xy).x - capa(uK, vUv - e.xy).x, capa(uK, vUv + e.yx).x - capa(uK, vUv - e.yx).x) / (2. * uE * uT);\n gl_FragColor = vec4(clamp(c.y * .5, 0., 1.), clamp(g / 3. + .5, 0., 1.), clamp(c.z * .5, 0., 1.)); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false;
  const esc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); esc.add(q);
  for (let k = 0; k < n; k++) { u.uK.value = k; u.uT.value = CAPA_TAM[k]; r.setRenderTarget(rt, k); r.render(esc, cam); }
  r.setRenderTarget(null); q.geometry.dispose(); m.dispose();
  DET.rt = rt; DET.tex.value = rt.texture;
}
/* Entorno sencillo para los reflejos: cielo, horizonte cálido, suelo y sol */
function crearEntorno(r) {
  const E = new THREE.Scene(), g = new THREE.SphereGeometry(10, 48, 24);
  E.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ vec3 d = normalize(vP); vec3 c = mix(vec3(.95,.82,.64), vec3(.42,.6,.85), smoothstep(0., .55, d.y)); c = mix(vec3(.42,.28,.17), c, smoothstep(-.06, .03, d.y)); float n = smoothstep(.1,.5,sin(d.x*5.+sin(d.z*4.)*1.5)*sin(d.z*6.)) * smoothstep(.12,.35,d.y); c = mix(c, vec3(1.15), n * .7); c += vec3(9., 7.6, 5.6) * smoothstep(.965, .99, dot(d, normalize(vec3(-.5, .62, .55)))); gl_FragColor = vec4(c, 1.0); }' })));
  const p = new THREE.PMREMGenerator(r); DET.env = p.fromScene(E, 0.03); p.dispose(); g.dispose();
  return DET.env.texture;
}
/* Material de la maqueta: plano en el nivel 0; con textura, relieve y reflejos en los demás */
function nuevoMat(o, d) {
  o = Object.assign({}, o); d = d || {};
  if (!DET.nivel) return new THREE.MeshLambertMaterial(o);
  o.flatShading = !!d.facetas;
  const m = new THREE.MeshStandardMaterial(o); let propio = null;
  const capa = d.capa != null ? d.capa : o.map ? CAPA.cal : capaDe(o.color || '#ffffff');
  m.defines = Object.assign({}, m.defines, d.atr ? { CAPA_ATR: '' } : {}, d.cil ? { CAPA_CIL: d.cil.toFixed(3) } : {});
  const u = { uCapa: { value: capa }, uEscD: { value: d.esc || 1 } };
  const lista = (a) => a.map((v) => v.toFixed(3)).join(','), n = CAPA_TAM.length;
  Object.defineProperty(m, 'onBeforeCompile', { set(f) { propio = f; }, get() { return (sh, r) => {
    if (propio) propio(sh, r);
    sh.uniforms.uCapas = DET.tex; sh.uniforms.uCapa = u.uCapa; sh.uniforms.uEscD = u.uEscD;
    sh.vertexShader = '#ifdef CAPA_ATR\nattribute float aCapa;\n#endif\nuniform float uCapa; varying float vCapa; varying vec3 vPL; varying vec3 vNL;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPL = position; vNL = normal;\n#ifdef CAPA_ATR\n vCapa = aCapa;\n#else\n vCapa = uCapa;\n#endif');
    sh.fragmentShader = `precision highp sampler2DArray; uniform sampler2DArray uCapas; uniform float uEscD; varying float vCapa; varying vec3 vPL; varying vec3 vNL; vec3 gDet;
const float cTam[${n}] = float[${n}](${lista(CAPA_TAM)}); const float cRug[${n}] = float[${n}](${lista(CAPA_RUG)}); const float cMet[${n}] = float[${n}](${lista(CAPA_MET)});
` + sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  int kDet = int(vCapa + 0.5);
  {
    vec3 an = abs(normalize(vNL)); an = pow(an, vec3(6.0)); an /= (an.x + an.y + an.z + 1e-5);
    vec3 q = vPL * uEscD / cTam[kDet];
#ifdef CAPA_CIL
    float ag = atan(vPL.z, vPL.x); vec2 uvc = vec2(ag * 0.15915494 * 5.0, q.y); vec2 fw = vec2(fract(ag * 0.15915494) * 5.0, q.y);
    vec2 ddx = dFdx(uvc), ddy = dFdy(uvc); if (abs(ddx.x) + abs(ddy.x) > 1.0) { ddx.x = dFdx(fw.x); ddy.x = dFdy(fw.x); }
    vec4 tc = textureGrad(uCapas, vec3(uvc, float(kDet)), ddx, ddy), tb = texture(uCapas, vec3(q.xz, float(kDet)));
    float la = 1.0 - an.y; vec4 tx = mix(tb, tc, la);
    vec2 gc = (tc.gb - 0.5) * 3.0, gb = (tb.gb - 0.5) * 3.0;
    gDet = (vec3(-sin(ag), 0.0, cos(ag)) * gc.x + vec3(0.0, gc.y, 0.0)) * la + vec3(gb.x, 0.0, gb.y) * an.y;
#else
    vec4 ta = texture(uCapas, vec3(q.zy, float(kDet))), tb = texture(uCapas, vec3(q.xz, float(kDet))), tc = texture(uCapas, vec3(q.xy, float(kDet)));
    vec4 tx = ta * an.x + tb * an.y + tc * an.z;
    vec2 ga = (ta.gb - 0.5) * 3.0, gb = (tb.gb - 0.5) * 3.0, gc = (tc.gb - 0.5) * 3.0;
    gDet = vec3(0.0, ga.y, ga.x) * an.x + vec3(gb.x, 0.0, gb.y) * an.y + vec3(gc.x, gc.y, 0.0) * an.z;
#endif
    diffuseColor.rgb *= tx.r * 2.0;
    roughnessFactor = clamp(cRug[kDet] * tx.a * 2.0, 0.12, 1.0);
  }`).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = cMet[kDet];').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 pD = vPL * uEscD, sx = dFdx(vViewPosition), sy = dFdy(vViewPosition); sx = -sx; sy = -sy;
    vec2 dH = vec2(dot(gDet, dFdx(pD)), dot(gDet, dFdy(pD)));
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float de = dot(sx, r1);
    vec3 nD = abs(de) * normal - sign(de) * (dH.x * r1 + dH.y * r2); if (dot(nD, nD) > 1e-20) normal = normalize(nD);
  }`);
  }; } });
  m.customProgramCacheKey = () => 'det' + (propio ? propio.toString() : '');
  return m;
}
/* ---------- Geometría de detalle: más lados en lo redondo y montones orgánicos ---------- */
const lados = (n, r) => (!DET.nivel || n <= 3 ? n : Math.max(n, r < 0.1 ? 10 : r < 0.3 ? 18 : r < 0.8 ? 32 : 56));
const cilindro = (a, b, h, n = 8, ...mas) => new THREE.CylinderGeometry(a, b, h, lados(n, Math.max(a, b)), ...mas);
const toro = (R, r, a = 6, n = 24) => new THREE.TorusGeometry(R, r, DET.nivel ? Math.max(a, 8) : a, DET.nivel ? Math.max(n, R > 1 ? 64 : 24) : n);
/* Caja de cantos redondeados: cada cara se parte en 3 y las esquinas se llevan a un radio b */
function cajaRedonda(w, h, d, b) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const sx = Math.sign(v.x), sy = Math.sign(v.y), sz = Math.sign(v.z);
    q.set(Math.abs(v.x) > 0.4 ? sx : 0, Math.abs(v.y) > 0.4 ? sy : 0, Math.abs(v.z) > 0.4 ? sz : 0).normalize();
    p.setXYZ(i, sx * (w / 2 - b) + q.x * b, sy * (h / 2 - b) + q.y * b, sz * (d / 2 - b) + q.z * b); n.setXYZ(i, q.x, q.y, q.z);
  }
  return g;
}
/* Montón: cono de cumbre redondeada y falda irregular, radio y altura 1 */
function geoMonton(sem = 1) {
  if (!DET.nivel) return new THREE.ConeGeometry(1, 1, 11).translate(0, 0.5, 0);
  const A = 56, R = 18, pos = [], idx = [];
  for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
    const a = (i % A) / A * 6.28318, r = j / R, rr = r * (1 + 0.07 * RUIDO.noise(Math.cos(a) * 1.7 + sem * 9, Math.sin(a) * 1.7));
    const y = j === R ? -0.02 : 1.055 - Math.sqrt(r * r + 0.006) + 0.035 * RUIDO.noise(Math.cos(a) * r * 5 + sem, Math.sin(a) * r * 5) * (1 - r);
    pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr); if (j < R && i < A) { const k = j * (A + 1) + i; idx.push(k, k + 1, k + A + 1, k + 1, k + A + 2, k + A + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const n = g.attributes.normal; for (let j = 0; j <= R; j++) { const k = j * (A + 1); n.setXYZ(k + A, n.getX(k), n.getY(k), n.getZ(k)); } for (let i = 0; i <= A; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
/* Carga del remolque: llena la caja hasta los laterales y hace cumbre; con aceitunas sueltas por encima */
function geoCarga(pico, tonos) {
  const w = 3.22, d = 1.88, nx = 36, nz = 22, g = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2), p = g.attributes.position;
  const alto = (x, z) => { const u = Math.abs(x) / (w / 2), v = Math.abs(z) / (d / 2); return (pico ? 0.42 + 0.95 * Math.max(0, 1 - Math.hypot(u, v * 0.9)) ** 0.85 : 0.5 + 0.36 * (1 - u ** 4) * (1 - v ** 4)) + 0.05 * RUIDO.noise(x * 2.2 + 5, z * 2.2) + 0.02 * RUIDO.noise(x * 7, z * 7); };
  for (let i = 0; i < p.count; i++) p.setY(i, alto(p.getX(i), p.getZ(i)));
  g.computeVertexNormals(); g.userData.capa = CAPA.grano;
  const ps = [g], cs = [pico ? P.vuelo : P.suelo], r = prng(pico ? 5 : 8);
  for (let k = 0; k < 46; k++) { const x = (r() - 0.5) * (w - 0.2), z = (r() - 0.5) * (d - 0.2), a = geoAceituna(0.1).rotateY(r() * 3).rotateZ(r() - 0.5).translate(x, alto(x, z) + 0.05, z); a.userData.capa = CAPA.liso; ps.push(a); cs.push(tonos[k % tonos.length]); }
  return unir(ps, cs).translate(-1.95, 1.1, 0);
}
/* Rueda con dibujo de tacos, llanta y tornillos; eje en x */
function geoRueda(R, W, tacos) {
  const p = [], c = [], pz = (g, h, capa) => { if (capa != null) g.userData.capa = capa; p.push(g); c.push(h); }, h = W / 2, v = (a, b) => new THREE.Vector2(a, b);
  pz(new THREE.LatheGeometry([v(R * 0.6, -h * 0.82), v(R * 0.72, -h * 0.98), v(R * 0.88, -h), v(R * 0.95, -h * 0.9), v(R * 0.975, -h * 0.6), v(R * 0.98, 0), v(R * 0.975, h * 0.6), v(R * 0.95, h * 0.9), v(R * 0.88, h), v(R * 0.72, h * 0.98), v(R * 0.6, h * 0.82)], 48).rotateZ(-Math.PI / 2), '#2a2a2e', CAPA.goma);
  for (let k = 0; k < tacos; k++) for (const s of [-1, 1]) { const a = (k + (s > 0 ? 0.5 : 0)) / tacos * 6.28318; pz(new THREE.BoxGeometry(W * 0.56, R * 0.08, 6.28 * R / tacos * 0.36).rotateY(s * 0.5).translate(s * h * 0.5, R * 0.97, 0).rotateX(a), '#2a2a2e', CAPA.goma); }
  for (const s of [-1, 1]) {
    pz(new THREE.LatheGeometry([v(0.001, h * 0.72), v(R * 0.2, h * 0.7), v(R * 0.24, h * 0.62), v(R * 0.26, h * 0.36), v(R * 0.5, h * 0.42), v(R * 0.55, h * 0.8), v(R * 0.6, h * 0.86), v(R * 0.64, h * 0.8)].reverse(), 40).rotateZ(-Math.PI / 2 * s), '#e9e2d0', CAPA.pintura);
    for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28318; pz(new THREE.CylinderGeometry(R * 0.035, R * 0.035, h * 0.16, 6).rotateZ(Math.PI / 2).translate(s * h * 0.42, Math.cos(a) * R * 0.38, Math.sin(a) * R * 0.38), '#5a5f66', CAPA.acero); }
  }
  return unir(p, c);
}
/* Para meter en otra pieza una geometría que ya trae color y material por vértice */
function conSusColores(g) { g.userData.colores = g.attributes.color.array; if (g.attributes.aCapa) g.userData.capas = g.attributes.aCapa.array; return g; }
/* Polvo y humo: bolas sin borde (se desvanecen hacia el contorno) */
function materialNube(o) {
  if (!DET.nivel) return nuevoMat(Object.assign({ flatShading: true }, o));
  const m = nuevoMat(Object.assign({}, o, { transparent: true, depthWrite: false }), { capa: CAPA.liso });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '{ float cb = abs(dot(normalize(normal), normalize(vViewPosition))); diffuseColor.a *= cb * cb * cb; }\n#include <opaque_fragment>'); };
  return m;
}
/* Herrajes del remolque: costillas, pasamanos, pilotos, matrícula, cierres, guardabarros y catadióptricos */
function detalleRemolque() {
  const p = [], c = [], pz = (g, h, capa) => { if (capa != null) g.userData.capa = capa; p.push(g); c.push(h); };
  for (const s of [-1, 1]) {
    for (const x of [-3.4, -2.68, -1.95, -1.22, -0.5]) pz(bisel3(0.09, 0.66, 0.06, 0.015, x, 1.38, s * 1.06), '#a83f31', CAPA.pintura);
    pz(bisel3(3.46, 0.07, 0.17, 0.025, -1.95, 1.77, s * 0.98), '#9aa1a4', CAPA.acero);
    for (const x of [-3.0, -1.6, -0.85]) pz(caja3(0.24, 0.08, 0.02, x, 0.98, s * 1.035), '#f2b630', CAPA.liso);
    pz(bisel3(0.09, 0.14, 0.3, 0.02, -3.7, 1.0, s * 0.78), '#2f3033', CAPA.goma); pz(bisel3(0.05, 0.1, 0.13, 0.015, -3.74, 1.0, s * 0.85), '#d8262b', CAPA.liso); pz(bisel3(0.05, 0.1, 0.1, 0.015, -3.74, 1.0, s * 0.71), '#f39a1e', CAPA.liso);
    pz(bisel3(0.06, 0.3, 0.09, 0.015, -3.7, 1.55, s * 0.7), '#5c6468', CAPA.acero); pz(cilindro(0.035, 0.035, 0.2, 10).rotateX(Math.PI / 2).translate(-3.7, 1.12, s * 0.5), '#5c6468');
  }
  pz(cilindro(0.06, 0.07, 0.5, 12).translate(-0.05, 0.55, 0), '#5c6468');
  pz(bisel3(0.15, 0.07, 2.13, 0.025, -3.62, 1.77, 0), '#9aa1a4', CAPA.acero); pz(bisel3(0.15, 0.07, 2.13, 0.025, -0.28, 1.77, 0), '#9aa1a4', CAPA.acero);
  pz(bisel3(0.03, 0.16, 0.5, 0.01, -3.72, 1.0, 0), '#f4f1ea', CAPA.liso); for (let k = 0; k < 6; k++) pz(caja3(0.02, 0.08, 0.035, -3.735, 1.0, -0.18 + k * 0.072), '#22262a', CAPA.liso);
  pz(cilindro(0.1, 0.1, 2.1, 16).rotateX(Math.PI / 2).translate(-1.95, 0.5, 0), '#4a4f55'); pz(toro(0.09, 0.035, 8, 20).rotateX(Math.PI / 2).translate(0.5, 0.8, 0), '#4a4f55');
  return { p, c };
}
/* Faros, retrovisores, tubo de escape, rejilla y luz giratoria del tractor, colocados sobre la carrocería con rayos */
function detalleTractor(cuerpoG) {
  const m = new THREE.Mesh(cuerpoG, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), rc = new THREE.Raycaster(), p = [], c = [], pz = (g, h, capa) => { if (capa != null) g.userData.capa = capa; p.push(g); c.push(h); };
  const da = (o, d) => { rc.set(new THREE.Vector3(...o), new THREE.Vector3(...d)); const r = rc.intersectObject(m)[0]; return r ? r.point : null; };
  let f;
  for (const s of [-1, 1]) {
    f = da([6, 1.12, s * 0.24], [-1, 0, 0]);
    if (f) { pz(cilindro(0.13, 0.13, 0.1, 24).rotateZ(Math.PI / 2).translate(f.x + 0.02, f.y, f.z), '#5c6468', CAPA.acero); pz(cilindro(0.105, 0.105, 0.03, 24).rotateZ(Math.PI / 2).translate(f.x + 0.08, f.y, f.z), '#fff3cf', CAPA.liso); }
    f = da([0.75, 6, s * 0.5], [0, -1, 0]);
    if (f && f.y > 1.6) pz(bisel3(0.12, 0.1, 0.22, 0.02, f.x + 0.1, f.y + 0.05, f.z), '#fff3cf', CAPA.liso);
    f = da([1.0, 1.75, s * 4], [0, 0, -s]);
    if (f) { pz(cilindro(0.02, 0.02, 0.36, 8).rotateX(Math.PI / 2).translate(1.05, 1.82, f.z + s * 0.15), '#33383b'); pz(bisel3(0.06, 0.3, 0.18, 0.02, 1.05, 1.86, f.z + s * 0.38), '#33383b', CAPA.goma); pz(caja3(0.01, 0.24, 0.14, 1.015, 1.86, f.z + s * 0.38), '#cfe0e6', CAPA.acero); }
    f = da([-4, 1.0, s * 0.72], [1, 0, 0]);
    if (f) pz(bisel3(0.06, 0.12, 0.18, 0.02, f.x - 0.02, f.y, f.z), '#d8262b', CAPA.liso);
  }
  f = da([6, 0.95, 0], [-1, 0, 0]);
  if (f) { pz(bisel3(0.05, 0.36, 0.26, 0.015, f.x + 0.01, 1.0, 0), '#33383b', CAPA.pintura); for (let k = 0; k < 6; k++) pz(caja3(0.02, 0.025, 0.24, f.x + 0.045, 0.86 + k * 0.056, 0), '#9aa1a4', CAPA.acero); }
  f = da([2.1, 6, 0.3], [0, -1, 0]);
  if (f) { pz(cilindro(0.075, 0.075, 0.35, 18).translate(2.1, f.y + 0.16, 0.3), '#8f989c', CAPA.acero); pz(cilindro(0.045, 0.045, 0.75, 16).translate(2.1, f.y + 0.6, 0.3), '#8f989c', CAPA.acero); pz(cilindro(0.06, 0.045, 0.12, 16).rotateZ(-0.6).translate(2.14, f.y + 1.0, 0.3), '#4a4f55'); }
  f = da([0.5, 6, 0], [0, -1, 0]);
  if (f) { pz(cilindro(0.1, 0.12, 0.06, 20).translate(f.x - 0.1, f.y + 0.03, 0), '#33383b'); pz(new THREE.SphereGeometry(0.1, 20, 12).scale(1, 1.25, 1).translate(f.x - 0.1, f.y + 0.14, 0), '#f39a1e', CAPA.liso); }
  pz(bisel3(0.5, 0.1, 0.12, 0.03, -0.1, 0.72, 0), '#3c3d45');
  return unir(p, c);
}
/* Camión: cabina con cristales, faros, retrovisores, calandra, escape, depósito, guardabarros y tablas de la caja */
function detalleCamion(pz) {
  for (const s of [-1, 1]) {
    pz(caja3(0.9, 0.75, 0.03, 2.75, 2.2, s * 1.255), '#2f3a44'); pz(caja3(0.03, 1.5, 0.02, 2.15, 1.75, s * 1.262), '#155a38'); pz(bisel3(0.16, 0.05, 0.05, 0.015, 2.3, 1.7, s * 1.28), '#c3cacd');
    pz(cilindro(0.16, 0.16, 0.08, 24).rotateZ(Math.PI / 2).translate(3.62, 1.1, s * 0.9), '#c3cacd'); pz(cilindro(0.13, 0.13, 0.03, 24).rotateZ(Math.PI / 2).translate(3.67, 1.1, s * 0.9), '#fff8e2'); pz(bisel3(0.06, 0.1, 0.22, 0.02, 3.62, 1.34, s * 1.05), '#f39a1e');
    pz(cilindro(0.025, 0.025, 0.4, 8).rotateX(Math.PI / 2).translate(3.5, 2.3, s * 1.4), '#33383b'); pz(bisel3(0.12, 0.55, 0.22, 0.04, 3.5, 2.2, s * 1.5), '#33383b');
    pz(bisel3(0.06, 0.16, 0.36, 0.02, -4.02, 1.0, s), '#d8262b'); for (let k = 0; k < 7; k++) pz(bisel3(0.08, 0.74, 0.05, 0.015, -3.85 + k * 0.88, 1.5, s * 1.32), '#5d6468');
    for (const y of [1.28, 1.5, 1.72]) pz(caja3(5.6, 0.02, 0.02, -1.2, y, s * 1.305), '#5f4427');
    pz(bisel3(1.5, 0.5, 0.4, 0.1, 0.35, 0.72, s * 1.05), '#c3cacd');
    for (const x of [2.5, -2.4]) pz(bisel3(x > 0 ? 1.3 : 2.5, 0.08, 0.46, 0.03, x, 1.12, s * 1.15), '#33383b');
    for (const x of [2.5, -1.8, -3.0]) pz(conSusColores(geoRueda(0.54, 0.42, 20).rotateY(Math.PI / 2).translate(x, 0.54, s * 1.15)), '#ffffff');
  }
  pz(bisel3(0.2, 0.35, 2.5, 0.06, 3.6, 0.72, 0), '#5d6468'); pz(bisel3(0.04, 0.5, 1.3, 0.015, 3.61, 1.35, 0), '#33383b'); for (let k = 0; k < 6; k++) pz(caja3(0.03, 0.03, 1.24, 3.63, 1.16 + k * 0.08, 0), '#9aa1a4');
  pz(bisel3(0.03, 0.18, 0.62, 0.01, 3.71, 0.72, 0), '#f7f3e8'); pz(bisel3(0.5, 0.14, 2.2, 0.06, 3.45, 2.88, 0), '#155a38');
  pz(cilindro(0.09, 0.09, 1.9, 18).translate(1.5, 2.3, 1.0), '#c3cacd'); pz(cilindro(0.11, 0.09, 0.1, 18).translate(1.5, 3.28, 1.0), '#4a4f55');
  for (let k = 0; k < 9; k++) pz(caja3(5.5, 0.04, 0.26, -1.2, 1.19, -1.12 + k * 0.28), k % 2 ? '#8f6a3e' : '#7d5b34');
}
/* Herrajes de cada depósito: boca de hombre, válvula, tapa y respiradero, anclajes y guardacuerpos */
function detalleDeposito(pq) {
  const en = (g, r, z) => g.rotateX(Math.PI / 2).translate(0, 0, z).rotateY(-0.85).translate(0, 1.05, 0);
  pq(en(cilindro(0.48, 0.48, 0.18, 36), 0, 1.5), '#8f989c'); pq(en(cilindro(0.4, 0.44, 0.08, 36), 0, 1.62), '#c3cacd');
  for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; pq(cilindro(0.03, 0.03, 0.06, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.43, Math.sin(a) * 0.43, 1.61).rotateY(-0.85).translate(0, 1.05, 0), '#4a4f55'); }
  pq(toro(0.16, 0.022, 8, 24).translate(0, 0, 1.76).rotateY(-0.85).translate(0, 1.05, 0), P.error);
  const t = (g, z) => g.rotateX(Math.PI / 2).translate(0, 0.72, z);
  pq(t(cilindro(0.09, 0.09, 0.55, 16), 1.55), '#aeb6ba'); pq(t(cilindro(0.17, 0.17, 0.05, 20), 1.6), '#7f888c'); pq(t(cilindro(0.17, 0.17, 0.05, 20), 1.83), '#7f888c'); pq(toro(0.15, 0.024, 8, 22).rotateX(Math.PI / 2).translate(0, 1.0, 1.7), P.error); pq(cilindro(0.025, 0.025, 0.3, 8).translate(0, 0.86, 1.7), '#4a4f55');
  pq(cilindro(0.34, 0.34, 0.16, 32).translate(-0.55, 6.95, 0.2), '#8f989c'); pq(cilindro(0.38, 0.38, 0.05, 32).translate(-0.55, 7.05, 0.2), '#c3cacd'); pq(cilindro(0.07, 0.07, 0.4, 14).translate(0.25, 7.1, -0.3), '#8f989c'); pq(new THREE.SphereGeometry(0.14, 18, 8, 0, 6.2832, 0, 1.5708).translate(0.25, 7.28, -0.3), '#c3cacd');
  for (let k = 0; k < 12; k++) pq(cajaRedonda(0.14, 0.26, 0.16, 0.02).translate(0, 0.42, 1.48).rotateY(k / 12 * 6.283 + 0.26), '#7f888c');
  for (let y = 2.4; y < 6.6; y += 0.8) pq(toro(0.36, 0.025, 6, 20).rotateX(Math.PI / 2).translate(1.94, y, 0), '#c9a21b');
  for (const a of [-1, 0, 1]) pq(caja3(0.03, 4.0, 0.05, 1.94 + Math.cos(a) * 0.36, 4.4, Math.sin(a) * 0.36), '#c9a21b');
}
/* Hojas sueltas de punta fina que rompen la silueta de las copas (solo con gráfica capaz) */
function hojasOlivo(copas, vi, joven, colores) {
  const pos = [], nr = [], col = [], rr = prng(55 + vi), V = () => new THREE.Vector3(), o = V(), n = V(), t = V(), u = V(), w = V(), tmp = new THREE.Color();
  for (const g of copas) { const Q = g.attributes.position, N = g.attributes.normal; for (let k = 0; k < 170; k++) {
    const i = Math.floor(rr() * Q.count); o.fromBufferAttribute(Q, i); n.fromBufferAttribute(N, i).normalize(); t.set(rr() - 0.5, rr() - 0.5, rr() - 0.5).addScaledVector(n, 0.9).normalize(); u.crossVectors(t, n).normalize(); if (!u.lengthSq()) continue;
    const l = (0.24 + rr() * 0.16) * (joven ? 0.7 : 1), a = 0.05; tmp.copy(colores[rr() > 0.75 ? 1 : 0]).multiplyScalar(0.85 + rr() * 0.3);
    const v = [w.copy(o).addScaledVector(u, -a).addScaledVector(t, l * 0.45).clone(), w.copy(o).addScaledVector(t, l).clone(), w.copy(o).addScaledVector(u, a).addScaledVector(t, l * 0.45).clone()];
    for (const q of [o, v[0], v[1], o, v[1], v[2], o, v[1], v[0], o, v[2], v[1]]) { pos.push(q.x, q.y, q.z); nr.push(n.x, n.y, n.z); col.push(tmp.r, tmp.g, tmp.b); }
  } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.userData.colores = new Float32Array(col); g.userData.capa = CAPA.liso;
  return g;
}
/* ================================================================== */
/* Ayudas de construcción                                              */
/* ================================================================== */
const mat = (c, extra, d) => nuevoMat(Object.assign({ color: c, flatShading: true }, extra || {}), d);
function malla(geo, m, x, y, z, padre) {
  const o = new THREE.Mesh(geo, typeof m === 'string' ? mat(m) : m);
  o.position.set(x, y, z);
  (padre || S.escena).add(o);
  return o;
}
/* Caja con chaflán: ExtrudeGeometry con un bisel de un segmento */
function geoBisel(w, h, d, b) {
  b = Math.min(b, w / 4, h / 4, d / 4);
  if (DET.nivel) return cajaRedonda(w, h, d, b);
  const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.lineTo(-x, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return g;
}
const caja = (w, h, d, c, x, y, z, padre) => malla(new THREE.BoxGeometry(w, h, d), c, x, y + h / 2, z, padre);
const cajaB = (w, h, d, c, x, y, z, b, padre) => malla(geoBisel(w, h, d, b || 0.18), c, x, y + h / 2, z, padre);
function instanciada(geo, n, material) {
  const im = new THREE.InstancedMesh(geo, material || mat('#ffffff'), n);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const b = new THREE.Color('#ffffff');
  for (let i = 0; i < n; i++) im.setColorAt(i, b);
  im.count = 0;
  im.frustumCulled = false;
  S.escena.add(im);
  return im;
}
function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
/* Rótulos en 4K: se dibujan con medidas de w×h, pero con k veces más píxeles */
function lienzoHD(w, h, k = 3) { const c = lienzo(Math.round(w * k), Math.round(h * k)); c.getContext('2d', { willReadFrequently: true }).scale(k, k); return c; }
function texturaDe(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; }

/* Fachada con ventanas y, si se pide, rótulo ficticio */
function texturaFachada(w, h, rotulo, puerta) {
  const c = lienzo(1024, Math.round(1024 * h / w)), g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = P.nave; g.fillRect(0, 0, W, H);
  g.fillStyle = '#d9d2c4'; g.fillRect(0, H - 18, W, 18);
  const vy = rotulo ? H * 0.42 : H * 0.25, vh = H * 0.2, n = Math.max(3, Math.round(w / 2.4));
  for (let i = 0; i < n; i++) {
    const x = W * (i + 0.5) / n - W / n * 0.28;
    if (puerta && Math.abs(i - (n - 1) / 2) < 0.6) continue;
    g.fillStyle = '#7d8a90'; g.fillRect(x - 3, vy - 3, W / n * 0.56 + 6, vh + 6);
    g.fillStyle = '#41525b'; g.fillRect(x, vy, W / n * 0.56, vh);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, vy, W / n * 0.56 * 0.35, vh);
  }
  if (puerta) { g.fillStyle = P.puerta; g.fillRect(W * 0.4, H * 0.48, W * 0.2, H * 0.52); g.fillStyle = '#5d5a53'; for (let y = H * 0.5; y < H; y += 9) g.fillRect(W * 0.4, y, W * 0.2, 2); }
  if (rotulo) {
    g.fillStyle = '#f7f4ec'; g.fillRect(W * 0.12, H * 0.08, W * 0.76, H * 0.22);
    g.fillStyle = P.tinta; g.fillRect(W * 0.12, H * 0.08 + H * 0.22 - 3, W * 0.76, 3);
    g.font = `700 ${Math.round(H * 0.11)}px "Source Sans 3", "Segoe UI", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(rotulo, W / 2, H * 0.165);
    g.font = `400 ${Math.round(H * 0.045)}px "Source Sans 3", "Segoe UI", Arial, sans-serif`;
    g.fillStyle = P.gris; g.fillText('S. Coop. And. · Almazara · Sierra Mágina', W / 2, H * 0.265);
  }
  return texturaDe(c);
}
function plano(tex, w, h, x, y, z, ry) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat('#ffffff', { map: tex, flatShading: false }));
  m.position.set(x, y, z); m.rotation.y = ry || 0;
  S.escena.add(m);
  return m;
}
/* Nave con tejado a dos aguas y fachada pintada */
function nave(x, z, w, d, h, tejado, rotulo, giro) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = giro || 0;
  cajaB(w, h, d, P.nave, 0, 0, 0, 0.25, g);
  const pend = 0.3, ancho = d / 2 / Math.cos(pend) + 0.6;
  for (const s of [-1, 1]) {
    const f = cajaB(w + 0.9, 0.32, ancho, tejado, 0, 0, 0, 0.08, g);
    f.position.set(0, h + Math.tan(pend) * d / 4 + 0.05, s * d / 4); f.rotation.x = s * pend;
  }
  const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, Math.tan(pend) * d / 2); sh.lineTo(-d / 2, 0);
  for (const s of [-1, 1]) { const hm = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat(P.nave, { side: THREE.DoubleSide })); hm.rotation.y = Math.PI / 2; hm.position.set(s * (w / 2 + 0.01), h, 0); g.add(hm); }
  const tex = texturaFachada(w, h, rotulo, true);
  const fr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.3, h - 0.2), mat('#ffffff', { map: tex, flatShading: false }));
  fr.position.set(0, h / 2, d / 2 + 0.02); g.add(fr);
  const lat = texturaFachada(d, h, null, false);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(d - 0.4, h - 0.3), mat('#ffffff', { map: lat, flatShading: false }));
  fl.position.set(-w / 2 - 0.02, h / 2, 0); fl.rotation.y = -Math.PI / 2; g.add(fl);
  S.escena.add(g);
  return g;
}

/* ================================================================== */
/* Mundo                                                               */
/* ================================================================== */
function construirMundo() {
  const E = new THREE.Scene();
  S.escena = E;
  E.fog = new THREE.Fog('#efdcc0', 90, 420);
  if (DET.nivel) { E.environment = crearEntorno(S.renderer); E.environmentIntensity = 0.55; }
  const M = {}; S.M = M;

  // Luces
  M.hemi = new THREE.HemisphereLight('#dfe9f2', P.tierraB, 1.6);
  E.add(M.hemi);
  const sol = new THREE.DirectionalLight('#fff1dc', 2.4);
  E.add(sol, sol.target);
  if (!S.movil) {
    sol.castShadow = true;
    { const t = DET.nivel > 1 && S.renderer.capabilities.maxTextureSize >= 16384 ? 6144 : 4096; sol.shadow.mapSize.set(t, t); }
    sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.05;
    Object.assign(sol.shadow.camera, { near: 10, far: 500, left: -60, right: 60, top: 60, bottom: -60 });
  }
  M.sol = sol; M.semi = 60;

  // Cielo en degradado (cúpula que sigue a la cámara) y Sierra Mágina con calima
  M.cieloU = { uArriba: { value: col('#9fbfdc') }, uMedio: { value: col('#bcd6ea') }, uHorizonte: { value: col('#efd8b8') }, uDesp: { value: 0 } };
  M.cielo = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
    uniforms: M.cieloU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uArriba; uniform vec3 uMedio; uniform vec3 uHorizonte; uniform float uDesp; varying vec3 vP; void main(){ float h = normalize(vP).y + uDesp; vec3 c = mix(uHorizonte, uMedio, smoothstep(-0.01, 0.12, h)); c = mix(c, uArriba, smoothstep(0.12, 0.5, h)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
  }));
  M.cielo.renderOrder = -10; M.cielo.frustumCulled = false;
  E.add(M.cielo);
  // Sierra Mágina: tres capas low-poly de vertientes facetadas (la de sol más clara) y el pico de Mágina reconocible
  // Dos juegos: la sierra lejana de las vistas de fase y, para el mapa, un telón cercano cuyas faldas se funden (alfa) tras la peana
  M.sierras = [];
  [[-1250, 120, '#7a80aa', 1.0, 150, 90, false], [-1080, 95, '#8f95bb', 0.8, 0, 75, false], [-900, 55, '#a3a7c6', 1.4, 0, 60, false],
   [-240, 40, '#7c82ac', 1.0, 36, 26, true], [-195, 28, '#9096bd', 0.8, 0, 22, true], [-155, 16, '#a6aac8', 1.4, 0, 18, true]].forEach(([z, alto, c, sem, pico, paso, mapa]) => {
    // Malla de crestas y barrancos: perfil con varias escalas de ruido y luz según la pendiente
    const X = mapa ? 560 : 2400, base = mapa ? -40 : -30, dx = (S.movil ? 1.6 : 1) * (mapa ? 7 : 30), NF = 9, NC = Math.ceil(2 * X / dx), esc = mapa ? 1 : 0.24;
    const P3 = (i, j) => {
      const x = -X + i * dx, v = j / (NF - 1), xr = x * esc;
      const cresta = 0.5 + 0.3 * RUIDO.noise(xr * 0.009 * sem + sem * 7, sem) + 0.2 * RUIDO.noise(xr * 0.028, sem * 5) + 0.09 * RUIDO.noise(xr * 0.085, sem * 9) + 0.035 * RUIDO.noise(xr * 0.24, sem * 3);
      const bulto = pico ? pico * Math.exp(-Math.pow((x + (mapa ? 30 : 120)) / (mapa ? 85 : 230), 2)) * (1 + 0.1 * RUIDO.noise(xr * 0.07, 4)) : 0;
      const top = alto * (0.3 + cresta) + bulto, barranco = Math.abs(RUIDO.noise(xr * 0.05 + v * 0.9, v * 1.3 + sem)) - 0.3;
      return [x, base + (top - base) * Math.pow(v, 0.86) + barranco * alto * 0.2 * Math.sin(v * Math.PI), z + (1 - v) * alto * 0.9 + barranco * alto * 0.5 * (1 - v)];
    };
    const pos = [], colv = [], G = [];
    for (let i = 0; i <= NC; i++) for (let j = 0; j < NF; j++) G.push(P3(i, j));
    const luzEn = (i, j) => {
      const q = (a, b) => G[clamp(a, 0, NC) * NF + clamp(b, 0, NF - 1)], A = q(i - 1, j), B = q(i + 1, j), C2 = q(i, j - 1), D2 = q(i, j + 1);
      _v.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]).cross(_v2.set(D2[0] - C2[0], D2[1] - C2[1], D2[2] - C2[2])).normalize();
      return 0.78 + 0.3 * clamp(_v.x * -0.62 + _v.y * 0.5 + _v.z * 0.6, -0.25, 1);
    };
    const Lz = G.map((_, k) => luzEn(Math.floor(k / NF), k % NF));
    for (let i = 0; i < NC; i++) for (let j = 0; j < NF - 1; j++) for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) {
      const k = a * NF + b, l = Lz[k]; pos.push(...G[k]); colv.push(l, l, l, mapa ? Math.min(1, suave(clamp(b / 4, 0, 1))) : 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colv, 4));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, vertexColors: true, fog: false, side: THREE.DoubleSide, transparent: mapa, depthWrite: !mapa }));
    if (mapa) { m.scale.y = 0.8; m.position.y = z < -200 ? -80 : z < -170 ? -44 : -27; }   /* ronda 5: sierra baja, asoma tras la peana */ m.userData.base = c; m.userData.mapa = mapa; m.renderOrder = -9; m.visible = !mapa; E.add(m); M.sierras.push(m);
  });

  // Peana del diorama, suelo con marco real y caminos, soleras con oficio
  construirSuelo(E, M);
  construirSoleras(E, M);
  const pav = (w, d, c, x, z, y) => { const m = caja(w, 0.06, d, c, x, y || 0, z); m.userData.soloRecibe = true; return m; };
  pav(L.campo.w + 3, L.campo.d + 3, '#b07d52', L.campo.x0 + L.campo.w / 2, L.campo.z0 + L.campo.d / 2);

  // Olivar en marco real alrededor del recinto
  construirOlivar();
  construirVinetas(E);
  extrasAlmazara(E);
  extrasDepositos(E);
  construirEntorno7(E);
  construirDetalleCerca(E);
  construirPractica();
  construirMaquinaria(E);
  construirCasilleros(E);

  // Valla del recinto y farolas
  const R = L.recinto, postes = [];
  const lado = (x0, z0, x1, z1, hueco) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 3.2);
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = lerp(x0, x1, u), z = lerp(z0, z1, u);
      if (hueco && hueco(x, z)) continue;
      postes.push([x, z]);
    }
    const ang = Math.atan2(z1 - z0, x1 - x0);
    for (const y of [0.55, 1.15]) {
      if (hueco) {
        // dos tramos a cada lado del hueco del camino (lado oeste)
        for (const [a, b] of [[z0, -1.5], [15.5, z1]]) { const m = caja(0.06, 0.06, Math.abs(b - a), '#7c7f7a', x0, y, (a + b) / 2); m.castShadow = false; }
      } else { const m = caja(len, 0.06, 0.06, '#7c7f7a', (x0 + x1) / 2, y, (z0 + z1) / 2); m.rotation.y = -ang; }
    }
  };
  lado(R.x0, R.z0, R.x1, R.z0); lado(R.x1, R.z0, R.x1, R.z1); lado(R.x0, R.z1, R.x1, R.z1);
  lado(R.x0, R.z0, R.x0, R.z1, (x, z) => z > -1.5 && z < 15.5);
  const posteG = new THREE.BoxGeometry(0.14, 1.4, 0.14); posteG.translate(0, 0.7, 0);
  const pim = new THREE.InstancedMesh(posteG, mat('#6f726d'), postes.length);
  const m4 = new THREE.Matrix4();
  postes.forEach(([x, z], i) => { m4.makeTranslation(x, 0, z); pim.setMatrixAt(i, m4); });
  E.add(pim);
  const farolas = [[-44, -13], [-40, 17], [-17, 23.7], [17, 23.7], [40, 23.7], [70, 23.7], [100, 23.7], [84, -20], [44, -10]];
  const fusteG = cilindro(0.09, 0.13, 5.6, 6); fusteG.translate(0, 2.8, 0);
  const cabezaG = geoBisel(1.1, 0.22, 0.42, 0.06); cabezaG.translate(0.45, 5.6, 0);
  const fim = new THREE.InstancedMesh(fusteG, mat('#55585a'), farolas.length), cim = new THREE.InstancedMesh(cabezaG, mat('#3f4244'), farolas.length);
  farolas.forEach(([x, z], i) => { m4.makeRotationY(i % 2 ? Math.PI : 0).setPosition(x, 0, z); fim.setMatrixAt(i, m4); cim.setMatrixAt(i, m4); });
  // Charcos de luz de las farolas y de los faros de los tractores: se encienden al caer la tarde
  { const cl = lienzo(128, 128), gl2 = cl.getContext('2d'), gd = gl2.createRadialGradient(64, 64, 4, 64, 64, 64); gd.addColorStop(0, 'rgba(255,214,140,1)'); gd.addColorStop(0.45, 'rgba(255,196,110,.42)'); gd.addColorStop(1, 'rgba(255,180,90,0)'); gl2.fillStyle = gd; gl2.fillRect(0, 0, 128, 128);
    const ch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texturaDe(cl), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 }), farolas.length + 24);
    ch.frustumCulled = false; ch.visible = false; ch.renderOrder = 3; E.add(ch); M.charcos = { im: ch, farolas, cab: cim.material }; }
  E.add(fim, cim);

  // Recepción: caseta y pantalla de registro
  M.caseta = nave(-14, -6, 6, 4.5, 3.4, P.chapa, null);
  const post = [caja(0.3, 6.4, 0.3, '#55585a', L.recepX - 4.5, 0, -6.7), caja(0.3, 6.4, 0.3, '#55585a', L.recepX + 4.5, 0, -3.0)];
  const lz = lienzoHD(640, 360), tex = texturaDe(lz);
  const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 6.3), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  pantalla.position.set(L.recepX, 5.4, -4.3); pantalla.rotation.y = -0.4;
  const trasera = cajaB(11.6, 6.7, 0.25, P.tinta, 0, 0, 0, 0.06); trasera.position.set(L.recepX, 5.4, -4.48); trasera.rotation.y = -0.4;
  E.add(pantalla);
  M.pantalla = { mallas: [pantalla, trasera], post, lienzo: lz, ctx: lz.getContext('2d'), tex, sucia: true };

  // Básculas
  M.basculas = [];
  for (let b = 0; b < 3; b++) {
    const g = new THREE.Group();
    cajaB(5.8, 0.34, 3.3, '#b9bec0', 0, 0, 0, 0.08, g);
    for (const [w, d, x, z] of [[6.5, 0.32, 0, 1.81], [6.5, 0.32, 0, -1.81], [0.32, 3.3, 3.09, 0], [0.32, 3.3, -3.09, 0]]) cajaB(w, 0.22, d, '#4a4f55', x, 0, z, 0.05, g);
    extrasBascula(g);
    caja(0.32, 2.4, 0.32, P.tinta, 2.45, 0, -2.05, g);
    cajaB(1.3, 0.85, 0.3, P.tinta, 2.45, 2.4, -2.05, 0.05, g);
    E.add(g); M.basculas.push(g);
  }

  // Patio: muretes
  cajaB(0.6, 1.3, 18, P.hormigon, 14.5, 0, 7, 0.12);
  cajaB(25, 1.3, 0.6, P.hormigon, 2, 0, -2, 0.12);

  // Tolvas y cintas
  cajaB(6, 0.45, 1.2, '#7f8583', 15, 1.4, 5.8, 0.1);
  M.tolvas = L.tolvas.map(([x, z]) => {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    construirTolva(g);
    E.add(g); return g;
  });
  for (let i = 0; i < 4; i++) cajaB(6, 0.36, 0.8, '#7f8583', 22.5, 2.2, L.tolvas[i][1], 0.08);

  // Almazara (nave principal con rótulo) y naves auxiliares con chimenea
  nave(L.nave.x, L.nave.z, L.nave.w, L.nave.d, L.nave.h, P.chapa, 'Olivarera El Orden');
  M.navesAux = [nave(34, -17, 12, 8, 6, P.teja, null), nave(66, -20, 16, 8, 5.5, P.teja, null)];
  M.chimeneasProc = [];
  M.chimeneas = [[39.5, -19.5, 14], [72, -22.5, 11]].map(([x, z, h]) => {
    const g = DET.nivel ? unir([cilindro(0.72, 1.25, h, 48, 8).translate(0, h / 2, 0), cilindro(0.82, 0.86, 0.45, 48).translate(0, h - 0.2, 0), cilindro(0.89, 0.93, h * 0.1, 48).translate(0, h * 0.76, 0), cilindro(0.83, 0.87, h * 0.1, 48).translate(0, h * 0.9, 0), bisel3(3.2, 1.1, 3.2, 0.12, 0, 0.55, 0), ...[0.25, 0.45, 0.6].map((k) => toro(1.27 - 0.53 * k, 0.045, 8, 48).rotateX(Math.PI / 2).translate(0, h * k, 0)), ...Array.from({ length: Math.floor(h / 0.5) - 3 }, (_, i) => caja3(0.5, 0.05, 0.05, 0, 1.4 + i * 0.5, 1.28 - 0.53 * (1.4 + i * 0.5) / h))],
      ['#c9bfae', '#8d8478', '#f2b630', '#f2b630', '#b9b0a0', '#7f878b', '#7f878b', '#7f878b', ...Array(Math.floor(h / 0.5) - 3).fill('#5a6166')]) : cilindro(0.55, 0.8, h, 8).translate(0, h / 2, 0);
    const mc = malla(g, '#8d8478', x, 0, z); if (DET.nivel) mc.material = matPlano(); else M.chimeneasProc.push(mc, caja(1.9, 0.3, 1.9, '#6f675d', x, h - 0.2, z));
    return new THREE.Vector3(x, h + 0.2, z);
  });
  // Respiradero de la almazara: de él sale el vapor de la batidora
  const N_ = L.nave;
  M.vapor = new THREE.Vector3(N_.x + 3, N_.h + 2.6, N_.z - 2);
  malla(cilindro(0.45, 0.45, 1.6, 8).translate(0, 0.8, 0), '#9aa1a4', M.vapor.x, N_.h + 1.0, M.vapor.z);
  malla(cilindro(0.75, 0.75, 0.18, 8), '#6c7378', M.vapor.x, N_.h + 2.7, M.vapor.z);
  // Montones de orujo y de hueso junto a la almazara
  const monG = geoMonton(1);
  const orujo = malla(monG, P.orujo, 22, 0, -13); if (DET.nivel) orujo.material = mat(P.orujo, null, { capa: CAPA.tierra, esc: 4 }); orujo.scale.set(5, 2.6, 4);
  const hueso = malla(monG, P.hueso, 13, 0, -12); if (DET.nivel) hueso.material = mat(P.hueso, null, { capa: CAPA.grano, esc: 3 }); hueso.scale.set(3, 1.8, 2.6);

  // Estantería de botellas (bodega)
  const B = L.botellas, anchoEst = B.cols * B.dx + 0.8;
  for (let f = 0; f < B.filas; f++) cajaB(anchoEst, 0.14, 1.15, P.tronco, B.x0 + anchoEst / 2 - 0.4, 0.5 + f * 1.25, B.z, 0.04);
  cajaB(0.18, 4.2, 1.15, P.tronco, B.x0 - 0.45, 0, B.z, 0.05); cajaB(0.18, 4.2, 1.15, P.tronco, B.x0 + anchoEst - 0.35, 0, B.z, 0.05);
  const perfil = [[0, 0], [0.26, 0], [0.27, 0.6], [0.12, 0.8], [0.1, 0.98], [0, 0.98]].map(([a, b]) => new THREE.Vector2(a, b));
  M.botellas = instanciada(new THREE.LatheGeometry(perfil, SEG(10, 28)), NBOT, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.05 }));
  if (DET.nivel) {
    const V2 = (a) => a.map(([x, y]) => new THREE.Vector2(x, y)), vi = new THREE.LatheGeometry(V2([[0.001, 0], [0.22, 0], [0.255, 0.03], [0.26, 0.56], [0.245, 0.63], [0.2, 0.7], [0.12, 0.77], [0.09, 0.82], [0.085, 0.93]]), 32);
    const ta = new THREE.LatheGeometry(V2([[0.1, 0.9], [0.112, 0.905], [0.112, 1.0], [0.1, 1.015], [0.001, 1.015]]), 24), et = new THREE.CylinderGeometry(0.2635, 0.2635, 0.3, 24, 1, true, -1.1, 2.2).translate(0, 0.32, 0), fr = new THREE.CylinderGeometry(0.265, 0.265, 0.05, 24, 1, true, -1.1, 2.2).translate(0, 0.43, 0);
    M.botellas.geometry = unir([vi, ta, et, fr], ['#ffffff', '#3a3d38', '#fffdf4', '#b89a3a']); M.botellas.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.05 });
  }
  M.botellas.count = NBOT;

  // Depósitos de acero inoxidable (instanciados), nivel visible, aros, aspas, focos
  const v2 = (a) => a.map(([x, y]) => new THREE.Vector2(x, y));
  const acero = nuevoMat({ color: '#ffffff', flatShading: true }, { capa: CAPA.acero, cil: 1.45 });
  const cuerpoG = cilindro(1.45, 1.45, 6, SEG(14, 72)); cuerpoG.translate(0, 3.3, 0);
  const techoG = DET.nivel ? new THREE.LatheGeometry(v2([[0.001, 7.02], [0.3, 7.0], [0.9, 6.78], [1.25, 6.58], [1.42, 6.42], [1.49, 6.3], [1.49, 6.22], [1.45, 6.2]]).reverse(), 72) : new THREE.ConeGeometry(1.5, 0.9, 14).translate(0, 6.75, 0);
  const patasG = cilindro(1.3, 1.42, 0.3, SEG(12, 56)); patasG.translate(0, 0.15, 0);
  M.depCuerpo = instanciada(cuerpoG, NDEP, acero); M.depTecho = instanciada(techoG, NDEP, nuevoMat({ color: '#ffffff', flatShading: true }, { capa: CAPA.acero, esc: 1.4 }));
  M.depPata = instanciada(patasG, NDEP, mat('#9a9690', null, { capa: CAPA.hormigon }));
  M.depCuerpo.count = M.depTecho.count = M.depPata.count = NDEP;
  M.depBanda = instanciada(cilindro(1.475, 1.475, 0.16, SEG(14, 72), 1, true), NDEP, mat(P.aceite)); M.depBanda.count = NDEP;
  construirExtrasDeposito();
  // Indicador de nivel: tubo de vidrio con regla graduada y herrajes; dentro sube el aceite
  const nivelG = cilindro(0.085, 0.085, 1, 12); nivelG.translate(0.03, 0.5, 0.05);
  M.depNivel = instanciada(nivelG, NDEP, new THREE.MeshStandardMaterial({ color: '#d9a21b', roughness: 0.2, emissive: '#6b4a00', emissiveIntensity: 0.6 })); M.depNivel.count = NDEP;
  const vidrio = new THREE.InstancedMesh(cilindro(0.12, 0.12, 5.6, 14).translate(0, 3.2, 1.59), new THREE.MeshStandardMaterial({ color: '#e4f1f2', roughness: 0.06, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }), NDEP);
  const hp = [caja3(0.3, 5.6, 0.03, 0.02, 3.2, 1.455)], hc = ['#f4f6f4'];
  for (const y of [0.4, 3.2, 6.0]) { hp.push(bisel3(0.36, 0.16, 0.3, 0.03, 0, y, 1.55)); hc.push('#5c6468'); }
  for (let k = 1; k < 20; k++) { const l = k % 5 ? 0.06 : 0.11; hp.push(caja3(l, 0.025, 0.01, 0.17 - l / 2, 0.4 + k * 0.28, 1.475)); hc.push('#33383b'); }
  const marcoNivel = new THREE.InstancedMesh(unir(hp, hc), matPlano(), NDEP);
  for (let k = 0; k < NDEP; k++) { const p = posDeposito(k); m4.makeRotationY(0.5).setPosition(p.x, 0, p.z); marcoNivel.setMatrixAt(k, m4); vidrio.setMatrixAt(k, m4); }
  E.add(marcoNivel, vidrio); M.vidrio = vidrio;
  const aroG = toro(1.75, 0.13, 6, 28); aroG.rotateX(Math.PI / 2);
  M.aros = instanciada(aroG, NDEP, mat(P.uja));
  M.aspas = instanciada(geoBisel(3.4, 0.3, 0.4, 0.06), NDEP * 2, mat(P.tinta));
  const focoG = new THREE.ConeGeometry(0.75, 1.2, 3); focoG.rotateX(Math.PI); focoG.translate(0, 0.6, 0);
  M.focos = instanciada(focoG, NDEP, mat(P.error));
  M.numeros = [];

  // Tuberías, válvulas y tubería general
  const tuboG = cilindro(0.2, 0.2, 1, 8); tuboG.translate(0, 0.5, 0);
  M.tubos = instanciada(tuboG, 64, DET.nivel ? nuevoMat({ color: '#ffffff' }, { capa: CAPA.acero }) : new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.5, roughness: 0.4 }));
  M.valvulas = instanciada(geoBisel(0.8, 0.8, 0.8, 0.1), 32, mat(P.error));
  M.general = instanciada(cilindro(0.28, 0.28, 1, 8).translate(0, 0.5, 0), 6, DET.nivel ? nuevoMat({ color: '#ffffff' }, { capa: CAPA.acero }) : new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.5, roughness: 0.4 }));

  // Mercado: muelle, camión, archivo
  const Mu = L.muelle;
  cajaB(14, 1.2, 12, P.hormigon, Mu.x, 0, Mu.z, 0.15);
  M.camionProc = [cajaB(2.8, 3, 2.9, P.tractor, Mu.x + 2, 0.4, Mu.z + 9.6, 0.25), cajaB(1.2, 1.2, 2.7, P.cristal, Mu.x + 3.05, 1.9, Mu.z + 9.6, 0.1),
    cajaB(9.2, 0.5, 3.1, P.remolque, Mu.x - 4, 1.0, Mu.z + 9.6, 0.08), cajaB(9.2, 3.2, 0.12, P.remolque, Mu.x - 4, 1.5, Mu.z + 11.1, 0.03)];
  const ruedaC = cilindro(0.6, 0.6, 0.42, 10); ruedaC.rotateX(Math.PI / 2);
  for (const x of [-7.2, -5.6, 2]) for (const s of [-1, 1]) M.camionProc.push(malla(ruedaC, P.rueda, Mu.x + x, 0.6, Mu.z + 9.6 + s * 1.45));
  const A = L.archivo;
  cajaB(12.4, 6.2, 0.5, P.nave, A.x, 0, A.z - 2.3, 0.12);
  cajaB(0.5, 6.2, 4.6, P.nave, A.x - 6.1, 0, A.z, 0.12); cajaB(0.5, 6.2, 4.6, P.nave, A.x + 6.1, 0, A.z, 0.12);
  cajaB(13.4, 0.45, 5.4, P.teja, A.x, 6.2, A.z, 0.1);
  M.cajones = instanciada(geoBisel(1.25, 1.05, 1.6, 0.08), NCAJ, mat('#ffffff')); M.cajones.count = NCAJ;

  // Campo: parcelas, banderas, focos de repilo con su círculo de 500 m, malla/quadtree
  M.parcelas = instanciada(geoBisel(2.7, 0.16, 2.9, 0.05), NPAR, mat('#ffffff')); M.parcelas.count = NPAR;
  const astaG = cilindro(0.06, 0.06, 2.6, 4); astaG.translate(0, 1.3, 0);
  const banderaG = new THREE.BoxGeometry(1.0, 0.6, 0.05, 8, 1, 1); banderaG.translate(0.5, 2.25, 0);
  M.astas = instanciada(astaG, NPAR, mat(P.tinta)); const bmat = mat(P.uja2); bmat.onBeforeCompile = (sh) => { sh.uniforms.uTiempo = U_TIEMPO; sh.vertexShader = 'uniform float uTiempo;\n' + sh.vertexShader.replace('#include <begin_vertex>', ONDA('1.3')); }; M.banderas = instanciada(banderaG, NPAR, bmat);
  const pinG = new THREE.ConeGeometry(0.7, 2.2, 3); pinG.rotateX(Math.PI); pinG.translate(0, 2.4, 0);
  M.pines = instanciada(pinG, 12, mat(P.error));
  M.circulos = [];
  for (let i = 0; i < 12; i++) {
    const c = new THREE.Mesh(new THREE.RingGeometry(1, 1.08, 72), new THREE.MeshBasicMaterial({ color: P.uja, side: THREE.DoubleSide, toneMapped: false }));
    c.rotation.x = -Math.PI / 2; c.position.y = 0.35; c.visible = false; E.add(c); M.circulos.push(c);
  }
  M.rejilla = null;

  // Tractores por piezas instanciadas: chasis, cabina de cristal, techo, remolque, carga, ruedas
  const MAXT = 30; M.MAXT = MAXT;
  const cuerpo = geoBisel(2.4, 1.3, 1.55, 0.18); cuerpo.translate(1.35, 1.05, 0);
  const cab = new THREE.BoxGeometry(1.15, 1.2, 1.38); cab.translate(0.72, 2.32, 0);
  const techo = geoBisel(1.4, 0.14, 1.6, 0.05); techo.translate(0.72, 2.98, 0);
  const rem = geoBisel(3.4, 0.95, 2.0, 0.12); rem.translate(-1.95, 1.22, 0);
  const pico = new THREE.ConeGeometry(0.98, 1.05, 9); pico.translate(-1.95, 2.2, 0);
  const planaG = geoBisel(2.9, 0.42, 1.65, 0.1); planaG.translate(-1.95, 1.9, 0);
  const rueda = cilindro(1, 1, 1, 12); rueda.rotateX(Math.PI / 2);
  M.tCuerpo = instanciada(cuerpo, MAXT, mat(P.tractor));
  M.tCab = instanciada(cab, MAXT, new THREE.MeshStandardMaterial({ color: P.cristal, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.55 }));
  M.tTecho = instanciada(techo, MAXT, mat('#2c3a30'));
  M.tRem = instanciada(rem, MAXT, mat(P.remolque));
  M.tPico = DET.nivel ? instanciada(geoCarga(true, ['#3a2b45', '#5b4468', '#4d5a33']), MAXT, matPlano()) : instanciada(pico, MAXT, mat(P.vuelo));
  M.tPlana = DET.nivel ? instanciada(geoCarga(false, ['#6b5137', '#4a3826']), MAXT, matPlano()) : instanciada(planaG, MAXT, mat(P.suelo));
  if (DET.nivel) M.tPico.castShadow = M.tPico.receiveShadow = M.tPlana.castShadow = M.tPlana.receiveShadow = true;
  M.tRueda = instanciada(rueda, MAXT * 6, mat(P.rueda));

  // Montones, lotes en tránsito, palés
  M.montones = instanciada(DET.nivel ? geoMonton(2) : new THREE.ConeGeometry(1, 1, 8, 2).translate(0, 0.5, 0).toNonIndexed(), 64, mat('#ffffff', null, { capa: CAPA.grano, esc: 2.2 }));
  construirAceitunasMonton();
  M.trCubo = instanciada(geoRacimo(S.movil ? 10 : 18, 0.55, 0.45, 3), 16, matPlano());
  M.trLosa = instanciada(geoBisel(1.5, 0.45, 1.5, 0.08), 16, mat(P.suelo));
  M.palets = instanciada(geoBisel(1.4, 1.0, 1.2, 0.08), 36, mat(P.palet));
  M.carretillasH = instanciada(geoCarretilla(), 3, matPlano()); M.carretillasH.count = 0;
  const aroB = toro(0.45, 0.07, 6, 18); aroB.rotateX(Math.PI / 2);
  M.aroBot = malla(aroB, P.uja, 0, -50, 0);

  // Partículas: aceituna, gotas de aceite, polvo y humo
  M.part = instanciada(geoRacimo(3, 0.12, 0.08, 5).translate(0, -0.1, 0), 180, matPlano());
  M.gotas = instanciada(new THREE.IcosahedronGeometry(0.34, SEG(0, 3)), 120, mat('#d2b21c', { emissive: '#5a4700' }, { capa: 0 }));
  M.polvo = instanciada(new THREE.IcosahedronGeometry(SEG(0.42, 0.5), SEG(0, 3)), S.movil ? 50 : 140, materialNube({ color: '#dcc7a3', transparent: true, opacity: 0.34, depthWrite: false })); M.polvo.castShadow = false;
  M.humo = instanciada(new THREE.IcosahedronGeometry(SEG(0.62, 0.72), SEG(0, 3)), S.movil ? 40 : 90, materialNube({ color: '#f4f1ea', emissive: '#4a4845' }));
  M.polvo.castShadow = M.humo.castShadow = false;

  // Halos de logro
  M.halos = [0, 1, 2, 3].map(() => {
    const h = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 96), new THREE.MeshBasicMaterial({ color: P.uja, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    h.rotation.x = -Math.PI / 2; h.position.y = 0.4; h.visible = false; E.add(h); return h;
  });

  construirLugares();
  construirVida();
  construirRitmo();
  construirVivo(E);

  // Sombras: todo proyecta y recibe salvo lo marcado
  if (!S.movil) E.traverse((o) => {
    if (!o.isMesh || o === M.nubes.im || (o.material && (o.material.isMeshBasicMaterial || o.material.isShaderMaterial))) return;
    if (o.material && o.material.transparent) return;
    o.receiveShadow = true;
    if (!o.userData.soloRecibe) o.castShadow = true;
  });

  S.camara = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 2800);
  construirHolo();
}

/* ================================================================== */
/* Estilo Kenney: relieve suave, olivos, depósitos, vida y modelos     */
/* ================================================================== */
function prng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const RUIDO = new SimplexNoise({ random: prng(20261210) });
function distRect(x, z, x0, z0, x1, z1) { return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); }
/* ================================================================== */
/* Diorama: peana de terreno con cortes en capas, suelo con oficio     */
/* ================================================================== */
/* Guion de color (sRGB): pocos tonos armónicos y siempre con variación de valor */
const GUION = {
  tierra: '#c9935f', tierraO: '#b98456', tierraC: '#d6a472', calle: '#ddb789', rodada: '#c49a6c', cuneta: '#a9784f',
  secaA: '#b6b46a', secaB: '#9aa05a', hormigon: '#d9d3c8', junta: '#aaa196', desgaste: '#c4b9a8', chapa: '#2f6b4a', teja: '#c0623f',
  corteTierra: '#9a6640', corteOscuro: '#6a432c', roca: '#8f8b86', rocaO: '#7a7671', amarillo: '#e8c547', alpechin: '#3a2a21'
};
const DIO = { x0: -120, x1: 150, z0: -98, z1: 60, base: -4.2, bisel: 0.5 };
/* Caminos de tierra [ax, az, bx, bz, ancho]: llegada, pista del campo, camino trasero del recinto */
const CAMINOS = [[-121, 7, -42, 7, 9], [-71, -35, -71, 4, 4.6], [-42, 27.5, 110, 27.5, 6.6], [110, 27, 151, 27, 5], [-104, 7, -110, -99, 4], [126, 27, 132, -99, 4]];
function distCamino(x, z) {
  let d = 1e9;
  for (const [ax, az, bx, bz, w] of CAMINOS) {
    const abx = bx - ax, abz = bz - az, h = clamp(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz), 0, 1);
    d = Math.min(d, Math.hypot(x - ax - abx * h, z - az - abz * h) - w / 2);
  }
  return d;
}
const enRecinto = (x, z, m) => { const R = L.recinto; return x > R.x0 - m && x < R.x1 + m && z > R.z0 - m && z < R.z1 + m; };
const enCampo = (x, z, m) => { const C = L.campo; return x > C.x0 - m && x < C.x0 + C.w + m && z > C.z0 - m && z < C.z0 + C.d + m; };
/* Altura: llano en el recinto, el campo y los caminos; lomas suaves de baja frecuencia en el olivar */
function altura(x, z) {
  const R = L.recinto, C = L.campo;
  const dPlano = Math.min(distRect(x, z, R.x0 - 14, R.z0 - 10, R.x1 + 14, R.z1 + 10), distRect(x, z, C.x0 - 6, C.z0 - 6, C.x0 + C.w + 6, C.z0 + C.d + 6), Math.max(0, distCamino(x, z) - 1));
  const k = suave(clamp(dPlano / 45, 0, 1));
  return k * (RUIDO.noise(x * 0.011, z * 0.011) * 1.9 + RUIDO.noise(x * 0.035 + 7, z * 0.035) * 0.45 + 1.9);
}
function materialSuelo() {
  const m = nuevoMat({ vertexColors: true, flatShading: true }, { capa: CAPA.tierra });
  const cam = CAMINOS.map(([ax, az, bx, bz]) => new THREE.Vector4(ax, az, bx, bz)), anc = CAMINOS.map((c) => c[4]);
  const v3 = (h) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };   // lineal
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCam = { value: cam }; sh.uniforms.uAnc = { value: anc };
    sh.vertexShader = 'attribute float aOlivar; varying float vOlivar; varying vec3 vMundo;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOlivar = aOlivar; vMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform vec4 uCam[${cam.length}]; uniform float uAnc[${cam.length}]; varying float vOlivar; varying vec3 vMundo;
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 w = vMundo.xz; vec3 c = diffuseColor.rgb;
  float dC = 1e5, aC = 4.0;
  for (int i = 0; i < ${cam.length}; i++) { vec2 a = uCam[i].xy, ab = uCam[i].zw - a; float h = clamp(dot(w - a, ab) / dot(ab, ab), 0.0, 1.0); float d = length(w - a - ab * h) - uAnc[i] * 0.5; if (d < dC) { dC = d; aC = uAnc[i]; } }
  // Marco real: bajo cada fila, franja más oscura con la poceta; entre filas, calle más clara con rodadas
  float olv = vOlivar * smoothstep(1.2, 3.5, dC);
  float f = abs(fract((w.y + 200.0) / 7.0 + 0.5) - 0.5) * 7.0;
  float ruido = vn(w * 0.9);
  c = mix(c, ${v3(GUION.tierraO)}, olv * (1.0 - smoothstep(1.1, 1.8, f)) * (0.6 + 0.25 * ruido));
  c = mix(c, ${v3(GUION.calle)}, olv * smoothstep(2.0, 2.9, f) * 0.5);
  c = mix(c, ${v3(GUION.rodada)}, olv * (1.0 - smoothstep(0.1, 0.24, abs(f - 2.85))) * 0.55);
  c = mix(c, mix(${v3(GUION.secaA)}, ${v3(GUION.secaB)}, ruido), olv * smoothstep(0.72, 0.9, vn(w * 0.35 + 9.0)) * smoothstep(1.6, 2.4, f) * 0.6);
  // Caminos: tierra clara con dos rodadas, cuneta oscura y borde de hierba seca
  if (dC < 3.6) {
    float dc = dC + aC * 0.5, rr = min(1.25, aC * 0.26);
    vec3 cam = mix(${v3(GUION.calle)}, ${v3(GUION.rodada)}, (1.0 - smoothstep(0.24, 0.42, abs(dc - rr))) * 0.85);
    cam *= 0.96 + 0.08 * vn(w * 1.7);
    float cun = (1.0 - smoothstep(0.75, 1.05, dC)) * smoothstep(-0.05, 0.15, dC);
    float her = (1.0 - smoothstep(1.4, 3.4, dC + ruido * 0.8)) * smoothstep(0.8, 1.05, dC);
    c = mix(c, mix(${v3(GUION.secaA)}, ${v3(GUION.secaB)}, h21(floor(w * 1.4))), her * 0.85);
    c = mix(c, ${v3(GUION.cuneta)}, cun * 0.8);
    c = mix(c, cam, 1.0 - smoothstep(-0.15, 0.1, dC));
  }
  diffuseColor.rgb = c;
}`);
  };
  return m;
}
function construirSuelo(E, M) {
  const paso = S.movil ? 6 : 2.5, nx = Math.round((DIO.x1 - DIO.x0) / paso), nz = Math.round((DIO.z1 - DIO.z0) / paso);
  const sg = new THREE.PlaneGeometry(DIO.x1 - DIO.x0, DIO.z1 - DIO.z0, nx, nz); sg.rotateX(-Math.PI / 2); sg.translate((DIO.x0 + DIO.x1) / 2, 0, (DIO.z0 + DIO.z1) / 2);
  const pos = sg.attributes.position, borde = (x, z) => Math.min(x - DIO.x0, DIO.x1 - x, z - DIO.z0, DIO.z1 - z);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), b = borde(x, z);
    const micro = (hash01(x * 1.31 + z * 7.17) - 0.5) * (enRecinto(x, z, 2) ? 0.04 : 0.16);
    pos.setY(i, altura(x, z) + micro - (b < 0.1 ? DIO.bisel : b < paso + 0.1 ? DIO.bisel * 0.2 : 0));
  }
  if (DET.nivel) sg.computeVertexNormals();
  const sgn = sg.toNonIndexed(), pn = sgn.attributes.position, cols = new Float32Array(pn.count * 3), olv = new Float32Array(pn.count);
  const cT = col(GUION.tierra), cO = col(GUION.tierraO), cC = col(GUION.tierraC), cS = col(GUION.secaA), cS2 = col(GUION.secaB), ct = new THREE.Color();
  for (let i = 0; i < pn.count; i += 3) {
    const x = (pn.getX(i) + pn.getX(i + 1) + pn.getX(i + 2)) / 3, z = (pn.getZ(i) + pn.getZ(i + 1) + pn.getZ(i + 2)) / 3;
    const n = RUIDO.noise(x * 0.018, z * 0.018), m2 = RUIDO.noise(x * 0.06 + 11, z * 0.06 - 4);
    ct.copy(cT).lerp(n > 0 ? cC : cO, Math.min(1, Math.abs(n) * 1.1)).lerp(m2 > 0 ? cC : cO, Math.abs(m2) * 0.35);
    // Hierba seca en la orla exterior de la valla del recinto y en el borde de la peana
    const R = L.recinto, dR = distRect(x, z, R.x0, R.z0, R.x1, R.z1), b = borde(x, z);
    if ((dR > 0.4 && dR < 4.5) || b < 5) ct.lerp(hash01(i * 0.11) > 0.5 ? cS : cS2, 0.55 + 0.25 * hash01(i * 0.53));
    ct.offsetHSL(0, 0, (hash01(i * 0.37) - 0.5) * 0.03);
    const o = !enRecinto(x, z, 3) && !enCampo(x, z, 3) && b > 3 ? 1 : 0;
    if (DET.nivel) for (let k = 0; k < 3; k++) {   // color por vértice: sin triángulos a la vista
      const X = pn.getX(i + k), Z = pn.getZ(i + k), n1 = RUIDO.noise(X * 0.018, Z * 0.018), n2 = RUIDO.noise(X * 0.06 + 11, Z * 0.06 - 4), dr = distRect(X, Z, R.x0, R.z0, R.x1, R.z1);
      ct.copy(cT).lerp(n1 > 0 ? cC : cO, Math.min(1, Math.abs(n1) * 1.1)).lerp(n2 > 0 ? cC : cO, Math.abs(n2) * 0.35);
      if ((dr > 0.4 && dr < 4.5) || borde(X, Z) < 5) ct.lerp(hash01(X * 3.1 + Z) > 0.5 ? cS : cS2, 0.5 + 0.25 * hash01(X + Z * 5.3));
      cols[(i + k) * 3] = ct.r; cols[(i + k) * 3 + 1] = ct.g; cols[(i + k) * 3 + 2] = ct.b; olv[i + k] = !enRecinto(x, z, 3) && !enCampo(x, z, 3) && b > 3 ? 1 : 0;
    }
    else for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = ct.r; cols[(i + k) * 3 + 1] = ct.g; cols[(i + k) * 3 + 2] = ct.b; olv[i + k] = o; }
  }
  sgn.setAttribute('color', new THREE.BufferAttribute(cols, 3)); sgn.setAttribute('aOlivar', new THREE.BufferAttribute(olv, 1)); if (!DET.nivel) sgn.computeVertexNormals(); sg.dispose();
  const suelo = new THREE.Mesh(sgn, materialSuelo());
  suelo.receiveShadow = true; suelo.userData.soloRecibe = true; E.add(suelo);
  // Cortes laterales de la peana en capas: tierra, franja oscura y roca gris de base dentada
  const contorno = [], hx = (x, z) => altura(x, z) - DIO.bisel;
  for (let x = DIO.x0; x < DIO.x1; x += paso) contorno.push([x, DIO.z1]);
  for (let z = DIO.z1; z > DIO.z0; z -= paso) contorno.push([DIO.x1, z]);
  for (let x = DIO.x1; x > DIO.x0; x -= paso) contorno.push([x, DIO.z0]);
  for (let z = DIO.z0; z < DIO.z1; z += paso) contorno.push([DIO.x0, z]);
  const tri = [], tc = [], capas = [[0, -1.1, GUION.corteTierra], [-1.1, -1.55, GUION.corteOscuro], [-1.55, null, GUION.roca]];
  const pon = (a, b, c2, colr) => { tri.push(...a, ...b, ...c2); for (let k = 0; k < 3; k++) tc.push(colr.r, colr.g, colr.b); };
  for (let i = 0; i < contorno.length; i++) {
    const [xa, za] = contorno[i], [xb, zb] = contorno[(i + 1) % contorno.length];
    const ya = hx(xa, za), yb = hx(xb, zb), fa = DIO.base - 1.4 * hash01(xa * 0.7 + za * 1.3), fb = DIO.base - 1.4 * hash01(xb * 0.7 + zb * 1.3);
    capas.forEach(([t, u, h], k) => {
      const a0 = k === 0 ? ya : ya + t, b0 = k === 0 ? yb : yb + t, a1 = u === null ? fa : ya + u, b1 = u === null ? fb : yb + u;
      const c0 = col(h).clone(); if (k === 2) c0.lerp(col(GUION.rocaO), hash01(i * 3.1)); c0.offsetHSL(0, 0, (hash01(i * 1.7 + k) - 0.5) * 0.04);
      pon([xa, a0, za], [xa, a1, za], [xb, b0, zb], c0); pon([xb, b0, zb], [xa, a1, za], [xb, b1, zb], c0);
    });
  }
  const gc = new THREE.BufferGeometry(); gc.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); gc.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3)); gc.computeVertexNormals();
  const corte = new THREE.Mesh(gc, nuevoMat({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
  corte.userData.soloRecibe = true; E.add(corte);
  // Fondo: llanura de calima (del color de la niebla) y sombra suave bajo la peana
  // La llanura se difumina hacia el horizonte: tierra templada cerca de la peana y color del horizonte a lo lejos
  M.calimaU = { uCerca: { value: col('#d9b98e') }, uLejos: { value: col('#efdcc0') } };
  M.calima = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: M.calimaU, fog: false,
    vertexShader: 'varying vec2 vXZ; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uCerca; uniform vec3 uLejos; varying vec2 vXZ; void main(){ float d = length((vXZ - vec2(15.0, -19.0)) * vec2(0.75, 1.0)); float lejos = smoothstep(110.0, 420.0, d); vec3 c = mix(uCerca, uLejos, lejos); float parc = sin(vXZ.x * 0.021 + sin(vXZ.y * 0.013) * 2.0) * sin(vXZ.y * 0.017 + 1.3); float fil = step(0.55, fract(vXZ.y / 8.0)); float k = (1.0 - smoothstep(160.0, 900.0, d)) * smoothstep(120.0, 200.0, d); c *= 1.0 - k * (0.05 * fil * step(0.0, parc) + 0.035 * step(0.3, parc)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
  }));
  M.calima.position.y = DIO.base - 3.5; E.add(M.calima);
  const lz = lienzo(256, 256), g = lz.getContext('2d'), gr = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  gr.addColorStop(0, 'rgba(60,45,70,.55)'); gr.addColorStop(0.62, 'rgba(60,45,70,.4)'); gr.addColorStop(1, 'rgba(60,45,70,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const sombra = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texturaDe(lz), transparent: true, depthWrite: false }));
  sombra.scale.set((DIO.x1 - DIO.x0) * 1.45, 1, (DIO.z1 - DIO.z0) * 1.6); sombra.position.set((DIO.x0 + DIO.x1) / 2 + 12, DIO.base - 3.4, (DIO.z0 + DIO.z1) / 2 + 10);
  E.add(sombra);
}

/* Soleras de hormigón cálido con juntas, desgaste y bordillo; marcas viales; manchas y charcos */
const SOLERAS = [
  { r: [-44, -6, -11, 16], sin: ['E'], hueco: ['O', 0.5, 13.5] },
  { r: [-11, -2, 15, 16], sin: ['O'], hueco: ['S', -11, 9.5] },
  { r: [-11, 16, 9.5, 25.3], sin: ['N', 'E', 'S'] },   // tolva de recepción: los remolques descargan sobre hormigón
  { r: [42, -8, 84, 16], sin: [] },
  { r: [86, -15, 107, 15], sin: [] }
];
function materialSolera(r) {
  const m = nuevoMat({ color: '#ffffff' }, { capa: CAPA.hormigon });
  const v3 = (h) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRect = { value: new THREE.Vector4(...r) };
    sh.vertexShader = 'varying vec3 vMundo;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform vec4 uRect; varying vec3 vMundo;
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 w = vMundo.xz, celda = floor(w / 4.0), q = fract(w / 4.0);
  vec3 c = ${v3(GUION.hormigon)} * (0.95 + 0.07 * h21(celda));
  float man = vn(w * 0.22) * vn(w * 0.9 + 3.0);
  c = mix(c, ${v3(GUION.desgaste)}, smoothstep(0.35, 0.7, man) * 0.55);
  float dB = min(min(w.x - uRect.x, uRect.z - w.x), min(w.y - uRect.y, uRect.w - w.y));
  float esq = min(min(length(w - uRect.xy), length(w - uRect.zw)), min(length(w - uRect.xw), length(w - uRect.zy)));
  c = mix(c, ${v3(GUION.desgaste)} * 0.94, (1.0 - smoothstep(0.4, 1.6, dB)) * 0.35 + (1.0 - smoothstep(1.0, 4.5, esq + vn(w * 1.3) * 1.5)) * 0.5);
  float j = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)) * 4.0;
  c = mix(c, ${v3(GUION.junta)}, (1.0 - smoothstep(0.03, 0.06, j)) * 0.75);
  diffuseColor.rgb = c;
}`);
  };
  return m;
}
function construirSoleras(E, M) {
  const ALTO = 0.08, bord = [];
  for (const s of SOLERAS) {
    const [x0, z0, x1, z1] = s.r;
    const losa = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, ALTO, z1 - z0), materialSolera(s.r));
    losa.position.set((x0 + x1) / 2, ALTO / 2, (z0 + z1) / 2); losa.receiveShadow = true; losa.userData.soloRecibe = true; E.add(losa);
    const tramo = (ax, az, bx, bz) => { const l = Math.hypot(bx - ax, bz - az); if (l < 0.3) return; bord.push(bisel3(Math.abs(bx - ax) + 0.3, 0.2, Math.abs(bz - az) + 0.3, 0.05, (ax + bx) / 2, ALTO + 0.1, (az + bz) / 2)); };
    const lados = { N: [x0, z0, x1, z0], S: [x0, z1, x1, z1], O: [x0, z0, x0, z1], E: [x1, z0, x1, z1] };
    for (const k in lados) {
      if (s.sin.includes(k)) continue;
      const [ax, az, bx, bz] = lados[k];
      if (s.hueco && s.hueco[0] === k) { const [, h0, h1] = s.hueco; if (k === 'N' || k === 'S') { tramo(ax, az, h0, az); tramo(h1, az, bx, bz); } else { tramo(ax, az, ax, h0); tramo(ax, h1, bx, bz); } } else tramo(ax, az, bx, bz);
    }
  }
  const mb = new THREE.Mesh(unir(bord, bord.map((_, i) => (i % 3 ? '#e8e3da' : '#dcd5ca'))), matPlano());
  mb.castShadow = mb.receiveShadow = !S.movil; E.add(mb);
  // Marcas viales: carriles amarillos discontinuos, flechas hacia la báscula y línea de parada
  const marcas = [], y = ALTO + 0.012;
  for (let x = -43; x < -19; x += 3.2) for (const z of [L.carriles[1][0] - 2.1, L.carriles[1][0] + 2.1]) marcas.push(caja3(1.8, 0.01, 0.16, x + 0.9, y, z));
  const fl = new THREE.Shape(); fl.moveTo(0, -0.28); fl.lineTo(1.2, -0.28); fl.lineTo(1.2, -0.7); fl.lineTo(2.2, 0); fl.lineTo(1.2, 0.7); fl.lineTo(1.2, 0.28); fl.lineTo(0, 0.28); fl.lineTo(0, -0.28);
  for (const x of [-38, -30]) marcas.push(new THREE.ShapeGeometry(fl).rotateX(-Math.PI / 2).translate(x, y, L.carriles[1][0]));
  // Zona de espera rayada y paso de peatones de la oficina a la báscula
  const rayado = (x0, z0, x1, z1) => { marcas.push(caja3(x1 - x0, 0.01, 0.14, (x0 + x1) / 2, y, z0), caja3(x1 - x0, 0.01, 0.14, (x0 + x1) / 2, y, z1), caja3(0.14, 0.01, z1 - z0, x0, y, (z0 + z1) / 2), caja3(0.14, 0.01, z1 - z0, x1, y, (z0 + z1) / 2));
    for (let x = x0 + 0.9; x < x1 - 0.3; x += 1.1) marcas.push(new THREE.BoxGeometry(0.16, 0.01, (z1 - z0) * 1.18).rotateY(0.6).translate(x, y, (z0 + z1) / 2)); };
  rayado(-44, -5.6, -29.4, -4.9);
  for (let k = 0; k < 6; k++) marcas.push(caja3(0.5, 0.01, 2.2, -17.5 + k * 0.95, y, -2.3 + 0));
  const amar = unir(marcas, marcas.map((_, i) => (i >= marcas.length - 6 ? '#f4f1ea' : GUION.amarillo)));
  const blanco = unir([caja3(0.35, 0.01, 4.4, -17.6, y, L.carriles[1][0])], ['#f4f1ea']);
  const mm = new THREE.Mesh(mergeGeometries([amar, blanco]), nuevoMat({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  mm.receiveShadow = true; E.add(mm);
  // Charcos de alpechín (brillantes) y aceituna caída junto al patio
  const charcos = [];
  [[21, 1.5, 1.6], [23.5, 9.5, 1.1], [16.5, 13.5, 0.9], [44.5, 13, 1.2], [-6, 14.5, 0.8]].forEach(([x, z, r], k) => {
    const g = new THREE.CircleGeometry(1, SEG(14, 72)), p = g.attributes.position;
    for (let i = 1; i < p.count; i++) { const f = r * (DET.nivel ? 0.95 + 0.3 * RUIDO.noise(p.getX(i) * 1.6 + k * 7, p.getY(i) * 1.6) : 0.75 + 0.45 * hash01(i * 2.3 + k * 7)); p.setXY(i, p.getX(i) * f * 1.3, p.getY(i) * f); }
    charcos.push(g.rotateX(-Math.PI / 2).rotateY(k).translate(x, ALTO + 0.008, z));
  });
  const ch = new THREE.Mesh(mergeGeometries(charcos), DET.nivel ? new THREE.MeshStandardMaterial({ color: '#4d382a', roughness: 0.12, transparent: true, opacity: 0.72, polygonOffset: true, polygonOffsetFactor: -1 }) : new THREE.MeshPhongMaterial({ color: '#6a5140', specular: '#b0a08a', shininess: 80, polygonOffset: true, polygonOffsetFactor: -1 }));
  ch.receiveShadow = true; E.add(ch);
  // Aceituna caída: grupitos de 5 a 8 junto a los focos de trasiego (nunca sueltas)
  const focos = [[16.8, 2], [16.8, 6.5], [17, 11]], r = prng(31), nG = S.movil ? 1 : 2, gs = [];
  focos.forEach(([fx, fz], f) => { for (let g = 0; g < nG; g++) { const a = r() * 6.28, d = r() * 1.3, x = fx + Math.cos(a) * d, z = Math.min(15.6, fz + Math.sin(a) * d);
    gs.push(geoRacimo(5 + Math.floor(r() * 4), 0.22, 0.02, f * 10 + g).translate(x, ALTO - 0.02, z)); } });
  const ac = new THREE.Mesh(mergeGeometries(gs), matPlano()); ac.receiveShadow = true; E.add(ac);
}

/* Carretilla elevadora a lo Kenney (no está en los kits): chasis amarillo, contrapeso, mástil y horquillas */
function geoCarretilla(sinHorquillas) {
  const p = [], c = [], pz = (g, h) => { p.push(g); c.push(h); };
  pz(bisel3(2.2, 0.9, 1.3, 0.14, 0, 0.75, 0), '#f2b630'); pz(bisel3(0.7, 1.1, 1.3, 0.14, -0.95, 0.85, 0), '#3c3d45');
  for (const z of [-0.55, 0.55]) { pz(caja3(0.1, 1.5, 0.1, 0.55, 1.95, z), '#3c3d45'); pz(caja3(0.1, 1.5, 0.1, -0.55, 1.95, z), '#3c3d45'); }
  pz(bisel3(1.3, 0.1, 1.3, 0.03, 0, 2.72, 0), '#3c3d45'); pz(bisel3(0.5, 0.45, 0.8, 0.08, -0.1, 1.42, 0), '#2f3a44');
  for (const z of [-0.45, 0.45]) pz(caja3(0.12, 3.0, 0.12, 1.2, 1.6, z), '#5a5f66');
  if (!sinHorquillas) for (const z of [-0.32, 0.32]) pz(caja3(1.2, 0.07, 0.16, 1.85, 0.35, z), '#5a5f66');
  // Quien conduce
  pz(bisel3(0.36, 0.55, 0.5, 0.08, -0.12, 1.72, 0), '#f08a24'); pz(bisel3(0.36, 0.36, 0.38, 0.1, -0.12, 2.16, 0), '#e9b48c'); pz(cilindro(0.26, 0.28, 0.16, 12).translate(-0.12, 2.4, 0), '#f7f3e8'); for (const z of [-0.27, 0.27]) pz(bisel3(0.5, 0.12, 0.12, 0.03, 0.14, 1.72, z), '#e9b48c');
  for (const [x, z, rr] of [[0.7, 0.62, 0.38], [0.7, -0.62, 0.38], [-0.75, 0.62, 0.32], [-0.75, -0.62, 0.32]]) pz(DET.nivel ? conSusColores(geoRueda(rr, 0.28, 16).rotateY(Math.PI / 2).translate(x, rr, z)) : cilindro(rr, rr, 0.3, 8).rotateX(Math.PI / 2).translate(x, rr, z), '#2a2a2e');
  if (DET.nivel) {
    pz(toro(0.17, 0.022, 8, 24).rotateY(Math.PI / 2).rotateZ(0.5).translate(0.42, 1.6, 0), '#1d1f22'); pz(cilindro(0.025, 0.025, 0.5, 8).rotateZ(0.5).translate(0.52, 1.42, 0), '#1d1f22'); pz(bisel3(0.14, 0.6, 0.7, 0.05, -0.36, 1.75, 0), '#2f3a44');
    for (const z of [-0.5, 0.5]) { pz(cilindro(0.09, 0.09, 0.08, 20).rotateZ(Math.PI / 2).translate(0.62, 2.6, z), '#fff3cf'); pz(bisel3(0.04, 0.12, 0.2, 0.015, -1.3, 1.1, z), '#d8262b'); }
    pz(cilindro(0.06, 0.06, 2.4, 14).translate(1.12, 1.4, 0), '#c3cacd'); for (const y of [0.4, 1.5, 3.0]) pz(bisel3(0.1, 0.12, 1.0, 0.02, 1.2, y, 0), '#3c3d45'); for (let k = 0; k < 4; k++) pz(caja3(0.04, 1.1, 0.04, 1.3, 1.0, -0.42 + k * 0.28), '#3c3d45');
    pz(new THREE.SphereGeometry(0.1, 18, 10).translate(-0.3, 2.86, 0), '#f39a1e');
  }
  return unir(p, c);
}
/* Palé con sacos o con cajas de botellas */
function geoPale(carga) {
  const p = [], c = [], pz = (g, h) => { p.push(g); c.push(h); };
  for (const z of [-0.5, 0, 0.5]) pz(caja3(1.2, 0.12, 0.16, 0, 0.06, z), '#a8784c');
  pz(caja3(1.25, 0.05, 1.2, 0, 0.145, 0), '#c49a66');
  if (carga === 'sacos') for (let i = 0; i < 6; i++) pz(bisel3(0.55, 0.26, 0.38, 0.11, (i % 2 - 0.5) * 0.58, 0.31 + Math.floor(i / 4) * 0.27, ((Math.floor(i / 2) % 2) - 0.5) * 0.42 + (i >= 4 ? 0.2 : 0)), i % 2 ? '#e2d5b3' : '#d6c7a2');
  else if (carga === 'cajas') for (let i = 0; i < 4; i++) pz(bisel3(0.55, 0.42, 0.55, 0.05, (i % 2 - 0.5) * 0.58, 0.38 + 0, (Math.floor(i / 2) - 0.5) * 0.58), i % 2 ? '#c9a36e' : '#bf9862');
  return unir(p, c);
}
/* Viñetas de trabajo: cada zona cuenta algo con un grupo de props */
function construirVinetas(E) {
  const mp = matPlano(), pon = (g, x, z, giro) => { const m = new THREE.Mesh(g, mp); m.position.set(x, 0.08, z); m.rotation.y = giro || 0; m.castShadow = m.receiveShadow = !S.movil; E.add(m); return m; };
  const sacos = geoPale('sacos'), cajas = geoPale('cajas'), vacio = geoPale(null);
  // Palots (cajones de campo) apilados en el borde de la solera de la báscula
  const palot = unir([bisel3(1.3, 0.75, 1.1, 0.08, 0, 0.375, 0), caja3(1.1, 0.06, 0.9, 0, 0.76, 0)], ['#3f7d4e', '#2f5f3b']);
  [[-42, 14.4, 0], [-40.6, 14.4, 0], [-42, 14.4, 1], [-39.2, 14.5, 0], [13.6, 15, 0], [12.2, 15, 0], [13.6, 15, 1], [-9.6, 0.6, 0], [-8.2, 0.6, 0], [-9.6, 0.6, 1]].forEach(([x, z, k]) => { pon(palot, x, z, 0).position.y = 0.08 + k * 0.78; });
  // Patio: la carretilla aparcada junto a palés de sacos y una pila de palés vacíos
  pon(sacos, 7.6, 0.3, 0.1); pon(sacos, 6.2, 0.4, -0.15);
  [0, 1, 2, 3].forEach((k) => { pon(vacio, 4.4, 0.35, 0.05 * k).position.y = 0.08 + k * 0.2; });
  // Báscula: palés y sacos junto a la oficina
  pon(sacos, -20.5, -3.2, 0.3); pon(vacio, -22, -3.4, 0.9);
  const vent = unir([bisel3(1.9, 1.3, 0.22, 0.06, -12.4, 1.75, -3.62), caja3(1.5, 0.95, 0.05, -12.4, 1.78, -3.49), bisel3(2.1, 0.12, 0.5, 0.04, -12.4, 1.08, -3.4), bisel3(2.3, 0.1, 0.8, 0.03, -12.4, 2.55, -3.3)], ['#e9e4da', '#2f3a44', '#9aa1a4', GUION.chapa]);
  const mv = new THREE.Mesh(vent, mp); mv.castShadow = !S.movil; E.add(mv);
  { const c = lienzoHD(256, 64), g = c.getContext('2d'); g.fillStyle = P.uja; g.fillRect(0, 0, 256, 64); g.fillStyle = '#fff'; g.font = '700 34px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BÁSCULA', 128, 34); plano(texturaDe(c), 2.4, 0.6, -15.2, 2.35, -3.6, 0); }
  pon(sacos, -5, 15.1, 0.2); pon(sacos, -3.5, 15.2, -0.1);
  // Depósitos: palés de cajas de botellas listos para el mercado
  pon(cajas, 81.8, -6.2, 0); pon(cajas, 80.4, -6.4, 0.1); pon(cajas, 81.2, -4.9, -0.1);
  // Mercado: carga del camión
  pon(cajas, 92.5, 13.2, 0); pon(cajas, 94, 13.4, 0.2); pon(sacos, 101, -12.5, 0.4); pon(cajas, 102.6, -12.2, 0);
}

/* ================================================================== */
/* Iteración 7: modelos propios con más oficio, entorno vivo, LOD      */
/* ================================================================== */
/* Tolva de acero: tronco de cono, aro, patas con cruces, escalera y aceituna asomando */
function construirTolva(g) {
  const p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
  pz(cilindro(1.75, 0.38, 2.3, 8).translate(0, 3.75, 0), '#d5dadc');
  pz(cilindro(1.84, 1.84, 0.24, 8).translate(0, 4.98, 0), '#9aa1a4');
  pz(cilindro(1.62, 1.62, 0.1, 8).translate(0, 5.0, 0), '#4a3550');            // boca llena
  { const rnd = prng(13); for (let k = 0; k < (S.movil ? 14 : 36); k++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 1.45; pz(geoAceituna().rotateY(rnd() * 3).translate(Math.cos(a) * r, 5.08 + (1 - r / 1.45) * 0.22 + rnd() * 0.05, Math.sin(a) * r), TONOS_ACEITUNA[k % 2]); } }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) pz(bisel3(0.2, 3.4, 0.2, 0.04, sx * 1.15, 1.7, sz * 1.15), '#6c7378');
  // Cruces de arriostrado en las cuatro caras
  const cruz = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, 2.4, z1 - z0), a = Math.atan2(2.4, Math.hypot(x1 - x0, z1 - z0)), ry = Math.atan2(-(z1 - z0), x1 - x0);
    for (const s of [1, -1]) pz(new THREE.BoxGeometry(l, 0.08, 0.08).rotateZ(s * a).rotateY(ry).translate((x0 + x1) / 2, 1.5, (z0 + z1) / 2), '#7f878b'); };
  cruz(-1.15, 1.15, 1.15, 1.15); cruz(-1.15, -1.15, 1.15, -1.15); cruz(1.15, -1.15, 1.15, 1.15); cruz(-1.15, -1.15, -1.15, 1.15);
  pz(bisel3(0.5, 0.5, 0.5, 0.08, 0, 2.35, 0), '#6c7378');
  // Escalera de acceso por la cara sur
  pz(caja3(0.06, 5.2, 0.06, -0.32, 2.6, 1.95), '#5a6166'); pz(caja3(0.06, 5.2, 0.06, 0.32, 2.6, 1.95), '#5a6166');
  for (let y = 0.4; y < 5.1; y += 0.42) pz(caja3(0.64, 0.05, 0.05, 0, y, 1.95), '#5a6166');
  const m = new THREE.Mesh(unir(p, c), matPlano()); m.castShadow = m.receiveShadow = !S.movil; g.add(m);
}
/* Báscula: rampas en los extremos y semáforo con luz roja o verde */
function extrasBascula(g) {
  const rampa = (s) => { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(1.1, 0); sh.lineTo(0, 0.34); sh.lineTo(0, 0); const e = new THREE.ExtrudeGeometry(sh, { depth: 3.1, bevelEnabled: false }); e.translate(0, 0, -1.55); if (s < 0) e.rotateY(Math.PI); return e.translate(s * 2.9, 0, 0); };
  const m = new THREE.Mesh(unir([rampa(1), rampa(-1), caja3(0.14, 2.6, 0.14, -3.3, 1.3, -2.1), bisel3(0.42, 0.95, 0.3, 0.06, -3.3, 2.95, -2.1)], ['#9aa1a4', '#9aa1a4', '#3c3d45', '#2a2b30']), matPlano());
  m.castShadow = !S.movil; g.add(m);
  const roja = new THREE.MeshBasicMaterial({ color: '#4a1c16' }), verde = new THREE.MeshBasicMaterial({ color: '#173b22' });
  const lr = new THREE.Mesh(new THREE.CircleGeometry(0.13, 10), roja), lv = new THREE.Mesh(new THREE.CircleGeometry(0.13, 10), verde);
  lr.position.set(-3.3, 3.17, -1.94); lv.position.set(-3.3, 2.75, -1.94); g.add(lr, lv);
  g.luces = { roja, verde, ocupada: null };
}
/* Almazara: muelle de carga con persiana en el lado este y tolva de recepción enterrada con rejilla en el patio */
function extrasAlmazara(E) {
  const N = L.nave, xe = N.x + N.w / 2;
  const p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
  pz(bisel3(2.4, 1.15, 5.6, 0.08, xe + 1.2, 0.575, 10.6), '#cfc8bb');
  pz(caja3(0.3, 0.3, 5.6, xe + 2.45, 1.0, 10.6), '#2a2b30');                                    // topes de goma
  for (let k = 0; k < 4; k++) pz(caja3(1.0, 0.22, 1.6, xe + 3.0 + k * 0.0, 0.11 + k * 0.0, 7.0 + k * 0.0), '#9aa1a4');
  pz(caja3(0.12, 3.3, 4.6, xe + 0.03, 2.8, 10.6), '#8f969a');                                    // marco de la persiana
  for (let y = 1.3; y < 4.3; y += 0.25) pz(caja3(0.06, 0.12, 4.2, xe + 0.1, y, 10.6), y % 0.5 < 0.25 ? '#c9ced0' : '#b3b9bc');
  pz(bisel3(0.4, 0.4, 5.4, 0.05, xe + 0.3, 4.6, 10.6), GUION.chapa);
  // Tolva de recepción enterrada: foso oscuro con rejilla y marco amarillo
  const rx = 12.2, rz = 4.4;
  pz(caja3(3.2, 0.02, 2.2, rx, 0.09, rz), '#1e1a1c');
  for (let k = 0; k < 9; k++) pz(caja3(0.06, 0.05, 2.0, rx - 1.4 + k * 0.35, 0.12, rz), '#5a5f66');
  for (const [w, d, x, z] of [[3.5, 0.18, rx, rz - 1.2], [3.5, 0.18, rx, rz + 1.2], [0.18, 2.6, rx - 1.7, rz], [0.18, 2.6, rx + 1.7, rz]]) pz(caja3(w, 0.06, d, x, 0.11, z), GUION.amarillo);
  const m = new THREE.Mesh(unir(p, c), matPlano()); m.castShadow = m.receiveShadow = !S.movil; E.add(m);
}
/* Depósitos: bancada de hormigón por fila y numeración pintada D-01…D-24 (un solo atlas) */
function extrasDepositos(E) {
  const D = L.dep, banc = [];
  for (const z of D.z) banc.push(bisel3((D.porFila - 1) * D.dx + 3.8, 0.3, 3.7, 0.06, D.x0 + (D.porFila - 1) * D.dx / 2, 0.15, z));
  const mb = new THREE.Mesh(unir(banc, banc.map(() => '#cfc8bb')), matPlano()); mb.receiveShadow = !S.movil; E.add(mb);
  const cols = 4, filas = 6, cv = lienzo(512, 384), g = cv.getContext('2d'), cw = 128, ch = 64;
  g.fillStyle = GUION.chapa; g.fillRect(0, 0, 512, 384);
  g.font = '700 44px "JetBrains Mono",Consolas,monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
  for (let k = 0; k < NDEP; k++) g.fillText('D-' + String(k + 1).padStart(2, '0'), (k % cols) * cw + cw / 2, Math.floor(k / cols) * ch + ch / 2 + 2);
  const tex = texturaDe(cv), ps = [];
  for (let k = 0; k < NDEP; k++) {
    const pl = new THREE.PlaneGeometry(1.4, 0.66), uv = pl.attributes.uv, c0 = k % cols, r0 = Math.floor(k / cols);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (c0 + uv.getX(i)) / cols, 1 - (r0 + 1 - uv.getY(i)) * ch / 384);
    const p = posDeposito(k), a = -0.3;
    ps.push(pl.rotateY(a).translate(p.x + Math.sin(a) * 1.5, 4.6, p.z + Math.cos(a) * 1.5));
  }
  const mn = new THREE.Mesh(mergeGeometries(ps), nuevoMat({ map: tex, polygonOffset: true, polygonOffsetFactor: -1 }));
  E.add(mn);
}
/* Aceitunas sobre los montones del patio (dos tonos: envero violeta y negro) */
function construirAceitunasMonton() {
  const n = S.movil ? 64 * 5 : 64 * 16, im = instanciada(geoAceituna(0.11), n, nuevoMat({ flatShading: true }));
  im.castShadow = false; S.M.monAc = { im, por: S.movil ? 5 : 16 };
}
function volcarAceitunasMonton(i, x, y, z, R, H, colorBase, dg) {
  const A = S.M.monAc; if (!A) return;
  for (let k = 0; k < A.por; k++) {
    const h = hash01(i * 31 + k * 7.3), a = hash01(i * 17 + k * 3.1) * 6.283, t = 0.12 + h * 0.78, r = R * (1 - t) * 1.03;
    _m.compose(_v.set(x + Math.cos(a) * r, y + t * H, z + Math.sin(a) * r), _q.setFromAxisAngle(_up, a), _s.set(1, 0.8, 1.15));
    A.im.setMatrixAt(i * A.por + k, _m);
    _c.copy(cc(colorBase === 'suelo' && k % 3 === 0 ? '#5d5a33' : TONOS_ACEITUNA[k % 2])).lerp(cc(P.degradado), dg * 0.8);
    A.im.setColorAt(i * A.por + k, _c);
  }
}
/* Entorno: cortijada, arroyo seco con adelfas, tendido eléctrico, cartel de acceso, balas de paja y recolección viva */
const RECO = [-90, 49];   // primer plano del mapa, abajo a la izquierda
const ESC_RECO = 1.3;      // la escena de vareo va un 30 % mayor para que se lea desde el mapa
function construirEntorno7(E) {
  const mp = matPlano(), M = S.M;
  const meter = (geo, sombra) => { const m = new THREE.Mesh(geo, mp); m.castShadow = sombra !== false && !S.movil; m.receiveShadow = !S.movil; E.add(m); return m; };
  // Cortijada blanca con teja en la esquina noroeste
  { const cx = -96, cz = -78, y = altura(cx, cz), p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
    const casa = (x, z, w, d, h, giro) => {
      const g = []; g.push(bisel3(w, h, d, 0.12, 0, h / 2, 0)); const cg = ['#f4f1ea'];
      const pend = 0.42, ancho = d / 2 / Math.cos(pend) + 0.35;
      for (const s of [-1, 1]) { g.push(bisel3(w + 0.6, 0.22, ancho, 0.06, 0, 0, 0).rotateX(s * pend).translate(0, h + Math.tan(pend) * d / 4 + 0.05, s * d / 4)); cg.push(GUION.teja); }
      const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, Math.tan(pend) * d / 2); sh.lineTo(-d / 2, 0);
      for (const s of [-1, 1]) { g.push(new THREE.ShapeGeometry(sh).rotateY(s * Math.PI / 2).translate(s * w / 2, h, 0)); cg.push('#f4f1ea'); }
      for (let k = 0; k < Math.floor(w / 2.4); k++) { g.push(caja3(0.8, 1.0, 0.06, -w / 2 + 1.3 + k * 2.4, h * 0.55, d / 2 + 0.02)); cg.push('#3e5a6b'); }
      g.push(caja3(1.1, 1.9, 0.06, w / 2 - 1.2, 0.95, d / 2 + 0.03)); cg.push('#6b4a33');
      g.push(caja3(w + 0.02, 0.35, d + 0.02, 0, 0.17, 0)); cg.push('#d9c9a8');                       // zócalo
      g.forEach((q, i) => { pz(q.rotateY(giro || 0).translate(x, 0, z), cg[i]); });
    };
    casa(cx, cz, 14, 6, 4.2, 0); casa(cx + 10.5, cz + 6, 6, 9, 3.4, Math.PI / 2); casa(cx - 9.5, cz + 4, 5, 6, 3.0, Math.PI / 2);
    pz(caja3(26, 1.4, 0.35, cx + 1, 0.7, cz + 12), '#efe9de'); pz(caja3(0.35, 1.4, 11, cx - 12, 0.7, cz + 6.5), '#efe9de');
    pz(cilindro(0.9, 1.1, 1.1, 8).translate(cx + 4, 0.55, cz + 8), '#e9e3d6');    // pozo
    const m = meter(unir(p, c)); m.position.y = y - 0.1;
    // Balas de paja junto a la cortijada
    const bal = []; [[-80, -70], [-78.6, -70.2], [-79.3, -70.1], [-84, -66.5], [-82.7, -66.4]].forEach(([x, z], k) => bal.push(bisel3(1.3, 0.75, 0.8, 0.12, x, altura(x, z) + 0.37 + (k === 2 ? 0.75 : 0), z)));
    meter(unir(bal, bal.map((_, k) => (k % 2 ? '#e0c068' : '#d6b45a'))));
  }
  // Arroyo seco: cauce de grava pálida que serpentea, con adelfas en las orillas
  { const pts = []; for (let t = 0; t <= 1.0001; t += 0.025) { const z = lerp(-97, -20, t), x = 128 + Math.sin(t * 7) * 6 + t * 12; pts.push([x, z]); }
    const tri = [], tc = [], ancho = 2.4;
    for (let i = 0; i < pts.length - 1; i++) {
      const [xa, za] = pts[i], [xb, zb] = pts[i + 1], dx = xb - xa, dz = zb - za, l = Math.hypot(dx, dz), nx = -dz / l * ancho, nz = dx / l * ancho;
      const A = [xa + nx, altura(xa + nx, za + nz) + 0.06, za + nz], B = [xa - nx, altura(xa - nx, za - nz) + 0.06, za - nz], C2 = [xb + nx, altura(xb + nx, zb + nz) + 0.06, zb + nz], D2 = [xb - nx, altura(xb - nx, zb - nz) + 0.06, zb - nz];
      const col2 = cc(i % 2 ? '#d9cdb5' : '#cfc2a8');
      tri.push(...A, ...B, ...C2, ...C2, ...B, ...D2); for (let k = 0; k < 6; k++) tc.push(col2.r, col2.g, col2.b);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3)); g.computeVertexNormals();
    const cau = new THREE.Mesh(g, nuevoMat({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); cau.receiveShadow = true; E.add(cau);
    // Adelfas: matas de verde oscuro con flores rosas, a ambas orillas
    const ad = [], ac = [];
    pts.forEach(([x, z], i) => { if (i % 2) return; for (const s of [-1, 1]) { const ox = x + s * (3.2 + hash01(i * 3 + s) * 1.2), oz = z + (hash01(i * 7 + s) - 0.5) * 2, yy = altura(ox, oz), r = 0.9 + hash01(i * 11 + s) * 0.5;
      ad.push(new THREE.IcosahedronGeometry(r, SEG(0, 2)).scale(1, 0.9, 1).translate(ox, yy + r * 0.8, oz)); ac.push('#4f6a3a');
      for (let k = 0; k < 4; k++) { const a = k * 1.7 + i; ad.push(new THREE.IcosahedronGeometry(0.17, 0).translate(ox + Math.cos(a) * r * 0.8, yy + r * (1.1 + 0.25 * (k % 2)), oz + Math.sin(a) * r * 0.8)); ac.push(k % 2 ? '#e58fb0' : '#f3b6cb'); } } });
    meter(unir(ad, ac));
  }
  // Tendido eléctrico junto al camino de llegada: postes de madera y cables con catenaria
  { const postes = [], cables = []; let prev = null;
    for (let x = -118; x <= -44; x += 18.5) { const z = 1.6, y = altura(x, z);
      postes.push(cilindro(0.13, 0.17, 7.5, 6).translate(x, y + 3.75, z), caja3(0.12, 0.12, 2.0, x, y + 7.1, z));
      if (prev) for (const dz of [-0.85, 0, 0.85]) { const seg = 10; for (let k = 0; k < seg; k++) { const t0 = k / seg, t1 = (k + 1) / seg, s0 = Math.sin(Math.PI * t0) * 0.9, s1 = Math.sin(Math.PI * t1) * 0.9;
        const a = new THREE.Vector3(lerp(prev[0], x, t0), lerp(prev[1], y, t0) + 7.2 - s0, z + dz), b = new THREE.Vector3(lerp(prev[0], x, t1), lerp(prev[1], y, t1) + 7.2 - s1, z + dz);
        cables.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.025, 3, false)); } }
      prev = [x, y]; }
    meter(unir(postes, postes.map((_, i) => (i % 2 ? '#4a4f55' : '#7a5b40'))));
    meter(unir(cables, cables.map(() => '#2a2b30')), false);
  }
  // Cartel de acceso al pie del camino, en el borde de la peana
  { const c = lienzoHD(512, 160), g = c.getContext('2d'); g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, 512, 160); g.fillStyle = P.uja; g.fillRect(0, 0, 512, 26); g.fillRect(0, 134, 512, 26);
    g.fillStyle = P.tinta; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 50px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillText('Olivarera El Orden', 256, 66);
    g.font = '600 30px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillStyle = '#4c4345'; g.fillText('S. Coop. And.', 256, 108);
    const x = -110, z = 13.2, y = altura(x, z);
    meter(unir([caja3(0.18, 3.4, 0.18, x - 2.4, y + 1.7, z), caja3(0.18, 3.4, 0.18, x + 2.4, y + 1.7, z), bisel3(5.6, 1.9, 0.14, 0.04, x, y + 3.0, z - 0.1)], ['#6b4a33', '#6b4a33', '#3c3d45']));
    plano(texturaDe(c), 5.3, 1.65, x, y + 3.0, z + 0.0, 0); }
  // Montón de hoja y ramón de la limpiadora, junto al patio (decorado; no cuenta como aceituna)
  meter(unir([geoMonton(3).scale(2.4, 1.55, 2.4).translate(4.6, 0.08, -2.4), geoMonton(4).scale(1.5, 0.95, 1.5).translate(6.6, 0.08, -1.6)], ['#8a8a4c', '#7a7a42']));
  // Recolección viva: olivo con mantos verdes, dos vareadores y un remolque esperando
  { const [x0, z0] = RECO, y0 = altura(x0, z0), V = geoOlivo(0), mats = S.M.matsOlivo;
    const t = new THREE.Mesh(V.tronco, mats.tronco), k = new THREE.Mesh(V.copa, materialCopaSuelta());
    for (const o of [t, k]) { o.position.set(x0, y0, z0); o.scale.setScalar(1.15 * ESC_RECO); o.castShadow = !S.movil; E.add(o); }
    const manto = new THREE.Mesh(new THREE.CircleGeometry(4.2, 9).rotateX(-Math.PI / 2), nuevoMat({ color: '#3f8a52', flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    manto.position.set(x0 + 0.5, y0 + 0.07, z0 + 0.4); manto.scale.set(1.2 * ESC_RECO, 1, ESC_RECO); manto.receiveShadow = true; E.add(manto);
    const ac = []; for (let i = 0; i < 40; i++) { const a = hash01(i * 3.3) * 6.28, r = Math.sqrt(hash01(i * 5.1)) * 3.6 * ESC_RECO; ac.push(geoAceituna(0.1).translate(x0 + 0.5 + Math.cos(a) * r * 1.2, y0 + 0.14, z0 + 0.4 + Math.sin(a) * r)); }
    meter(unir(ac, ac.map((_, i) => TONOS_ACEITUNA[i % 2])), false);
    const muneco = unir([
      bisel3(0.17, 0.62, 0.2, 0.04, 0, 0.31, 0.12), bisel3(0.17, 0.62, 0.2, 0.04, 0, 0.31, -0.12), bisel3(0.36, 0.66, 0.58, 0.08, 0, 0.95, 0),
      bisel3(0.46, 0.46, 0.46, 0.1, 0, 1.55, 0), cilindro(0.4, 0.4, 0.05, 8).translate(0, 1.8, 0), cilindro(0.22, 0.25, 0.2, 8).translate(0, 1.9, 0)
    ], ['#4a4f5e', '#4a4f5e', '#b5643f', '#e2b088', '#d9c28a', '#d9c28a']);
    const vareo = cilindro(0.035, 0.035, 4.2, 4).translate(0, 2.1, 0);
    M.vareadores = [[x0 + 2.6 * ESC_RECO, z0 + 1.6 * ESC_RECO, 2.6], [x0 - 2.2 * ESC_RECO, z0 + 2.4 * ESC_RECO, -0.5]].map(([x, z, giro], i) => {
      const g = new THREE.Group(); g.position.set(x, altura(x, z) + 0.05, z); g.rotation.y = giro; g.scale.setScalar(ESC_RECO);
      const cuerpo = new THREE.Mesh(muneco, mp); cuerpo.castShadow = !S.movil;
      const palo = new THREE.Mesh(vareo, nuevoMat({ color: '#c9a66b', flatShading: true })); palo.position.set(0.1, 1.2, 0.3); palo.rotation.x = -0.5;
      g.add(cuerpo, palo); g.userData = { palo, fase: i * 1.7 }; E.add(g); return g;
    });
    // El tractor con remolque que espera junto al tajo es uno de los de ambiente (ver volcarTractoresKenney)
  }
}
/* Copa de olivo sin instanciar (para el olivo de la recolección): mismo viento, a partir de la posición del objeto */
function materialCopaSuelta() {
  const m = matPlano();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTiempo = U_TIEMPO;
    sh.vertexShader = 'uniform float uTiempo;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  float alt = max(position.y - 1.2, 0.0);\n  transformed.x += sin(uTiempo * 1.3) * 0.07 * alt;\n  transformed.z += cos(uTiempo * 1.05) * 0.045 * alt;');
  };
  return m;
}
/* Detalle de proximidad (LOD): tornillos, rejillas de desagüe y manchas de aceite; se ve solo con la cámara cerca de C, D o F */
function construirDetalleCerca(E) {
  const p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
  // Tornillos en la base de cada depósito
  for (let k = 0; k < NDEP; k++) { const q = posDeposito(k); for (let j = 0; j < 8; j++) { const a = j / 8 * 6.283; pz(cilindro(0.06, 0.06, 0.08, 6).translate(q.x + Math.cos(a) * 1.28, 0.34, q.z + Math.sin(a) * 1.28), '#4a4f55'); } }
  // Rejillas de desagüe en las soleras
  for (const [x, z] of [[-28, 10.5], [-20, 3.8], [0, 4], [8, 13], [50, 1], [66, 8], [76, -4], [95, 6]]) {
    pz(caja3(1.4, 0.03, 0.5, x, 0.1, z), '#3c3d45'); for (let k = 0; k < 6; k++) pz(caja3(0.05, 0.035, 0.44, x - 0.55 + k * 0.22, 0.115, z), '#8a9296');
  }
  // Tornillería de las tolvas y las básculas
  for (const [x, z] of L.tolvas) for (let j = 0; j < 8; j++) { const a = j / 8 * 6.283; pz(cilindro(0.05, 0.05, 0.06, 6).rotateX(Math.PI / 2).translate(x + Math.cos(a) * 1.8, 4.98, z + Math.sin(a) * 1.8), '#4a4f55'); }
  const m = new THREE.Mesh(unir(p, c), matPlano()); E.add(m);
  // Manchas de aceite (oscuras y algo brillantes) junto a depósitos, almazara y muelle
  const man = [];
  [[47, 6], [55, -1.5], [60.5, 13], [71, 6], [80, 0], [38.5, 15], [41.5, 9], [26, 15.5], [-12, 8.5], [-25, 5.5]].forEach(([x, z], k) => {
    const g = new THREE.CircleGeometry(1, SEG(10, 60)), q = g.attributes.position;
    for (let i = 1; i < q.count; i++) { const f = DET.nivel ? 0.8 + 0.35 * RUIDO.noise(q.getX(i) * 1.8 + k * 5, q.getY(i) * 1.8) : 0.5 + 0.5 * hash01(i * 1.9 + k * 5); q.setXY(i, q.getX(i) * f * 1.1, q.getY(i) * f * 0.8); }
    man.push(g.rotateX(-Math.PI / 2).rotateY(k * 0.9).scale(0.9 + (k % 3) * 0.3, 1, 0.9 + (k % 2) * 0.3).translate(x, 0.095, z));
  });
  const mm = new THREE.Mesh(mergeGeometries(man), new THREE.MeshBasicMaterial({ color: '#5a4a32', transparent: true, opacity: 0.22, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -1 }));
  E.add(mm);
  S.M.detalleCerca = [m, mm];
}
function volcarDetalleCerca() {
  const M = S.M; if (!M.detalleCerca) return;
  const cerca = S.modo !== 'mapa' && !S.general && ['C', 'D', 'F'].includes(S.fase) && S.vista && S.camara.position.distanceTo(S.vista.t) < 75;
  for (const o of M.detalleCerca) o.visible = cerca;
}

/* ================================================================== */
/* Práctica del estudiante: «Tu código frente a la referencia»         */
/* ================================================================== */
/* practica = { k, valida, etiqueta, traza? }
   - k: coste de la implementación del estudiante respecto a la referencia (1 = igual; 2 = el doble de operaciones).
   - valida: si supera las pruebas. Si es false, el día se reproduce con la referencia y se dice.
   - etiqueta: nombre corto de la implementación («Tu cola enlazada»).
   - traza: opcional, [{ t, ops }] con las operaciones acumuladas del estudiante en las unidades de t de los eventos. */
function normPractica(p) {
  if (!p || typeof p !== 'object') return null;
  const k = Number(p.k);
  const traza = Array.isArray(p.traza) ? p.traza.filter((x) => x && isFinite(x.t) && isFinite(x.ops)).map((x) => ({ t: +x.t, ops: +x.ops })).sort((a, b) => a.t - b.t) : null;
  let T = p.traza && !Array.isArray(p.traza) && Array.isArray(p.traza.eventos) ? p.traza : null;
  if (!T) T = trazaDeLaCapa(p);
  const eventos = T ? {} : null;
  if (T) for (const e of T.eventos) if (Array.isArray(e) && typeof e[0] === 'string') (eventos[e[0]] = eventos[e[0]] || []).push(e);
  const rt = Number(p.ritmo);
  return { k: isFinite(k) && k > 0 ? clamp(k, 0.1, 50) : 1, ritmo: isFinite(rt) && rt > 0 ? rt : null, valida: p.valida !== false, etiqueta: String(p.etiqueta || 'Tu implementación').slice(0, 48), traza: traza && traza.length ? traza : null, eventos, lista: T ? T.eventos : null, sumas: T && T.sumas || null };
}
/* Traza real del banco de pruebas (JUEGO.md, «La traza»): la capa la guarda en la sesión; null si no hay */
const PRACTICA_FASE = { A: 'P1', B: 'P2', C: 'P4', D: 'P3', E: 'P5', G: 'P6' };
function trazaDeLaCapa(p) {
  try {
    const api = window.JuegoUI && window.JuegoUI.api; if (!api || typeof api.trazaPractica !== 'function') return null;
    const id = p.practica || p.id || PRACTICA_FASE[S.fase]; if (!id) return null;
    const t = api.trazaPractica(id);
    return t && Array.isArray(t.eventos) ? t : null;
  } catch (e) { return null; }
}
/* Siguiente evento de la traza del estudiante de un tipo (cíclico: la traza está muestreada); solo en la fase de su práctica */
/* P4 en C: avanza la traza, en su orden, hasta el siguiente evento del tipo pedido (M entra, S sale).
   La traza viene muestreada: el tamaño que anota cada evento manda sobre los lotes que se conocen. */
function trazaPatio(tipo, t) {
  const P_ = S.practica, D = S.D;
  if (!P_ || !P_.valida || S.fase !== 'C' || !P_.eventos || !P_.eventos.M || !P_.eventos.S) return null;
  const Le = P_.lista; S.trIdx = S.trIdx || {};
  let sale = null;
  for (let v = 0; v < Le.length; v++) {
    const i = S.trIdx.patio || 0; S.trIdx.patio = (i + 1) % Le.length;
    const e = Le[i]; if (e[0] !== 'M' && e[0] !== 'S') continue;
    if (!D.deTraza) { D.deTraza = true; D.montones.length = 0; }
    if (e[0] === 'M') D.montones.push({ id: String(e[2]), t, tipo: 'vuelo', slot: D.colaSlot++, ap: 1 });
    else { const k = D.montones.findIndex((m) => m.id === String(e[4])); if (k >= 0) sale = { m: D.montones.splice(k, 1)[0], i: k }; }
    const tam = Math.max(0, +e[5] || 0); D.tamTraza = tam;
    while (D.montones.length > tam || D.montones.length > 64) D.montones.shift();
    while (D.montones.length < Math.min(tam, 64)) D.montones.unshift({ id: 'sin-' + (D.colaSlot), t, tipo: 'vuelo', slot: D.colaSlot++, ap: 1, oculto: true });
    if (e[0] === tipo) return { e, sale };
  }
  return null;
}
function trazaSig(tipo, fase) {
  const P_ = S.practica; if (!P_ || !P_.valida || !P_.eventos || S.fase !== fase) return null;
  const L_ = P_.eventos[tipo]; if (!L_ || !L_.length) return null;
  S.trIdx = S.trIdx || {}; const i = S.trIdx[tipo] || 0; S.trIdx[tipo] = i + 1;
  return L_[i % L_.length];
}
function opsEvento(e) { const d = e.datos || {}; return Number(d.ops) || Number(d.sondeos) || Number(d.accesos) || Number(d.comparaciones) || 1; }
/* Operaciones acumuladas de la referencia (eventos ya aplicados) y del estudiante (traza o k × referencia) */
function contarOps() {
  const P_ = S.practica; if (!P_) return null;
  if (S.opsIdx == null || S.idx < S.opsIdx) { S.opsIdx = 0; S.opsRef = 0; }
  while (S.opsIdx < S.idx && S.opsIdx < S.eventos.length) S.opsRef += opsEvento(S.eventos[S.opsIdx++]);
  let tuyo = S.opsRef * (P_.valida ? P_.k : 1);
  if (P_.traza && P_.valida) {
    const T = P_.traza, t = S.simT;
    if (t <= T[0].t) tuyo = T[0].ops * clamp(t / Math.max(1e-6, T[0].t), 0, 1);
    else if (t >= T[T.length - 1].t) tuyo = T[T.length - 1].ops;
    else { let i = 1; while (T[i].t < t) i++; const a = T[i - 1], b = T[i]; tuyo = lerp(a.ops, b.ops, (t - a.t) / Math.max(1e-6, b.t - a.t)); }
  }
  return { ref: Math.round(S.opsRef), tuyo: Math.round(tuyo) };
}
/* Factor visible del coste: más espera en la báscula y más cola cuando el código es lento */
function kPractica() { const P_ = S.practica; return P_ && P_.valida ? P_.k : 1; }
function extraCola() { return S.D && S.D.rit ? Math.max(0, cuentaRitmo('tu', RITMO.dur).cola - cuentaRitmo('ref', RITMO.dur).cola) : 0; }
function textoVeredicto(k, valida) {
  if (!valida) return { nivel: 'lento', txt: 'No válida: no supera las pruebas y el día se reproduce con la referencia.' };
  if (k > 1.12) return { nivel: 'lento', txt: `Más lento: ×${fmt1.format(k)} operaciones: más espera${extraCola() ? `, +${extraCola()} en cola al cierre` : ''} y la aceituna pierde categoría.` };
  if (k < 0.9) return { nivel: 'igual', txt: `Más rápido: ×${fmt1.format(k)} operaciones frente a la referencia.` };
  return { nivel: 'igual', txt: 'A la par de la referencia.' };
}
/* Mundo: cola fantasma de la referencia (C), tractores de más por el sobrecoste, rastro de saltos del hash (E) */
function geoTractorFantasma() {
  return unir([caja3(2.1, 1.0, 1.6, 0.6, 0.95, 0), caja3(1.0, 1.0, 1.2, 0.2, 1.9, 0), caja3(1.2, 0.6, 1.4, 2.2, 0.75, 0),
    cilindro(0.78, 0.78, 0.4, 10).rotateX(Math.PI / 2).translate(0.5, 0.78, 0.84), cilindro(0.78, 0.78, 0.4, 10).rotateX(Math.PI / 2).translate(0.5, 0.78, -0.84),
    caja3(3.6, 0.9, 1.9, -2.4, 1.0, 0)], ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']);
}
function construirPractica() {
  const M = S.M;
  M.fantasma = new THREE.InstancedMesh(geoTractorFantasma(), nuevoMat({ color: '#1f9a5f', emissive: '#00704a', emissiveIntensity: 0.3, transparent: true, opacity: 0.35, depthWrite: false }), 12);
  M.fantasma.count = 0; M.fantasma.frustumCulled = false; M.fantasma.renderOrder = 3; S.escena.add(M.fantasma);
  M.saltos = new THREE.InstancedMesh(cilindro(0.07, 0.07, 1, 6).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#e39a12', toneMapped: false }), 96);
  M.saltos.count = 0; M.saltos.frustumCulled = false; S.escena.add(M.saltos);
}
function registrarSaltos(posiciones) {
  const D = S.D; if (!D || S.reducido || posiciones.length < 2) return;
  D.saltos = { pts: posiciones, vida: 3.6 };
}
function animarPractica(dt) {
  const D = S.D; if (!D) return false;
  if (D.saltos) { D.saltos.vida -= dt * Math.sqrt(S.vel); if (D.saltos.vida <= 0) D.saltos = null; return true; }
  return false;
}
function volcarPractica() {
  const M = S.M, D = S.D; if (!M.fantasma || !D) return;
  // Cola fantasma de la referencia, en el carril de al lado: la de verdad lleva además los tractores del sobrecoste
  let nf = 0;
  if (S.comparar && S.practica && S.fase === 'C' && S.modo !== 'mapa') {
    const n = Math.min(12, cuentaRitmo('ref', uRitmo()).cola), zf = Math.max(...(L.carriles[D.colas.length] || [7])) + 4.6;
    for (let i = 0; i < n; i++) { _m.compose(_v.set(-23.6 - i * VIA.sep, 0.02, zf), _q.identity(), _s.set(1, 1, 1)); M.fantasma.setMatrixAt(nf++, _m); }
  }
  M.fantasma.count = nf; marcar(M.fantasma);
  if (nf) etiqueta('fantasma', `referencia · ${nf} en cola`, new THREE.Vector3(-23.6 - (nf - 1) * VIA.sep / 2, 3.6, Math.max(...(L.carriles[D.colas.length] || [7])) + 4.6), { clase: 'e3d-etq--sec', prio: 4 });
  else quitarEtiqueta('fantasma');
}
/* ================================================================== */
/* Ronda nocturna 1: maquinaria viva, hojas y celebración sobria        */
/* ================================================================== */
const DECANTER = { x: 45, z: 17.2 };
function construirMaquinaria(E) {
  const M = S.M;
  // Aceitunas que avanzan por las cintas: la de alimentación (foso → tolvas) y las cuatro de salida de las tolvas
  const cintas = [[12.5, 18, 1.88, 5.8], ...L.tolvas.map(([, z]) => [19.8, 25.4, 2.42, z])];
  const porCinta = S.movil ? 8 : 30;
  M.cintas = { lista: cintas, n: porCinta, im: instanciada(geoAceituna(0.19), cintas.length * porCinta, matPlano()) };
  M.cintas.im.count = cintas.length * porCinta;
  for (let i = 0; i < M.cintas.im.count; i++) M.cintas.im.setColorAt(i, cc(TONOS_ACEITUNA[i % 2]));
  M.cintas.im.castShadow = false; E.add(M.cintas.im);
  // Rodillos de cabeza de las cintas (giran)
  const rod = cilindro(0.2, 0.2, 1.0, 10).rotateX(Math.PI / 2);
  M.rodillos = { pos: cintas.flatMap(([x0, x1, y, z]) => [[x0, y - 0.2, z], [x1, y - 0.2, z]]), im: instanciada(rod, cintas.length * 2, mat('#4a4f55')) };
  M.rodillos.im.count = M.rodillos.pos.length; E.add(M.rodillos.im);
  // Decantador horizontal (centrífuga) con bastidor, bandas que giran, caño y bandeja de acero donde cae el hilo de aceite
  const g = new THREE.Group(); g.position.set(DECANTER.x, 0, DECANTER.z); E.add(g);
  const p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
  pz(bisel3(5.6, 0.5, 2.0, 0.06, 0, 0.25, 0), '#cfc8bb');
  for (const x of [-2.1, 2.1]) pz(caja3(0.35, 1.2, 1.4, x, 1.1, 0), '#7a8186');
  pz(cilindro(0.55, 0.55, 1.2, 12).rotateZ(Math.PI / 2).translate(-3.1, 1.6, 0), '#3d6a48');      // motor
  pz(caja3(0.9, 0.5, 0.9, 2.3, 2.45, 0.35), '#9aa1a4');                                                                   // salida
  pz(cilindro(0.09, 0.09, 0.9, 8).rotateX(Math.PI / 2).translate(2.3, 2.3, 1.05), '#c9ced0');          // caño
  pz(bisel3(1.6, 0.5, 1.2, 0.05, 2.3, 0.75, 1.75), '#b9c0c3');                                                            // bandeja
  pz(caja3(1.4, 0.04, 1.0, 2.3, 0.98, 1.75), P.aceite);
  const fijo = new THREE.Mesh(unir(p, c), matPlano()); fijo.castShadow = fijo.receiveShadow = !S.movil; g.add(fijo);
  const tambor = new THREE.Mesh(unir([cilindro(0.7, 0.62, 4.0, 16).rotateZ(Math.PI / 2),
    ...[-1.4, -0.5, 0.4, 1.3].map((x) => cilindro(0.73, 0.73, 0.16, 16).rotateZ(Math.PI / 2).translate(x, 0, 0)),
    caja3(3.6, 0.1, 0.12, 0, 0.7, 0)], ['#d3d8da', '#8f969a', '#8f969a', '#8f969a', '#8f969a', '#5d6266']), matPlano());
  tambor.position.set(0, 1.75, 0); tambor.castShadow = !S.movil; g.add(tambor);
  // Hilo dorado: cilindro fino que tiembla y gotas que caen por él
  const hilo = new THREE.Mesh(cilindro(0.045, 0.06, 1, 8).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#e0a92a', toneMapped: false }));
  hilo.position.set(2.3, 2.25, 1.5); g.add(hilo);
  const gotas = instanciada(new THREE.SphereGeometry(0.075, 6, 4), 6, new THREE.MeshBasicMaterial({ color: '#f2c24b', toneMapped: false })); gotas.count = 6; g.add(gotas);
  M.decanter = { tambor, hilo, gotas, ang: 0 };
  // Hojas de olivo que caen y giran cerca del encuadre (solo escritorio)
  if (!S.movil) {
    const hoja = new THREE.PlaneGeometry(0.16, 0.05);
    const im = instanciada(hoja, 36, nuevoMat({ color: '#6f7d4a', side: THREE.DoubleSide }));
    im.count = 36; im.frustumCulled = false; E.add(im);
    const r = prng(77);
    M.hojas = { im, lista: Array.from({ length: 36 }, () => ({ p: new THREE.Vector3(), v: 0.5 + r() * 0.5, f: r() * 6.28, w: 1 + r() * 2, vida: -1, r })) };
  }
  // Gota dorada de la celebración
  const gota = new THREE.Mesh(geoGota(), nuevoMat({ color: '#c98a0b', emissive: '#a86a00', emissiveIntensity: 0.6 }));
  gota.visible = false; S.escena.add(gota); M.gotaCeleb = gota;
}
function animarMaquinaria(dt) {
  const M = S.M, D = S.D; if (!M.cintas || S.reducido) return false;
  const t = performance.now() / 1000;
  // Las cintas van más deprisa cuando hay molienda reciente; nunca del todo paradas mientras hay jornada
  const act = D && D.pulso ? Math.max(...D.pulso) : 0, vc = 0.6 + 1.6 * act;
  M.cintas.s = (M.cintas.s || 0) + dt * vc;
  let k = 0;
  for (const [x0, x1, y, z] of M.cintas.lista) {
    const L_ = x1 - x0;
    for (let i = 0; i < M.cintas.n; i++) {
      const u = ((M.cintas.s / L_ + i / M.cintas.n + hash01(k) * 0.04) % 1);
      _m.compose(_v.set(x0 + u * L_, y + 0.12, z + (hash01(k + 9) - 0.5) * 0.5), _q.identity(), _s.set(1, 0.8, 0.8)); M.cintas.im.setMatrixAt(k++, _m);
    }
  }
  M.cintas.im.instanceMatrix.needsUpdate = true;
  M.rodillos.pos.forEach(([x, y, z], i) => { _m.compose(_v.set(x, y, z), _q.setFromAxisAngle(_ejeZ, -M.cintas.s * 5), _s.set(1, 1, 1)); M.rodillos.im.setMatrixAt(i, _m); });
  M.rodillos.im.instanceMatrix.needsUpdate = true;
  // Decantador: gira siempre (a 3 vueltas/s visibles) y el hilo palpita con el caudal
  const Dc = M.decanter; Dc.ang += dt * (8 + 10 * act); Dc.tambor.rotation.x = Dc.ang;
  const caudal = 0.75 + 0.25 * Math.sin(t * 7) * Math.sin(t * 3.1);
  Dc.hilo.scale.set(caudal * (1 + act * 0.6), 1.28, caudal * (1 + act * 0.6));
  for (let i = 0; i < 6; i++) { const u = (t * 1.4 + i / 6) % 1; _m.compose(_v.set(2.3, 2.25 - u * 1.28, 1.5), _q.identity(), _s.setScalar(0.7 + 0.5 * Math.sin(i * 2.1 + t))); Dc.gotas.setMatrixAt(i, _m); }
  Dc.gotas.instanceMatrix.needsUpdate = true;
  // Hojas: caen en espiral alrededor del centro de la vista
  if (M.hojas && S.vista && S.modo !== 'mapa') {
    const c = S.vista.t, R = clamp(S.vista.d * 0.45, 8, 30);
    M.hojas.lista.forEach((h, i) => {
      if (h.vida < 0 || h.p.y < 0.05) { const a = h.r() * 6.28, rr = Math.sqrt(h.r()) * R; h.p.set(c.x + Math.cos(a) * rr, 6 + h.r() * 8, c.z + Math.sin(a) * rr); h.vida = 0; }
      h.vida += dt; h.p.y -= h.v * dt; h.p.x += Math.sin(t * h.w + h.f) * dt * 0.9 + dt * 0.4; h.p.z += Math.cos(t * h.w * 0.7 + h.f) * dt * 0.6;
      _q.setFromEuler(_eu.set(t * h.w + h.f, t * 1.3 + h.f, Math.sin(t * h.w) * 0.8)); _m.compose(h.p, _q, _s.set(1, 1, 1)); M.hojas.im.setMatrixAt(i, _m);
    });
    M.hojas.im.count = 36; M.hojas.im.instanceMatrix.needsUpdate = true;
  } else if (M.hojas) M.hojas.im.count = 0;
  return true;
}
const _eu = new THREE.Euler();
/* Celebración sobria: luz dorada que sube y baja y una gota de aceite que asciende sobre el lugar */
function volcarCelebracion() {
  const M = S.M, g = M.gotaCeleb; if (!g) return;
  if (!S.celeb) { g.visible = false; return; }
  const k = clamp((performance.now() - S.celeb.t0) / S.celeb.dur, 0, 1), b = Math.sin(k * Math.PI);
  const [h] = S.celeb.halos[0] || [];
  if (!h) { g.visible = false; return; }
  g.visible = true;
  const y = S.reducido ? 14 : 9 + 11 * (1 - Math.pow(1 - k, 2.2));
  g.position.set(h.position.x, y, h.position.z);
  g.scale.setScalar(S.reducido ? 2.2 : 1.2 + 1.4 * Math.sqrt(k));
  g.rotation.y = S.reducido ? 0 : k * Math.PI;
  g.material.emissiveIntensity = 0.9 + 0.6 * b;
  M.sol.intensity *= 1 + 0.35 * b; M.sol.color.lerp(cc('#ffc46b'), 0.5 * b);
}

/* ================================================================== */
/* Ronda 4: tabla hash como objeto del mundo (fila de casilleros)       */
/* ================================================================== */
const CASILLEROS = { n: 16, x0: 31.0, z: 23.7, paso: 0.95, lado: 0.8, alto: 0.34 };
function xCasillero(i) { return CASILLEROS.x0 + (i - (CASILLEROS.n - 1) / 2) * CASILLEROS.paso; }
function construirCasilleros(E) {
  const M = S.M, C = CASILLEROS;
  // Bancada de hormigón con bordillo y los 16 casilleros encima, numerados en la cara superior
  const largo = C.n * C.paso + 0.6;
  const base = new THREE.Mesh(unir([bisel3(largo, 0.16, 1.5, 0.05, C.x0, 0.08, C.z), bisel3(largo, 0.08, 0.12, 0.02, C.x0, 0.2, C.z + 0.72)], ['#cfc8bb', '#9aa1a4']), matPlano());
  base.receiveShadow = !S.movil; E.add(base);
  const cas = instanciada(geoBisel(C.lado, C.alto, C.lado, 0.06), C.n, mat('#ffffff')); cas.count = C.n; cas.castShadow = !S.movil;
  E.add(cas);
  const cv = lienzoHD(512, 128), g = cv.getContext('2d');
  g.font = '700 46px "JetBrains Mono",Consolas,monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
  g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = '#1d2b24';   // contorno oscuro: el número se lee en casillas claras y oscuras
  for (let i = 0; i < C.n; i++) { const x = (i % 8) * 64 + 32, y = Math.floor(i / 8) * 64 + 34; g.strokeText(String(i), x, y); g.fillText(String(i), x, y); }
  const tex = texturaDe(cv), ps = [];
  for (let i = 0; i < C.n; i++) {
    const pl = new THREE.PlaneGeometry(C.lado * 0.8, C.lado * 0.8), uv = pl.attributes.uv, c0 = i % 8, r0 = Math.floor(i / 8);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (c0 + uv.getX(k)) / 8, 1 - (r0 + 1 - uv.getY(k)) / 2);
    ps.push(pl.rotateX(-Math.PI / 2).translate(xCasillero(i), 0.16 + C.alto + 0.012, C.z));
  }
  const num = new THREE.Mesh(mergeGeometries(ps), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  num.renderOrder = 2; E.add(num);
  const bola = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: '#f2b51d', toneMapped: false }));
  bola.visible = false; E.add(bola);
  M.casilleros = { im: cas, num, base, bola };
}
/* Estado de la tabla en este momento: casillas ocupadas (α), camino del último sondeo y casilla final */
function caminoHash() {
  const D = S.D, m = CASILLEROS.n, u = D && D.ultimaE, alfa = parseFloat(decFase('E').alfa) || 0.75, modo = decFase('E').sondeo || 'lineal';
  if (!u) return { u: null, camino: [], alfa, modo, h0: -1 };
  const h0 = numId(u.clave, m), paso = (i) => (modo === 'cuadratico' ? i * i : modo === 'doble' ? i * (1 + (h0 % 5)) : i);
  const camino = []; for (let i = 0; i < Math.min(u.s, 24); i++) camino.push((h0 + paso(i)) % m);
  return { u, camino, alfa, modo, h0 };
}
function volcarCasilleros() {
  const M = S.M, K = M.casilleros; if (!K) return;
  const ver = S.fase === 'E' && S.modo !== 'mapa';
  K.im.visible = K.num.visible = K.base.visible = ver;
  if (!ver || !S.D) { K.bola.visible = false; if (M.saltos && S.fase !== 'E') M.saltos.count = 0; quitarEtiqueta('hash'); return; }
  const C = CASILLEROS, { u, camino, alfa, modo, h0 } = caminoHash();
  const t0 = u && u.t0 ? u.t0 : 0, sv = Math.sqrt(S.vel || 1), salto = 0.32 / sv;
  // Cuántos saltos lleva el punto: uno por casilla sondeada (instantáneo con movimiento reducido)
  const prog = !u ? 0 : S.reducido || !t0 ? camino.length : clamp((performance.now() - t0) / 1000 / salto, 0, camino.length);
  const hecho = Math.floor(prog);
  for (let i = 0; i < C.n; i++) {
    const lleno = hash01(i * 13.7 + 3) < alfa, k = camino.indexOf(i), ultimo = u && i === camino[camino.length - 1];
    let col = lleno ? '#35a06a' : '#e8e2d4';
    if (k >= 0 && k < hecho) col = '#d98a00';                                    // sondeada
    if (ultimo && hecho >= camino.length) col = u.ok ? '#00a35c' : '#c0553f';     // encontrada o no existe
    const sube = ultimo && hecho >= camino.length ? 0.12 : 0;
    _m.compose(_v.set(xCasillero(i), 0.16 + C.alto / 2 + sube, C.z), _q.identity(), _s.set(1, 1, 1));
    K.im.setMatrixAt(i, _m); K.im.setColorAt(i, cc(col));
  }
  marcar(K.im);
  // Rastro: arcos dorados de casilla en casilla (solo los ya saltados) y el punto que salta por el que toca
  let ns = 0; const top = 0.16 + C.alto + 0.05;
  const arco = (a, b, w, out) => { const pa = xCasillero(a), pb = xCasillero(b), alto = 0.5 + 0.18 * Math.abs(pb - pa); out.set(lerp(pa, pb, w), top + Math.sin(w * Math.PI) * alto, C.z); return out; };
  for (let j = 1; j < camino.length && ns < 92; j++) {
    const lim = clamp(prog - (j - 1), 0, 1); if (lim <= 0) break;
    let prev = arco(camino[j - 1], camino[j], 0, new THREE.Vector3());
    for (let q = 1; q <= 8 && ns < 92; q++) { const w = Math.min(q / 8, lim), cur = arco(camino[j - 1], camino[j], w, new THREE.Vector3()); tuboEntre(M.saltos, ns++, prev, cur, 1.1); prev = cur; if (w >= lim) break; }
  }
  M.saltos.count = ns; marcar(M.saltos);
  if (u && camino.length) {
    K.bola.visible = true;
    if (camino.length === 1 || hecho >= camino.length - 1) K.bola.position.set(xCasillero(camino[camino.length - 1]), top + 0.2, C.z);
    else arco(camino[hecho], camino[hecho + 1], prog - hecho, K.bola.position).y += 0.2;
  } else K.bola.visible = false;
  etiqueta('hash', u ? `h(${corto(u.clave)}) = ${h0} · ${u.s} ${u.s === 1 ? 'sondeo' : 'sondeos'} (${modo})${u.ok ? '' : ' · no existe'}` : `Tabla hash · 16 casillas · α = ${String(alfa).replace('.', ',')}`,
    new THREE.Vector3(C.x0 - 3, 0, C.z + 2.4), { clase: u && !u.ok ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 6 });
  if (u && hecho < camino.length && !S.reducido) S.sucio = true;
}
/* Fantasma de la referencia con el mismo modelo de tractor (cuerpo, remolque y ruedas en una sola geometría) */
function geoFantasmaKenney(cuerpoG, rem, ruedas, remRuedas) {
  const limpia = (g, m4) => { let h = g.index ? g.toNonIndexed() : g.clone(); if (m4) h.applyMatrix4(m4); const o = new THREE.BufferGeometry(); o.setAttribute('position', h.attributes.position); if (h.attributes.normal) o.setAttribute('normal', h.attributes.normal); else { o.setAttribute('normal', h.attributes.position.clone()); } return o; };
  const partes = [limpia(cuerpoG), limpia(rem)];
  for (const w of ruedas) partes.push(limpia(w.im.geometry, w.base));
  if (remRuedas) for (const ld of remRuedas.lados) partes.push(limpia(remRuedas.im.geometry, ld));
  const g = mergeGeometries(partes, false); if (g) g.computeVertexNormals(); return g;
}

/* Une piezas en una geometría no indexada con color por vértice (colores: uno por pieza, o los de userData.colores) */
/* Aceituna: elipsoide pequeño (1 : 0,8 : 0,8) en dos tonos de envero; siempre en grupitos */
const TONOS_ACEITUNA = ['#3b1f33', '#5a2d4a'];
function geoAceituna(r) { return new THREE.IcosahedronGeometry(r || 0.09, S.movil ? 0 : 1).scale(1, 0.8, 0.8); }
function geoRacimo(n, R, H, semilla) {
  const rnd = prng(semilla || 7), ps = [], cs = [];
  for (let k = 0; k < n; k++) {
    const a = rnd() * 6.283, u = Math.sqrt(rnd()), r = R * u, y = 0.07 + H * (1 - u * u) * (0.6 + 0.4 * rnd());
    ps.push(geoAceituna().rotateY(rnd() * 3.14).rotateZ((rnd() - 0.5) * 0.8).translate(Math.cos(a) * r, y, Math.sin(a) * r));
    cs.push(TONOS_ACEITUNA[rnd() < 0.55 ? 0 : 1]);
  }
  return unir(ps, cs);
}
function unir(partes, colores) {
  const gs = partes.map((p, i) => {
    const g = p.index ? p.toNonIndexed() : p.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (colores) {
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      if (p.userData.colores) a.set(p.userData.colores);
      else { const c = colores[i] instanceof THREE.Color ? colores[i] : cc(colores[i] || '#ffffff'); for (let j = 0; j < n; j++) { a[j * 3] = c.r; a[j * 3 + 1] = c.g; a[j * 3 + 2] = c.b; } }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      if (DET.nivel) g.setAttribute('aCapa', new THREE.BufferAttribute(p.userData.capas ? new Float32Array(p.userData.capas) : new Float32Array(n).fill(p.userData.capa != null ? p.userData.capa : p.userData.colores ? CAPA.hoja : capaDe(colores[i])), 1));
    }
    return g;
  });
  return mergeGeometries(gs, false);
}
const caja3 = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const bisel3 = (w, h, d, b, x, y, z) => geoBisel(w, h, d, b).translate(x, y, z);
const matPlano = (extra, d) => nuevoMat(Object.assign({ vertexColors: true, flatShading: true }, extra || {}), Object.assign({ atr: true }, d));

/* ---------- Olivo de Jaén a lo Kenney: tronco grueso y retorcido, copa redonda en dos tonos ---------- */
/* Tres tipos: centenario de varios pies gruesos, adulto formado en vaso y joven con tutor */
function geoOlivo(vi) {
  const tipo = ['centenario', 'vaso', 'vaso', 'joven'][vi % 4], joven = tipo === 'joven', cent = tipo === 'centenario';
  const NT = SEG(5, 12), rnd = prng(101 + vi * 17), pies = cent ? 3 : 1, tron = [], tops = [], colT = [];
  tron.push(cilindro(cent ? 0.62 : joven ? 0.16 : 0.42, cent ? 0.9 : joven ? 0.22 : 0.62, cent ? 0.5 : 0.3, 6).translate(0, cent ? 0.25 : 0.15, 0));
  if (joven) tron.push(caja3(0.07, 2.1, 0.07, 0.24, 1.05, 0.1));                                  // tutor
  for (let k = 0; k < pies; k++) {
    const a = k * 2.1 + rnd() * 0.6, sep = cent ? 0.3 : 0, h = cent ? 1.15 + rnd() * 0.3 : tipo === 'vaso' ? 0.75 + rnd() * 0.2 : 1.5, ab = cent ? 0.45 + rnd() * 0.25 : joven ? 0.05 : 0.15, pts = [];
    for (let j = 0; j <= 3; j++) { const u = j / 3; pts.push(new THREE.Vector3(Math.cos(a) * (sep + u * ab) + Math.sin(u * 4 + k * 2) * 0.12, 0.2 + u * h, Math.sin(a) * (sep + u * ab) + Math.cos(u * 3 + k) * 0.1)); }
    const curva = new THREE.CatmullRomCurve3(pts), r0 = cent ? 0.34 : joven ? 0.09 : 0.32;
    const tg = new THREE.TubeGeometry(curva, 4, r0, NT, false), p = tg.attributes.position, c = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i <= 4; i++) { curva.getPointAt(i / 4, c); const f = 1 - 0.38 * i / 4; for (let j = 0; j <= NT; j++) { const n = i * (NT + 1) + j; q.fromBufferAttribute(p, n).sub(c).multiplyScalar(f).add(c); p.setXYZ(n, q.x, q.y, q.z); } }
    tron.push(tg); tops.push(pts[3]);
    const nb = tipo === 'vaso' ? 3 : 2;
    for (let b = 0; b < nb; b++) {
      const ang = tipo === 'vaso' ? b / 3 * 6.283 + rnd() * 0.5 : a + (b ? 1.1 : -1.1) + rnd() * 0.4, l = (tipo === 'vaso' ? 1.0 : 0.7) * (joven ? 0.5 : 1) + rnd() * 0.4, p0 = pts[3];
      const p2 = new THREE.Vector3(p0.x + Math.cos(ang) * l, p0.y + (tipo === 'vaso' ? 0.8 : 0.45) * (joven ? 0.6 : 1) + rnd() * 0.25, p0.z + Math.sin(ang) * l);
      tron.push(new THREE.TubeGeometry(new THREE.LineCurve3(p0, p2), 1, r0 * (tipo === 'vaso' ? 0.55 : 0.42), SEG(4, 9), false)); tops.push(p2);
    }
  }
  const centro = tops.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / tops.length);
  // Copa: bultos redondeados, más ancha que alta; dos verdes oliva grisáceos (haz y envés plateado)
  const copas = [], cHaz = cc('#7d8a4e'), cMedio = cc('#66733f'), cEnves = cc('#9ea489'), tmp = new THREE.Color(), nGr = 4 + (vi % 3);
  const bulto = (ox, oy, oz, r, g) => {
    const ico = new THREE.IcosahedronGeometry(1, DET.nivel > 1 ? 3 : DET.nivel ? 2 : 1).toNonIndexed(), p = ico.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 1 + 0.13 * RUIDO.noise3d(x * 1.6 + g * 3.1, y * 1.6 + vi, z * 1.6) + (DET.nivel ? 0.07 * RUIDO.noise3d(x * 5 + g, y * 5, z * 5 + vi) : 0);
      p.setXYZ(i, ox + x * r * f, oy + y * r * f * 0.74, oz + z * r * f);
    }
    ico.computeVertexNormals();
    const nor = ico.attributes.normal;
    if (DET.nivel) for (let i = 0; i < p.count; i++) { const x = p.getX(i) - ox, y = (p.getY(i) - oy) / 0.74, z = p.getZ(i) - oz, l = Math.hypot(x, y, z); nor.setXYZ(i, lerp(nor.getX(i), x / l, 0.65), lerp(nor.getY(i), y / l, 0.65), lerp(nor.getZ(i), z / l, 0.65)); }
    const col = new Float32Array(p.count * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), cN = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i + 1).sub(cN.fromBufferAttribute(p, i)); b.fromBufferAttribute(p, i + 2).sub(cN);
      const ny = a.cross(b).normalize().y, h = hash01(i * 1.7 + g * 13 + vi * 7);
      if (ny < -0.3) tmp.copy(cEnves); else if (ny > 0.45) tmp.copy(cHaz).lerp(cEnves, h > 0.82 ? 0.45 : 0); else tmp.copy(cMedio).lerp(cHaz, h * 0.35);
      for (let k = 0; k < 3; k++) {
        if (DET.nivel) { const y = nor.getY(i + k); tmp.copy(cMedio).lerp(y > 0 ? cHaz : cEnves, Math.min(1, Math.abs(y) * 1.3)).multiplyScalar(0.84 + 0.16 * clamp((p.getY(i + k) - oy) / r + 0.5, 0, 1)); }
        col[(i + k) * 3] = tmp.r; col[(i + k) * 3 + 1] = tmp.g; col[(i + k) * 3 + 2] = tmp.b;
      }
    }
    ico.userData.colores = col; copas.push(ico);
  };
  // Silueta irregular: bultos de tamaños y alturas dispares, alguno descolgado
  const ec = joven ? 0.55 : cent ? 1.15 : 1;
  bulto(centro.x, centro.y + 0.75 * ec, centro.z, 1.05 * ec, 0);
  for (let g = 0; g < nGr; g++) { const ang = g / nGr * 6.28 + rnd() * 0.7, rad = (0.8 + rnd() * 0.5) * ec; bulto(centro.x + Math.cos(ang) * rad, centro.y + (0.25 + rnd() * 0.65) * ec, centro.z + Math.sin(ang) * rad, (0.6 + rnd() * 0.38) * ec, g + 1); }
  if (DET.nivel > 1) copas.push(hojasOlivo(copas.slice(), vi, joven, [cHaz, cEnves]));
  return { tronco: unir(tron, tron.map((_, i) => (joven && i === 1 ? '#c9a66b' : cent ? '#5f4d3c' : '#6e5a46'))), copa: unir(copas, copas.map(() => '#ffffff')) };
}
function materialCopa() {
  const m = matPlano();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTiempo = U_TIEMPO;
    sh.vertexShader = 'uniform float uTiempo;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n#ifdef USE_INSTANCING\n  float fase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;\n  float alt = max(position.y - 1.2, 0.0);\n  float racha = 0.65 + 0.35 * sin(uTiempo * 0.37 + fase * 0.2);\n  transformed.x += (sin(uTiempo * 1.3 + fase) * 0.115 + sin(uTiempo * 4.1 + position.z * 2.0) * 0.022) * alt * racha;\n  transformed.z += (cos(uTiempo * 1.05 + fase) * 0.075) * alt * racha;\n#endif');
  };
  return m;
}
/* Instancia las variantes de olivo en una lista de puntos [x, z] */
function instanciarOlivos(lista, V, mats, semilla, sombras) {
  const grupos = V.map(() => []);
  lista.forEach((p, i) => grupos[Math.floor(hash01(i * 2.7 + semilla) * V.length) % V.length].push([p, i]));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler(), c = new THREE.Color();
  const mallas = [];
  grupos.forEach((gr, vi) => {
    if (!gr.length) return;
    const t = new THREE.InstancedMesh(V[vi].tronco, mats.tronco, gr.length), k = new THREE.InstancedMesh(V[vi].copa, mats.copa, gr.length);
    gr.forEach(([[x, z, e0], i], j) => {
      const s = (e0 || 1) * (0.9 + hash01(i * 7.1 + semilla) * 0.35);
      m4.compose(v.set(x, altura(x, z) - 0.04, z), q.setFromEuler(e.set(0, hash01(i * 3.3 + semilla) * 6.28, 0)), sc.set(s, s * (0.92 + hash01(i * 1.3) * 0.14), s));
      t.setMatrixAt(j, m4); k.setMatrixAt(j, m4);
      const b = 0.9 + hash01(i * 1.9 + semilla) * 0.16; k.setColorAt(j, c.setRGB(b, b, b * 0.97));
    });
    t.frustumCulled = k.frustumCulled = false; t.castShadow = k.castShadow = sombras; t.receiveShadow = k.receiveShadow = sombras;
    S.escena.add(t, k); mallas.push(t, k);
  });
  // Alcorque: círculo de tierra más oscura al pie de cada olivo
  const po = new THREE.InstancedMesh(new THREE.CircleGeometry(1.5, SEG(7, 24)).rotateX(-Math.PI / 2), mats.poceta, lista.length);
  lista.forEach(([x, z], i) => { m4.compose(v.set(x, altura(x, z) + 0.05, z), q.setFromAxisAngle(_up, i), sc.set(1, 1, 1)); po.setMatrixAt(i, m4); });
  po.frustumCulled = false; po.receiveShadow = sombras; S.escena.add(po); mallas.push(po);
  return mallas;
}
function construirOlivar() {
  const R = L.recinto, C = L.campo, pts = [], banda = [];
  const paso = S.movil ? 9 : 7, max = S.movil ? 120 : 950;
  for (let z = -200; z <= 70; z += paso) for (let x = -240; x <= 240; x += paso) {
    const jx = (hash01(x * 3 + z) - 0.5) * 0.5, jz = (hash01(x + z * 7) - 0.5) * 0.5, X = x + jx, Z = z + jz;
    if (X > R.x0 - 4 && X < R.x1 + 4 && Z > R.z0 - 4 && Z < R.z1 + 4) continue;           // recinto
    if (X < R.x0 && Z > -4 && Z < 18) continue;                                           // camino de llegada
    if (X > C.x0 - 3 && X < C.x0 + C.w + 3 && Z > C.z0 - 3 && Z < C.z0 + C.d + 3) continue; // parcelas de G
    if (Z > 34 && Z < 56 && X > -70 && X < 140) { if (Z > 37 && X > DIO.x0 + 4 && X < DIO.x1 - 4 && Z < DIO.z1 - 4) banda.push([X, Z]); continue; } // delante de las cámaras de fase: solo en el mapa
    if (X < DIO.x0 + 4 || X > DIO.x1 - 4 || Z < DIO.z0 + 4 || Z > DIO.z1 - 4) continue;
    if (distCamino(X, Z) < 2.2) continue;
    if (Math.hypot(X - RECO[0], Z - RECO[1]) < 9.5 || Math.hypot(X - RECO[0] + 14, Z - RECO[1]) < 6) continue;                             // olivo de la recolección
    if ((Math.round(x / paso) % 6) === 0 && Math.abs(x) > 60) continue;                    // calles del olivar
    pts.push([X, Z]);
  }
  for (let k = 0; k < NPAR; k += 2) { const p = posParcela(k); pts.push([p.x + 0.9, p.z - 0.9, 0.5]); }   // pequeños: que se vean los sensores y las celdas
  pts.sort((a, b) => Math.hypot(a[0] - 10, a[1] + 5) - Math.hypot(b[0] - 10, b[1] + 5));
  const lista = pts.slice(0, max);
  const V = Array.from({ length: 4 }, (_, i) => geoOlivo(i));
  const mats = { tronco: matPlano(), copa: materialCopa(), poceta: nuevoMat({ color: '#8f6241', flatShading: true }) };
  instanciarOlivos(lista, V, mats, 0, !S.movil);
  const bandaV = S.movil ? banda.filter((_, i) => i % 6 === 0) : banda;
  const mapa = instanciarOlivos(bandaV, V, mats, 5, false);
  mapa.forEach((o) => { o.visible = false; });
  S.M.olivarMapa = mapa; S.M.olivos = lista.length + bandaV.length; S.M.matsOlivo = mats;
}

/* ---------- Depósitos: aros de refuerzo y escalera; pasarelas con barandilla ---------- */
function construirExtrasDeposito() {
  const piezas = [], cols = [];
  for (const y of [1.15, 2.9, 4.65]) { piezas.push(toro(SEG(1.5, 1.46), SEG(0.08, 0.05), 4, 14).rotateX(Math.PI / 2).translate(0, y, 0)); cols.push('#a9b0b4'); }
  piezas.push(caja3(0.07, 6.3, 0.07, 1.6, 3.4, -0.26), caja3(0.07, 6.3, 0.07, 1.6, 3.4, 0.26)); cols.push('#6c7378', '#6c7378');
  for (let y = 0.6; y < 6.4; y += 0.45) { piezas.push(caja3(0.06, 0.06, 0.52, 1.6, y, 0)); cols.push('#6c7378'); }
  if (DET.nivel) detalleDeposito((g, h) => { piezas.push(g); cols.push(h); });
  else { piezas.push(cilindro(0.16, 0.16, 0.4, 6).rotateX(Math.PI / 2).translate(0, 0.7, 1.55)); cols.push(P.error); }
  const im = new THREE.InstancedMesh(unir(piezas, cols), matPlano(), NDEP), m4 = new THREE.Matrix4();
  for (let k = 0; k < NDEP; k++) { const p = posDeposito(k); im.setMatrixAt(k, m4.makeTranslation(p.x, 0, p.z)); }
  im.castShadow = im.receiveShadow = !S.movil; S.escena.add(im);
  const D = L.dep, pas = [], xa = D.x0 - 2.2, xb = D.x0 + (D.porFila - 1) * D.dx + 2.2, l = xb - xa, xm = (xa + xb) / 2;
  for (const z0 of D.z) {
    const z = z0 - 2.05;
    pas.push(bisel3(l, 0.12, 0.9, 0.04, xm, 6.42, z));
    pas.push(caja3(l, 0.07, 0.07, xm, 7.35, z - 0.42));
    if (DET.nivel) { pas.push(caja3(l, 0.045, 0.045, xm, 6.92, z - 0.42), caja3(l, 0.14, 0.03, xm, 6.55, z - 0.44), caja3(l, 0.14, 0.03, xm, 6.55, z + 0.44)); for (let x = xa + 0.3; x < xb; x += 0.3) pas.push(caja3(0.04, 0.02, 0.84, x, 6.49, z)); }
    for (let x = xa; x <= xb + 0.01; x += D.dx / 2) pas.push(caja3(0.07, 0.95, 0.07, x, 6.9, z - 0.42));
    for (let x = xa; x <= xb + 0.01; x += D.dx * 2) pas.push(caja3(0.16, 6.4, 0.16, x, 3.2, z - 0.3));
  }
  const pm = new THREE.Mesh(unir(pas, pas.map(() => '#8a9296')), matPlano());
  pm.castShadow = pm.receiveShadow = !S.movil; S.escena.add(pm);
}

/* ================================================================== */
/* Taller vivo: personas articuladas, montículo a la vista, envasado,   */
/* trasiego, banderas, rotores y acercamientos de cámara                */
/* ================================================================== */
function construirGente() {
  const M = S.M, n = S.movil ? 9 : 18, im = (g, k) => { const x = instanciada(g, k, matPlano()); x.castShadow = !S.movil; return x; };
  const piel = '#e9b48c', tela = '#3d4a5c';
  const torso = im(unir([bisel3(0.38, 0.62, 0.56, 0.11, 0, 0.98, 0), bisel3(0.3, 0.16, 0.44, 0.06, 0, 1.27, 0)], ['#ffffff', '#ffffff']), n);
  const fijo = im(unir([bisel3(0.37, 0.2, 0.52, 0.06, 0, 0.66, 0), bisel3(0.4, 0.07, 0.58, 0.02, 0, 0.9, 0), bisel3(0.4, 0.07, 0.58, 0.02, 0, 1.08, 0), cilindro(0.11, 0.13, 0.2, 10).translate(0, 1.36, 0)], [tela, '#eef0df', '#eef0df', piel]), n);
  const cara = () => [[bisel3(0.44, 0.46, 0.46, 0.14, 0, 0.23, 0), piel], [bisel3(0.1, 0.1, 0.1, 0.03, 0.24, 0.2, 0), '#dfa27b'], [caja3(0.03, 0.08, 0.06, 0.222, 0.27, 0.1), '#2a2b30'], [caja3(0.03, 0.08, 0.06, 0.222, 0.27, -0.1), '#2a2b30'], [bisel3(0.3, 0.24, 0.48, 0.08, -0.1, 0.3, 0), '#4b3527'], [caja3(0.03, 0.03, 0.16, 0.222, 0.08, 0), '#a4604a']];
  const casco = [[new THREE.SphereGeometry(0.3, SEG(9, 28), SEG(5, 12), 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.4, 0), '#f7f3e8'], [cilindro(0.34, 0.34, 0.045, 12).translate(0.02, 0.41, 0), '#f7f3e8'], [bisel3(0.18, 0.04, 0.36, 0.015, 0.3, 0.41, 0), '#f7f3e8'], [bisel3(0.4, 0.05, 0.07, 0.02, 0, 0.69, 0), '#e3dfd2']];
  const paja = [[cilindro(0.52, 0.54, 0.05, 16).translate(0, 0.42, 0), '#dcc07a'], [cilindro(0.24, 0.29, 0.26, 14).translate(0, 0.56, 0), '#e6cf93'], [cilindro(0.3, 0.3, 0.07, 14).translate(0, 0.47, 0), '#8a4b32']];
  const cab = (x) => { const l = cara().concat(x); return im(unir(l.map((v) => v[0]), l.map((v) => v[1])), n); };
  const brazo = im(unir([bisel3(0.17, 0.3, 0.17, 0.05, 0, -0.11, 0), bisel3(0.13, 0.26, 0.13, 0.04, 0.02, -0.36, 0), bisel3(0.15, 0.14, 0.14, 0.04, 0.03, -0.54, 0)], ['#f3ead6', piel, '#8d6b42']), n * 2);
  const muslo = im(unir([bisel3(0.2, 0.36, 0.22, 0.05, 0, -0.14, 0)], [tela]), n * 2);
  const espi = im(unir([bisel3(0.17, 0.3, 0.19, 0.04, 0, -0.1, 0), bisel3(0.3, 0.12, 0.21, 0.04, 0.05, -0.24, 0)], [tela, '#4b382b']), n * 2);
  M.gente = { n: 0, max: n, torso, fijo, cascos: cab(casco), pajas: cab(paja), brazo, muslo, espi, nc: 0, np: 0 };
}
const CHALECOS = ['#f08a24', '#3f8a52', '#3f6f9a', '#e0b93a', '#b5643f'];
const _mp = new THREE.Matrix4(), _pg = new THREE.Vector3();
/* Una persona: o = { fase, anda, brazos: [izq, der], color, paja, esc, incl, cab } */
function ponerGente(p, h, o) {
  const G = S.M.gente; if (!G || G.n >= G.max) return;
  o = o || {};
  const k = G.n++, f = o.fase || 0, anda = !!o.anda && !S.reducido, e = o.esc || 1, T = S.reducido ? 0 : U_TIEMPO.value;
  const resp = anda ? 0 : Math.sin(T * 1.8 + k * 1.7);
  _q.setFromAxisAngle(_up, h).multiply(_qr.setFromAxisAngle(_ejeZ, -(o.incl || (anda ? 0.07 : 0))));
  _mp.compose(_pg.set(p.x, p.y + (anda ? Math.abs(Math.cos(f)) * 0.07 * e : 0), p.z), _q, _s.set(e, e, e));
  G.torso.setColorAt(k, cc(o.color || CHALECOS[0]));
  _mk.copy(_mp).multiply(_ml.makeScale(1, 1 + resp * 0.006, 1)); G.torso.setMatrixAt(k, _mk); G.fijo.setMatrixAt(k, _mk);
  _mk.copy(_mp).multiply(_mr.makeTranslation(0, 1.36, 0)).multiply(_ml.makeRotationY(o.cab != null ? o.cab : anda ? 0 : Math.sin(T * 0.6 + k * 2.3) * 0.5));
  if (o.paja) G.pajas.setMatrixAt(G.np++, _mk); else G.cascos.setMatrixAt(G.nc++, _mk);
  for (let l = 0; l < 2; l++) {
    const sg = l ? 1 : -1, sw = anda ? Math.sin(f) * sg : 0, cz = anda ? Math.cos(f) * sg : 0, i = k * 2 + l;
    _mk.copy(_mp).multiply(_mr.makeTranslation(0, 0.64, sg * 0.13)).multiply(_ml.makeRotationZ(sw * 0.58)); G.muslo.setMatrixAt(i, _mk);
    _mk.multiply(_mr.makeTranslation(0, -0.32, 0)).multiply(_ml.makeRotationZ(anda ? -(0.12 + 0.85 * Math.max(0, cz)) : 0)); G.espi.setMatrixAt(i, _mk);
    const br = o.brazos ? o.brazos[l] : anda ? -sw * 0.62 : 0.06 + resp * 0.03;
    _mk.copy(_mp).multiply(_mr.makeTranslation(0, 1.2, sg * 0.36)).multiply(_ml.makeRotationZ(br)); G.brazo.setMatrixAt(i, _mk);
  }
}
function cerrarGente() {
  const G = S.M.gente; if (!G) return;
  G.torso.count = G.fijo.count = G.n; G.cascos.count = G.nc; G.pajas.count = G.np; G.brazo.count = G.muslo.count = G.espi.count = G.n * 2;
  marcar(G.torso, G.fijo, G.cascos, G.pajas, G.brazo, G.muslo, G.espi);
  G.n = G.nc = G.np = 0;
}
/* Ida y vuelta con aceleración entre dos puntos; devuelve rumbo, fase del paso y si anda */
function paseo(a, b, dur, pausa, desf, out) {
  const T = (S.reducido ? 0 : U_TIEMPO.value) + desf, ci = 2 * (dur + pausa), t = ((T % ci) + ci) % ci, ida = t < dur + pausa, tt = ida ? t : t - dur - pausa, k = rampa(tt / dur);
  out.lerpVectors(ida ? a : b, ida ? b : a, k);
  const d = ida ? 1 : -1;
  return { h: Math.atan2(-(b.z - a.z) * d, (b.x - a.x) * d), anda: tt < dur, fase: T * 8 };
}

const MONT = { x: 1.2, z0: 2.4, dz: 3.1, ancho: 14.6, n: 15, foso: new THREE.Vector3(12.2, 0.2, 4.4), paso: 2.6 };
function sitioMont(i, fila, out) {
  if (fila) { const f = Math.floor(i / 5), c = f % 2 ? 4 - i % 5 : i % 5; return out.set(MONT.x + 6 - c * 2.9, 0.16, MONT.z0 + f * 3.3); }
  const lv = Math.floor(Math.log2(i + 1)), j = i - (2 ** lv - 1), w = MONT.ancho / 2 ** lv;
  return out.set(MONT.x - MONT.ancho / 2 + w * (j + 0.5), 0.16, MONT.z0 + lv * MONT.dz);
}
function ONDA(k) { return '#include <begin_vertex>\n#ifdef USE_INSTANCING\n float fb = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;\n transformed.z += (sin(uTiempo * 5.2 - position.x * 3.2 + fb) * 0.16 + sin(uTiempo * 2.3 + fb) * 0.1) * position.x * ' + k + ';\n transformed.y += sin(uTiempo * 4.1 - position.x * 2.4 + fb) * 0.05 * position.x;\n#endif'; }
function construirVivo(E) {
  const M = S.M, mp = matPlano(), V = M.vivo = {};
  construirGente();
  const im = (g, n, m, sombra) => { const x = instanciada(g, n, m || mp); x.castShadow = sombra !== false && !S.movil; return x; };
  const fija = (p, c, padre, x, y, z) => { const m = new THREE.Mesh(unir(p, c), mp); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = !S.movil; (padre || E).add(m); return m; };

  /* Montículo en el patio: casillas pintadas en el hormigón, ramas y un palot por lote */
  const v = new THREE.Vector3(), w = new THREE.Vector3(), base = (fila) => {
    const p = [], c = [];
    for (let i = 0; i < MONT.n; i++) {
      sitioMont(i, fila, v); p.push(bisel3(1.62, 0.06, 1.5, 0.02, v.x, 0.12, v.z)); c.push(i ? '#f2ead8' : GUION.amarillo); p.push(bisel3(1.42, 0.07, 1.3, 0.02, v.x, 0.125, v.z)); c.push('#b8b0a2');
      const q = fila ? i - 1 : (i - 1) >> 1; if (i < 1) continue;
      sitioMont(q, fila, w); const l = v.distanceTo(w), a = Math.atan2(-(v.z - w.z), v.x - w.x);
      p.push(caja3(l, 0.04, 0.2, 0, 0, 0).rotateY(a).translate((v.x + w.x) / 2, 0.11, (v.z + w.z) / 2)); c.push('#f7f1e0');
    }
    sitioMont(0, fila, v); w.copy(MONT.foso);
    for (let k = 0.16; k < 0.88; k += 0.13) { p.push(caja3(0.75, 0.04, 0.26, 0, 0, 0).rotateY(Math.atan2(-(w.z - v.z), w.x - v.x)).translate(lerp(v.x, w.x, k), 0.1, lerp(v.z, w.z, k))); c.push(GUION.amarillo); }
    const m = fija(p, c); m.castShadow = false; m.userData.soloRecibe = true; m.visible = false; return m;
  };
  V.monArbol = base(false); V.monFila = base(true);
  V.palots = im(unir([bisel3(1.22, 0.62, 1.1, 0.07, 0, 0.36, 0), caja3(1.28, 0.09, 1.16, 0, 0.64, 0), caja3(1.26, 0.07, 1.14, 0, 0.34, 0), caja3(1.1, 0.14, 0.2, 0, 0.07, 0.4), caja3(1.1, 0.14, 0.2, 0, 0.07, -0.4)], ['#ffffff', '#d9d9d9', '#e2e2e2', '#8a8a8a', '#8a8a8a']), 18);
  V.carga = im(geoRacimo(S.movil ? 12 : 30, 0.56, 0.34, 9).translate(0, 0.66, 0), 18);
  V.chapas = [];
  const cartel = (a, b) => {
    const c = lienzoHD(512, 128), g = c.getContext('2d'); g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 512, 128); g.fillStyle = P.uja; g.fillRect(0, 0, 512, 16);
    g.fillStyle = P.tinta; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 46px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillText(a, 256, 52);
    g.font = '600 30px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillStyle = '#4c4345'; g.fillText(b, 256, 98);
    const m = plano(texturaDe(c), 5, 1.25, MONT.x - 4.2, 1.75, MONT.z0 - 2.2, -0.2);
    m.add(new THREE.Mesh(unir([bisel3(5.2, 1.45, 0.1, 0.03, 0, 0, -0.08), caja3(0.12, 1.4, 0.12, -2, -1.2, -0.1), caja3(0.12, 1.4, 0.12, 2, -1.2, -0.1)], ['#6b4a33', '#55585a', '#55585a']), mp)); m.visible = false; return m;
  };
  V.cartelM = cartel('Montículo', 'muele siempre el lote de la raíz'); V.cartelF = cartel('Sin prioridad', 'se muele por orden de llegada');

  /* Envasadora: carrusel de llenado, cinta con botellas y mesa de embalaje */
  const g = V.env = new THREE.Group(); g.position.set(42.4, 0, 22.3); E.add(g);
  fija([bisel3(7.4, 0.3, 2.6, 0.06, 0, 0.15, 0), bisel3(6.6, 0.14, 0.7, 0.04, -0.2, 1.0, 0.75), caja3(6.6, 0.12, 0.05, -0.2, 1.12, 0.42), caja3(6.6, 0.12, 0.05, -0.2, 1.12, 1.08), ...[-3, -1, 1, 2.8].map((x) => caja3(0.14, 0.8, 0.6, x, 0.6, 0.75)),
    cilindro(0.95, 1.05, 0.7, 20).translate(0.6, 0.65, -0.45), cilindro(0.2, 0.2, 2.4, 14).translate(0.6, 2.0, -0.45), cilindro(1.05, 0.8, 0.95, 20).translate(0.6, 3.4, -0.45), cilindro(1.1, 1.1, 0.12, 20).translate(0.6, 3.9, -0.45), bisel3(1.2, 1.9, 1.1, 0.1, 2.7, 1.25, -0.5), caja3(0.7, 0.5, 0.03, 2.7, 1.6, 0.06), bisel3(1.5, 0.75, 1.3, 0.06, -2.6, 2.0, 0.75), caja3(1.1, 0.4, 0.03, -2.6, 2.0, 1.41), caja3(0.1, 1.1, 0.1, -2.0, 1.4, 0.2), caja3(0.1, 1.1, 0.1, -3.2, 1.4, 0.2)],
  ['#cfc8bb', '#33383b', '#c3cacd', '#c3cacd', '#7a8186', '#7a8186', '#7a8186', '#7a8186', '#8f969a', '#c3cacd', '#d3d8da', '#8f969a', '#3d6a48', '#2f3a44', '#e0a92a', '#2f3a44', '#5a6166', '#5a6166'], g);
  V.carrusel = new THREE.Mesh(unir([cilindro(1.0, 1.0, 0.1, 24).translate(0, 1.05, 0), cilindro(0.95, 0.95, 0.12, 24).translate(0, 2.45, 0), ...Array.from({ length: 8 }, (_, k) => cilindro(0.05, 0.05, 0.4, 8).translate(Math.cos(k * 0.785) * 0.8, 2.25, Math.sin(k * 0.785) * 0.8))], ['#9aa1a4', '#c9ced0', ...Array(8).fill('#e0a92a')]), mp);
  V.carrusel.position.set(0.6, 0, -0.45); V.carrusel.castShadow = !S.movil; g.add(V.carrusel);
  V.botellas = im(M.botellas.geometry, 24, M.botellas.material);
  fija([bisel3(2.2, 0.1, 1.2, 0.03, 0, 1.0, 0), ...[[-0.9, 0.45], [0.9, 0.45], [-0.9, -0.45], [0.9, -0.45]].map(([x, z]) => caja3(0.1, 1.0, 0.1, x, 0.5, z)), bisel3(0.7, 0.5, 0.6, 0.04, 0.6, 1.3, 0), caja3(0.5, 0.04, 0.4, 0.6, 1.56, 0)], ['#a7784c', '#7b5636', '#7b5636', '#7b5636', '#7b5636', '#c9a36e', '#8d6b42'], E, 22.6, 0, 22.6);

  /* Trasiego: bomba con volante y pulsos de aceite por las tuberías */
  const b = V.bomba = new THREE.Group(); b.position.set(43.2, 0, 4.6); E.add(b);
  fija([bisel3(2.6, 0.4, 1.8, 0.06, 0, 0.2, 0), cilindro(0.6, 0.6, 1.3, 20).rotateZ(Math.PI / 2).translate(-0.3, 1.1, 0), cilindro(0.75, 0.75, 0.35, 20).rotateZ(Math.PI / 2).translate(0.55, 1.1, 0), cilindro(0.18, 0.18, 1.6, 12).rotateX(Math.PI / 2).translate(0.55, 1.2, -0.8), bisel3(0.5, 0.35, 0.4, 0.05, -0.4, 1.8, 0)], ['#cfc8bb', '#3d6a48', '#8f969a', '#c9ced0', '#2f3a44'], b);
  V.volante = new THREE.Mesh(unir([toro(0.62, 0.08, 8, 28), caja3(1.2, 0.09, 0.07, 0, 0, 0), caja3(0.09, 1.2, 0.07, 0, 0, 0)], [P.error, P.error, P.error]), mp); V.volante.position.set(0.1, 1.15, 1.0); b.add(V.volante);
  V.pulsos = im(new THREE.SphereGeometry(0.42, SEG(8, 18), SEG(6, 12)), 90, mat('#ffffff', { emissive: '#4a3300' }), false);

  /* Campo: rotores del dron y haz de exploración */
  V.rotores = im(unir([DET.nivel ? toro(0.5, 0.045, 8, 36).rotateX(Math.PI / 2) : cilindro(0.5, 0.5, 0.03, 10), caja3(0.92, 0.025, 0.1, 0, 0.03, 0), caja3(0.1, 0.025, 0.92, 0, 0.03, 0), cilindro(0.09, 0.09, 0.16, 12)], [DET.nivel ? '#1f9a5f' : '#8fb7a0', '#22262a', '#22262a', '#3c3d45']), 4);
  V.haz = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1, 28, 1, true).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#fff0b8', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  V.haz.visible = false; E.add(V.haz);

  /* Banderas junto a la almazara y extractores del tejado */
  const N = L.nave; V.asp = im(unir([...[0, 1, 2, 3, 4, 5].map((k) => caja3(0.5, 0.75, 0.05, 0.34, 0, 0).rotateY(0.5 + k * 1.047)), cilindro(0.62, 0.62, 0.1, 16).translate(0, 0.42, 0), cilindro(0.5, 0.5, 0.12, 16).translate(0, -0.42, 0)], [...Array(6).fill('#c9ced0'), '#8f969a', '#8f969a']), 3);
  V.aspP = [-4.5, -0.5, 5].map((x) => new THREE.Vector3(N.x + x, N.h + 3.4, N.z));
  const MAST = [[1, -3.4], [3.2, -3.4], [-20, -9]];
  fija([...V.aspP.map((q) => cilindro(0.4, 0.5, 0.9, 12).translate(q.x, q.y - 0.75, q.z)), ...MAST.map(([x, z]) => cilindro(0.07, 0.1, 8, 10).translate(x, 4, z))], ['#8f969a', '#8f969a', '#8f969a', '#e9e4da', '#e9e4da', '#e9e4da']);
  const bm = matPlano({ side: THREE.DoubleSide });
  bm.onBeforeCompile = (sh) => { sh.uniforms.uTiempo = U_TIEMPO; sh.vertexShader = 'uniform float uTiempo;\n' + sh.vertexShader.replace('#include <begin_vertex>', ONDA('1.0')); };
  V.ensenas = im(unir([0.5, 0, -0.5].map((y) => new THREE.PlaneGeometry(2.4, 0.5, 14, 2).translate(1.2, y, 0)), ['#2f8f4e', '#f7f3e8', '#2f8f4e']), 3, bm);
  MAST.forEach(([x, z], i) => { _m.makeTranslation(x, 7.1, z); V.ensenas.setMatrixAt(i, _m); }); V.ensenas.count = 3;

  /* Barreras de las básculas */
  M.basculas.forEach((gb) => {
    fija([bisel3(0.34, 1.2, 0.34, 0.05, 3.7, 0.6, -2.1), bisel3(0.44, 0.3, 0.44, 0.06, 3.7, 1.25, -2.1)], ['#e0b93a', '#33383b'], gb);
    const p = [], c = []; for (let k = 0; k < 6; k++) { p.push(caja3(0.14, 0.16, 0.66, 0, 0, 0.33 + k * 0.66)); c.push(k % 2 ? '#f7f3e8' : '#c8452f'); }
    const a = new THREE.Mesh(unir(p, c), mp); a.position.set(3.7, 1.3, -2.1); a.castShadow = !S.movil; gb.add(a); gb.barrera = a; gb.alza = 1;
  });
}

/* ---- Montículo a la vista: los mismos algoritmos de subir y bajar, un intercambio cada vez ---- */
function prepararMont() {
  const D = S.D, ev = S.eventos.filter((e) => e.tipo === 'molienda'), n = Math.min(34, ev.length), lotes = [];
  for (let i = 0; i < n; i++) { const e = ev[Math.floor(i * ev.length / n)]; lotes.push({ id: i, clave: i, tipo: tipoDeTexto(e.de) || (e.datos && e.datos.origen) || 'vuelo', p: new THREE.Vector3(), y: 0, s: 1, aviso: 0 }); }
  const orden = decFase('D').orden, fila = !orden || orden === 'heredado';
  const llegan = fila ? lotes : lotes.slice().sort((a, b) => (a.clave + hash01(a.id * 3.1) * 12) - (b.clave + hash01(b.id * 3.1) * 12));
  const X = D.mont = { fila, a: [], fuera: [], resto: llegan.slice(MONT.n), ops: [], t: 0, k: 0 };
  llegan.slice(0, MONT.n).forEach((l) => { X.a.push(l); if (!fila) heapSubir(X.a, X.a.length - 1); });
  X.a.forEach((l, i) => sitioMont(i, fila, l.p));
}
function extraerMont(X) {
  const sale = X.a[0]; if (!sale) return;
  X.fuera.push(sale); sale.aviso = 1;
  const nuevo = X.resto.shift(); if (nuevo) { nuevo.p.set(MONT.x - 12, 0.16, MONT.z0 + 11); nuevo.s = 0.2; }
  if (X.fila) { X.a.shift(); if (nuevo) X.a.push(nuevo); return; }
  const ult = X.a.pop(); if (X.a.length) { X.a[0] = ult; ult.aviso = 1; }
  X.ops.push({ baja: 0 }); if (nuevo) X.ops.push({ entra: nuevo });
}
function pasoMont(X) {
  const o = X.ops[0], a = X.a; if (!o) return;
  if (o.entra) { a.push(o.entra); o.entra.aviso = 1; X.ops[0] = { sube: a.length - 1 }; return; }
  if (o.baja != null) {
    const i = o.baja, l = 2 * i + 1, r = l + 1; let m = i;
    if (l < a.length && a[l].clave < a[m].clave) m = l; if (r < a.length && a[r].clave < a[m].clave) m = r;
    if (m === i) { X.ops.shift(); return; }
    [a[i], a[m]] = [a[m], a[i]]; a[m].aviso = a[i].aviso = 1; o.baja = m; return;
  }
  const i = o.sube, p = (i - 1) >> 1;
  if (i > 0 && a[i].clave < a[p].clave) { [a[i], a[p]] = [a[p], a[i]]; a[i].aviso = a[p].aviso = 1; o.sube = p; } else X.ops.shift();
}
function volcarMont(dt) {
  const V = S.M.vivo, D = S.D, ver = S.fase === 'D' && S.modo !== 'mapa' && D && S.eventos.length > 0;
  if (ver && !D.mont) prepararMont();
  const X = D && D.mont, on = !!(ver && X && X.a.length + X.fuera.length);
  V.monArbol.visible = on && !X.fila; V.monFila.visible = on && X.fila; V.cartelM.visible = V.monArbol.visible; V.cartelF.visible = V.monFila.visible;
  let n = 0;
  if (on) {
    const sv = Math.sqrt(S.vel), k = S.reducido ? 1 : 1 - Math.exp(-dt * 5.5 * sv), paso = Math.floor(uRitmo() / MONT.paso);
    if (S.reducido) { if (!X.k) { X.k = 1; for (let i = 0; i < 4; i++) { extraerMont(X); while (X.ops.length) pasoMont(X); } X.fuera.length = 0; } }
    else {
      if (paso > X.k && !X.ops.length) { X.k = paso; extraerMont(X); X.t = 0.55; }
      X.t -= dt * sv; if (X.ops.length && X.t <= 0) { pasoMont(X); X.t = 0.42; }
    }
    const pon = (l, meta, esc) => {
      const d = Math.hypot(meta.x - l.p.x, meta.z - l.p.z); l.p.lerp(meta, k); l.s = lerp(l.s, esc, k); l.aviso = Math.max(0, l.aviso - dt * 0.9 * sv);
      l.y = lerp(l.y, Math.min(1.5, d * 0.5), S.reducido ? 1 : 0.3);
      if (n >= 18) return;
      _m.compose(_v.set(l.p.x, l.p.y + l.y, l.p.z), _q.setFromAxisAngle(_up, l.y * 0.12), _s.setScalar(Math.max(0.01, l.s))); V.palots.setMatrixAt(n, _m); V.carga.setMatrixAt(n, _m);
      _c.copy(cc(l === X.a[0] ? '#2f9a5f' : l.tipo === 'suelo' ? '#b48a5c' : '#7fae86')).lerp(cc('#f5b93a'), Math.min(1, l.aviso * 1.6)); V.palots.setColorAt(n, _c); V.carga.setColorAt(n, cc(l.tipo === 'suelo' ? '#d8b89a' : '#ffffff'));
      let sp = V.chapas[n];
      if (!sp) { sp = V.chapas[n] = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false })); S.escena.add(sp); }
      const t = texturaTexto(String(l.clave + 1), 'num'); if (sp.material.map !== t) { sp.material.map = t; sp.material.needsUpdate = true; }
      sp.position.set(l.p.x, l.p.y + l.y + 1.72 * l.s, l.p.z); sp.scale.set(0.95 * l.s * t.userData.aspecto, 0.95 * l.s, 1); sp.visible = HOLO.mezcla < 0.5; n++;
    };
    X.a.forEach((l, i) => pon(l, sitioMont(i, X.fila, _v2), 1));
    for (let i = X.fuera.length - 1; i >= 0; i--) { const l = X.fuera[i], cerca = Math.hypot(MONT.foso.x - l.p.x, MONT.foso.z - l.p.z) < 0.7; pon(l, MONT.foso, cerca ? 0 : 1); if (l.s < 0.06) { X.fuera.splice(i, 1); D.pulso = D.pulso || [0, 0, 0, 0]; D.pulso[l.id % 4] = 1; } }
  }
  V.palots.count = V.carga.count = n; if (n) marcar(V.palots, V.carga);
  for (let i = n; i < V.chapas.length; i++) V.chapas[i].visible = false;
}
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3();
function posDepAlto(k, out) { const D = L.dep; return out.set(D.x0 + (k % D.porFila) * D.dx, 0.7, D.z[Math.floor(k / D.porFila)]); }
function volcarVivo(dt) {
  const M = S.M, V = M.vivo, D = S.D; if (!V) return;
  const f = S.fase, mapa = S.modo === 'mapa', T = S.reducido ? 0 : U_TIEMPO.value, es = (x) => !mapa && (f === x || f === 'final');
  volcarMont(dt);
  // Personas que pasean por el recinto
  for (const w of M.obreros.lista) ponerGente(_va.set(w.p.x, 0, w.p.z), w.hd || 0, { fase: w.fase, anda: w.anda, color: CHALECOS[w.col] });
  const anda = (ax, ay, az, bx, by, bz, dur, desf, o) => { const q = paseo(_va.set(ax, ay, az), _vb.set(bx, by, bz), dur, 1.6, desf, _vc); ponerGente(_vc, q.h, Object.assign({ fase: q.fase, anda: q.anda }, o)); };
  if (es('D')) {
    const X = D && D.mont, av = X && X.a[0] ? X.a[0].aviso : 0;
    ponerGente(_va.set(MONT.x + 2.4, 0.06, MONT.z0 - 1.0), -Math.PI / 2 - 0.5, { color: CHALECOS[1], brazos: [1.2 + Math.sin(T * 6) * 0.25 * (av > 0.1 ? 1 : 0), 0.7], esc: 1.2 });
    ponerGente(_va.set(14.0, 0.06, 2.4), Math.PI * 1.15, { color: CHALECOS[2], brazos: [0.9 + Math.sin(T * 3) * 0.35, 0.9 - Math.sin(T * 3) * 0.35], incl: 0.15, esc: 1.2 });
  }
  if (D && !mapa && (f === 'A' || f === 'B' || f === 'C' || f === 'final')) { const oc = M.basculas.some((g) => g.hunde > 0.4); ponerGente(_va.set(-9.2, 0.06, carrilZ(0) - 2.9), Math.PI, { color: CHALECOS[3], brazos: oc ? [2.5, 0.2] : [1.5 + Math.sin(T * 5) * 0.6, 0.3], esc: 1.2 }); }
  // Envasado
  let nb = 0; const bot = (x, y, z, h, e) => { if (nb < 24) { _m.compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, h || 0), _s.setScalar(e || 0.75)); V.botellas.setMatrixAt(nb, _m); V.botellas.setColorAt(nb++, cc(P.botella)); } };
  if (es('E') || mapa) {
    V.carrusel.rotation.y = T * 0.9;
    for (let k = 0; k < 8; k++) { const a = -T * 0.9 + k * 0.785; bot(43.0 + Math.cos(a) * 0.8, 1.1, 21.85 + Math.sin(a) * 0.8); }
    for (let k = 0; k < 8; k++) bot(45.2 - ((T * 0.7 + k * 0.8) % 6.4), 1.07, 23.05);
    if (!mapa) {
      ponerGente(_va.set(40.6, 0.06, 24.2), Math.PI / 2, { color: CHALECOS[2], brazos: [1.1 + Math.sin(T * 4) * 0.3, 1.1 - Math.sin(T * 4) * 0.3], incl: 0.1, esc: 1.2 });
      ponerGente(_va.set(22.4, 0.06, 23.7), Math.PI / 2, { color: CHALECOS[3], brazos: [1.2 + Math.sin(T * 5) * 0.25, 1.2 + Math.cos(T * 5) * 0.25], incl: 0.12, esc: 1.2 });
    }
  }
  if (D && D.manoBot && es('E')) { const o = D.manoBot; bot(o.x, o.y, o.z, 0, 0.9); }
  V.botellas.count = nb; if (nb) marcar(V.botellas);
  // Trasiego
  let np = 0;
  if (es('F') && D) {
    const pulso = (a, b, desf, col, e) => { if (np >= 90) return; const u = (T * 0.55 + desf) % 1, x = rampa(u); _m.compose(_v.lerpVectors(a, b, x), _q.identity(), _s.setScalar(e * (0.35 + 0.65 * Math.sin(u * Math.PI)))); V.pulsos.setMatrixAt(np, _m); V.pulsos.setColorAt(np++, cc(col)); };
    ARISTAS_DEP.forEach(([a, b], i) => {
      const ar = D.aristas.get(claveArista(a, b)), vis = ar && ar.est === 'visitada', cer = (ar && ar.est === 'cerrada') || (D.dep[a].bloq && D.dep[b].bloq); if (cer && !vis) return;
      posDepAlto(a, _va); posDepAlto(b, _vb); pulso(_va, _vb, hash01(i), vis ? '#2fb56c' : '#e0a92a', vis ? 1.35 : 0.95);
      if (vis) pulso(_va, _vb, hash01(i) + 0.5, '#2fb56c', 1.35);
    });
    for (let k = 0; k < 3; k++) { pulso(_va.set(39, 1.2, 3), _vb.set(45.5, 1.2, 3), k / 3, '#e0a92a', 1.1); pulso(_va.set(45.5, 1.2, -1.1), _vb.set(45.5, 1.2, 12.9), k / 3 + 0.1, '#e0a92a', 1.1); }
    V.volante.rotation.z = T * 2.4;
    const xa = L.dep.x0 - 1, xb = L.dep.x0 + 7 * L.dep.dx + 1;
    anda(xa, 6.48, L.dep.z[1] - 2.05, xb, 6.48, L.dep.z[1] - 2.05, 18, 3, { esc: 1.15 }); anda(xb, 6.48, L.dep.z[2] - 2.05, xa, 6.48, L.dep.z[2] - 2.05, 21, 9, { color: CHALECOS[2], esc: 1.15 });
    anda(46, 0.06, 14.6, 80, 0.06, 14.6, 20, 0, { color: CHALECOS[1], esc: 1.2 });
  }
  V.pulsos.count = np; if (np) marcar(V.pulsos);
  // Campo: rotores, haz y cuadrilla
  const Dr = V.dron; V.rotores.count = 0; V.haz.visible = false;
  if (Dr && Dr.n) {
    for (let i = 0; i < 4; i++) { _mk.copy(Dr.m).multiply(_mr.makeTranslation(i & 1 ? 0.95 : -0.95, 0.28, i & 2 ? 0.8 : -0.8)).multiply(_ml.makeRotationY(T * (i & 1 ? 26 : -26) + i)); V.rotores.setMatrixAt(i, _mk); }
    V.rotores.count = 4; marcar(V.rotores);
    const a = S.reducido ? 1 : 0.8 + 0.2 * Math.sin(T * 4); V.haz.visible = true; V.haz.position.copy(Dr.p).y -= 0.4; V.haz.scale.set(a, Math.max(0.5, Dr.p.y - 0.6), a); V.haz.material.opacity = 0.16 + 0.07 * Math.sin(T * 5);
    Dr.n = 0;
  }
  if (es('G')) { const C = L.campo; anda(C.x0 + 4, 0.25, C.z0 + 22.7, C.x0 + 30, 0.25, C.z0 + 22.7, 16, 0, { paja: true, color: CHALECOS[4], esc: 1.15 }); anda(C.x0 + 36, 0.25, C.z0 + 6, C.x0 + 36, 0.25, C.z0 + 22, 12, 5, { paja: true, color: CHALECOS[1], esc: 1.15 }); }
  if (es('H')) anda(91, 0.06, -6.6, 101, 0.06, -6.6, 7, 0, { color: CHALECOS[1], brazos: [1.1, 1.1], esc: 1.2 });
  V.aspP.forEach((q, i) => { _m.compose(q, _q.setFromAxisAngle(_up, T * (1.6 + i * 0.4)), _s.set(1, 1, 1)); V.asp.setMatrixAt(i, _m); }); V.asp.count = 3; marcar(V.asp);
  // Dos tractores que dan la vuelta por los caminos en la vista aérea
  if (M.ambiente) for (const t of M.ambiente) if (t.lazo) {
    t.esc = mapa && !S.irA ? 1.25 : 0.01; if (!mapa || S.reducido) { t.vel = null; t.esc = 0.01; continue; }
    const pts = t.lazo; let tot = 0; const ls = pts.map((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); tot += l; return l; });
    const en = (s, o) => { s = ((s % tot) + tot) % tot; let i = 0; while (s > ls[i]) { s -= ls[i]; i++; } const p = pts[i], q = pts[(i + 1) % pts.length]; return o.set(lerp(p[0], q[0], s / ls[i]), 0, lerp(p[1], q[1], s / ls[i])); };
    t.recorrido = T * 7 + t.sal; en(t.recorrido, _va); en(t.recorrido - 2.4, _vb); t.pos.copy(_va).add(_vb).multiplyScalar(0.5); t.head = Math.atan2(-(_va.z - _vb.z), _va.x - _vb.x); t.vel = 6;
    t.remHead = t.remHead == null ? t.head : t.remHead + Math.atan2(Math.sin(t.head - t.remHead), Math.cos(t.head - t.remHead)) * Math.min(1, dt * 2.2);
    t.pv = (t.pv || 0) - dt; if (t.pv < 0 && D.polvo.length < 40) { t.pv = 0.35; D.polvo.push({ pos: _vb.clone().setY(0.5), vida: 0, max: 1.8 }); }
  }
  cerrarGente();
}

/* ---- Acercamiento suave al elemento que trabaja la estructura; cualquier gesto lo interrumpe ---- */
const ACERCA = { w: 0, t: 0, p: new THREE.Vector3() };
function tocarCamara() { S.ultUsr = performance.now(); }
function acercar(V, dt, vertical) {
  const A = ACERCA, quiere = !S.reducido && S.play && S.modo !== 'mapa' && !S.general && !S.trans && !S.celeb && !HOLO.activo && S.fase !== 'final' && !!S.focoP && performance.now() - (S.ultUsr || -1e9) > 12000;
  if (!(dt > 0) || S.reducido) { A.w = 0; return V; }
  A.w += ((quiere ? 1 : 0) - A.w) * Math.min(1, dt * (quiere ? 0.7 : 2.5)); if (A.w < 0.004) { A.w = 0; A.t = 0; if (S.focoP) A.p.copy(S.focoP); return V; }
  if (S.focoP) A.p.lerp(S.focoP, Math.min(1, dt * 0.55));
  A.t += dt;
  const k = A.w * (0.5 - 0.5 * Math.cos(A.t * Math.PI * 2 / 20)), tira = vertical ? 0.32 : 0.24;
  return { t: V.t.clone().lerp(_va.set(A.p.x, V.t.y, A.p.z), k * tira), d: V.d * (1 - 0.13 * k), az: V.az + Math.sin(A.t * 0.22) * 0.07 * A.w, po: V.po + 0.03 * k };
}
/* Vista aérea en pantallas de móvil: se busca el giro y la distancia con los que la cooperativa llena la pantalla */
function encuadreVertical(W, H) {
  const Z = zonaLibre(W, H), clave = [W, H, Z.x0, Z.x1, Z.y0, Z.y1].join(), C = S.encV; if (C && C.clave === clave) return C;
  const c = S.camara, alta = W / H < 0.9, po = alta ? 0.62 : 0.8, pts = []; let mejor = null;
  for (const id in LUGARES) { const r = LUGARES[id].rect; for (const x of [r[0], r[2]]) for (const z of [r[1], r[3]]) pts.push([x, z]); }
  const x0 = Z.x0 - 8, x1 = Z.x1 + 8;
  for (let az = alta ? -1.75 : -0.3; az <= (alta ? -0.5 : 0.31); az += 0.1) {
    const t = new THREE.Vector3(8, 0, -18); let d = 200, bx;
    for (let i = 0; i < 14; i++) {
      c.position.set(t.x + d * Math.sin(po) * Math.sin(az), d * Math.cos(po), t.z + d * Math.sin(po) * Math.cos(az)); c.lookAt(t); c.updateMatrixWorld();
      bx = [1e9, -1e9, 1e9, -1e9];
      for (const [x, z] of pts) { _pc.set(x, 1, z).project(c); const px = (_pc.x * 0.5 + 0.5) * W, py = (-_pc.y * 0.5 + 0.5) * H; bx = [Math.min(bx[0], px), Math.max(bx[1], px), Math.min(bx[2], py), Math.max(bx[3], py)]; }
      const k = 2 * d * Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) / H, ex = ((bx[0] + bx[1]) - (x0 + x1)) / 2 * k, ey = ((bx[2] + bx[3]) - (Z.y0 + Z.y1)) / 2 * k / Math.cos(po);
      t.x += ex * Math.cos(az) + ey * Math.sin(az); t.z += -ex * Math.sin(az) + ey * Math.cos(az);
      d = clamp(d * Math.max((bx[1] - bx[0]) / (x1 - x0), (bx[3] - bx[2]) / (Z.y1 - Z.y0)), 60, 420);
    }
    if (!mejor || d < mejor.d) mejor = { t, d, az, po };
  }
  return (S.encV = Object.assign(mejor, { clave }));
}

/* ---------- Vida: estorninos, trabajadores, nubes ---------- */
function construirVida() {
  const M = S.M, r = prng(7);
  // Nubes low-poly que cruzan despacio
  const nN = S.movil ? 4 : 11, bolas = [];
  for (let i = 0; i < nN; i++) {
    const n = 4 + Math.floor(r() * 3), cx = -420 + r() * 840, cz = -330 + r() * 360, cy = 78 + r() * 24 + (cz < -120 ? 30 : 0), s = 7 + r() * 6;
    for (let j = 0; j < n; j++) bolas.push({ i, dx: (j - n / 2) * s * 0.75 + r() * 3, dy: (j % 2 ? 0.25 : 0) * s + r() * 2, dz: (r() - 0.5) * s * 0.8, s: s * (0.7 + r() * 0.5) * (j === Math.floor(n / 2) ? 1.3 : 1), cx, cy, cz });
  }
  // Nubes lejanas sobre la sierra: se ven desde el mapa
  for (let i = 0; i < (S.movil ? 2 : 5); i++) {
    const n = 5, cx = -520 + i * 260 + r() * 80, cz = -640 - r() * 160, cy = 210 + r() * 70, s = 24 + r() * 12;
    for (let j = 0; j < n; j++) bolas.push({ i: nN + i, dx: (j - n / 2) * s * 0.75 + r() * 6, dy: (j % 2 ? 0.25 : 0) * s, dz: (r() - 0.5) * s * 0.6, s: s * (0.7 + r() * 0.5) * (j === 2 ? 1.35 : 1), cx, cy, cz });
  }
  const nubes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, SEG(0, 4)), nuevoMat({ color: '#ffffff', emissive: '#c9d4de', flatShading: true, fog: false }), bolas.length);
  nubes.frustumCulled = false; S.escena.add(nubes);
  M.nubes = { im: nubes, bolas };
  // Trabajadores: muñecos de cabeza grande, chaleco naranja y casco
  // Ronda 2: piernas y brazos aparte, con pivote en cadera y hombro, para un ciclo de paso de verdad
  const cuerpo = unir([
    bisel3(0.36, 0.66, 0.58, 0.08, 0, 0.95, 0),
    bisel3(0.46, 0.46, 0.46, 0.1, 0, 1.55, 0), new THREE.SphereGeometry(0.29, SEG(8, 28), SEG(4, 12), 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.74, 0), cilindro(0.33, 0.33, 0.04, 8).translate(0, 1.74, 0),
    ...(DET.nivel ? [bisel3(0.375, 0.06, 0.595, 0.02, 0, 0.86, 0), bisel3(0.375, 0.06, 0.595, 0.02, 0, 1.06, 0), bisel3(0.2, 0.035, 0.4, 0.015, 0.28, 1.75, 0), bisel3(0.36, 0.05, 0.06, 0.015, 0, 2.02, 0), bisel3(0.38, 0.1, 0.6, 0.03, 0, 0.63, 0), caja3(0.02, 0.06, 0.06, 0.235, 1.58, 0.1), caja3(0.02, 0.06, 0.06, 0.235, 1.58, -0.1)] : [])
  ], ['#f08a24', '#e9b48c', '#f7f3e8', '#f7f3e8', '#e8eadc', '#e8eadc', '#f7f3e8', '#f7f3e8', '#3d4a5c', '#2a2b30', '#2a2b30'].slice(0, DET.nivel ? 11 : 4));
  const nO = S.movil ? 4 : 7, tr = new THREE.InstancedMesh(cuerpo, matPlano(), nO); tr.castShadow = !S.movil; tr.frustumCulled = false; S.escena.add(tr);
  const pierna = new THREE.InstancedMesh(unir([bisel3(0.17, 0.62, 0.2, 0.04, 0, -0.31, 0), caja3(0.26, 0.1, 0.2, 0.04, -0.6, 0)], ['#3d4a5c', '#2a2b30']), matPlano(), nO * 2);
  const brazo = new THREE.InstancedMesh(unir([bisel3(0.14, 0.5, 0.14, 0.04, 0, -0.25, 0)], ['#e9b48c']), matPlano(), nO * 2);
  for (const im of [pierna, brazo]) { im.castShadow = !S.movil; im.frustumCulled = false; S.escena.add(im); }
  const zonas = [[-13, -8.5, 1, 14], [-20, -10, 0, 15], [16, 24, -2, 13], [-30, -18, -2, 2], [24, 40, 16, 19]];
  tr.visible = pierna.visible = brazo.visible = false;   // las dibuja ponerGente
  M.obreros = { im: tr, pierna, brazo, lista: Array.from({ length: nO }, (_, i) => { const z = zonas[i % zonas.length]; return { z, p: new THREE.Vector3(lerp(z[0], z[1], r()), 0, lerp(z[2], z[3], r())), meta: null, espera: r() * 2, fase: r() * 6, rot: r() * 6, col: i % CHALECOS.length }; }) };
  // Estorninos: bandadas con reglas de boids sencillas; solo en escritorio y con movimiento
  if (S.movil) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.4, -0.85, 0.05, -0.1, 0, 0, -0.3, 0, 0, 0.4, 0, 0, -0.3, 0.85, 0.05, -0.1], 3));
  g.setAttribute('ala', new THREE.Float32BufferAttribute([0, 1, 0, 0, 0, 1], 1));
  g.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({ color: '#2e2b33', side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTiempo = U_TIEMPO;
    sh.vertexShader = 'uniform float uTiempo; attribute float ala;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n transformed.y += ala * sin(uTiempo * 14.0 + instanceMatrix[3].x * 2.7 + instanceMatrix[3].z) * 0.42;\n#endif');
  };
  const NB = 4, POR = 26, bandadas = [];
  const im = new THREE.InstancedMesh(g, m, NB * POR); im.frustumCulled = false; S.escena.add(im);
  for (let b = 0; b < NB; b++) {
    const cx = -150 + b * 100, cz = -120 + (b % 2) * 70, aves = [];
    for (let i = 0; i < POR; i++) aves.push({ p: new THREE.Vector3(cx + (r() - 0.5) * 16, 40 + r() * 6, cz + (r() - 0.5) * 16), v: new THREE.Vector3(r() - 0.5, 0, r() - 0.5).multiplyScalar(10) });
    bandadas.push({ aves, fase: b * 1.7, cx, cz });
  }
  M.aves = { im, bandadas };
}
const _bv = new THREE.Vector3(), _bc = new THREE.Vector3(), _bs = new THREE.Vector3(), _bm = new THREE.Vector3(), _bq = new THREE.Quaternion(), _bz = new THREE.Vector3(0, 0, 1);
function animarVida(dt) {
  const M = S.M; if (!M.nubes || S.reducido) return false;
  const t = performance.now() / 1000;
  // Nubes
  let n = 0;
  const fN = S.modo === 'mapa' ? 0.45 : 1;   // en el mapa, nubes pequeñas: la protagonista es la peana
  for (const b of M.nubes.bolas) {
    const x = ((b.cx + t * 1.6 + 420) % 840 + 840) % 840 - 420;
    _m.compose(_v.set(x + b.dx * fN, b.cy + b.dy * fN, b.cz + b.dz * fN), _q.identity(), _s.set(b.s * fN, b.s * 0.62 * fN, b.s * 0.85 * fN)); M.nubes.im.setMatrixAt(n++, _m);
  }
  M.nubes.im.instanceMatrix.needsUpdate = true;
  // Estorninos
  if (M.aves) {
    let k = 0;
    for (const B of M.aves.bandadas) {
      _bc.set(B.cx + Math.sin(t * 0.05 + B.fase) * 120, 40 + Math.sin(t * 0.13 + B.fase) * 8, B.cz + Math.cos(t * 0.04 + B.fase * 1.3) * 80);
      _bm.set(0, 0, 0); for (const a of B.aves) _bm.add(a.v); _bm.multiplyScalar(1 / B.aves.length);
      for (const a of B.aves) {
        _bv.subVectors(_bc, a.p).multiplyScalar(0.3);
        for (const o of B.aves) { if (o === a) continue; const d2 = a.p.distanceToSquared(o.p); if (d2 < 5) _bv.addScaledVector(_bs.subVectors(a.p, o.p), 3 / (d2 + 0.2)); }
        _bv.addScaledVector(_bm, 0.3);
        a.v.addScaledVector(_bv, dt * 1.5);
        const sp = a.v.length(); if (sp > 15) a.v.multiplyScalar(15 / sp); else if (sp < 8) a.v.multiplyScalar(8 / Math.max(sp, 0.01));
        a.p.addScaledVector(a.v, dt);
        _bq.setFromUnitVectors(_bz, _bs.copy(a.v).normalize());
        _m.compose(a.p, _bq, _s.set(1, 1, 1)); M.aves.im.setMatrixAt(k++, _m);
      }
    }
    M.aves.im.instanceMatrix.needsUpdate = true;
  }
  // Trabajadores: pasean entre puntos de su zona, con contoneo al andar
  for (const w of M.obreros.lista) {
    let anda = false;
    if (w.espera > 0) w.espera -= dt;
    else {
      if (!w.meta) w.meta = new THREE.Vector3(lerp(w.z[0], w.z[1], Math.random()), 0, lerp(w.z[2], w.z[3], Math.random()));
      _bv.subVectors(w.meta, w.p); const d = _bv.length();
      if (d < 0.1) { w.meta = null; w.espera = 1.5 + Math.random() * 3.5; }
      else { w.p.addScaledVector(_bv.normalize(), Math.min(d, 1.3 * dt)); w.rot = Math.atan2(_bv.x, _bv.z); w.fase += dt * 7.5; anda = true; }
    }
    w.anda = anda; w.hd = w.hd == null ? w.rot - Math.PI / 2 : w.hd + Math.atan2(Math.sin(w.rot - Math.PI / 2 - w.hd), Math.cos(w.rot - Math.PI / 2 - w.hd)) * Math.min(1, dt * 7);
  }
  if (M.vareadores) for (const v of M.vareadores) { const u = v.userData; u.palo.rotation.x = -0.55 + Math.sin(t * 3.2 + u.fase) * 0.42; u.palo.rotation.z = Math.sin(t * 1.6 + u.fase) * 0.15; }
  return true;
}

/* ---------- Modelos de Kenney (vendor/modelos, CC0): carga con progreso, primero lo visible ---------- */
const BASE_MODELOS = new URL('./vendor/modelos/', import.meta.url);
const MOD_PRIMARIOS = {
  tractor: 'car-kit/tractor', almacen: 'city-kit-industrial/building-s', fabrica: 'city-kit-industrial/building-k',
  oficina: 'city-kit-industrial/building-h', chimenea: 'city-kit-industrial/chimney-large', botella: 'food-kit/bottle-oil'
};
const MOD_SECUNDARIOS = {
  camion: 'car-kit/truck', tanque: 'city-kit-industrial/detail-tank-large', contA: 'city-kit-industrial/shipping-container-a',
  contB: 'city-kit-industrial/shipping-container-b', torre: 'city-kit-industrial/water-tower', barril: 'survival-kit/barrel',
  cajon: 'survival-kit/box-large', cono: 'car-kit/cone', arbusto: 'nature-kit/plant_bushLarge', arbusto2: 'nature-kit/plant_bushDetailed',
  rocaA: 'nature-kit/rock_largeA', rocaB: 'nature-kit/rock_largeB', rocaS: 'nature-kit/rock_smallA', hierba: 'nature-kit/grass_large', valla: 'nature-kit/fence_simple'
};
function cargarLote(mapa, alProgreso) {
  const loader = new GLTFLoader(), claves = Object.keys(mapa), frac = {};
  const avisar = () => alProgreso(claves.reduce((s, k) => s + (frac[k] || 0), 0) / claves.length);
  return Promise.all(claves.map((k) => new Promise((res) => {
    loader.load(new URL(mapa[k] + '.glb', BASE_MODELOS).href,
      (g) => { frac[k] = 1; avisar(); res([k, g.scene]); },
      (e) => { if (e && e.total) { frac[k] = 0.9 * e.loaded / e.total; avisar(); } },
      () => { frac[k] = 1; avisar(); res([k, null]); });
  }))).then((pares) => Object.fromEntries(pares));
}
/* Paleta del kit industrial y del coche, templada para la campiña: violetas y grises fríos → grises cálidos; pintura del tractor */
function recolorear(tex, fn) {
  const img = tex.image, w = img.width, h = img.height, c = lienzo(w, h), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h), a = d.data, col = new THREE.Color(), hsl = {};
  for (let i = 0; i < a.length; i += 4) {
    col.setRGB(a[i] / 255, a[i + 1] / 255, a[i + 2] / 255, THREE.SRGBColorSpace); col.getHSL(hsl, THREE.SRGBColorSpace);
    if (!fn(hsl)) continue;
    col.setHSL(hsl.h, hsl.s, hsl.l, THREE.SRGBColorSpace); col.getRGB(col, THREE.SRGBColorSpace);
    a[i] = Math.round(col.r * 255); a[i + 1] = Math.round(col.g * 255); a[i + 2] = Math.round(col.b * 255);
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = tex.magFilter; t.minFilter = tex.minFilter;
  return t;
}
const templar = (o) => { const hh = o.h * 360; if (hh > 205 && hh < 300 && o.l < 0.82 && o.s > 0.08) { o.h = 0.09; o.s *= 0.22; o.l = Math.min(0.9, o.l * 1.06 + 0.04); return true; } return false; };
const MATS_KIT = new Map();
/* Material plano compartido por kit: Lambert con la textura colormap (una sola textura por kit) */
function matKit(kit, hacerTex) {
  if (MATS_KIT.has(kit)) return MATS_KIT.get(kit);
  const m = nuevoMat({ map: hacerTex() }, { capa: kit === 'car' ? CAPA.pintura : kit === 'sur' ? CAPA.madera : CAPA.cal, esc: kit === 'ind' ? 5 : 2.6 });
  MATS_KIT.set(kit, m); return m;
}
/* Geometrías horneadas (transformación del nodo incluida) y su material de kit */
function piezasDe(raiz, kit, colores) {
  raiz.updateMatrixWorld(true);
  const out = [];
  raiz.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    out.push({ nombre: o.name || (o.parent && o.parent.name) || '', g, nodo: o, mat: o.material, color: colores ? (colores[o.material.name] || '#cccccc') : null });
  });
  return out;
}
function geoColoreada(raiz, colores) { const p = piezasDe(raiz, null, colores); return unir(p.map((x) => x.g), p.map((x) => x.color)); }
/* Coloca una copia del modelo con el pie en el suelo, centrada en (x, z), con escala y giro */
function colocarModelo(raiz, mat, x, z, s, giro, sy) {
  const g = raiz.clone(true);
  g.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = !S.movil; } });
  g.scale.set(s, sy || s, s); g.rotation.y = giro || 0;
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3());
  g.position.set(x - c.x, -b.min.y, z - c.z);
  S.escena.add(g);
  return g;
}

/* Tractor de Kenney: cuerpo con tres pinturas, cuatro ruedas que giran; remolque basculante a juego */
function montarTractor(raiz) {
  const M = S.M, piezas = piezasDe(raiz), MAXT = M.MAXT;
  let tex = null; for (const p of piezas) if (p.mat && p.mat.map) { tex = p.mat.map; break; }
  if (!tex) return;
  // Encaje: el frente (+z de Kenney) mira a +x; 3,1 m de largo; ruedas en el suelo; morro en x = 3
  const caja = new THREE.Box3(); piezas.forEach((p) => { p.g.computeBoundingBox(); caja.union(p.g.boundingBox); });
  const tam = caja.getSize(new THREE.Vector3()), s = 3.1 / tam.z;
  const F = new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(new THREE.Matrix4().makeScale(s, s, s));
  const cF = caja.clone().applyMatrix4(F);
  F.premultiply(new THREE.Matrix4().makeTranslation(3.05 - cF.max.x, -cF.min.y, -(cF.min.z + cF.max.z) / 2));
  const pinturas = [[0.36, 0.58], [0.0, 0.62], [0.58, 0.55]];   // verde, rojo, azul (tono, saturación)
  const esNaranja = (o) => { const hh = o.h * 360; return hh >= 12 && hh <= 48 && o.s > 0.55; };
  const cuerpos = [], ruedas = [];
  const cuerpoG = mergeGeometries(piezas.filter((p) => !/wheel/i.test(p.nombre)).map((p) => { const g = p.g.clone().applyMatrix4(F); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; }), false);
  pinturas.forEach(([hh, ss], i) => {
    const t = recolorear(tex, (o) => { if (esNaranja(o)) { o.h = hh; o.s = ss; o.l = o.l * 0.78; return true; } if (DET.nivel && o.l > 0.84) { o.h = 0.56; o.s = 0.28; o.l = 0.3; return true; } return templar(o); });
    const im = instanciada(cuerpoG, MAXT, nuevoMat({ map: t }, { capa: CAPA.pintura }));
    im.castShadow = im.receiveShadow = !S.movil; cuerpos.push(im);
  });
  const texR = recolorear(tex, templar), matR = nuevoMat({ map: texR }), matRD = matPlano();
  piezas.filter((p) => /wheel/i.test(p.nombre)).forEach((p) => {
    // La rueda gira sobre su propio eje: geometría local centrada y matriz base = F · posición del nodo
    const g = p.nodo.geometry.clone(); g.computeBoundingBox();
    const cen = g.boundingBox.getCenter(new THREE.Vector3()); g.translate(-cen.x, -cen.y, -cen.z);
    const base = F.clone().multiply(p.nodo.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(cen.x, cen.y, cen.z));
    const radio = (g.boundingBox.max.y - g.boundingBox.min.y) / 2 * s;
    let gr = g;
    if (DET.nivel) { const bb = g.boundingBox; gr = geoRueda((bb.max.y - bb.min.y) / 2, (bb.max.x - bb.min.x) * 0.9, radio > 0.6 ? 22 : 18); g.dispose(); }
    const im = instanciada(gr, MAXT, DET.nivel ? matRD : matR); im.castShadow = !S.movil;
    ruedas.push({ im, base, radio });
  });
  // Remolque basculante: caja con chaflán, laterales y chasis, en la paleta plana de Kenney
  const dr = DET.nivel ? detalleRemolque() : { p: [], c: [] };
  const rem = unir([
    bisel3(3.4, 0.22, 2.05, 0.06, -1.95, 0.95, 0), bisel3(3.4, 0.7, 0.12, 0.04, -1.95, 1.4, 0.98), bisel3(3.4, 0.7, 0.12, 0.04, -1.95, 1.4, -0.98),
    bisel3(0.12, 0.7, 2.05, 0.04, -3.62, 1.4, 0), bisel3(0.12, 0.7, 2.05, 0.04, -0.28, 1.4, 0),
    bisel3(3.0, 0.16, 0.18, 0.04, -1.95, 0.76, 0.62), bisel3(3.0, 0.16, 0.18, 0.04, -1.95, 0.76, -0.62), bisel3(0.8, 0.12, 0.16, 0.04, 0.12, 0.8, 0), ...dr.p
  ], ['#d9d4c7', '#c9503f', '#c9503f', '#c9503f', '#c9503f', '#3c3d45', '#3c3d45', '#3c3d45', ...dr.c]);
  const remIm = instanciada(rem, MAXT, matPlano()); remIm.castShadow = remIm.receiveShadow = !S.movil;
  // Ruedas del remolque: la rueda delantera del tractor, a escala
  const r0 = ruedas.reduce((a, b) => (a && a.radio <= b.radio ? a : b), null);
  let remRuedas = null;
  if (r0) {
    const k = 0.5 / r0.radio, base = new THREE.Matrix4().makeTranslation(-1.95, 0.5, 0);
    const lados = [1.12, -1.12].map((z) => base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, z)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(s * k, s * k, s * k)));
    remRuedas = { im: instanciada(r0.im.geometry, MAXT * 2, r0.im.material), lados, radio: 0.5 };
    remRuedas.im.castShadow = !S.movil;
  }
  // Retira las piezas procedurales del tractor (la carga, pico o plana, se queda)
  for (const k of ['tCuerpo', 'tCab', 'tTecho', 'tRem', 'tRueda']) { S.escena.remove(M[k]); M[k].count = 0; }
  if (!DET.nivel) M.tPico.position.y = M.tPlana.position.y = -0.12;
  const extra = DET.nivel ? instanciada(detalleTractor(cuerpoG), MAXT, matPlano()) : null; if (extra) extra.castShadow = true;
  M.kt = { cuerpos, ruedas, rem: remIm, remRuedas, extra };
  if (M.fantasma) { const gf = geoFantasmaKenney(cuerpoG, rem, ruedas, remRuedas); if (gf) { M.fantasma.geometry.dispose(); M.fantasma.geometry = gf; } }
  S.sucio = true;
}
/* Volcado de los tractores de Kenney (llamado desde volcar) */
const _mk = new THREE.Matrix4(), _mr = new THREE.Matrix4();
function volcarTractoresKenney(lista) {
  const M = S.M, K = M.kt, cuenta = [0, 0, 0];
  let n = 0, nP = 0, nL = 0, nr = 0;
  const quat = new THREE.Quaternion();
  // Tractores de ambiente: aparcados en la zona de espera y junto al patio; decorativos, fuera de cualquier recuento
  if (!M.ambiente) M.ambiente = [[-42.2, -2.6, 'vuelo', Math.PI / 2], [-38.6, -2.4, 'suelo', Math.PI / 2], [-35, -2.7, 'vuelo', Math.PI / 2], [-31.4, -2.5, 'suelo', Math.PI / 2], [-21.6, 14.7, 'vuelo', 0], [-104.5, 49.5, 'vuelo', 0]].map(([x, z, tipo, h], i) => ({ id: 'amb' + i, tipo, pos: new THREE.Vector3(x, 0, z), head: h, recorrido: 0 })).concat([[[-114, 9.4], [-47, 9.4], [-47, 5], [-114, 5]], [[-38, 26], [106, 26], [106, 29.2], [-38, 29.2]]].map((lazo, i) => ({ id: 'ronda' + i, tipo: 'vuelo', lazo, sal: i * 60, pos: new THREE.Vector3(0, 0, 500), head: 0, recorrido: 0, esc: 0.01 })));
  lista = lista.slice(0, M.MAXT - M.ambiente.length).concat(M.ambiente); let nCo = 0;
  for (const t of lista) {
    const rec = t.recorrido || 0;
    // Suspensión: cabeceo y botes sobre el terreno al rodar; al ralentí, el motor hace vibrar el chasis
    const vib = S.reducido ? 0 : Math.sin(performance.now() * 0.045 + numId(t.id, 97)) * 0.012, es = t.esc == null ? 1 : Math.max(0.01, t.esc), bot = Math.min(1, (t.vel || 0) / 6);
    const alto = Math.abs(Math.sin(rec * 2.3)) * 0.1 * bot + Math.abs(vib) * 0.6;
    quat.setFromAxisAngle(_up, t.head).multiply(_qr.setFromAxisAngle(_ejeX, Math.sin(rec * 1.7) * 0.045 * bot + vib)).multiply(_qr.setFromAxisAngle(_ejeZ, Math.sin(rec * 0.9 + 1) * 0.03 * bot + (t.cabeceo || 0)));
    _m.compose(_v.copy(t.pos).setY(alto), quat, _s.set(es, es, es));
    const pi = numId(t.id, 3), g = t.carga == null ? 1 : t.carga;
    K.cuerpos[pi].setMatrixAt(cuenta[pi]++, _m); if (K.extra) K.extra.setMatrixAt(n, _m);
    if (M.rit && t.vel != null) { _mk.copy(_m).multiply(_mr.makeTranslation(0.45, 1.45, 0)); M.rit.cond.setMatrixAt(nCo++, _mk); }
    for (const w of K.ruedas) { _mr.makeRotationX(rec / w.radio); _mk.multiplyMatrices(_m, w.base).multiply(_mr); w.im.setMatrixAt(n, _mk); }
    /* Remolque articulado en el enganche; al descargar bascula sobre el eje trasero */
    if (t.remHead != null) _m.compose(_v.copy(t.pos).setY(alto * 0.7), quat.setFromAxisAngle(_up, t.remHead).multiply(_qr.setFromAxisAngle(_ejeX, Math.sin(rec * 1.3 + 2) * 0.03 * bot)), _s.set(es, es, es));
    if (K.remRuedas) for (const ld of K.remRuedas.lados) { _mr.makeRotationX(rec / K.remRuedas.radio); _mk.multiplyMatrices(_m, ld).multiply(_mr); K.remRuedas.im.setMatrixAt(nr++, _mk); }
    if (t.vuelco) _m.multiply(_mr.makeTranslation(-3.3, 0.85, 0)).multiply(_ml.makeRotationZ(t.vuelco * 0.78)).multiply(_mr.makeTranslation(3.3, -0.85, 0));
    K.rem.setMatrixAt(n, _m);
    if (g > 0.04) { if (g < 1) _m.multiply(_mr.makeTranslation(0, 1.6 * (1 - g), 0)).multiply(_ml.makeScale(1, g, 1)); if (t.tipo === 'suelo') M.tPlana.setMatrixAt(nL++, _m); else M.tPico.setMatrixAt(nP++, _m); }
    n++;
  }
  K.cuerpos.forEach((im, i) => { im.count = cuenta[i]; marcar(im); });
  K.rem.count = n; marcar(K.rem); if (K.extra) { K.extra.count = n; marcar(K.extra); }
  for (const w of K.ruedas) { w.im.count = n; marcar(w.im); }
  if (K.remRuedas) { K.remRuedas.im.count = nr; marcar(K.remRuedas.im); }
  M.tPico.count = nP; M.tPlana.count = nL; marcar(M.tPico, M.tPlana);
  if (M.rit) { M.rit.cond.count = nCo; marcar(M.rit.cond); }
}

/* Aplica los modelos principales: tractores, naves auxiliares, caseta, chimeneas y botellas */
function aplicarPrimarios(mod) {
  const M = S.M;
  if (mod.tractor) montarTractor(mod.tractor);
  const texDe = (r) => { let t = null; if (r) r.traverse((o) => { if (!t && o.isMesh && o.material.map) t = o.material.map; }); return t; };
  const tInd = texDe(mod.almacen || mod.fabrica || mod.oficina || mod.chimenea);
  if (tInd) {
    const mInd = matKit('ind', () => recolorear(tInd, templar));
    const poner = (r, viejo, x, z, s, giro) => { if (!r) return null; if (viejo) viejo.visible = false; return colocarModelo(r, mInd, x, z, s, giro); };
    poner(mod.almacen, M.navesAux[0], 34, -17.5, 5.6, 0);
    poner(mod.fabrica, M.navesAux[1], 66, -20, 9, 0);
    poner(mod.oficina, M.caseta, -14, -6.5, 4.2, 0);
    if (mod.chimenea && !DET.nivel) {
      M.chimeneasProc.forEach((m) => { m.visible = false; });
      M.chimeneas = [[39.5, -19.5, 14], [72, -22.5, 11]].map(([x, z, h]) => {
        const sy = h / 1.7, g = colocarModelo(mod.chimenea, mInd, x, z, 2.6, 0, sy);
        const b = new THREE.Box3().setFromObject(g);
        return new THREE.Vector3(x, b.max.y + 0.2, z);
      });
    }
  }
  if (mod.botella && !DET.nivel) {
    const p = piezasDe(mod.botella); const g = mergeGeometries(p.map((x) => { const q = x.g.clone(); for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }), false);
    g.computeBoundingBox(); const h = g.boundingBox.max.y - g.boundingBox.min.y; g.translate(0, -g.boundingBox.min.y, 0); g.scale(2.8, 0.98 / h, 2.8);
    M.botellas.geometry = g; M.botellas.material = nuevoMat({ color: '#ffffff', flatShading: true });
  }
  S.sucio = true;
}
/* Lo secundario, en diferido: camión del muelle, tanque, contenedores, torre de agua, barriles, matorrales, rocas, hierba y vallas */
function aplicarSecundarios(mod) {
  const M = S.M;
  const texDe = (r) => { let t = null; if (r) r.traverse((o) => { if (!t && o.isMesh && o.material.map) t = o.material.map; }); return t; };
  const tInd = texDe(mod.tanque || mod.contA || mod.torre), mInd = tInd ? matKit('ind', () => recolorear(tInd, templar)) : null;
  const tCar = texDe(mod.camion), tSur = texDe(mod.barril || mod.cajon);
  const mCar = tCar ? matKit('car', () => recolorear(tCar, templar)) : null, mSur = tSur ? matKit('sur', () => tSur) : null;
  const Mu = L.muelle;
  if (mod.camion && mCar) { M.camionProc.forEach((m) => { m.visible = false; }); colocarModelo(mod.camion, mCar, Mu.x - 1.5, Mu.z + 9.6, 3.0, Math.PI / 2); }
  if (mInd) {
    if (mod.tanque) { colocarModelo(mod.tanque, mInd, 79, -17, 4.2, -Math.PI / 2); colocarModelo(mod.tanque, mInd, 50, -19, 3.4, 0); }
    if (mod.contA) colocarModelo(mod.contA, mInd, 86, -23.5, 2.2, Math.PI / 2);
    if (mod.contB) { colocarModelo(mod.contB, mInd, 93, -23.5, 2.2, Math.PI / 2); colocarModelo(mod.contB, mInd, 89.5, -23.5, 2.2, Math.PI / 2).position.y += 2.85; }
    if (mod.torre) colocarModelo(mod.torre, mInd, -36, -21, 5.2, 0.4);
  }
  if (mod.cono) {
    const tc = texDe(mod.cono), mc = tc ? matKit('car', () => recolorear(tc, templar)) : null;
    if (mc) [[-17, -2.3], [-15.6, -2.3], [-12.6, -2.3], [-19.5, 17.5], [-16, 17.5], [41, 15.5], [85.6, 16.5]].forEach(([x, z], i) => colocarModelo(mod.cono, mc, x, z, 2.2, i * 0.4));
  }
  if (mSur) {
    [[17.5, -5.5], [18.6, -4.6], [17.2, -4.2], [41.5, -7], [42.4, -6]].forEach(([x, z], i) => { if (mod.barril) colocarModelo(mod.barril, mSur, x, z, 3.2, i); });
    [[40.5, -4.5], [-35, -2.2], [-35.5, 18.8]].forEach(([x, z], i) => { if (mod.cajon) colocarModelo(mod.cajon, mSur, x, z, 3.4, i * 0.7); });
  }
  // Naturaleza: colores planos de la paleta de Kenney, templados a la campiña de Jaén
  const COL = { grass: '#8f9a52', leafsGreen: '#7f8a4c', dirt: '#b9a98f', woodBark: '#7a5b40', wood: '#a7784c', woodDark: '#7b5636', stone: '#b5ab9b' };
  // Matas, hierba y piedras repartidas con muestreo de Poisson; más densas junto a caminos, vallas y el frente de la peana
  const C = L.campo, R = L.recinto, r = prng(99), minD = S.movil ? 3.2 : 2.1, celda = minD / Math.SQRT2, rejilla = new Map(), pts = [];
  const libre = (x, z) => { const cx = Math.floor(x / celda), cz = Math.floor(z / celda); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const p = rejilla.get((cx + i) + ',' + (cz + j)); if (p && (p[0] - x) ** 2 + (p[1] - z) ** 2 < minD * minD) return false; } return true; };
  const tope = S.movil ? 140 : 1100;
  for (let i = 0; i < tope * 30 && pts.length < tope; i++) {
    const x = lerp(DIO.x0 + 1.5, DIO.x1 - 1.5, r()), z = lerp(DIO.z0 + 1.5, DIO.z1 - 1.5, r());
    const dc = distCamino(x, z); if (dc < 0.7) continue;
    if (enRecinto(x, z, 0.8) || enCampo(x, z, 0.6)) continue;
    const dR = distRect(x, z, R.x0, R.z0, R.x1, R.z1), dCa = distRect(x, z, C.x0 - 2.5, C.z0 - 2.5, C.x0 + C.w + 2.5, C.z0 + C.d + 2.5), dB = Math.min(x - DIO.x0, DIO.x1 - x, z - DIO.z0, DIO.z1 - z);
    const p = 0.05 + 0.9 * Math.exp(-(dc - 0.7) / 2.2) + 0.75 * Math.exp(-dR / 2.5) + 0.5 * Math.exp(-dCa / 2) + 0.45 * Math.exp(-dB / 3);
    if (r() > p || !libre(x, z)) continue;
    pts.push([x, z, dc]); rejilla.set(Math.floor(x / celda) + ',' + Math.floor(z / celda), [x, z]);
  }
  const tipos = [[mod.hierba, 4, 7, 0.5], [mod.arbusto, 4, 6.5, 0.16], [mod.arbusto2, 3, 5, 0.16], [mod.rocaS, 3, 5, 0.1], [mod.rocaA, 2.5, 4.5, 0.04], [mod.rocaB, 2.5, 4.5, 0.04]].filter((t) => t[0]);
  const listas = tipos.map(() => []), suma = tipos.reduce((a, t) => a + t[3], 0);
  for (const pt of pts) { let u = r() * suma, k = 0; while (k < tipos.length - 1 && u > tipos[k][3]) { u -= tipos[k][3]; k++; } listas[k].push(pt); }
  tipos.forEach(([raiz, smin, smax], k) => {
    const L2 = listas[k]; if (!L2.length) return;
    const im = new THREE.InstancedMesh(geoColoreada(raiz, COL), matPlano(), L2.length), e = new THREE.Euler();
    L2.forEach(([x, z], i) => { const s = lerp(smin, smax, r()); _m.compose(_v.set(x, altura(x, z) - 0.05, z), _q.setFromEuler(e.set(0, r() * 6.28, 0)), _s.set(s, s * lerp(0.85, 1.15, r()), s)); im.setMatrixAt(i, _m); });
    im.castShadow = !S.movil && smax > 4.5; im.receiveShadow = !S.movil; S.escena.add(im);
  });
  // Valla de madera alrededor de las parcelas del campo (fase G)
  if (mod.valla) {
    const g = geoColoreada(mod.valla, COL); g.computeBoundingBox();
    const tramo = 3, x0 = C.x0 - 2.5, x1 = C.x0 + C.w + 2.5, z0 = C.z0 - 2.5, z1 = C.z0 + C.d + 2.5, pos = [];
    for (let x = x0; x < x1 - 0.1; x += tramo) { pos.push([x + tramo / 2, z0, 0]); pos.push([x + tramo / 2, z1, Math.PI]); }
    for (let z = z0; z < z1 - 0.1; z += tramo) { pos.push([x0, z + tramo / 2, -Math.PI / 2]); if (z + tramo / 2 < z1 - 9 || z + tramo / 2 > z1 - 4) pos.push([x1, z + tramo / 2, Math.PI / 2]); }
    const bb = g.boundingBox, cz = (bb.min.z + bb.max.z) / 2; g.translate(-(bb.min.x + bb.max.x) / 2, 0, -cz);
    const im = new THREE.InstancedMesh(g, matPlano(), pos.length);
    pos.forEach(([x, z, a], i) => { _m.compose(_v.set(x, 0, z), _q.setFromAxisAngle(_up, a), _s.set(tramo, 3.6, 3)); im.setMatrixAt(i, _m); });
    im.castShadow = im.receiveShadow = !S.movil; S.escena.add(im);
  }
  S.sucio = true;
}

/* Pantalla de carga: progreso real de los modelos; lo secundario llega después sin bloquear */
function pintarCarga() {
  const c = S.carga; if (!c) return;
  for (const ui of S.uis.values()) {
    let el = ui.escenario.querySelector('.e3d-carga');
    if (c.hecho) { if (el && !el.dataset.sale) { el.dataset.sale = '1'; el.classList.add('fuera'); setTimeout(() => el.remove(), S.reducido ? 0 : 520); } continue; }
    if (!el) {
      el = document.createElement('div'); el.className = 'e3d-carga';
      el.innerHTML = '<div class="e3d-carga-c"><p class="e3d-carga-t">Preparando la almazara… <b>0 %</b></p><div class="e3d-carga-b" role="progressbar" aria-label="Carga de la maqueta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></div>';
      ui.escenario.appendChild(el);
    }
    const p = Math.round(c.p * 100);
    el.querySelector('b').textContent = p + ' %';
    el.querySelector('i').style.transform = `scaleX(${c.p.toFixed(3)})`;
    el.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(p));
  }
}
function cargarKenney() {
  S.carga = { p: 0, hecho: false };
  pintarCarga();
  const fin = () => { S.carga.hecho = true; S.carga.p = 1; pintarCarga(); S.sucio = true; despertar(); };
  const tope = setTimeout(fin, 15000);                     // red lenta: no se bloquea la maqueta (lo procedural ya se ve)
  cargarLote(MOD_PRIMARIOS, (p) => { S.carga.p = p; pintarCarga(); })
    .then((mod) => { try { aplicarPrimarios(mod); } catch (e) { console.warn('Escena3D: modelos principales', e); } clearTimeout(tope); fin(); return cargarLote(MOD_SECUNDARIOS, () => {}); })
    .then((mod) => { try { aplicarSecundarios(mod); } catch (e) { console.warn('Escena3D: modelos secundarios', e); } S.carga.secundarios = true; S.sucio = true; despertar(); })
    .catch((e) => { console.warn('Escena3D: carga de modelos', e); fin(); });
}

/* ================================================================== */
/* Lugares del mapa: velo, candado, anillo, gota, contorno, zona de pulsación */
/* ================================================================== */
function geoCandado() {
  const p = [], arco = 10;
  const r = (x0, y0, x1, y1) => p.push(x0, y0, 0, x1, y0, 0, x1, y0, 0, x1, y1, 0, x1, y1, 0, x0, y1, 0, x0, y1, 0, x0, y0, 0);
  r(-1, 0, 1, 1.4);
  for (let i = 0; i < arco; i++) {
    const a0 = Math.PI * i / arco, a1 = Math.PI * (i + 1) / arco;
    p.push(Math.cos(a0) * 0.62, 1.4 + Math.sin(a0) * 0.9 + 0.3 * 0, 0, Math.cos(a1) * 0.62, 1.4 + Math.sin(a1) * 0.9, 0);
  }
  p.push(0, 0.45, 0, 0, 0.9, 0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
function geoGota() {
  const perfil = [[0, 0], [0.36, 0.07], [0.5, 0.28], [0.49, 0.55], [0.36, 0.86], [0.18, 1.16], [0.05, 1.4], [0, 1.48]].map(([a, b]) => new THREE.Vector2(a, b));
  return new THREE.LatheGeometry(perfil, 20);
}
const CADENA = [['campo', -71, -33], ['bascula', -30, 17], ['patio', 2, 17], ['almazara', 27, 16], ['bodega', 33, 27], ['depositos', 63, 17], ['mercado', 95, 19]];
function construirCadena() {
  const M = S.M, tramos = [];
  for (let i = 1; i < CADENA.length; i++) {
    const [la, xa, za] = CADENA[i - 1], [lb, xb, zb] = CADENA[i];
    const a = new THREE.Vector3(xa, 0.55, za), b = new THREE.Vector3(xb, 0.55, zb);
    tramos.push({ la, lb, a, b, len: a.distanceTo(b), aceite: i > 3 });
  }
  const banda = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.08, 1), nuevoMat({ color: '#ffffff' }), tramos.length);
  const nC = tramos.reduce((n, t) => n + Math.min(9, Math.max(3, Math.round(t.len / 7))), 0);
  const cuentas = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.05, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.05 }), nC);
  for (let i = 0; i < nC; i++) cuentas.setColorAt(i, cc('#ffffff'));
  tramos.forEach((t, i) => {
    _q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), _d.subVectors(t.b, t.a).normalize());
    _m.compose(_v.copy(t.a).lerp(t.b, 0.5), _q, _s.set(t.len, 1, 2.2)); banda.setMatrixAt(i, _m); banda.setColorAt(i, cc('#ffffff'));
  });
  banda.visible = cuentas.visible = false; banda.frustumCulled = cuentas.frustumCulled = false;
  banda.receiveShadow = true; cuentas.castShadow = false;
  S.escena.add(banda, cuentas);
  M.cadena = { tramos, banda, cuentas, nC };
}
function volcarCadena(enMapa, t) {
  const C = S.M.cadena; if (!C) return;
  C.banda.visible = C.cuentas.visible = enMapa;
  if (!enMapa) return;
  const sup = (l) => estadoLugar(l).estado === 'superado';
  let k = 0;
  C.tramos.forEach((tr, i) => {
    const vivo = sup(tr.la) && sup(tr.lb);
    C.banda.setColorAt(i, cc(vivo ? (tr.aceite ? '#e7d79a' : '#cfd6a8') : '#c4c0b8'));
    const n = Math.min(9, Math.max(3, Math.round(tr.len / 7)));
    for (let j = 0; j < n; j++) {
      const u = vivo && !S.reducido ? ((t * 5 / tr.len) + j / n) % 1 : (j + 0.5) / n;
      _v.copy(tr.a).lerp(tr.b, u); _v.y = 1.4;
      _m.compose(_v, _q.identity(), _s.setScalar(vivo ? 1 : 0.7)); C.cuentas.setMatrixAt(k, _m);
      C.cuentas.setColorAt(k++, cc(!vivo ? '#9d9a93' : tr.aceite ? '#e0b72e' : (j % 2 ? '#5e3b63' : '#6f8f35')));
    }
  });
  C.banda.instanceColor.needsUpdate = true;
  C.cuentas.instanceMatrix.needsUpdate = true; C.cuentas.instanceColor.needsUpdate = true;
}
const _rc = new THREE.Raycaster();
function alturaTejado(x, z) {
  const objs = []; S.escena.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible && o !== S.M.calima && o !== S.M.cielo && !(o.parent && o.parent.userData && o.parent.userData.esLugar)) objs.push(o); });
  _rc.set(_v.set(x, 60, z), _v2.set(0, -1, 0)); _rc.far = 70;
  const h = _rc.intersectObjects(objs, false).find((i) => i.object.material && !i.object.material.transparent);
  return h ? Math.max(0, h.point.y) : 0;
}
function construirLugares() {
  const M = S.M; M.lugares = {};
  construirCadena();
  const candadoG = geoCandado(), gotaG = geoGota();
  for (const id in LUGARES) {
    const [cx, cz, r] = centroLugar(id), R = LUGARES[id].rect;
    const g = new THREE.Group(); S.escena.add(g); g.visible = false; g.userData.esLugar = true;
    const velo = new THREE.Mesh(new THREE.PlaneGeometry(R[2] - R[0], R[3] - R[1]), new THREE.MeshBasicMaterial({ color: '#d8d4cc', transparent: true, opacity: 0.58, depthWrite: false, toneMapped: false }));
    velo.rotation.x = -Math.PI / 2; velo.position.set(cx, 0.5, cz); velo.renderOrder = 2; g.add(velo);
    const candado = new THREE.LineSegments(candadoG, new THREE.LineBasicMaterial({ color: '#ffffff', toneMapped: false, depthTest: false }));
    candado.scale.setScalar(4.6); candado.position.set(cx, 7, cz); candado.renderOrder = 5; g.add(candado);
    const anillo = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 96), new THREE.MeshBasicMaterial({ color: P.uja, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    anillo.rotation.x = -Math.PI / 2; anillo.position.set(cx, 0.45, cz); anillo.scale.setScalar(r * 0.9); g.add(anillo);
    const gota = new THREE.Mesh(gotaG, new THREE.MeshStandardMaterial({ color: P.aceite, metalness: 0.1, roughness: 0.18, flatShading: false }));
    gota.position.set(cx, 9, cz); gota.scale.setScalar(2.2); g.add(gota);
    // Marcador de juego: peana circular verde con canto blanco y poste fino hasta la gota
    const marca = new THREE.Group(); marca.position.set(cx, 0, cz); g.add(marca);
    const mm = new THREE.Mesh(unir([cilindro(2.1, 2.35, 0.36, 24).translate(0, 0.18, 0), cilindro(1.75, 1.75, 0.06, 24).translate(0, 0.39, 0)], [P.uja, '#f4f1ea']), matPlano());
    const poste = new THREE.Mesh(cilindro(0.11, 0.11, 1, 8).translate(0, 0.5, 0), nuevoMat({ color: '#e9e4da' }));
    mm.castShadow = poste.castShadow = !S.movil; marca.add(mm, poste); marca.userData.poste = poste;
    const corona = new THREE.Mesh(toro(1.5, 0.12, 8, 40), new THREE.MeshStandardMaterial({ color: '#d9c25a', metalness: 0.6, roughness: 0.3 }));
    corona.rotation.x = Math.PI / 2; corona.position.set(cx, 9.4, cz); g.add(corona);
    const pc = [R[0], 0.6, R[1], R[2], 0.6, R[1], R[2], 0.6, R[1], R[2], 0.6, R[3], R[2], 0.6, R[3], R[0], 0.6, R[3], R[0], 0.6, R[3], R[0], 0.6, R[1]];
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pc, 3));
    const contorno = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: '#ffffff', toneMapped: false, depthTest: false }));
    contorno.renderOrder = 6; g.add(contorno);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(R[2] - R[0], 14, R[3] - R[1]), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(cx, 7, cz); hit.userData.lugar = id; g.add(hit);
    M.lugares[id] = { g, velo, candado, anillo, gota, marca, corona, contorno, hit, c: new THREE.Vector3(cx, 0, cz), r };
  }
}

/* ================================================================== */
/* Estado dinámico del día                                             */
/* ================================================================== */
function decFase(f) {
  const d = S.dec || {};
  if (d[f] && typeof d[f] === 'object') return d[f];
  return S.fase === f || S.fase === 'final' ? d : {};
}
function nuevoEstado() {
  const dC = decFase('C'), dB = decFase('B');
  const nB = clamp(parseInt(dC.basculas != null ? dC.basculas : dC.nBasculas, 10) || (S.fase === 'final' ? 2 : 1), 1, 3);
  const separada = dC.organizacion === 'separada';
  const porVariedad = !separada && dC.bascula === 'porVariedad';
  const est = dB.estructura || ({ estatico: 'estatico', lista: 'lista' }[dB.registro]) || (dB.crecimiento === 'k' ? 'k' : 'doble');
  const capIni = est === 'estatico' ? (parseInt(dB.capacidad, 10) || 1000) : est === 'doble' ? (parseInt(dB.inicial, 10) || parseInt(dB.capacidad, 10) || 16) : (parseInt(dB.capacidad, 10) || 16);
  return {
    nB, separada, porVariedad, patio: dC.patio === 'pila' ? 'pila' : 'cola',
    colas: separada || porVariedad ? [[], []] : [[]], ocultos: [0, 0], rr: 0, tipoLote: new Map(),
    tractores: [], montones: [], colaSlot: 0, transitos: [], palets: [], particulas: [], flujos: [], polvo: [], humo: [], porTolva: [0, 0, 0, 0],
    llegados: 0, pesados: 0, esperaSum: 0, esperaN: 0, molidos: 0, lotesMolidos: 0, litros: 0, ultimaMolienda: null, degradados: 0,
    dep: Array.from({ length: NDEP }, () => ({ nivel: 0.2, meta: 0.2, orden: 0, bloq: false, foco: false })),
    visitas: 0, aristas: new Map(), bloqueos: 0, cierres: 0, contamCerrados: 0, escapes: 0, retenidos: 0, otrosCerrados: [], ultimoCierre: [], ordenCierre: new Map(),
    bot: Array.from({ length: NBOT }, () => ({ vista: 0, flash: 0, sondeo: 0, cerrada: false })), consultasBot: 0, sondeos: 0, botActual: -1, ultimaE: null,
    par: Array.from({ length: NPAR }, () => ({ ex: false, dentro: false, flash: 0 })), parEx: 0, parDentro: 0,
    focos: [], focosATiempo: 0, opsG: 0,
    caj: Array.from({ length: NCAJ }, () => ({ acc: 0, flash: 0 })), accesos: 0, consultasH: 0, ultimaH: null,
    cuadres: 0, ultimoCuadre: null,
    reg: { lineas: [], n: 0, perdidos: 0, realojos: 0, est, k: parseInt(dB.k, 10) || 8, cap: capIni },
    pasoSinCola: !S.eventos.some((e) => e.tipo === 'pesada'),
    foco: null, heap: [], avl: null, avlN: 0, rotaciones: [], pendIdx: 0
  };
}

/* ================================================================== */
/* RITMO: los modelos se mueven al paso del código                      */
/* ================================================================== */
/* ÚNICO sitio con la escala tiempo/operaciones. Cada fase es una cola real: llegan siempre los mismos trabajos en el mismo
   instante (misma semilla para todo el mundo) y cada uno tarda
       servicio = ro · hueco · coste(decisiones) · ritmo(código)
   en segundos de escena (el día dura 48 a ×1).
   - ritmo(código): practica.ritmo (operaciones × tiempo frente a la referencia) o, si no llega, practica.k. 1 = la referencia.
   - coste(decisiones): lo que cuesta la estructura elegida según las operaciones de la simulación, frente a la mejor opción,
     con los mismos supuestos del motor (18 s por pesada y 10 ms por operación).
   - ro: con la mejor estructura el puesto está ocupado el 85 % del tiempo. Por eso casi no hay cola con ritmo 1 y crece sola
     en cuanto el producto pasa de 1,2: la amplificación sale de la cola, no se dibuja a mano. */
const RITMO = {
  dur: 48, ini: 2.5, fin: 45, ro: 0.85, segPesada: 18, msOp: 10, min: 0.4, max: 6,
  n: { A: 22, B: 22, C: 22, D: 18, E: 16, H: 16, final: 22 },   /* trabajos a la vista en un día */
  ref: { A: 10, B: 11, D: 14, E: 2, G: 515, H: 5.6, F: 65 },    /* operaciones por trabajo de la mejor opción */
  nombre: { A: 'Atendidos', B: 'Registrados', C: 'Atendidos', D: 'Molidas', E: 'Pedidos', F: 'Recorridos', G: 'Focos', H: 'Consultas', final: 'Atendidos' }
};
function ritmoCodigo() { const P_ = S.practica; return P_ && P_.valida ? clamp(P_.ritmo || P_.k, RITMO.min, RITMO.max) : 1; }
/* Operaciones por trabajo con las decisiones tomadas, sin el factor de la práctica (el resumen ya lo trae dentro).
   Si el motor no manda resumen, una estimación por decisión. */
function opsDecision(f) {
  const r = S.fase === f ? S.resumen || {} : {}, d = decFase(f), pr = r.practicas && r.practicas[PRACTICA_FASE[f]], k = pr && pr.usada && pr.k > 0 ? pr.k : 1;
  const num = (v, est, conK) => (typeof v === 'number' && isFinite(v) && v > 0 ? (conK ? v / k : v) : est);
  if (f === 'A') return num(r.opsPorLote, d.metodo === 'mezcla' || d.metodo === 'insercion' ? 10 : 977, 1);
  if (f === 'B') return num(r.opsPorLote, { k: 719, lista: 380 }[d.estructura] || 11, 1);
  if (f === 'D') return num(r.opsIndice && r.opsIndice / ((r.items && r.items.length) || 1500), { vector: 989, abb: 14 }[d.indice] || 11, 1);
  if (f === 'E') return num(r.sondeoMedio, { lineal: 10.2, cuadratico: 4.1 }[d.sondeo] || 2, 1);
  if (f === 'G') return num(r.opsMedia, { exhaustiva: 3416, malla: 1126 }[d.metodo] || 515, 1);
  if (f === 'H') return num(r.accesosMedios, { secuencial: 468, denso: 8.7 }[d.org] || 8);
  if (f === 'F') return num(r.ops, 66);
  return 0;
}
function costeDecision(f) {
  const ms = RITMO.msOp / 1000, pesada = (ops, ref) => (RITMO.segPesada + ops * ms) / (RITMO.segPesada + ref * ms);
  let c = 1;
  if (f === 'C' || f === 'final') { const s = S.fase === f && S.resumen && S.resumen.servicioSeg; c = s > 0 ? s / (RITMO.segPesada + 0.2) : pesada(opsDecision('A') + opsDecision('B'), 21); }
  else if (f === 'E') c = (2 + opsDecision('E')) / (2 + RITMO.ref.E);
  else if (f === 'H') c = (4 + opsDecision('H')) / (4 + RITMO.ref.H);
  else if (f === 'F') c = opsDecision('F') / RITMO.ref.F;
  else c = pesada(opsDecision(f), RITMO.ref[f]);
  return clamp(c, 0.7, RITMO.max);
}
/* La función de ritmo que leen todos los modelos: tu código, la referencia con las mismas decisiones y si hay que enseñarla */
function ritmoFase(f) {
  const c = costeDecision(f), conP = !!(S.practica && S.practica.valida && PRACTICA_FASE[f]);
  return { coste: c, conP, tu: c * (conP || f === 'final' ? ritmoCodigo() : 1), ref: conP ? c : 1, hay: conP || !!S.comparar };
}
/* Pesos de cada trabajo según la traza (operaciones de cada evento, media 1); sin traza, ninguno */
function pesosTraza(f, n) {
  const P_ = S.practica, col = { E: ['B', 3], G: ['F', 2] }[f];
  if (!P_ || !P_.valida || !P_.eventos || !col || !P_.eventos[col[0]]) return null;
  const v = P_.eventos[col[0]].slice(0, n).map((x) => Math.max(1, +x[col[1]] || 1)); if (!v.length) return null;
  const media = v.reduce((a, b) => a + b, 0) / v.length;
  return Array.from({ length: n }, (_, i) => clamp(v[i % v.length] / media, 0.5, 2));
}
function planRitmo() {
  const D = S.D; if (!D) return;
  const f = S.fase, R = ritmoFase(f), T = [], uDe = (t) => (t - S.t0) / S.rate;
  let hueco = 2;
  if (f === 'F') { for (const e of S.eventos) if (e.tipo === 'cierre') T.push({ id: String(e.id), a: 1.5, ev: e }); hueco = 34 / Math.max(6, T.length); }
  else if (f === 'G') { for (const e of S.eventos) if (e.datos && e.datos.x != null && /^foco/i.test(String(e.id))) T.push({ id: String(e.id), a: uDe(e.t), ev: e }); hueco = 36 / Math.max(4, T.length); }
  else {
    const n = RITMO.n[f] || 18, rnd = prng(2627), ll = S.eventos.filter((e) => (f === 'C' || f === 'final' ? e.tipo === 'llegada' : f === 'D' ? e.tipo === 'molienda' : e.tipo !== 'llenado'));
    hueco = (RITMO.fin - RITMO.ini) / n;
    for (let i = 0; i < n; i++) {
      const e = ll.length ? ll[Math.floor(i * ll.length / n)] : null, dt = e && e.datos || {}, j1 = rnd(), j2 = rnd();
      T.push({ id: e ? String(e.id) : 'l' + i, a: RITMO.ini + (i + 0.5 * j1) * hueco, ev: e, tipo: dt.tipo === 'suelo' || dt.origen === 'suelo' ? 'suelo' : dt.tipo ? 'vuelo' : j2 < 0.25 ? 'suelo' : 'vuelo' });
    }
  }
  const nS = f === 'C' || f === 'final' ? D.nB : 1, pesos = pesosTraza(f, T.length);
  const cola = (clave, x) => {
    const libre = new Array(nS).fill(0); let ult = -9;
    T.forEach((j, i) => {
      let b = 0; for (let q = 1; q < nS; q++) if (libre[q] < libre[b]) b = q;
      const serv = RITMO.ro * hueco * x * (0.85 + 0.3 * hash01(i * 3.7 + 5)) * (clave === 'tu' && pesos ? pesos[i] : 1);
      let ini = Math.max(j.a, libre[b]); if (ini >= RITMO.dur) ini = 1e9;
      const fin = Math.max(ini + serv, ult + 0.9); ult = fin; libre[b] = fin;
      j[clave] = { ini, fin, b };
    });
  };
  /* En la báscula, además, la espera media que da la simulación: se busca el coste que la reproduce en la maqueta */
  let W = 0;
  if (f === 'C' || f === 'final') { let t = 0, n = 0; for (const e of S.eventos) if (e.tipo === 'pesada' && e.datos && e.datos.espera_min >= 0) { t += e.datos.espera_min; n++; } W = (S.resumen && S.resumen.esperaMin > 0 ? S.resumen.esperaMin : n ? t / n : 0) / S.rate; }
  if (W > 0.3) {
    const media = (x) => { cola('ref', x); return T.reduce((a, j) => a + Math.min(j.ref.ini, RITMO.dur) - j.a, 0) / T.length; };
    let a = R.coste, b = RITMO.max;
    if (media(a) < W) { for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (media(m) < W) a = m; else b = m; } R.tu = a * ritmoCodigo(); if (R.conP) R.ref = a; }
  }
  cola('tu', R.tu); cola('ref', R.ref);
  T.forEach((j, i) => { j.i = i; j.q = D.colas.length > 1 ? (j.tipo === 'suelo' ? 1 : 0) : 0; });
  D.rit = { f, T, R, hueco, serv: RITMO.ro * hueco, uX: 0 };
  if (f === 'F') T.forEach((j) => { const k = idDeposito(j.id); j.p = k >= 0 ? posDeposito(k).setY(0.9) : /^E/i.test(j.id) ? posBotella(numId(j.id, NBOT)).setY(0.9) : new THREE.Vector3(L.muelle.x - 4 + numId(j.id, 5) * 2, 1.4, L.muelle.z + 7); });
  if (f === 'final') T.forEach((j) => { j.k = numId(j.id, NBOT); j.p = posParcela(numId(j.id, NPAR)); });
  if (f === 'G') T.forEach((j) => { const d = j.ev.datos; j.p = kmAPos(d.x / 1000, d.y / 1000); });
  if (f === 'E') T.forEach((j) => { j.k = numId(j.id, NBOT); });
  if (S.M.pantalla) S.M.pantalla.sucia = true;
}
function uRitmo() { return clamp((S.simT - S.t0) / S.rate, 0, RITMO.dur); }
/* Recuento en el instante u: lo mismo para el marcador, las etiquetas y la comparación.
   La espera, en minutos: un servicio de referencia son los 18 s de una pesada. */
function cuentaRitmo(clave, u) {
  const r = S.D && S.D.rit; if (!r) return { at: 0, cola: 0, min: 0 };
  let at = 0, cola = 0, sum = 0, n = 0;
  for (const j of r.T) { if (j.a > u) continue; const x = j[clave]; n++; sum += Math.min(x.ini, u) - j.a; if (x.fin <= u) at++; else if (x.ini > u) cola++; }
  const w = n ? sum / n / r.serv : 0; let min = w * RITMO.segPesada / 60;
  if ((r.f === 'C' || r.f === 'final') && S.D.esperaN) min = S.D.esperaSum / S.D.esperaN;   /* en la báscula manda la espera que da la simulación; con una práctica cargada no se enseña */
  return { at, cola, min };
}
function enCurso(u) { for (const j of S.D.rit.T) if (j.tu.ini <= u && u < j.tu.fin) return { j, p: (u - j.tu.ini) / (j.tu.fin - j.tu.ini) }; return null; }

/* ---------------- Recorridos: polilíneas con las esquinas redondeadas ---------------- */
function caminoDe(pts) {
  const P_ = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1], r = Math.min(3, a.distanceTo(b) * 0.45, b.distanceTo(c) * 0.45);
    const p = b.clone().lerp(a, r / Math.max(0.01, a.distanceTo(b))), q = b.clone().lerp(c, r / Math.max(0.01, b.distanceTo(c)));
    for (let k = 0; k <= 6; k++) { const t = k / 6; P_.push(new THREE.Vector3().addScaledVector(p, (1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(q, t * t)); }
  }
  P_.push(pts[pts.length - 1].clone());
  const ac = [0]; for (let i = 1; i < P_.length; i++) ac.push(ac[i - 1] + P_[i].distanceTo(P_[i - 1]));
  return { P: P_, ac, len: ac[ac.length - 1] };
}
function enCamino(c, s, out) {
  s = clamp(s, 0, c.len); let a = 0, b = c.ac.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (c.ac[m] <= s) a = m; else b = m; }
  return out.lerpVectors(c.P[a], c.P[b], (s - c.ac[a]) / Math.max(1e-6, c.ac[b] - c.ac[a]));
}
function sDePunto(c, x, z) { let mejor = 0, dm = 1e9; const v = new THREE.Vector3(); for (let s = 0; s <= c.len; s += 0.25) { enCamino(c, s, v); const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (d < dm) { dm = d; mejor = s; } } return mejor; }
/* Entra por el camino del campo, espera en su carril, pesa, descarga en la tolva de recepción (una reja a ras del hormigón) y sale por el camino trasero, por el carril del patio; el camión del mercado usa el otro */
const VIA = { vel: 16, acel: 16, sep: 7.6, sepB: 9.6, subir: 1.3, darsenas: [17.9, 21, 24.1], xDarsena: 3, salida: 25.8, camion: 29.4, reja: [-2.8, 0.2], descarga: 1.5 };
const CAMINOS_T = new Map();
function caminoTractor(q, b, d) {
  const zl = L.carriles[S.D.colas.length][q], zb = basculaZ(b), k = zl + '|' + zb + '|' + d;
  let c = CAMINOS_T.get(k); if (c) return c;
  const V = (x, z) => new THREE.Vector3(x, 0, z), zd = VIA.darsenas[d];
  const ent = Math.abs(zl - 7) < 0.1 ? [V(-121, 7)] : [V(-121, 7), V(-48, 7), V(-42, zl)], sub = Math.abs(zl - zb) < 0.1 ? [] : [V(-21, zl), V(-17.5, zb)];
  c = caminoDe([...ent, ...sub, V(-8.2, zb), V(-8.2, zd), V(8, zd), V(13, VIA.salida), V(151, VIA.salida)]);
  c.sB = sDePunto(c, -14, zb); c.sU = sDePunto(c, VIA.xDarsena, zd);
  CAMINOS_T.set(k, c); return c;
}
/* Avance desde parado: acelera, va a velocidad de crucero y, si hay meta, frena hasta ella */
function avance(t, dist) {
  if (t <= 0) return 0;
  const A = VIA.acel, V = VIA.vel, ta = V / A;
  if (dist == null) return t < ta ? A * t * t / 2 : V * (t - ta / 2);
  const larga = dist >= V * ta, tp = larga ? ta : Math.sqrt(dist / A), vp = A * tp, tc = larga ? (dist - V * ta) / V : 0, T = 2 * tp + tc;
  if (t >= T) return dist; if (t < tp) return A * t * t / 2; if (t < tp + tc) return A * tp * tp / 2 + vp * (t - tp);
  return dist - A * (T - t) * (T - t) / 2;
}
function durAvance(dist) { const V = VIA.vel, A = VIA.acel; return dist >= V * V / A ? dist / V + V / A : 2 * Math.sqrt(dist / A); }
const rampa = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/* Posición en el recorrido, función pura del instante: sirve igual a ×1, ×16, en pausa, al reiniciar o con movimiento reducido */
function sTractor(j, c, u) {
  const T = S.D.rit.T, x = j.tu;
  let sl = c.sB;
  for (let i = 0; i <= j.i; i++) { const o = T[i]; if (o.q !== j.q) continue; const w = 1 - rampa((u - o.tu.ini) / VIA.subir); if (w > 0) sl -= w * (i === j.i ? VIA.sepB : VIA.sep); }
  const e = (u - j.a) * VIA.vel + c.sB - VIA.sepB, t = 1.6;
  let s = Math.min(e, sl) - t * Math.log(1 + Math.exp(-Math.abs(e - sl) / t));
  if (u > x.fin) {
    const d1 = c.sU - c.sB, t1 = durAvance(d1), tt = u - x.fin;
    s += tt < t1 + VIA.descarga ? avance(tt, d1) : d1 + avance(tt - t1 - VIA.descarga);
  }
  return s;
}
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tc = new THREE.Vector3();
function colocarTractores(u, dt) {
  const D = S.D, r = D.rit, f = S.fase, vivos = [];
  if (r && S.modo !== 'mapa' && ('ABC'.includes(f) || f === 'final')) for (const j of r.T) {
    const c = caminoTractor(j.q, j.tu.b, j.i % 3), s = sTractor(j, c, u);
    if (s < 0.3 || s > c.len - 0.3) { j.tr = null; continue; }
    if (vivos.length >= S.M.MAXT - 7) break;
    let t = j.tr; const nuevo = !t;
    if (!t) t = j.tr = { id: j.id, tipo: j.tipo, pos: new THREE.Vector3(), head: 0, ruta: [], polvoT: 0, humoT: hash01(j.i) };
    const v = (sTractor(j, c, u + 0.03) - sTractor(j, c, u - 0.03)) / 0.06, v2 = (sTractor(j, c, u + 0.2) - sTractor(j, c, u + 0.14)) / 0.06;
    enCamino(c, s, t.pos); enCamino(c, s + 1.6, _ta); enCamino(c, s - 0.6, _tb);
    t.head = Math.atan2(-(_ta.z - _tb.z), _ta.x - _tb.x);
    enCamino(c, s - 3.4, _tc); t.remHead = s > 3.5 ? Math.atan2(-(t.pos.z - _tc.z), t.pos.x - _tc.x) : t.head;
    t.recorrido = s; t.cabeceo = clamp((v2 - v) * 0.012, -0.07, 0.07); t.vel = v;
    t.esc = Math.min(1, s / 3, (c.len - s) / 3);   /* asoma y se va por el borde de la maqueta, sin golpe */
    const tt = u - j.tu.fin - durAvance(c.sU - c.sB);
    t.vuelco = tt > 0 && tt < VIA.descarga + 0.5 ? Math.sin(Math.PI * clamp(tt / (VIA.descarga + 0.5), 0, 1)) : 0;
    t.carga = tt <= 0.2 ? 1 : clamp(1 - (tt - 0.2) / 0.9, 0, 1);
    t.estado = u < j.tu.ini || (u < j.tu.fin && v > 2) ? 'cola' : u < j.tu.fin ? 'bascula' : 'salida';
    if (dt > 0 && !S.reducido && !nuevo) {
      const cs = Math.cos(t.head), sn = Math.sin(t.head);
      t.polvoT -= dt;
      if (v > 3 && t.polvoT <= 0 && D.polvo.length < (S.movil ? 50 : 140)) { t.polvoT = 0.12; D.polvo.push({ pos: new THREE.Vector3(t.pos.x - cs * 3.8, 0.4, t.pos.z + sn * 3.8 + (Math.random() - 0.5)), vida: 0, max: 1.1 + Math.random() * 0.4 }); }
      t.humoT -= dt;
      if (v < 2 && t.estado === 'cola' && t.humoT <= 0 && D.humo.length < (S.movil ? 38 : 88)) { t.humoT = 0.55; D.humo.push({ pos: new THREE.Vector3(t.pos.x + cs * 2.2, 2.6, t.pos.z - sn * 2.2), vida: 0, max: 1.5, vapor: true, gris: true }); }
      if (t.vuelco > 0.35 && t.carga > 0.02) for (let i = 0; i < 2 && D.particulas.length < 170; i++) { const x = t.pos.x - cs * (3.8 + Math.random() * 0.7), z = t.pos.z + sn * 3.8 + (Math.random() - 0.5) * 1.5; D.particulas.push({ pos: new THREE.Vector3(x, 1.4, z), vel: new THREE.Vector3(0, -0.5, 0), cx: (VIA.reja[0] + VIA.reja[1]) / 2 + (Math.random() - 0.5) * 2, cz: z, piso: 0.1 }); }
    }
    vivos.push(t);
  }
  D.tractores = vivos;
}
/* ---------------- El resto de protagonistas ---------------- */
function construirRitmo() {
  const M = S.M, mp = matPlano(), im = (g, n, m) => { const x = instanciada(g, n, m || mp); x.castShadow = !S.movil; return x; };
  const O = M.obreros, RM = M.rit = {};
  RM.cond = im(unir([bisel3(0.42, 0.6, 0.55, 0.08, 0, 0.3, 0), bisel3(0.4, 0.4, 0.4, 0.09, 0, 0.8, 0), caja3(0.46, 0.1, 0.46, 0, 1.04, 0)], ['#3d6a48', '#e9b48c', '#d9b45a']), M.MAXT);
  /* Tolva de recepción: foso con reja a ras del hormigón, del mismo tipo que la del patio; el tractor pasa por encima y la aceituna cae dentro */
  {
    const p = [], c = [], q = (g, h) => { p.push(g); c.push(h); }, [a, b] = VIA.reja, xm = (a + b) / 2, w = b - a, z0 = VIA.darsenas[0] - 1.3, z1 = VIA.darsenas[2] + 1.0, zm = (z0 + z1) / 2, l = z1 - z0;
    q(caja3(w, 0.02, l, xm, 0.09, zm), '#1e1a1c');
    for (let x = a + 0.3; x < b - 0.1; x += 0.36) q(caja3(0.07, 0.05, l, x, 0.115, zm), '#5a5f66');
    for (const z of [z0, (VIA.darsenas[0] + VIA.darsenas[1]) / 2, (VIA.darsenas[1] + VIA.darsenas[2]) / 2, z1]) q(caja3(w + 0.4, 0.06, 0.2, xm, 0.11, z), GUION.amarillo);
    for (const x of [a, b]) q(caja3(0.2, 0.06, l + 0.2, x, 0.11, zm), GUION.amarillo);
    const m = new THREE.Mesh(unir(p, c), mp); m.receiveShadow = !S.movil; S.escena.add(m);
  }
  RM.ope = im(O.im.geometry, 1); RM.pier = im(O.pierna.geometry, 2); RM.bra = im(O.brazo.geometry, 2);
  RM.carr = im(geoCarretilla(true), 2);
  RM.horq = im(unir([caja3(1.2, 0.07, 0.16, 1.85, 0.35, -0.32), caja3(1.2, 0.07, 0.16, 1.85, 0.35, 0.32), bisel3(0.12, 0.8, 1.0, 0.03, 1.3, 0.7, 0)], ['#5a5f66', '#5a5f66', '#3c3d45']), 2);
  RM.caja = im(unir([bisel3(1.1, 0.8, 1.0, 0.08, 0, 0.4, 0), caja3(0.9, 0.06, 0.8, 0, 0.8, 0)], ['#c9a36e', '#8d6b42']), 34);
  RM.alb = im(unir([bisel3(1.1, 0.9, 0.9, 0.06, 0, 0.45, 0), caja3(0.7, 0.05, 0.6, 0, 0.94, 0)], ['#a7784c', '#f7f3e8']), 12);
  RM.nivF = im(new THREE.BoxGeometry(0.5, 1, 0.5).translate(0, 0.5, 0), 8, mat('#ffffff'));
  const dp = [bisel3(0.9, 0.35, 0.9, 0.08, 0, 0, 0)], dc = ['#f7f3e8'];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { dp.push(caja3(1.0, 0.1, 0.12, x * 0.5, 0.1, z * 0.5)); dc.push('#3c3d45'); }
  if (DET.nivel) { dp.push(new THREE.SphereGeometry(0.16, 20, 12).translate(0.4, -0.12, 0), bisel3(0.5, 0.2, 0.5, 0.05, 0, 0.22, 0), caja3(0.9, 0.05, 0.05, 0, -0.35, 0.35), caja3(0.9, 0.05, 0.05, 0, -0.35, -0.35)); dc.push('#22262a', '#1f9a5f', '#3c3d45', '#3c3d45'); }
  RM.dron = im(unir(dp, dc), 1);
  const cp = [], cl = [], pz = (g, h) => { cp.push(g); cl.push(h); };
  pz(bisel3(2.0, 2.3, 2.5, 0.2, 2.6, 1.75, 0), '#1f7a4d'); pz(caja3(0.1, 0.8, 2.1, 3.62, 2.15, 0), '#2f3a44'); pz(bisel3(5.6, 0.35, 2.6, 0.06, -1.2, 1.0, 0), '#d9d4c7');
  for (const z of [-1.25, 1.25]) pz(caja3(5.6, 0.7, 0.1, -1.2, 1.5, z), '#8f6a3e');
  pz(caja3(0.1, 1.6, 2.6, 1.55, 1.9, 0), '#8f6a3e');
  for (const x of [2.5, -1.8, -3.0]) for (const z of DET.nivel ? [] : [-1.15, 1.15]) pz(cilindro(0.52, 0.52, 0.4, 10).rotateX(Math.PI / 2).translate(x, 0.52, z), '#2a2a2e');
  if (DET.nivel) detalleCamion(pz);
  RM.cam = im(unir(cp, cl), 1);
  /* Marcador: tablero con postes, orientado a la cámara de cada fase */
  const lz = lienzoHD(640, 250), tex = texturaDe(lz), g = new THREE.Group();
  const cara = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 3.6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); cara.position.set(0, 0, 0.16);
  const marco = new THREE.Mesh(unir([bisel3(9.6, 4.0, 0.25, 0.06, 0, 0, 0), caja3(0.25, 5, 0.25, -4, -3.7, 0), caja3(0.25, 5, 0.25, 4, -3.7, 0)], [P.tinta, '#55585a', '#55585a']), mp);
  g.add(cara, marco); g.visible = false; S.escena.add(g);
  RM.marc = { g, ctx: lz.getContext('2d'), tex, firma: '' };
}
/* x, y, z, giro y escala del marcador en cada fase (A y B lo llevan en la pantalla de la recepción) */
const MARCADOR = { C: [-9, 8.8, -8.6, 0.12, 1.5], D: [11.5, 6.4, -8, -0.3, 1], E: [31.4, 5.3, 19.6, 0.04, 0.6], F: [62, 8.5, -11, 0.14, 1.5], G: [-69, 4.6, -65.5, 0.12, 1.25], H: [95.6, 9.6, -15.5, -0.2, 0.95], final: [-9, 8.2, -8.6, 0, 1.4] };
/* Fase más cargada de la campaña: donde se forma el atasco */
function cuelloBotella() {
  let m = null;
  for (const [f, n] of [['A', 'el cuadre en la báscula'], ['B', 'el registro de entregas'], ['D', 'la molienda'], ['E', 'la trazabilidad'], ['H', 'el archivo']]) { const c = costeDecision(f); if (!m || c > m.c) m = { c, n }; }
  return m && m.c > 1.15 ? m.n : '';
}
function dibujarMarcador() {
  const B = S.M.rit && S.M.rit.marc, r = S.D.rit; if (!B) return;
  const m = MARCADOR[S.fase]; B.g.visible = !!(m && r && r.T.length && S.modo !== 'mapa' && !(HOLO.activo && S.fase === 'H')); if (!B.g.visible) return;
  B.g.position.set(m[0], m[1], m[2]); B.g.rotation.y = m[3]; B.g.scale.setScalar(m[4]);
  const u = uRitmo(), q = cuentaRitmo('tu', u), z = cuentaRitmo('ref', u), conCola = S.fase !== 'F', D = S.D;
  let dato = '';
  if (S.fase === 'E' && D.consultasBot) dato = 'sondeo medio ' + (D.sondeos / D.consultasBot).toFixed(2).replace('.', ',');
  if (S.fase === 'F') { const o = D.dep.map((d, k) => [d.orden, k]).filter(([n]) => n).sort((a, b) => a[0] - b[0]).map(([, k]) => 'D-' + String(k + 1).padStart(2, '0')); dato = o.length ? String(decFase('F').recorrido || 'bfs').toUpperCase() + ': ' + o.slice(0, 4).join(' → ') + (o.length > 4 ? ' …' : '') : ''; }
  const firma = [S.fase, q.at, q.cola, q.min.toFixed(1), z.at, z.cola, r.R.hay, r.R.tu.toFixed(2), dato].join('|'); if (firma === B.firma) return;
  B.firma = firma;
  const FU = '"Source Sans 3","Segoe UI",Arial,sans-serif', c = B.ctx, W = 640, H = 250, mal = r.R.hay ? q.cola > z.cola + 1 || q.at < z.at - 1 : conCola && q.cola > 4;
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = mal ? P.error : P.uja; c.fillRect(0, 0, W, 44);
  c.fillStyle = '#fff'; c.font = '600 25px ' + FU; c.textAlign = 'left'; c.fillText('Olivarera El Orden', 18, 31);
  if (!r.R.conP && (S.fase === 'C' || S.fase === 'final')) { c.textAlign = 'right'; c.fillText('espera ' + fmt1.format(q.min) + ' min', W - 18, 31); }
  const alto = r.R.hay ? 0 : S.fase === 'final' || dato ? 4 : 30;
  const par = (x, n, t, col) => { c.textAlign = 'left'; c.fillStyle = col; c.font = '700 108px "JetBrains Mono",Consolas,monospace'; const s = String(n); c.fillText(s, x, 136 + alto); const w = c.measureText(s).width; c.fillStyle = P.tinta; const l = t.split('\n'); c.font = (conCola ? '700 39px ' : '700 52px ') + FU; l.forEach((v, i) => c.fillText(v, x + w + 12, 134 + alto - (l.length - 1 - i) * 41, (conCola ? 330 + x : W) - x - w - 24)); };
  par(22, q.at, (S.fase === 'G' ? 'focos\nresueltos' : RITMO.nombre[S.fase].toLowerCase()) + (conCola ? '' : ' de ' + r.T.length), P.tinta);
  if (conCola) par(362, q.cola, 'en cola', mal ? P.error : P.tinta);
  if (r.R.hay) { c.fillStyle = '#eef2ee'; c.fillRect(0, 168, W, 82); c.fillStyle = P.uja; c.textAlign = 'left'; c.font = '600 46px ' + FU; c.fillText('Referencia ' + z.at + (conCola ? ' · ' + z.cola + ' en cola' : ''), 22, 222); }
  else if (dato) { c.fillStyle = P.uja; c.textAlign = 'left'; c.font = '700 46px ' + FU; c.fillText(dato, 22, 222, W - 44); }
  else if (S.fase === 'final') { const n = cuelloBotella(); c.fillStyle = n ? P.error : P.uja; c.textAlign = 'left'; c.font = '600 34px ' + FU; c.fillText(n ? 'Se atasca en ' + n : 'Sin atascos', 22, 220); }
  B.tex.needsUpdate = true;
}
const _mano = new THREE.Vector3(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3(), _cc = new THREE.Vector3(), _cd = new THREE.Vector3(), _de = new THREE.Vector3();
const _op = new THREE.Vector3(), _oq = new THREE.Vector3(-52, 0, -38);
/* Punto del recorrido en la fracción p, con una parada corta en cada punto; devuelve rumbo, última parada y si anda */
function porParadas(pts, p, out) {
  const n = pts.length - 1; if (n < 1) { out.copy(pts[0]); return { h: 0, k: 0, anda: false }; }
  const x = clamp(p, 0, 0.9999) * n, k = Math.floor(x), fr = rampa((x - k) / 0.75);
  out.lerpVectors(pts[k], pts[k + 1], fr);
  return { h: Math.atan2(-(pts[k + 1].z - pts[k].z), pts[k + 1].x - pts[k].x), k: fr >= 1 ? k + 1 : k, anda: fr < 1 };
}
/* Pasos que se ven: los que da el código. Más operaciones, más paradas; y como el servicio también se alarga, más tarde acaba */
/* En la campaña completa trabajan todos a la vez y cada uno paga el coste de su propia decisión */
function pasosDe(base, max, f) { return clamp(Math.round(base * (S.fase === 'final' ? costeDecision(f) : S.D.rit.R.tu)), 1, max); }
function ponerOperario(p, h, fase, anda, brazos) { ponerGente(p, h, { fase, anda, brazos: anda ? brazos : brazos || [1.25, 0.9], esc: 1.25, cab: 0 }); }
const PIEZAS_RITMO = ['ope', 'pier', 'bra', 'carr', 'horq', 'caja', 'alb', 'nivF', 'dron', 'cam'];
function volcarRitmo() {
  const M = S.M, RM = M.rit, D = S.D; if (!RM || !D || !D.rit) return;
  const f = S.fase, u = uRitmo() + (D.rit.uX || 0), r = D.rit;
  for (const k of PIEZAS_RITMO) RM[k].count = 0;
  D.flujoR = null;
  dibujarMarcador();
  if (S.modo === 'mapa' || !r.T.length) return;
  const E = enCurso(u);
  let nc = 0;
  const foco = (p) => { (S.focoP || (S.focoP = new THREE.Vector3())).copy(p); };
  if (f === 'C') foco(_v.set(L.basculaX, 0, carrilZ(0))); else if (f === 'A') S.focoP = null;
  const giro = (k, h) => { const g = RM.giro || (RM.giro = {}); if (g[k] == null || S.reducido) g[k] = h; else g[k] += Math.atan2(Math.sin(h - g[k]), Math.cos(h - g[k])) * 0.14; return g[k]; };
  const horquillas = (p, h, sube) => {
    const i = RM.carr.count++; RM.alza = RM.alza || [0, 0]; RM.alza[i] = lerp(RM.alza[i], sube ? 1.25 : 0, S.reducido ? 1 : 0.07);
    _m.compose(p, _q.setFromAxisAngle(_up, h), _s.set(1, 1, 1)); RM.carr.setMatrixAt(i, _m); _mk.copy(_m).multiply(_mr.makeTranslation(0, RM.alza[i], 0)); RM.horq.setMatrixAt(i, _mk); RM.horq.count = RM.carr.count; marcar(RM.carr, RM.horq); return RM.alza[i];
  };
  const caja = (x, y, z, e) => { if (nc < 34) { _m.compose(_v.set(x, y, z), _q.identity(), _s.set(e || 1, e || 1, e || 1)); RM.caja.setMatrixAt(nc++, _m); } };
  const colaCajas = (x0, z0, dx) => { const n = Math.min(12, cuentaRitmo('tu', Math.min(u, RITMO.dur)).cola); for (let i = 0; i < n; i++) caja(x0 + i * dx, 0.06, z0); };
  if (f === 'B') {
    /* Registro de entregas: una hilera de cajones de albaranes; la persona la recorre uno a uno hasta llegar al hueco */
    const n = 12, x0 = -38, dx = 1.55, z = 1.7, pasos = pasosDe(3, n, 'B'), y = 0.08;
    const pts = [new THREE.Vector3(x0 - 1.6, y, z + 1.4)]; for (let i = 0; i < pasos; i++) pts.push(new THREE.Vector3(x0 + i * dx, y, z + 1.4));
    let mir = -1;
    if (E) { const Q = porParadas(pts, E.p, _op); mir = Q.k - 1; ponerOperario(_op, Q.anda ? Q.h : Math.PI / 2, E.p * pts.length * 9, Q.anda); } else ponerOperario(pts[0], Math.PI / 2, 0, false);
    for (let i = 0; i < n; i++) { _m.compose(_v.set(x0 + i * dx, y, z), _q.identity(), _s.set(1, i === mir ? 1.25 : 1, 1)); RM.alb.setMatrixAt(i, _m); RM.alb.setColorAt(i, cc(i === mir ? '#ffd27a' : i < mir ? '#bfe3c9' : '#ffffff')); }
    RM.alb.count = n; marcar(RM.alb); foco(E ? _op : pts[0]);
  }
  if (f === 'D' || f === 'final') {
    /* Carretilla: cada búsqueda la manda a una tolva; con un índice lento pasa antes por las que no son y la tolva se vacía */
    const base = new THREE.Vector3(8.5, 0.06, 15); let cargada = !!E, h = 0, parado = false; _op.copy(base);
    if (E) {
      const n = pasosDe(2, 7, 'D'), pts = [base.clone()];
      for (let i = 0; i < n; i++) { const t = (E.j.i + (n - 1 - i)) % 4; pts.push(new THREE.Vector3(11.2, 0.06, L.tolvas[t][1])); }
      pts.push(base.clone());
      const Q = porParadas(pts, E.p, _op); h = Q.anda ? Q.h : Q.k ? 0 : Math.PI / 2; parado = !Q.anda; cargada = Q.k < n;
      if (!cargada && D.ultSolt !== E.j.i) { D.ultSolt = E.j.i; D.pulso = D.pulso || [0, 0, 0, 0]; D.pulso[E.j.i % 4] = 1; if (!S.reducido) soltarAceituna(E.j.i % 4); }
    }
    h = giro('cD', h); const alzD = horquillas(_op, h, parado);
    if (f === 'D') foco(_op);
    if (cargada) caja(_op.x + Math.cos(h) * 1.9, 0.42 + alzD, _op.z - Math.sin(h) * 1.9);
    if (f === 'D') colaCajas(5.6, 15, -1.45);
    for (let t = 0; t < 4; t++) {
      let ult = -3; for (const j of r.T) if (j.i % 4 === t && j.tu.fin <= u) ult = Math.max(ult, j.tu.fin);
      const nv = clamp(1 - (u - ult) / 14, 0.04, 1), x = 16.9, z = L.tolvas[t][1];
      _m.compose(_v.set(x, 2.6, z), _q.identity(), _s.set(0.8, 2.4, 1)); RM.nivF.setMatrixAt(t * 2, _m); RM.nivF.setColorAt(t * 2, cc('#3b3330'));
      _m.compose(_v.set(x - 0.15, 2.65, z), _q.identity(), _s.set(0.9, 2.3 * nv, 0.8)); RM.nivF.setMatrixAt(t * 2 + 1, _m); RM.nivF.setColorAt(t * 2 + 1, cc(nv < 0.3 ? P.error : P.uja2));
    }
    RM.nivF.count = 8; marcar(RM.nivF);
  }
  if (f === 'E' || f === 'final') {
    const z = L.botellas.z + 1.5, rep = new THREE.Vector3(L.botellas.x0 - 1.6, 0.06, z), kk = (j, i) => ((j.k - i * 3) % NBOT + NBOT) % NBOT;
    if (E) {
      const n = pasosDe(2, 10, 'E'), pts = [rep.clone()];
      for (let i = n - 1; i >= 0; i--) pts.push(new THREE.Vector3(posBotella(kk(E.j, i)).x, 0.06, z));
      pts.push(rep.clone());
      const Q = porParadas(pts, E.p, _op), lleva = Q.k >= n, hg = giro('op', Q.anda ? Q.h : Q.k > n ? Math.PI : Math.PI / 2); if (f === 'E') foco(_op);
      ponerOperario(_op, hg, E.p * pts.length * 9, Q.anda, lleva ? [1.15, 1.15] : Q.anda ? null : [2.3 + Math.sin(E.p * 60) * 0.2, 1.1]);
      D.manoBot = lleva ? _mano.set(_op.x + Math.cos(hg) * 0.75, 1.0, _op.z - Math.sin(hg) * 0.75) : null;
      if (Q.k > 0 && Q.k <= n) { const k = kk(E.j, n - Q.k); D.bot[k].sondeo = Math.max(D.bot[k].sondeo, 0.5); if (Q.k === n) { D.bot[k].flash = Math.max(D.bot[k].flash, 0.4); D.botActual = k; } }
    } else { D.manoBot = null; ponerOperario(rep, Math.PI / 2, 0, false); }
    if (f === 'E') colaCajas(L.botellas.x0 - 0.5, 26, 1.25);
    /* Camión: sale lleno con cada cuatro pedidos y vuelve a por los siguientes */
    const por = 4; let hechos = 0; for (const j of r.T) if (j.tu.fin <= u) hechos++;
    const g = Math.floor(hechos / por), sale = g ? u - r.T[g * por - 1].tu.fin : 99, xP = f === 'E' ? 33 : 37;
    let x = xP, llevo = hechos % por;
    if (sale < 2.4) { x = xP - avance(sale); llevo = por; } else if (sale < 9) x = xP + 60 - avance(sale - 2.4, 60);
    _m.compose(_v.set(x, 0, VIA.camion), _q.setFromAxisAngle(_up, Math.PI), _s.set(1, 1, 1)); RM.cam.setMatrixAt(0, _m); RM.cam.count = 1; marcar(RM.cam);
    /* Quien carga: lleva al camión la caja del último pedido y la deja en la caja de carga */
    let ult = null; for (const j of r.T) if (j.tu.fin <= u && (!ult || j.tu.fin > ult.tu.fin)) ult = j;
    const tc = ult ? u - ult.tu.fin : 99, mesa = _ca.set(23.4, 0.06, 25.6), pie = _cb.set(xP - 1, 0.06, 27.2), enCaja = (i) => _cc.set(x - 0.6 + i * 1.25, 1.2, VIA.camion);
    let carga = llevo;
    if (tc < 2.2 && llevo < por) {
      const k = rampa(tc / 1.5); _cd.lerpVectors(mesa, pie, k); const h = Math.atan2(-(pie.z - mesa.z), pie.x - mesa.x);
      ponerGente(_cd, h, { fase: tc * 13, anda: tc < 1.5, brazos: tc < 1.6 ? [1.35, 1.35] : [2.2, 2.2], color: CHALECOS[1], esc: 1.25 });
      carga = Math.max(0, llevo - 1);
      if (tc < 1.5) caja(_cd.x + Math.cos(h) * 0.9, 1.15, _cd.z - Math.sin(h) * 0.9, 0.8); else { const q = rampa((tc - 1.5) / 0.7), m2 = enCaja(carga); caja(lerp(pie.x, m2.x, q), lerp(1.2, m2.y, q) + Math.sin(q * Math.PI) * 1.3, lerp(pie.z + 0.6, m2.z, q), lerp(0.8, 1, q)); }
    } else { const k = rampa((tc - 2.2) / 2.4); _cd.lerpVectors(pie, mesa, k); ponerGente(_cd, k < 1 ? Math.atan2(pie.z - mesa.z, mesa.x - pie.x) : Math.PI / 2, { fase: tc * 11, anda: k < 1, color: CHALECOS[1], esc: 1.25 }); }
    for (let i = 0; i < carga; i++) { const m2 = enCaja(i); caja(m2.x, m2.y, m2.z); }
  }
  if (f === 'F' && E) {
    /* Trasiego: el aceite avanza de un depósito al siguiente en el orden del recorrido */
    const i = E.j.i, sube = (v) => new THREE.Vector3(v.x, 7.6, v.z), b = sube(E.j.p), a = i ? sube(r.T[i - 1].p) : b.clone().add(new THREE.Vector3(0, 0, 4)), zc = 7.5;
    const pts = a.distanceTo(b) < 8 ? [a, b] : [a, new THREE.Vector3(a.x, 7.6, zc), new THREE.Vector3(b.x, 7.6, zc), b], tramos = []; let len = 0;
    for (let k = 1; k < pts.length; k++) { const l = Math.max(0.01, pts[k].distanceTo(pts[k - 1])); tramos.push(l); len += l; }
    if (f === 'F') foco(E.j.p);
    D.flujoR = { pts, tramos, len, s: E.p * (len + 2), n: 22, g: 1.5 };
  }
  if (f === 'G' || f === 'final') {
    /* Dron: sobrevuela las celdas que mira el código y acaba en el foco */
    let h = 0; const y = 4.2 + (S.reducido ? 0 : Math.sin(performance.now() * 0.003) * 0.25), C = L.campo;
    if (E) {
      const n = pasosDe(3, 16, 'G'), ant = r.T[E.j.i - 1], pts = [(ant ? ant.p : _oq).clone()];
      for (let i = n - 1; i > 0; i--) { const an = i * 2.4, ra = 1.6 + i * 0.75; pts.push(new THREE.Vector3(clamp(E.j.p.x + Math.cos(an) * ra, C.x0, C.x0 + C.w), 0, clamp(E.j.p.z + Math.sin(an) * ra, C.z0, C.z0 + C.d))); }
      pts.push(E.j.p.clone()); h = porParadas(pts, E.p, _op).h;
    } else { let ult = null; for (const j of r.T) if (j.tu.fin <= u) ult = j; _op.copy(ult ? ult.p : _oq); }
    /* El dron se inclina hacia donde acelera y vira sin saltos */
    const Dr = M.vivo.dron || (M.vivo.dron = { m: new THREE.Matrix4(), p: new THREE.Vector3(_op.x, y, _op.z), v: new THREE.Vector3(), n: 0 });
    _de.set(_op.x - Dr.p.x, 0, _op.z - Dr.p.z); if (_de.length() > 30 || S.reducido) { Dr.p.set(_op.x, y, _op.z); _de.set(0, 0, 0); }
    Dr.v.lerp(_de, 0.25); Dr.p.x += _de.x * 0.3; Dr.p.z += _de.z * 0.3; Dr.p.y = y + Math.min(1.6, Dr.v.length() * 0.35);
    const ld = Dr.v.length(); if (ld > 0.01) _q.setFromAxisAngle(_de.set(Dr.v.z, 0, -Dr.v.x).normalize(), Math.min(0.42, ld * 0.16)); else _q.identity();
    _q.multiply(_qr.setFromAxisAngle(_up, giro('dron', h))); Dr.m.compose(Dr.p, _q, _s.set(1.8, 1.8, 1.8)); Dr.n = 1; if (f === 'G') foco(Dr.p);
    RM.dron.setMatrixAt(0, Dr.m); RM.dron.count = 1; marcar(RM.dron);
  }
  if (f === 'H' || f === 'final') {
    /* Archivo: un viaje de la carretilla por cada bloque leído */
    const mesa = new THREE.Vector3(87.5, 0.06, -6); let h = 0, lleva = false, parado = false; _op.copy(mesa);
    if (E) {
      const n = pasosDe(1.5, 8, 'H'), pts = [mesa.clone()];
      for (let i = 0; i < n; i++) pts.push(new THREE.Vector3(posCajon((E.j.i * 5 + i * 3) % NCAJ).x, 0.06, -9.8), mesa.clone());
      const Q = porParadas(pts, E.p, _op); h = Q.h; parado = !Q.anda && Q.k % 2 === 1; lleva = Math.floor(E.p * (pts.length - 1)) % 2 === 1;
    }
    h = giro('cH', h); const alzH = horquillas(_op, h, parado);
    if (f === 'H') foco(_op);
    if (lleva) caja(_op.x + Math.cos(h) * 1.9, 0.42 + alzH, _op.z - Math.sin(h) * 1.9);
    if (f === 'H') colaCajas(90.5, -4.2, 1.35);
  }
  RM.caja.count = nc; marcar(RM.caja);
}
function animarRitmo(dt) {
  const D = S.D; if (!D.rit) planRitmo();
  const r = D.rit;
  if (S.fin && !S.reducido && r.uX < 20) r.uX = Math.min(20, r.uX + dt * S.vel);   /* al cerrar, quien ya está dentro termina y sale; la cola se queda a la vista */
  D.ritVivo = (S.play && !S.fin) || (S.fin && !S.reducido && r.uX < 20);
  colocarTractores(uRitmo() + r.uX, D.ritVivo ? dt : 0);
}

/* ---------------- Tractores ---------------- */
function carrilZ(q) { return L.carriles[S.D.colas.length][q]; }
function basculaZ(b) { return L.basculasZ[S.D.nB][clamp(b, 0, S.D.nB - 1)]; }
const slotCola = (q, k) => new THREE.Vector3(-23.6 - k * VIA.sep, 0, carrilZ(q));
/* Con la vista de datos encendida, placas, tractores, etiqueta y marcador salen del mismo sitio: la cola de RITMO */
function nodosColaRitmo(q) { const r = S.D.rit, u = uRitmo(); return r ? r.T.filter((j) => j.q === q && j.a <= u && j.tu.ini > u).map((j) => ({ id: j.id, etiqueta: j.id, estado: j.tipo })) : []; }
function colaDe(tipo, variedad) {
  const D = S.D;
  if (D.separada) return tipo === 'suelo' ? 1 : 0;
  if (D.porVariedad) return variedad === 'royal' ? 1 : 0;
  return 0;
}
function tipoDeTexto(s) { const m = String(s || '').match(/(vuelo|suelo)/); return m ? m[1] : null; }

/* ---------------- Patio ---------------- */
const SLOTS_COLA = 24;
function posMonton(m, i) {
  if (S.D.patio === 'pila') {
    const capa = Math.floor(i / 4), celda = i % 4;
    return { x: L.patio.x + 1.2 + celda * 2.7, y: capa * 0.55, z: L.patio.z + 6.5 + (capa % 2) * 0.4, r: 1.45 + capa * 0.24, h: 1.7 + capa * 0.15 };
  }
  const s = m.slot % SLOTS_COLA, c = s % 6, f = Math.floor(s / 6);
  return { x: L.patio.x - 1.6 + c * 2.9, y: 0, z: L.patio.z + 1.6 + f * 3.4, r: 1.3, h: 1.6 };
}
function sacarMonton(id) {
  const D = S.D;
  if (!D.montones.length) return null;
  let i = D.montones.findIndex((m) => m.id === id);
  if (i < 0) i = D.patio === 'pila' ? D.montones.length - 1 : 0;
  return { m: D.montones.splice(i, 1)[0], i };
}
function degradacion(m) {
  // Con un código lento la aceituna espera más en el patio: se atroja antes (k > 1 acorta los plazos)
  const kk = clamp(kPractica(), 1, 4);
  let d = clamp((S.simT - m.t - 40 / kk) / (160 / kk), 0, 1);
  if (typeof m.cal === 'number' && m.cal < 0.8) d = Math.max(d, 1 - m.cal);
  return d;
}
function lineaRegistro(texto, mala) {
  const R = S.D.reg;
  R.lineas.push({ texto, mala: !!mala });
  if (R.lineas.length > 7) R.lineas.shift();
  S.M.pantalla.sucia = true;
}
function claveArista(a, b) { return a < b ? a + '-' + b : b + '-' + a; }

/* ---------------- Montículo y AVL derivados de los eventos (si el motor no da instantánea) ---------------- */
const NHEAP = 15;
function futurasMoliendas(desde, n) {
  const r = [];
  for (let i = desde; i < S.eventos.length && r.length < n; i++) if (S.eventos[i].tipo === 'molienda') r.push(S.eventos[i]);
  return r;
}
function heapSubir(H, i) { while (i > 0) { const p = (i - 1) >> 1; if (H[p].clave <= H[i].clave) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } }
function heapBajar(H, i) {
  for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && H[l].clave < H[m].clave) m = l; if (r < H.length && H[r].clave < H[m].clave) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; }
}
function iniciarHeap() {
  const D = S.D; D.heap = []; D.rango = 0;
  const pend = futurasMoliendas(0, NHEAP);
  pend.forEach((e) => { D.heap.push({ id: e.id, clave: D.rango++, tipo: tipoDeTexto(e.de) || (e.datos && e.datos.origen) || 'vuelo' }); heapSubir(D.heap, D.heap.length - 1); });
  D.pendIdx = pend.length ? S.eventos.indexOf(pend[pend.length - 1]) + 1 : S.eventos.length;
}
function heapExtraer() {
  const D = S.D, H = D.heap;
  if (!H.length) return;
  const ult = H.pop();
  if (H.length) { H[0] = ult; heapBajar(H, 0); }
  const sig = futurasMoliendas(D.pendIdx, 1)[0];
  if (sig) { H.push({ id: sig.id, clave: D.rango++, tipo: tipoDeTexto(sig.de) || 'vuelo' }); heapSubir(H, H.length - 1); D.pendIdx = S.eventos.indexOf(sig) + 1; }
}
const alt = (n) => (n ? n.h : 0);
const act = (n) => { n.h = 1 + Math.max(alt(n.l), alt(n.r)); return n; };
function rotD(y) { const x = y.l; y.l = x.r; x.r = y; act(y); return act(x); }
function rotI(x) { const y = x.r; x.r = y.l; y.l = x; act(x); return act(y); }
function avlInsertar(n, k, rot) {
  if (!n) return { k, h: 1, l: null, r: null };
  if (k < n.k) n.l = avlInsertar(n.l, k, rot); else if (k > n.k) n.r = avlInsertar(n.r, k, rot); else return n;
  act(n);
  if (!rot.equilibrar) return n;
  const b = alt(n.l) - alt(n.r);
  if (b > 1 && k < n.l.k) { rot.push('LL en ' + n.k); return rotD(n); }
  if (b < -1 && k > n.r.k) { rot.push('RR en ' + n.k); return rotI(n); }
  if (b > 1 && k > n.l.k) { rot.push('LR en ' + n.k); n.l = rotI(n.l); return rotD(n); }
  if (b < -1 && k < n.r.k) { rot.push('RL en ' + n.k); n.r = rotD(n.r); return rotI(n); }
  return n;
}

/* ================================================================== */
/* Aplicación de eventos (nombres del motor y alias antiguos)          */
/* ================================================================== */
const ALIAS = { descarga_patio: 'descarga', llenado_deposito: 'llenado' };
function ambito(e) {
  const d = e.datos || {};
  if (d.ambito) return d.ambito;
  if (S.fase === 'A' || e.a === 'padron') return 'cuadre';
  if (S.fase === 'E') return 'botella';
  if (S.fase === 'F') return 'deposito';
  if (S.fase === 'G') return /^foco/i.test(String(e.id)) || d.x != null ? 'foco' : 'parcela';
  if (S.fase === 'H') return 'archivo';
  const c = String(e.id || '').charAt(0).toUpperCase();
  if (/^foco/i.test(String(e.id))) return 'foco';
  return { B: 'botella', D: 'deposito', P: 'parcela', H: 'archivo' }[c] || 'registro';
}
function aplicar(e, inst) {
  const D = S.D, d = e.datos || {}, tipo = ALIAS[e.tipo] || e.tipo;
  switch (tipo) {
    case 'registro': case 'perdido': {
      D.llegados++;
      const R = D.reg;
      if (tipo === 'perdido') { R.perdidos++; lineaRegistro(`${hhmm(e.t)}  ${corto(e.id)}  perdido: registro lleno`, true); }
      else {
        R.n++;
        if (R.est === 'k') while (R.n > R.cap) { R.cap += R.k; R.realojos++; }
        else if (R.est === 'doble') while (R.n > R.cap) { R.cap *= 2; R.realojos++; }
        else if (R.est === 'estatico' && R.n > R.cap) R.n = R.cap;
        lineaRegistro(`${hhmm(e.t)}  lote ${corto(e.id)}  registrado`);
      }
      break;
    }
    case 'llegada': {
      D.llegados++;
      const tp = d.tipo === 'suelo' || d.origen === 'suelo' ? 'suelo' : 'vuelo';
      D.tipoLote.set(e.id, tp);
      if (S.fase === 'A' || S.fase === 'B') {
        lineaRegistro(`${hhmm(e.t)}  lote ${corto(e.id)}${d.kg ? '  ' + fmt.format(d.kg) + ' kg' : ''}`);
        break;
      }
      if (D.pasoSinCola) break;
      const q = typeof d.cola === 'number' ? clamp(d.cola, 0, D.colas.length - 1) : colaDe(tp, d.variedad);
      D.colas[q].push({ id: e.id, tipo: tp, tr: null, t: e.t });
      break;
    }
    case 'pesada': {
      D.pesados++;
      if (typeof d.espera_min === 'number') { D.esperaSum += d.espera_min; D.esperaN++; }
      let ent = null, q = 0;
      for (let i = 0; i < D.colas.length && !ent; i++) {
        const k = D.colas[i].findIndex((x) => x.id === e.id);
        if (k >= 0) { ent = D.colas[i].splice(k, 1)[0]; q = i; }
      }
      if (!ent) {
        const tp = D.tipoLote.get(e.id);
        const qi = colaDe(tp, d.variedad);
        if (D.colas[qi].length) { ent = D.colas[qi].shift(); q = qi; }
      }
      const m = String(e.a || '').match(/bascula-(\d+)/);
      const b = m ? clamp(parseInt(m[1], 10) - 1, 0, D.nB - 1) : typeof d.bascula === 'number' ? clamp(d.bascula, 0, D.nB - 1) : (D.rr++ % D.nB);
      const z = basculaZ(b);
      break;
    }
    case 'descarga': {
      const tp = D.tipoLote.get(e.id) || tipoDeTexto(e.a) || (d.origen === 'suelo' ? 'suelo' : 'vuelo');
      if (trazaPatio('M', e.t)) break;
      if (D.montones.length >= 64) D.montones.shift();
      D.montones.push({ id: e.id, t: e.t, tipo: tp, cal: d.calidad, slot: D.colaSlot++, ap: inst ? 1 : 0 });
      break;
    }
    case 'molienda': {
      const im = D.montones.findIndex((x) => x.id === e.id);
      const iSale = im >= 0 ? im : (D.patio === 'pila' ? D.montones.length - 1 : 0);
      const pSale = D.montones.length ? posMonton(D.montones[iSale], iSale) : null;
      const tp4 = trazaPatio('S', e.t), sal = tp4 ? tp4.sale : sacarMonton(e.id);
      D.molidos++; D.lotesMolidos += d.lotes || 1;
      const origen = d.origen || tipoDeTexto(e.de) || (sal && sal.m.tipo) || D.tipoLote.get(e.id) || 'vuelo';
      const tol = typeof d.tolva === 'number' ? clamp(d.tolva, 0, 3) : (D.molidos - 1) % 4;
      D.ultimaMolienda = { id: e.id, origen, n: D.molidos, tol };
      D.porTolva[tol]++;
      if (D.heap.length && D.heap[0].id === e.id) heapExtraer();
      else { const k = D.heap.findIndex((x) => x.id === e.id); if (k >= 0) { D.heap[k].clave = -1; heapSubir(D.heap, k); heapExtraer(); } }
      const clave = parseInt(corto(e.id), 10);
      if (!isNaN(clave)) {
        if (D.avlN >= 15) { D.avl = null; D.avlN = 0; }
        const rot = []; rot.equilibrar = (decFase('D').indice || 'avl') === 'avl';
        const ta = trazaSig('A', 'D');
        if (ta) {
          rot.equilibrar = (+ta[3] || 0) > 0;   // un «AVL» que no rota crece en cadena, y se ve
          if (!inst) etiqueta('alturaTu', `${S.practica.etiqueta}: altura ${ta[4]} · ${ta[3]} ${+ta[3] === 1 ? 'rotación' : 'rotaciones'}`, enD(1, 0, -2 * ARBOL_D.alto - 3.4), { clase: +ta[3] > 0 ? 'e3d-etq--uja' : 'e3d-etq--error', prio: 5, seg: 1.6, soloRayos: true });
        }
        D.avl = avlInsertar(D.avl, clave, rot); D.avlN++;
        if (rot.length) { D.rotaciones.push(rot[0]); if (!inst) etiqueta('rot', `Rotación ${rot[0]}`, enD(1, 0, -2 * ARBOL_D.alto - 3.4), { clase: 'e3d-etq--uja', prio: 4, seg: 1.6, soloRayos: true }); }
      }
      if (!inst) {
        const desde = pSale ? new THREE.Vector3(pSale.x, pSale.y + 1.2, pSale.z) : new THREE.Vector3(L.patio.x + 6, 1.2, 7);
        const [tx, tz] = L.tolvas[tol];
        const tr = { forma: origen === 'suelo' ? 'losa' : 'cubo', pos: desde, ruta: [new THREE.Vector3(12, 2.4, 5.8), new THREE.Vector3(tx, 5.6, tz), new THREE.Vector3(tx, 4.2, tz)], tol };
        if (D.transitos.length < 16) D.transitos.push(tr);
      }
      break;
    }
    case 'llenado': {
      let k = idDeposito(e.a);
      if (k < 0) k = idDeposito(d.deposito);
      if (k < 0) k = numId(e.id, NDEP);
      const dep = D.dep[k];
      D.litros += d.litros || 0;
      dep.meta = clamp(dep.meta + (d.litros ? d.litros / 40000 : 0.07), 0, 1);
      if (inst) dep.nivel = dep.meta;
      else {
        D.general = 1;
        const pd = posDeposito(k);
        flujo([new THREE.Vector3(L.nave.x + L.nave.w / 2, 1.2, 3), new THREE.Vector3(L.dep.x0 - 2.5, 1.2, 3), new THREE.Vector3(L.dep.x0 - 2.5, 1.2, pd.z + 1.9), new THREE.Vector3(pd.x, 0.9, pd.z + 1.9)], 7);
      }
      break;
    }
    case 'cierre': {
      D.cierres++;
      const k = idDeposito(e.id != null ? e.id : e.a);
      if (d.contaminado) D.contamCerrados++;
      { const kc = k >= 0 ? 'D' + k : String(e.id); if (!D.ordenCierre.has(kc)) D.ordenCierre.set(kc, D.ordenCierre.size + 1); }
      if (k >= 0) {
        const dep = D.dep[k];
        if (!dep.orden) dep.orden = ++D.visitas;
        dep.bloq = true; if (d.contaminado) dep.foco = true;
        D.ultimoCierre.push(k); if (D.ultimoCierre.length > 3) D.ultimoCierre.shift();
      } else {
        D.otrosCerrados.push({ id: String(e.id), cont: !!d.contaminado });
        if (/^E-/i.test(String(e.id))) D.bot[numId(e.id, NBOT)].cerrada = true;
      }
      break;
    }
    case 'salida': {
      const k = idDeposito(e.id);
      if (d.bloqueado) D.retenidos++;
      else {
        D.escapes++;
        if (!inst && k >= 0) {
          const p = posDeposito(k);
          flujo([p.clone().setY(0.9), new THREE.Vector3(p.x, 0.9, 24), new THREE.Vector3(L.muelle.x - 6, 0.9, 24), new THREE.Vector3(L.muelle.x - 4, 1.6, L.muelle.z + 9)], 6, true);
          etiqueta('esc' + k, `${e.id} sale a la venta contaminado`, p.clone().setY(9), { clase: 'e3d-etq--error', prio: 5, seg: 1.8 });
        }
      }
      break;
    }
    case 'consulta': consulta(e, inst); break;
    case 'bloqueo': {
      D.bloqueos++;
      const kd = idDeposito(e.a != null ? e.a : e.id);
      if ((d.ambito === 'deposito' || S.fase === 'F' || kd >= 0)) {
        const k = kd >= 0 ? kd : numId(e.id, NDEP);
        D.dep[k].bloq = true;
        if (d.contaminado || d.foco) D.dep[k].foco = true;
        const a = idDeposito(e.de);
        if (a >= 0 && a !== k) D.aristas.set(claveArista(a, k), { a, b: k, est: 'cerrada' });
      } else { D.reg.perdidos++; lineaRegistro(`${hhmm(e.t)}  ${corto(e.id)}  perdido`, true); }
      break;
    }
    default: break;
  }
}

function consulta(e, inst) {
  const D = S.D, d = e.datos || {}, amb = ambito(e);
  if (amb === 'cuadre') {
    D.cuadres++; D.llegados++;
    D.ultimoCuadre = { id: e.id, socio: d.socio, metodo: d.metodo };
    lineaRegistro(`${hhmm(e.t)}  lote ${corto(e.id)} → socio ${d.socio != null ? d.socio : '?'}`);
  } else if (amb === 'botella') {
    const tb = trazaSig('B', 'E'), k = numId(e.id, NBOT), s = Math.max(1, parseInt(tb ? tb[3] : d.sondeos, 10) || 1);
    const modo = decFase('E').sondeo || 'lineal';
    const f = (i) => (modo === 'cuadratico' ? i * i : modo === 'doble' ? i * (1 + (k % 7)) : i);
    const ruta = [];
    for (let i = 0; i < s - 1; i++) { const j = ((k - f(s - 1) + f(i)) % NBOT + NBOT * 64) % NBOT; D.bot[j].sondeo = inst ? 0 : 1.2; ruta.push(posBotella(j)); }
    ruta.push(posBotella(k));
    D.bot[k].vista++; D.bot[k].flash = inst ? 0 : 1.5;
    D.consultasBot++; D.sondeos += s; D.botActual = k;
    D.ultimaE = { clave: e.id, s, ok: e.a !== 'no-existe', t0: inst ? 0 : performance.now() };
    if (!inst) etiqueta('botella', `Código ${corto(e.id)} · ${s} ${s === 1 ? 'sondeo' : 'sondeos'}${e.a === 'no-existe' ? ' · no existe' : ''}`, posBotella(k).add(new THREE.Vector3(0, 1.5, 0)), { soloRayos: true, clase: e.a === 'no-existe' ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 4 });
  } else if (amb === 'deposito') {
    let k = idDeposito(e.id); if (k < 0) k = numId(e.id, NDEP);
    const dep = D.dep[k];
    if (!dep.orden) dep.orden = ++D.visitas;
    if (d.contaminado || d.foco) dep.foco = true;
    const a = idDeposito(e.de);
    if (a >= 0 && a !== k) {
      const c = claveArista(a, k);
      if (!(D.aristas.get(c) || {}).est) D.aristas.set(c, { a, b: k, est: 'visitada' });
      if (!inst) flujo([posDeposito(a).setY(0.75), posDeposito(k).setY(0.75)], 4);
    }
  } else if (amb === 'foco') {
    const x = (d.x != null ? d.x : 3000) / 1000, y = (d.y != null ? d.y : 2000) / 1000;
    const p = kmAPos(x, y), atiempo = e.a !== null && e.a !== undefined ? e.a === 'campo' : true;
    D.focos.push({ id: e.id, p, ops: d.ops, n: d.parcelas, ok: atiempo });
    if (D.focos.length > 12) D.focos.shift();
    if (atiempo) D.focosATiempo++;
    D.opsG += d.ops || 0;
    D.foco = p; D.focoT = inst ? 0 : performance.now();
    { const tf = trazaSig('F', 'G'); D.focoTraza = tf ? { celdas: Array.isArray(tf[5]) ? tf[5].slice(0, 64) : [], n: +tf[2] || 0 } : null; }
    for (let k = 0; k < NPAR; k++) {
      const pp = posParcela(k);
      if (pp.distanceTo(p) <= 0.5 * L.campo.ukm + 1.2) { const q = D.par[k]; if (!q.ex) { q.ex = true; D.parEx++; } if (atiempo && !q.dentro) { q.dentro = true; D.parDentro++; } q.flash = inst ? 0 : 1; }
    }
    if (!inst) etiqueta('foco', `${String(e.id).replace('foco-', 'Foco ')} · ${fmt.format(d.ops || 0)} op. · ${d.parcelas != null ? d.parcelas : '?'} parcelas${atiempo ? '' : ' · fuera de límite'}`, p.clone().setY(5), { clase: atiempo ? 'e3d-etq--uja' : 'e3d-etq--error', prio: 5 });
  } else if (amb === 'parcela') {
    const k = numId(e.id, NPAR), p = D.par[k];
    if (!p.ex) { p.ex = true; D.parEx++; }
    const pos = posParcela(k);
    const dentro = typeof d.dentro === 'boolean' ? d.dentro : (D.foco ? pos.distanceTo(D.foco) <= 0.5 * L.campo.ukm : false);
    if (dentro && !p.dentro) { p.dentro = true; D.parDentro++; }
    p.flash = inst ? 0 : 1;
  } else if (amb === 'archivo') {
    const n = Math.max(1, parseInt(d.accesos, 10) || 1), k0 = d.bloque != null ? numId(d.bloque, NCAJ) : numId(e.id, NCAJ);
    for (let i = 0; i < n; i++) { const k = (k0 + i * 5) % NCAJ; D.caj[k].acc++; D.caj[k].flash = inst ? 0 : 1 - i * 0.04; }
    D.accesos += n; D.consultasH++;
    D.ultimaH = { id: e.id, n };
    if (!inst) etiqueta('cajon', `Consulta ${fmt.format(D.consultasH)} · ${fmt.format(n)} ${n === 1 ? 'acceso' : 'accesos'} a disco`, posCajon(k0).add(new THREE.Vector3(0, 1.5, 1)), { clase: n > 6 ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 4 });
    if ((e.a === 'disco' || d.encontrada || d.venta) && D.palets.length < 36) {
      const m = D.palets.length;
      const destino = new THREE.Vector3(L.muelle.x - 7.6 + (m % 6) * 1.5, 2.0 + Math.floor(m / 12) * 1.05, L.muelle.z + 9.0 + (Math.floor(m / 6) % 2) * 1.3);
      D.palets.push({ head: Math.PI * 0.75, pos: inst ? destino.clone() : new THREE.Vector3(L.muelle.x + 4, 1.2, L.muelle.z - 2), ruta: inst ? [] : [new THREE.Vector3(L.muelle.x - 2, 1.6, L.muelle.z + 4), destino] });
    }
  } else {
    lineaRegistro(`${hhmm(e.t)}  consulta ${corto(e.id)}`);
  }
}

/* ================================================================== */
/* Textos en el mundo: sprites con caché de texturas                   */
/* ================================================================== */
const TEX = new Map(), MAXTEX = 140;
function texturaTexto(txt, estilo, ord) {
  const clave = estilo + '|' + (ord || '') + '|' + txt;
  let t = TEX.get(clave);
  if (t) { TEX.delete(clave); TEX.set(clave, t); return t; }
  /* Se quedan las usadas hace menos: con 420 rótulos la tarjeta guardaba más de 200 MB */
  for (const [k, x] of TEX) { if (TEX.size < MAXTEX) break; x.dispose(); TEX.delete(k); }
  const ex = ord ? 22 + String(ord).length * 15 : 0;
  const fs = 30, c = { width: Math.min(1000, Math.max(64, Math.ceil((txt.length + 2) * fs * 0.62) + 30) + ex), height: 52 }, cHD = lienzoHD(c.width, c.height, 2), g = cHD.getContext('2d');
  const fondo = { holo: 'rgba(12,30,22,.72)', act: 'rgba(0,109,56,.92)', err: 'rgba(155,58,38,.92)', dim: 'rgba(40,46,43,.55)', ptr: 'rgba(0,0,0,0)', num: P.uja, numErr: P.error }[estilo] || 'rgba(12,30,22,.72)';
  g.fillStyle = fondo;
  if (estilo.startsWith('num')) { g.beginPath(); g.arc(c.width / 2, 26, 24, 0, Math.PI * 2); g.fill(); }
  else g.fillRect(0, 0, c.width, c.height);
  if (estilo !== 'ptr' && !estilo.startsWith('num')) { g.strokeStyle = estilo === 'act' ? '#8fe0b3' : 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.strokeRect(1, 1, c.width - 2, c.height - 2); }
  g.fillStyle = estilo === 'ptr' ? '#ffffff' : estilo === 'dim' ? '#c9d1cc' : '#ffffff';
  const mono = estilo !== 'ptr' || estilo.startsWith('num');
  if (estilo === 'ptr' && /^(frente|final|cima)/.test(txt)) txt = txt + ' ▼';
  g.font = `${estilo === 'ptr' ? 'italic 600' : '600'} ${fs}px ${mono ? '"JetBrains Mono", Consolas, monospace' : '"Source Sans 3", "Segoe UI", Arial, sans-serif'}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (estilo === 'ptr') { g.lineWidth = 5; g.strokeStyle = 'rgba(10,30,20,.85)'; g.strokeText(txt, c.width / 2, 27); }
  if (ord) {
    // Número de orden de visita: pastilla blanca a la izquierda
    const r = 17, w2 = ex - 12;
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect ? g.roundRect(7, 26 - r, w2, 2 * r, r) : g.rect(7, 26 - r, w2, 2 * r); g.fill();
    g.fillStyle = estilo === 'err' ? '#7a2414' : '#0b3d24'; g.font = '700 25px "JetBrains Mono", Consolas, monospace'; g.fillText(String(ord), 7 + w2 / 2, 27);
    g.fillStyle = '#ffffff'; g.font = `600 ${fs}px "JetBrains Mono", Consolas, monospace`;
  }
  g.fillText(txt, ex + (c.width - ex) / 2, 27);
  t = texturaDe(cHD); t.userData.aspecto = c.width / c.height;
  TEX.set(clave, t);
  return t;
}

/* ================================================================== */
/* Vista de datos (rayos X): holograma sobrio sobre el mundo           */
/* ================================================================== */
const HOLO = { activo: false, estado: null, nodos: new Map(), aristas: [], mezcla: 0 };
const HCOL = { normal: '#eef6f1', act: '#1fae62', err: '#e0806e', dim: '#9aa8a1', leido: '#1fae62', ptr: '#ffffff' };
function construirHolo() {
  const E = new THREE.Scene(); HOLO.escena = E;
  HOLO.cajas = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthTest: false, depthWrite: false, toneMapped: false }), 160);
  for (let i = 0; i < 160; i++) HOLO.cajas.setColorAt(i, cc('#ffffff'));
  HOLO.cajas.count = 0; HOLO.cajas.frustumCulled = false; E.add(HOLO.cajas);
  const MAXS = 2600;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  HOLO.lineas = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }));
  HOLO.lineas.frustumCulled = false; HOLO.MAXS = MAXS; E.add(HOLO.lineas);
  const punta = new THREE.ConeGeometry(0.26, 0.7, 8); punta.translate(0, -0.35, 0);
  HOLO.puntas = new THREE.InstancedMesh(punta, new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, toneMapped: false }), 160);
  HOLO.puntas.count = 0; HOLO.puntas.frustumCulled = false; E.add(HOLO.puntas);
  const barra = cilindro(1, 1, 1, 6); barra.translate(0, 0.5, 0);
  HOLO.barras = new THREE.InstancedMesh(barra, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthTest: false, depthWrite: false, toneMapped: false }), 240);
  HOLO.barras.count = 0; HOLO.barras.frustumCulled = false; E.add(HOLO.barras);
  // Piezas del holograma que respetan la profundidad del mundo (se ocultan tras los depósitos).
  // Escriben alfa 0: el posprocesado lo usa como máscara para no desaturarlas.
  const Gs = new THREE.Group(); Gs.visible = false; S.escena.add(Gs); HOLO.suelo = Gs; HOLO.matsSuelo = [];
  const mSuelo = (op) => { const m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: op, depthWrite: false, toneMapped: false, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }); m.userData.op = op; HOLO.matsSuelo.push(m); return m; };
  const instS = (geo, n, op) => { const im = new THREE.InstancedMesh(geo, mSuelo(op), n); for (let i = 0; i < n; i++) im.setColorAt(i, cc('#ffffff')); im.count = 0; im.frustumCulled = false; im.renderOrder = 5; Gs.add(im); return im; };
  const aro = toro(1, 0.075, 6, 40); aro.rotateX(Math.PI / 2);
  HOLO.anillos = instS(aro, 64, 0.95);
  const tubo = cilindro(1, 1, 1, 8, 1, true); tubo.translate(0, 0.5, 0);
  HOLO.tubos = instS(tubo, 320, 0.92);
  HOLO.bandas = instS(cilindro(1.53, 1.53, 0.7, 24, 1, true), 32, 0.9);
  HOLO.cuentas = instS(new THREE.IcosahedronGeometry(0.3, 1), 24, 1);
  HOLO.sprites = [];
  for (let i = 0; i < 90; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, toneMapped: false, sizeAttenuation: false, transparent: true }));
    s.visible = false; s.renderOrder = 10; E.add(s); HOLO.sprites.push(s);
  }
}
/* Posición sobre un plano vertical de cara a la cámara de la vista indicada */
function enPlano(centro, vista, u, v) {
  const az = VISTAS[vista].az;
  return new THREE.Vector3(centro.x + Math.cos(az) * u, centro.y + v, centro.z - Math.sin(az) * u);
}
function estH(est) { return HCOL[est] || HCOL.normal; }

/* Instantánea del motor (Juego.instantanea): { fase, t, estructuras: [{ tipo, titulo, nodos, aristas, punteros, nota }] } */
function estadoHolo(s, n) {
  if (n && (n.contaminado || n.degradado)) return 'err';
  const e = String(s || '');
  if (/^(encontrada|cima|nueva|frente|origen|visitad[oa]|leido|actual|seleccionad[oa]|raiz)$/.test(e)) return 'act';
  if (/(contamin|perdid|degradad|vencid|fallo|no-existe|rota)/.test(e)) return 'err';
  if (/^(libre|descartad[oa]|sin-cerrar|vac[ií]a|suelo)$/.test(e)) return 'dim';
  return 'normal';
}
/* Fase D: el montículo (lado -1) y el AVL (lado 1) van en la franja libre, por encima de las naves.
   v = 0 es la raíz; las distancias en el plano son fijas, así que placas y aristas no se separan. */
const ARBOL_D = { alto: 2.4, ancho: 13.4 };
function enD(lado, u, v) { if (!fijoD()) { u *= 1.7; v *= 1.7; return enPlano(_vd.set(29, 30.6, 6), 'D', u + (lado < 0 ? 0 : 1), v); } /* estrecho: un solo árbol, centrado y más abierto */ return enPlano(_vd.set(29, 29.3, 6), 'D', (lado < 0 ? -10.6 : 6.2) + u, v); }
function fijoD() { return S.fase === 'D' && (S.anchoEsc || 0) >= 1100; }
const _vd = new THREE.Vector3();
function anclaEstructura(e, fase) {
  const t = e.tipo, ti = String(e.titulo || '');
  if (t === 'grafo') return { c: new THREE.Vector3(63, 9.2, 4), v: 'F', modo: 'deposito' };
  if (t === 'tabla') return { c: new THREE.Vector3(L.botellas.x0 + 6, 5.6, L.botellas.z + 0.6), v: 'E', modo: 'estanteria', paso: 2.7, w: 2.4 };
  if (t === 'malla' || t === 'quadtree') return { c: null, v: 'G', modo: 'campo' };
  if (t === 'monticulo') return { c: enD(-1, 0, -6), v: 'D', modo: 'arbol', ancho: 11.6, alto: ARBOL_D.alto, w: 2.6, lim: 7 };
  if (fase === 'H' || t === 'arbolB') return t === 'vector' ? { c: new THREE.Vector3(L.archivo.x, 10, L.archivo.z + 1.5), v: 'H', modo: 'fila', paso: 1.5, w: 1.3 } : { c: new THREE.Vector3(L.archivo.x, 13, L.archivo.z + 1.5), v: 'H', modo: 'arbol', ancho: 18, alto: 2.3, w: 3.4 };
  if (fase === 'D' && (t === 'arbol' || t === 'vector')) return { c: enD(1, 0, t === 'arbol' ? -6 : -ARBOL_D.alto), v: 'D', modo: t === 'arbol' ? 'arbol' : 'fila', ancho: 11.6, alto: ARBOL_D.alto, paso: 3.6, w: 2.6, lim: t === 'arbol' ? 7 : 4 };
  if (/^patio/i.test(ti) && fase === 'D') return { c: enD(-1, 0, -ARBOL_D.alto), v: 'D', modo: 'fila', paso: 4.2, w: 3.0, lim: 4 };
  if (/^patio/i.test(ti)) return { c: new THREE.Vector3(L.patio.x + 5, 5, L.patio.z + 7), v: 'C', modo: t === 'pila' ? 'columna' : 'fila', paso: t === 'pila' ? 1.8 : 2.9, w: 3.0 };
  if (t === 'cola' || t === 'pila') return { c: null, v: 'C', modo: 'tractores', w: 3.6 };
  return { c: new THREE.Vector3(L.recepX + 1, 13, -4), v: 'AB', modo: t === 'lista' ? 'fila' : 'fila', paso: t === 'lista' ? 2.4 : 1.4, w: t === 'lista' ? 1.8 : 1.25 };
}
function holoInstantanea(X, nodo, ptr, flecha, linea) {
  const D = S.D, fase = X.fase || S.fase;
  HOLO.rects = []; HOLO.focoX = null;
  let colaN = 0;
  (X.estructuras || []).forEach((e, si) => {
    if (fase === 'D' && /^patio/i.test(String(e.titulo || '')) && X.estructuras.some((o) => o.tipo === 'monticulo')) return;   // el montículo ya ordena el patio
    const an = anclaEstructura(e, fase), ns = an.modo === 'tractores' && e.tipo === 'cola' && S.D.rit ? nodosColaRitmo(Math.min(colaN, D.colas.length - 1)) : e.nodos || [], clave = (n) => 'x' + si + ':' + (n.etiqueta ? n.etiqueta + '#' + (n.id) : n.id);
    const porId = new Map(ns.map((n) => [n.id, n]));
    const titulo = String(e.titulo || '') + (e.nota ? ' · ' + e.nota : '');
    const tit = titulo.length > 46 ? titulo.slice(0, 44).replace(/[\s·,;:]+\S*$/, '') + '…' : titulo;
    const implicitas = !(e.aristas && e.aristas.length) && /^(cola|pila|lista)$/.test(e.tipo);
    if (an.modo === 'tractores') {
      const q = colaN++, vis = ns.slice(0, 10), ps = [];
      vis.forEach((n, k) => {
        const tr = D.tractores.find((x) => String(x.id) === String(n.etiqueta) || x.id === n.id);
        const p = tr ? tr.pos.clone().add(new THREE.Vector3(-1, 5.6, 0)) : slotCola(Math.min(q, D.colas.length - 1), k).add(new THREE.Vector3(-1, 5.6, 0));
        ps.push(p);
        nodo(clave(n), p, corto(n.etiqueta), k === 0 ? 'act' : estadoHolo(n.estado, n), an.w, 1.6);
        if (k) flecha(clave(vis[k - 1]), clave(n));
      });
      if (ns.length > 10 && ps.length) ptr('mas' + si, ps[ps.length - 1].clone().add(new THREE.Vector3(-5, 0, 0)), `… +${ns.length - 10}`);
      if (vis.length) {
        ptr('fr' + si, ps[0].clone().add(new THREE.Vector3(0, 2, 0)), e.tipo === 'pila' ? 'cima' : 'frente');
        ptr('fi' + si, ps[ps.length - 1].clone().add(new THREE.Vector3(0, 2, 0)), ns.length > 10 ? `final (+${ns.length - 10})` : 'final');
      }
      ptr('t' + si, slotCola(Math.min(q, D.colas.length - 1), 0).add(new THREE.Vector3(-14, 10.5 + q * 1.4, 0)), tit);
      return;
    }
    if (an.modo === 'fila' || an.modo === 'columna') {
      const lim = an.lim || (an.modo === 'columna' ? 7 : 12), vis = ns.slice(0, lim), m = vis.length;
      if (ns.length > lim) ptr('mas' + si, enPlano(an.c, an.v, an.modo === 'columna' ? 2.6 : ((m - 1) / 2 + 1.2) * an.paso, an.modo === 'columna' ? -1.3 : 0), `… +${ns.length - lim}`);
      vis.forEach((n, k) => {
        const p = an.modo === 'columna' ? enPlano(an.c, an.v, 0, (m - 1 - k) * an.paso) : enPlano(an.c, an.v, (k - (m - 1) / 2) * an.paso, 0);
        nodo(clave(n), p, e.tipo === 'tabla' ? (n.etiqueta ? corto(n.etiqueta) : '·') : (n.etiqueta === '' ? '·' : String(n.etiqueta).length > 7 ? corto(n.etiqueta) : n.etiqueta), estadoHolo(n.estado, n), an.w, 1.0);
        if (implicitas && k && an.modo !== 'columna') flecha(clave(vis[k - 1]), clave(n));   // la pila se lee por el apilado
      });
      (e.aristas || []).forEach((a) => { const x = porId.get(a.de), y = porId.get(a.a); if (x && y) flecha(clave(x), clave(y), estadoHolo(a.estado) === 'act' ? 'act' : 'normal'); });
      if (m && e.tipo === 'cola') { ptr('fr' + si, enPlano(an.c, an.v, -(m - 1) / 2 * an.paso, 1.3), 'frente'); ptr('fi' + si, enPlano(an.c, an.v, (m - 1) / 2 * an.paso, 1.3), 'final'); }
      if (m && e.tipo === 'pila') ptr('ci' + si, enPlano(an.c, an.v, 0, (m - 1) * an.paso + 1.2), 'cima');
      ptr('t' + si, enPlano(an.c, an.v, 0, an.modo === 'columna' ? m * an.paso + 2.4 : 2.2), tit);
      return;
    }
    if (an.modo === 'arbol') {
      const hijos = new Map(), tienePadre = new Set();
      (e.aristas || []).forEach((a) => { if (!hijos.has(a.de)) hijos.set(a.de, []); hijos.get(a.de).push(a.a); tienePadre.add(a.a); });
      if (e.tipo === 'monticulo' && !(e.aristas && e.aristas.length)) ns.forEach((n, k) => { if (k) { const p = ns[(k - 1) >> 1].id; if (!hijos.has(p)) hijos.set(p, []); hijos.get(p).push(n.id); tienePadre.add(n.id); } });
      const nsT = ns.slice(0, an.lim || 12), dentroT = new Set(nsT.map((n) => n.id));
      for (const [k2, hs] of hijos) hijos.set(k2, hs.filter((h) => dentroT.has(h)));
      if (ns.length > nsT.length && fase !== 'D') ptr('mas' + si, enPlano(an.c, an.v, an.lim ? 0 : an.ancho / 2 + 2, 6 - (an.lim ? 2.75 : 3) * an.alto), `… +${ns.length - nsT.length}`);
      const raices = nsT.filter((n) => !tienePadre.has(n.id)), xs = new Map(), nivel = new Map();
      let hoja = 0, prof = 0;
      const rec = (id, lv) => {
        nivel.set(id, lv); prof = Math.max(prof, lv);
        const hs = (hijos.get(id) || []).filter((h) => porId.has(h));
        if (!hs.length || lv > 5) { xs.set(id, hoja++); return; }
        hs.forEach((h) => rec(h, lv + 1));
        xs.set(id, hs.reduce((s2, h) => s2 + xs.get(h), 0) / hs.length);
      };
      raices.slice(0, 3).forEach((r) => rec(r.id, 0));
      const escX = hoja > 1 ? an.ancho / (hoja - 1) : 0;
      for (const n of ns) {
        if (!xs.has(n.id)) continue;
        const p = enPlano(an.c, an.v, (xs.get(n.id) - (hoja - 1) / 2) * escX, 6 - nivel.get(n.id) * an.alto);
        const txt = e.tipo === 'monticulo' ? corto(n.etiqueta) : String(n.etiqueta).length > 9 ? String(n.etiqueta).slice(0, 9) : n.etiqueta;
        nodo(clave(n), p, txt, nivel.get(n.id) === 0 ? 'act' : estadoHolo(n.estado, n), Math.min(an.w, Math.max(1.4, escX * 0.92)), 0.95, fijoD() ? { fijo: true } : undefined);
      }
      for (const [de, hs] of hijos) for (const h of hs) { const x = porId.get(de), y = porId.get(h); if (x && y && xs.has(de) && xs.has(h)) linea(clave(x), clave(y), estadoHolo(y.estado, y) === 'act' ? 'act' : 'normal'); }
      ptr('t' + si, enPlano(an.c, an.v, 0, fase === 'D' ? 6 - 2.75 * an.alto : 7.6), fase === 'D' && ns.length > nsT.length ? tit + ' · +' + (ns.length - nsT.length) : tit);
      return;
    }
    if (an.modo === 'deposito') {
      // Cada nodo es un anillo sobre su depósito, con la placa justo encima y su número de visita.
      // Las aristas van por el suelo, siguiendo las tuberías; una cuenta luminosa recorre el frente.
      const ordenDe = (n) => { const k = idDeposito(n.etiqueta); return (D.ordenCierre && D.ordenCierre.get(k >= 0 ? 'D' + k : String(n.etiqueta))) || 0; };
      const visto = (n) => /visitad|origen|cerrad/.test(String(n.estado));
      const estF = (n) => (n.contaminado && (visto(n) || n.estado === 'frontera') ? 'err' : visto(n) ? 'act' : n.estado === 'frontera' ? 'normal' : 'dim');
      const base = new Map(), Y = 0.5;
      const filas = { E: [], G: [] };
      ns.forEach((n) => {
        const k = idDeposito(n.etiqueta);
        if (k >= 0) {
          const p = posDeposito(k);
          base.set(n.id, { x: p.x, z: p.z, lote: false });
          nodo(clave(n), p.clone().setY(8.7), n.etiqueta + (n.estado === 'origen' ? ' · origen' : ''), estF(n), 2.3, 0.95, {
            ord: ordenDe(n), anillo: { p: p.clone().setY(6.35), r: 1.85 },
            banda: n.contaminado && visto(n) ? p.clone().setY(4.4) : null, aspa: n.contaminado && visto(n) ? p.clone().setY(7.35) : null
          });
        } else (/^E-/i.test(n.etiqueta) ? filas.E : filas.G).push(n);
      });
      const fila = (lista, z, zc, nombre) => {
        const vis = lista.slice(0, 5);
        vis.forEach((n, i) => {
          const x = L.dep.x0 + 1 + i * 7.6, p = new THREE.Vector3(x, 0.12, z);
          base.set(n.id, { x, z, zc, lote: true });
          nodo(clave(n), new THREE.Vector3(x, 2.7, z), n.etiqueta, estF(n), 2.6, 0.9, { ord: ordenDe(n), anillo: { p, r: 0.9 }, tallo: [p, new THREE.Vector3(x, 2.2, z)] });
        });
        if (vis.length) ptr('fila' + nombre + si, new THREE.Vector3(L.dep.x0 - 6.5, 2.7, z), nombre);
        if (lista.length > 5) ptr('mas' + nombre + si, new THREE.Vector3(L.dep.x0 + 1 + 5 * 7.6, 2.7, z), `… +${lista.length - 5}`);
      };
      fila(filas.E, -11, -7, 'envasado');
      fila(filas.G, 18, 14.5, 'granel');
      // Rutas por el suelo
      const maxOrd = Math.max(0, ...ns.map(ordenDe));
      (e.aristas || []).forEach((a) => {
        const A0 = base.get(a.de), B0 = base.get(a.a), x = porId.get(a.de), y = porId.get(a.a);
        if (!A0 || !B0) return;
        const v = (px, pz) => new THREE.Vector3(px, Y, pz);
        let pts;
        if (Math.abs(A0.z - B0.z) < 0.5) pts = [v(A0.x, A0.z + 1.6), v(B0.x, B0.z + 1.6)];
        else {
          const zc = B0.lote ? B0.zc : A0.lote ? A0.zc : A0.z + Math.sign(B0.z - A0.z) * 3.5;
          pts = [v(A0.x, A0.z), v(A0.x, zc), v(B0.x, zc), v(B0.x, B0.z)];
        }
        const recorrida = visto(x) && visto(y), oy = ordenDe(y);
        HOLO.rutas.push({ pts, est: recorrida ? (y.contaminado ? 'err' : 'act') : 'dim', cuenta: recorrida && (y.estado === 'frontera' || (oy && oy >= maxOrd - 2)) });
      });
      ptr('t' + si, new THREE.Vector3(L.dep.x0 + 15, 12.5, -3), tit);
      return;
    }
    if (an.modo === 'estanteria') {
      if (fase === 'E') return;   // ronda 4: la tabla la dibujan los casilleros del suelo
      // Tabla hash como estantería: casillas con su índice debajo y el camino del sondeo en arcos
      const vis = ns.slice(0, 9), m = vis.length, pu = e.punteros || {};
      vis.forEach((n, k2) => {
        const u = (k2 - (m - 1) / 2) * an.paso, p = enPlano(an.c, an.v, u, 0);
        const est = n.estado === 'encontrada' ? 'act' : n.estado === 'sondeada' ? 'normal' : /no-existe|fallo/.test(n.estado) ? 'err' : 'dim';
        N.push({ k: clave(n) + '#c', p: p.clone(), txt: '', est: est === 'normal' ? 'act' : est, w: an.w, h: 1.7, d: 0.6, plano: true });
        nodo(clave(n), p, n.etiqueta ? String(n.etiqueta).slice(-4) : 'libre', est, an.w, 1.0);
        ptr('ix' + si + ':' + n.id, enPlano(an.c, an.v, u, -1.25), '[' + n.id + ']');
      });
      (e.aristas || []).forEach((a) => { const x = porId.get(a.de), y = porId.get(a.a); if (x && y) flecha(clave(x), clave(y), 'act', { arco: true }); });
      const ini = vis.findIndex((n) => n.id === pu.inicio);
      if (ini >= 0) ptr('h' + si, enPlano(an.c, an.v, (ini - (m - 1) / 2) * an.paso, 2.2), `h(${corto(pu.clave)}) ▼`);
      ptr('t' + si, enPlano(an.c, an.v, 0, -2.3), tit);
      return;
    }
    if (an.modo === 'campo') {
      const pf = e.punteros && e.punteros.foco;
      if (pf) { HOLO.focoX = kmAPos(pf.x / 1000, pf.y / 1000); HOLO.radioX = (e.punteros.radio || 500) / 1000 * L.campo.ukm; }
      const cel = e.punteros && e.punteros.celda;
      ns.forEach((n) => {
        if (n.x0 != null) { HOLO.rects.push({ a: kmAPos(n.x0 / 1000, n.y0 / 1000), b: kmAPos(n.x1 / 1000, n.y1 / 1000), est: estadoHolo(n.estado, n) }); return; }
        if (cel && n.i != null) {
          const c = cel / 1000 * L.campo.ukm, p = kmAPos((n.i + 0.5) * cel / 1000, (n.j + 0.5) * cel / 1000).setY(1.2);
          N.push({ k: clave(n), p, txt: n.etiqueta, est: estadoHolo(n.estado, n), w: c * 0.94, h: 0.08, d: c * 0.94, plano: true });
        }
      });
      ptr('t' + si, (HOLO.focoX ? HOLO.focoX.clone() : kmAPos(3, 2)).setY(8.5), tit);
    }
  });
}

/* Construye la lista de nodos y aristas de la fase (de la instantánea del motor o del estado de la escena) */
let N = [];
function holoFase(f) {
  const D = S.D, X = (HOLO.estado && HOLO.estado[f]) || null, A = [];
  N = [];
  const nodo = (k, p, txt, est, w, h, x) => N.push(Object.assign({ k, p, txt: String(txt), est: est || 'normal', w: w || 2.0, h: h || 1.0 }, x));
  const ptr = (k, p, txt) => N.push({ k, p, txt, est: 'ptr', w: 0, h: 0 });
  const flecha = (a, b, est, x) => A.push(Object.assign({ a, b, est: est || 'normal', flecha: true }, x));
  const linea = (a, b, est) => A.push({ a, b, est: est || 'normal', flecha: false });
  HOLO.rects = []; HOLO.focoX = null; HOLO.rutas = [];
  if (X && X.estructuras) { holoInstantanea(X, nodo, ptr, flecha, linea); return { N, A }; }

  if (f === 'A' || f === 'B') {
    const c = new THREE.Vector3(L.recepX + 1, 13, -4);
    if (f === 'A') {
      const met = (X && X.metodo) || decFase('A').metodo || 'lineal', n = 15;
      const u = D.ultimoCuadre, obj = u ? numId(u.socio, n) : 7;
      for (let i = 0; i < n; i++) nodo('a' + i, enPlano(c, 'AB', (i - 7) * 1.5, 0), String(1000 + i * 37).slice(-4), 'dim', 1.35, 0.9);
      if (met === 'lineal') { for (let i = 0; i <= obj; i++) N[i].est = i === obj ? 'act' : 'normal'; ptr('pi', enPlano(c, 'AB', (obj - 7) * 1.5, 1.6), 'i'); }
      else { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; N[m].est = m === obj ? 'act' : 'normal'; if (m === obj) break; if (m < obj) lo = m + 1; else hi = m - 1; } ptr('pm', enPlano(c, 'AB', (obj - 7) * 1.5, 1.6), 'mitad'); }
      ptr('tA', enPlano(c, 'AB', 0, 2.8), met === 'lineal' ? 'padrón · búsqueda lineal' : 'padrón ordenado · búsqueda binaria');
    } else {
      const R = D.reg, n = 16;
      if (R.est === 'lista') {
        for (let i = 0; i < 10; i++) nodo('b' + i, enPlano(c, 'AB', (i - 4.5) * 2.4, 0), corto(1000 + R.n - 10 + i), i === 9 ? 'act' : 'normal', 1.6, 0.9);
        for (let i = 0; i < 9; i++) flecha('b' + i, 'b' + (i + 1));
        ptr('tB', enPlano(c, 'AB', 0, 2.6), `lista enlazada · ${fmt.format(R.n)} nodos`);
      } else {
        const ocup = Math.round(n * Math.min(1, R.n / Math.max(1, R.cap)));
        for (let i = 0; i < n; i++) nodo('b' + i, enPlano(c, 'AB', (i - 7.5) * 1.3, 0), i < ocup ? '■' : '', i < ocup ? (i === ocup - 1 ? 'act' : 'normal') : 'dim', 1.2, 0.9);
        ptr('tB', enPlano(c, 'AB', 0, 2.6), `${R.est === 'estatico' ? 'vector estático' : 'vector dinámico'} · ${R.n}/${R.cap}${R.perdidos ? ' · ' + R.perdidos + ' perdidos' : ''}`);
      }
    }
  }
  if (f === 'C' || f === 'final') {
    const colas = D.colas.map((_, q) => nodosColaRitmo(q).map((x) => ({ id: x.id, tipo: x.estado, tr: D.tractores.find((y) => y.id === x.id) })));
    colas.forEach((cola, q) => {
      const vis = cola.slice(0, 10);
      vis.forEach((ent, k) => {
        const tr = ent.tr;
        const p = tr ? tr.pos.clone().add(new THREE.Vector3(-1, 5.6, 0)) : slotCola(q, k).add(new THREE.Vector3(-1, 5.6, 0));
        nodo('c' + q + ':' + ent.id, p, corto(ent.id), k === 0 ? 'act' : 'normal', 3.6, 1.6);
        if (k > 0) flecha('c' + q + ':' + vis[k - 1].id, 'c' + q + ':' + ent.id);
      });
      if (vis.length) {
        ptr('fr' + q, (vis[0].tr ? vis[0].tr.pos.clone() : slotCola(q, 0)).add(new THREE.Vector3(0, 7.6, 0)), D.separada ? (q ? 'frente · suelo' : 'frente · vuelo') : 'frente');
        const u = vis[vis.length - 1];
        ptr('fi' + q, (u.tr ? u.tr.pos.clone() : slotCola(q, vis.length - 1)).add(new THREE.Vector3(-1, 7.6, 0)), cola.length > 10 ? `final (+${cola.length - 10})` : 'final');
      }
    });
    const items = X && X.patio ? X.patio.items : D.montones;
    const tipoP = (X && X.patio && X.patio.tipo) || D.patio;
    const vis = tipoP === 'pila' ? items.slice(-5) : items.slice(0, 5);
    const base = new THREE.Vector3(L.patio.x + (tipoP === 'pila' ? 3 : -1), 3.4, L.patio.z + 6), xCola = (i) => (i - (vis.length - 1) / 2) * 92 * (S.altoEsc || 720) / 720 * mpp;
    // Pila: separación fija en pantalla (alto de placa + 10 px), apilado vertical estricto que no recoloca la relajación
    const Hh = S.altoEsc || 720, dist = S.camara.position.distanceTo(base), mpp = 2 * dist * Math.tan(THREE.MathUtils.degToRad(S.camara.fov / 2)) / Hh;
    const sepP = (clamp(Hh / 27, 14, 40) + 10) * mpp;
    vis.forEach((m, i) => {
      const deg = !m.oculto && (m.edad_h != null ? m.edad_h > 48 : degradacion(m) >= 1);
      const p = tipoP === 'pila' ? enPlano(base, 'C', 0, i * sepP) : enPlano(base, 'C', xCola(i), 0);
      const est = (tipoP === 'pila' ? i === vis.length - 1 : i === 0) ? 'act' : m.oculto ? 'dim' : deg ? 'err' : 'normal';
      nodo('p' + m.id, p, (m.oculto ? 'lote' : corto(m.id)) + (deg ? ' !' : ''), est, 3.0, 1.1, { fijo: true });
      if (i > 0 && tipoP !== 'pila') flecha('p' + vis[i - 1].id, 'p' + m.id);   // la pila se lee por el apilado estricto
    });
    if (vis.length) {
      if (tipoP === 'pila') ptr('cima', enPlano(base, 'C', 0, vis.length * sepP + 0.3), D.deTraza ? `cima · ${S.practica ? S.practica.etiqueta : 'tu P4'}: ${D.tamTraza} en la pila` : items.length > 5 ? `cima (${items.length} en la pila)` : 'cima');
      else { ptr('pfr', enPlano(base, 'C', xCola(0), 1.9), 'frente'); ptr('pfi', enPlano(base, 'C', xCola(vis.length - 1), 1.9), (items.length > vis.length ? `final (+${items.length - vis.length})` : 'final')); if (D.deTraza && S.practica) ptr('ptz', enPlano(base, 'C', 0, 3.6), `${S.practica.etiqueta}: ${D.tamTraza} en el patio`); }
    }
  }
  if (f === 'D' || f === 'final') {
    const H = X && X.heap ? X.heap : D.heap, enT = f === 'D', c = new THREE.Vector3(22.5, 15.5, 1.0);
    const T = ARBOL_D, opD = enT ? { fijo: true } : undefined;
    // Tres niveles (7 placas) a separación fija: cada placa queda en el extremo de su arista y fuera de los edificios
    const sitio = (lado, i) => { const lv = Math.floor(Math.log2(i + 1)), j = i - (2 ** lv - 1), ancho = T.ancho / 2 ** lv, u = -T.ancho / 2 + ancho * (j + 0.5); return enT ? enD(lado, u, -lv * T.alto) : enPlano(c, 'D', u, 6 - lv * 2.1); };
    const pie = (lado, v) => (enT ? enD(lado, 0, v) : enPlano(c, 'D', 0, 6 + v));
    if (H.length > 7) ptr('hmas', pie(-1, -2 * T.alto - 1.5), `montículo · +${H.length - 7} más abajo`);
    H.slice(0, 7).forEach((x, i) => {
      nodo('h' + x.id, sitio(-1, i), corto(x.id), i === 0 ? 'act' : x.tipo === 'suelo' ? 'dim' : 'normal', 2.1, 0.95, opD);
      if (i > 0) linea('h' + H[(i - 1) >> 1].id, 'h' + x.id);
    });
    if (H.length && H.length <= 7) ptr('hr', pie(-1, -2 * T.alto - 1.5), 'montículo');
    if (f === 'D') {
      const raiz = X && X.avl !== undefined ? X.avl : D.avl;
      if (raiz && fijoD()) {
        let resto = 0;
        (function rec(n, i, padre) {
          if (!n) return;
          const k = n.k != null ? n.k : n.clave;
          if (i > 6) resto++;
          else { nodo('v' + k, sitio(1, i), String(k).slice(-4), i === 0 ? 'act' : 'normal', 1.5, 0.85, opD); if (padre != null) linea('v' + padre, 'v' + k); }
          rec(n.l || n.izq, i > 6 ? 99 : 2 * i + 1, k); rec(n.r || n.der, i > 6 ? 99 : 2 * i + 2, k);
        })(raiz, 0, null);
        const ix = (X && X.indice) || decFase('D').indice || 'avl';
        ptr('vr', pie(1, -2 * T.alto - 1.5), (ix === 'abb' ? 'ABB de socios' : ix === 'vector' ? 'índice de socios' : 'AVL de socios' + (D.rotaciones.length ? ' · ' + D.rotaciones.length + ' rotaciones' : '')) + (resto ? ` · +${resto} más abajo` : ''));
      }
    }
  }
  // E: la tabla hash es un objeto del mundo (fila de casilleros, volcarCasilleros); sin placas flotantes
  if (f === 'F') {
    const ests = X && X.nodos ? new Map(X.nodos.map((n) => [idDeposito(n.id), n])) : null;
    for (let k = 0; k < NDEP; k++) {
      const dep = D.dep[k], p = posDeposito(k).setY(9.2), ex = ests && ests.get(k);
      let est = 'dim';
      if (ex) est = ex.estado === 'frente' ? 'act' : ex.estado === 'cerrado' ? 'normal' : 'dim';
      else if (dep.orden) est = D.ultimoCierre.includes(k) ? 'act' : 'normal';
      if ((ex && ex.contaminado) || dep.foco) est = est === 'dim' ? 'err' : est === 'act' ? 'act' : 'err';
      if (est === 'dim') continue;   // ronda 2: sin placas para los no visitados; el recorrido se lee de un vistazo
      nodo('g' + k, p, 'D-' + String(k + 1).padStart(2, '0') + (dep.orden ? ' ' + ordinal(dep.orden) : ''), est, 2.3, 0.95);
    }
    const ar = X && X.aristas ? X.aristas.map(([a, b]) => [idDeposito(a), idDeposito(b)]).filter(([a, b]) => a >= 0 && b >= 0) : ARISTAS_DEP;
    const conPlaca = new Set(N.filter((n) => /^g\d+$/.test(n.k)).map((n) => n.k));
    ar.forEach(([a, b]) => { if (!conPlaca.has('g' + a) || !conPlaca.has('g' + b)) return; const va = D.dep[a].orden && D.dep[b].orden; (X && X.aristas ? flecha : linea)('g' + a, 'g' + b, va ? 'act' : 'dim'); });
    const otros = D.otrosCerrados.slice(-6);
    otros.forEach((o, i) => nodo('o' + o.id, new THREE.Vector3(L.muelle.x - 12 + (i % 3) * 2.8, 8 + Math.floor(i / 3) * 1.5, L.muelle.z + 2), o.id, o.cont ? 'err' : 'normal', 2.4, 0.9));
    const rec = String((X && X.recorrido) || decFase('F').recorrido || 'bfs').toUpperCase();
    ptr('ft', new THREE.Vector3(63, 11.5, -6.5), `${rec} · ${rec === 'BFS' ? 'cola' : 'pila'} · ${D.cierres} cerrados`);
  }
  if (f === 'H') {
    const org = (X && X.org) || decFase('H').org || decFase('H').organizacion || 'arbolb', c = new THREE.Vector3(L.archivo.x, 11, L.archivo.z + 1.5);
    const u = D.ultimaH, n = u ? u.n : 0;
    if (org === 'secuencial') {
      for (let i = 0; i < 12; i++) nodo('s' + i, enPlano(c, 'H', (i - 5.5) * 1.45, 0), String(i + 1), i < n ? (i === n - 1 ? 'act' : 'normal') : 'dim', 1.3, 1.0);
      for (let i = 1; i < Math.min(n, 12); i++) flecha('s' + (i - 1), 's' + i, 'act');
      ptr('sh', enPlano(c, 'H', 0, 1.7), `fichero secuencial · ${n} bloques leídos`);
    } else if (org === 'denso' || org === 'indice') {
      for (let i = 0; i < 8; i++) nodo('x' + i, enPlano(c, 'H', (i - 3.5) * 2.0, 1.8), 'í' + (i + 1), 'dim', 1.8, 0.9);
      let lo = 0, hi = 7; const obj = u ? numId(u.id, 8) : 3, vis = [];
      while (lo <= hi && vis.length < Math.max(1, n - 1)) { const m = (lo + hi) >> 1; vis.push(m); if (m === obj) break; if (m < obj) lo = m + 1; else hi = m - 1; }
      vis.forEach((m, i) => { N[m].est = i === vis.length - 1 ? 'act' : 'normal'; });
      nodo('xd', enPlano(c, 'H', (obj - 3.5) * 2.0, -0.4), 'datos', n ? 'act' : 'dim', 1.8, 0.9);
      if (n) flecha('x' + obj, 'xd', 'act');
      ptr('xh', enPlano(c, 'H', 0, 3.4), `índice denso · ${fmt.format(n)} accesos`);
    } else {
      const m = parseInt(decFase('H').m, 10) || 5, hijos = Math.min(4, m), obj = u ? numId(u.id, hijos * hijos) : 5;
      nodo('r', enPlano(c, 'H', 0, 3.2), 'raíz', n ? 'act' : 'normal', 3.2, 0.95);
      for (let i = 0; i < hijos; i++) {
        const en = Math.floor(obj / hijos) === i;
        nodo('i' + i, enPlano(c, 'H', (i - (hijos - 1) / 2) * 4.2, 1.4), 'nodo ' + (i + 1), en && n > 1 ? 'act' : 'normal', 3.0, 0.9); linea('r', 'i' + i, en && n > 1 ? 'act' : 'dim');
        for (let j = 0; j < hijos; j++) {
          const id = i * hijos + j, lee = id === obj && n > 2;
          nodo('h' + id, enPlano(c, 'H', (i - (hijos - 1) / 2) * 4.2 + (j - (hijos - 1) / 2) * 1.0, -0.6), '', lee ? 'act' : 'dim', 0.85, 0.8);
          linea('i' + i, 'h' + id, lee ? 'act' : 'dim');
        }
      }
      ptr('bh', enPlano(c, 'H', 0, 4.8), `árbol B de orden ${m} · ${fmt.format(n)} accesos`);
    }
  }
  if (f === 'G') {
    // la malla o el quadtree se dibujan como líneas del holograma; las celdas tocadas, como cajas planas
    const dG = decFase('G'), met = (X && X.metodo) || dG.metodo || 'malla';
    const fo = D.foco;
    if (fo) {
      const r = 0.5 * L.campo.ukm;
      const onda = S.reducido || !D.focoT ? 1e9 : (performance.now() - D.focoT) / 1000 * 22 * Math.sqrt(S.vel);
      if (met === 'malla' || (D.focoTraza && D.focoTraza.celdas.length)) {
        const cel = clamp((parseFloat(dG.celda) || 500) / 1000 * L.campo.ukm, 0.8, 30);
        const x0 = L.campo.x0, z0 = L.campo.z0;
        const i0 = Math.floor((fo.x - r - x0) / cel), i1 = Math.floor((fo.x + r - x0) / cel), j0 = Math.floor((fo.z - r - z0) / cel), j1 = Math.floor((fo.z + r - z0) / cel);
        let n = 0;
        const FT = D.focoTraza;
        if (FT && FT.celdas.length) {
          // Celdas de la malla del estudiante, en su orden de visita: aparecen una a una y la última va resaltada
          const vis = S.reducido || !D.focoT ? FT.celdas.length : Math.min(FT.celdas.length, Math.floor((performance.now() - D.focoT) / 1000 * 14 * Math.sqrt(S.vel)) + 1);
          for (let q = 0; q < vis; q++) { const [ci, cj] = FT.celdas[q]; N.push({ k: 'gt' + ci + ':' + cj, p: new THREE.Vector3(x0 + (ci + 0.5) * cel, 1.45, z0 + (cj + 0.5) * cel), txt: '', est: q === vis - 1 ? 'act' : 'normal', w: cel * 0.96, h: 0.08, d: cel * 0.96, plano: true }); }
          ptr('gt', fo.clone().setY(9), `${S.practica.etiqueta} · ${FT.n || FT.celdas.length} celdas en su orden de visita`);
          n = -1;
        }
        if (n >= 0) for (let i = i0; i <= i1 && n < 60; i++) for (let j = j0; j <= j1 && n < 60; j++, n++) { const cx = x0 + (i + 0.5) * cel, cz = z0 + (j + 0.5) * cel; if (Math.hypot(cx - fo.x, cz - fo.z) > onda) continue; N.push({ k: 'gc' + i + ':' + j, p: new THREE.Vector3(cx, 1.45, cz), txt: '', est: 'act', w: cel * 0.96, h: 0.08, d: cel * 0.96, plano: true }); }
        if (n >= 0) ptr('gt', fo.clone().setY(9), `malla · ${n} celdas revisadas`);
      } else {
        // Quadtree y búsqueda exhaustiva: cada parcela examinada se enciende cuando le llega el frente de la búsqueda
        const cw = L.campo.w / L.campo.cols * 0.9, cd = L.campo.d / L.campo.filas * 0.9;
        let n = 0;
        for (let k = 0; k < NPAR && n < 110; k++) { const q = D.par[k]; if (!q.ex && met !== 'exhaustiva') continue; /* la exhaustiva examina las 104: se ve lo que cuesta */ const pp = posParcela(k), dd = Math.hypot(pp.x - fo.x, pp.z - fo.z); if (dd > onda) continue; n++; N.push({ k: 'gp' + k, p: new THREE.Vector3(pp.x, 1.45, pp.z), txt: '', est: q.dentro ? 'act' : 'normal', w: cw, h: 0.08, d: cd, plano: true }); }
        ptr('gt', fo.clone().setY(9), met === 'quadtree' ? `quadtree · ${D.parEx} parcelas tocadas` : `búsqueda exhaustiva · ${NPAR} parcelas`);
      }
    }
  }
  return { N, A };
}

/* Anima y vuelca el holograma */
const _hv = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hs = new THREE.Vector3(), _hm = new THREE.Matrix4(), _UP = new THREE.Vector3(0, 1, 0);
const _hc = new THREE.Color(), _hb = new THREE.Color('#c8f7dc');
/* Zona útil de la pantalla: sin los paneles del HUD (Escena3D.margenes) y a 16 px de los bordes */
function margenEf(w, h) {
  const m = S.margen, aj = (a, b, tot) => { const lim = tot * 0.55; return a + b > lim ? [a * lim / (a + b), b * lim / (a + b)] : [a, b]; };
  const [iz, de] = aj(m.izquierda, m.derecha, w), [ar, ab] = aj(m.arriba, m.abajo, h);
  return { izquierda: iz, derecha: de, arriba: ar, abajo: ab };
}
function zonaLibre(w, h) {
  const m = margenEf(w, h), b = 16;
  return {
    x0: Math.min(w * 0.4, m.izquierda + b), x1: Math.max(w * 0.6, w - m.derecha - b),
    y0: Math.min(h * 0.4, m.arriba + b), y1: Math.max(h * 0.6, h - m.abajo - b)
  };
}
const solapa = (r, q, g) => r.x < q.x + q.w + g && r.x + r.w + g > q.x && r.y < q.y + q.h + g && r.y + r.h + g > q.y;
function puntoRuta(pts, u, out) {
  let tot = 0; for (let i = 1; i < pts.length; i++) tot += pts[i].distanceTo(pts[i - 1]);
  let d = u * tot;
  for (let i = 1; i < pts.length; i++) {
    const l = pts[i].distanceTo(pts[i - 1]);
    if (d <= l || i === pts.length - 1) return out.lerpVectors(pts[i - 1], pts[i], l ? Math.min(1, d / l) : 0);
    d -= l;
  }
  return out.copy(pts[0]);
}
function actualizarHolo(dt) {
  const f = S.fase === 'final' ? 'final' : S.fase;
  const { N, A } = holoFase(f);
  const ahora = performance.now(), anim = !S.reducido && dt >= 0;
  let pulsos = false;
  const vivos = new Set();
  for (const n of N) {
    vivos.add(n.k);
    let o = HOLO.nodos.get(n.k), nuevo = false;
    if (!o) { o = { pos: n.p.clone().add(new THREE.Vector3(0, -1.5, 0)), esc: 0 }; HOLO.nodos.set(n.k, o); nuevo = true; }
    // Pulso de vida: la placa afectada por una operación (encolar, hundir, sondear) se resalta 200 ms
    const firma = n.est + '|' + n.txt;
    if (anim && HOLO.listoPulso && (nuevo || (o.firma && o.firma !== firma) || (o.meta && o.meta.distanceToSquared(n.p) > 0.36))) o.pulso = ahora;
    o.firma = firma;
    Object.assign(o, { meta: n.p, txt: n.txt, est: n.est, w: n.w, h: n.h, d: n.d || Math.min(n.w, 1.0), plano: n.plano, vivo: true, ord: n.ord || 0, fijo: !!n.fijo, anillo: n.anillo || null, banda: n.banda || null, aspa: n.aspa || null, tallo: n.tallo || null });
  }
  HOLO.listoPulso = HOLO.mezcla > 0.9;
  const k = 1 - Math.exp(-dt * 7);
  for (const [key, o] of HOLO.nodos) {
    if (!vivos.has(key)) { o.vivo = false; o.esc -= dt * 4; if (o.esc <= 0 || dt < 0) { HOLO.nodos.delete(key); continue; } }
    else o.esc = dt < 0 ? 1 : Math.min(1, o.esc + dt * 4);
    o.pos.lerp(o.meta, dt < 0 ? 1 : k);
  }
  // Volcado
  const pos = HOLO.lineas.geometry.attributes.position.array, colA = HOLO.lineas.geometry.attributes.color.array;
  let s = 0, nb = 0, np = 0, ns = 0, nbar = 0;
  const seg = (a, b, c) => { if (s >= HOLO.MAXS) return; pos.set([a.x, a.y, a.z, b.x, b.y, b.z], s * 6); colA.set([c.r, c.g, c.b, c.r, c.g, c.b], s * 6); s++; };
  const barra = (a, b, r, c) => {
    if (nbar >= 240) return;
    _hv.subVectors(b, a); const l = _hv.length(); if (l < 0.01) return;
    _hq.setFromUnitVectors(_UP, _hv.normalize()); _hm.compose(a, _hq, _hs.set(r, l, r));
    HOLO.barras.setMatrixAt(nbar, _hm); HOLO.barras.setColorAt(nbar, c); nbar++;
  };
  const punta = (p, dir, c) => {
    if (np >= 160) return;
    _hq.setFromUnitVectors(_UP, dir.clone().negate()); _hm.compose(p, _hq, _hs.set(1, 1, 1));
    HOLO.puntas.setMatrixAt(np, _hm); HOLO.puntas.setColorAt(np, c); np++;
  };
  const W = S.anchoEsc || 800, H = S.altoEsc || 600, Z = zonaLibre(W, H), fov = 2 * Math.tan(THREE.MathUtils.degToRad(S.camara.fov / 2));
  const items = [];
  for (const o of HOLO.nodos.values()) {
    const c = cc(estH(o.est)), e = o.esc;
    if (o.est !== 'ptr' && o.plano && nb < 160) {
      _hm.compose(o.pos, _hq.identity(), _hs.set(o.w * e, o.h * e, o.d * e));
      HOLO.cajas.setMatrixAt(nb, _hm); HOLO.cajas.setColorAt(nb, c); nb++;
    }
    if (!o.txt) continue;
    _hv.copy(o.pos).project(S.camara);
    if (_hv.z > 1 || _hv.x < -1.2 || _hv.x > 1.2 || _hv.y < -1.2 || _hv.y > 1.2) continue;
    const est = o.est === 'act' ? 'act' : o.est === 'err' ? 'err' : o.est === 'dim' ? 'dim' : o.est === 'ptr' ? 'ptr' : 'holo';
    const t = texturaTexto(o.txt, est, o.ord);
    let px = clamp(H / 27, 14, 40) * (o.est === 'ptr' ? 0.82 : S.fase === 'D' ? 0.88 : 1) * e;
    if (o.pulso) { const k2 = (ahora - o.pulso) / 200; if (k2 < 1 && anim) { px *= 1 + 0.08 * Math.sin(Math.PI * k2); pulsos = true; } else o.pulso = 0; }
    items.push({ o, t, px, w: px * t.userData.aspecto, h: px, sx: (_hv.x * 0.5 + 0.5) * W, sy: (-_hv.y * 0.5 + 0.5) * H,
      rango: o.fijo ? -1 : o.est === 'act' || o.est === 'err' ? 0 : o.est === 'normal' ? 1 : o.est === 'ptr' ? (o.txt.length > 14 ? 4 : 2) : 3 });
  }
  // Sin solapes en pantalla: mismo x, desplazamiento vertical; recorte a la zona libre
  items.sort((a, b) => a.rango - b.rango);
  const puestos = [];
  for (const it of items) {
    // Ancla tapada por un panel del HUD: solo se recoloca lo activo y los punteros; el resto lo resume «… +N»
    if (it.rango === 1 || it.rango === 3) { if (it.sx < Z.x0 - 8 || it.sx > Z.x1 + 8 || it.sy < Z.y0 - 8 || it.sy > Z.y1 + 8) continue; }
    const g = 3, paso = it.h + g, x = clamp(it.sx - it.w / 2, Z.x0, Math.max(Z.x0, Z.x1 - it.w));
    const yA = (dy) => clamp(it.sy - it.h / 2 + dy, Z.y0, Math.max(Z.y0, Z.y1 - it.h));
    let r = null;
    const pasoX = it.w + g, cand = it.o.fijo ? [[0, 0]] : [[0, it.o.dy || 0], [0, 0], [0, -paso], [0, paso], [-pasoX, 0], [pasoX, 0], [0, -2 * paso], [0, 2 * paso], [-pasoX, -paso], [pasoX, -paso], [0, -3 * paso], [0, 3 * paso]];
    for (const [dx, dy] of cand) {
      const q = { x: it.o.fijo ? it.sx - it.w / 2 : clamp(x + dx, Z.x0, Math.max(Z.x0, Z.x1 - it.w)), y: it.o.fijo ? it.sy - it.h / 2 : yA(dy), w: it.w, h: it.h };
      if (!puestos.some((p2) => solapa(q, p2, g))) { r = q; it.o.dy = dy; break; }
    }
    if (!r) { if (it.rango >= 3) continue; r = { x, y: yA(0), w: it.w, h: it.h }; it.o.dy = 0; }
    puestos.push(r);
    if (ns >= HOLO.sprites.length) continue;
    const sp = HOLO.sprites[ns++];
    if (sp.material.map !== it.t) { sp.material.map = it.t; sp.material.needsUpdate = true; }
    const hw = it.px / H * fov;
    sp.scale.set(hw * it.t.userData.aspecto, hw, 1);
    sp.center.set(0.5 - (r.x + r.w / 2 - it.sx) / r.w, 0.5 + (r.y + r.h / 2 - it.sy) / r.h);
    sp.position.copy(it.o.pos);
    sp.material.opacity = it.o.esc; sp.visible = true;
  }
  for (let i = ns; i < HOLO.sprites.length; i++) HOLO.sprites[i].visible = false;
  HOLO.pantalla = HOLO.mezcla > 0.5 ? puestos : [];
  // Aristas: recta con flecha o arco (sondeo); la recién recorrida se ilumina
  const actuales = new Set();
  if (!HOLO.aPulso) HOLO.aPulso = new Map();
  for (const a of A) {
    const oa = HOLO.nodos.get(a.a), ob = HOLO.nodos.get(a.b);
    if (!oa || !ob) continue;
    const key = a.a + '>' + a.b;
    if (a.est === 'act') { actuales.add(key); if (anim && HOLO.listoPulso && HOLO.aAct && !HOLO.aAct.has(key)) HOLO.aPulso.set(key, ahora); }
    let brillo = 0; const tp = HOLO.aPulso.get(key);
    if (tp != null) { const k2 = (ahora - tp) / 450; if (k2 < 1) { brillo = 1 - k2; pulsos = true; } else HOLO.aPulso.delete(key); }
    _hc.set(a.est === 'act' ? '#1fae62' : a.est === 'dim' ? '#7d8a84' : a.est === 'err' ? '#c0553f' : '#0b6b3e');
    if (brillo) _hc.lerp(_hb, brillo);
    const rad = (a.est === 'act' ? 0.26 : 0.19) * (1 + brillo * 0.8);   // ronda 4: aristas con cuerpo, no líneas de 1 px
    if (a.arco) {
      const pa = oa.pos.clone().add(_hv.set(0, 0.42, 0)), pb = ob.pos.clone().add(_hv.set(0, 0.42, 0)), alto = 0.55 + 0.22 * pa.distanceTo(pb);
      let prev = pa.clone(); const cur = new THREE.Vector3();
      for (let i = 1; i <= 10; i++) {
        const u = i / 10; cur.lerpVectors(pa, pb, u).y += alto * 4 * u * (1 - u);
        seg(prev, cur, _hc); barra(prev, cur, rad * 0.6, _hc);
        if (i === 10) punta(cur, cur.clone().sub(prev).normalize(), _hc);
        prev.copy(cur);
      }
      continue;
    }
    _hv.subVectors(ob.pos, oa.pos); const len = _hv.length(); if (len < 0.01) continue;
    const dir = _hv.clone().normalize();
    const pa = oa.pos.clone().addScaledVector(dir, Math.min(len * 0.4, Math.abs(dir.x) > Math.abs(dir.y) ? oa.w * 0.5 : oa.h * 0.5 + 0.05));
    const pb = ob.pos.clone().addScaledVector(dir, -Math.min(len * 0.4, Math.abs(dir.x) > Math.abs(dir.y) ? ob.w * 0.5 + 0.05 : ob.h * 0.5 + 0.08));
    seg(pa, pb, _hc); barra(pa, pb, rad, _hc);
    if (a.flecha) punta(pb, dir, _hc);
  }
  HOLO.aAct = actuales;
  // Rejilla de G y círculo del foco
  if (S.fase === 'G' && S.M.rejillaSeg) { const c = cc('#dff3e7'); for (const [a, b] of S.M.rejillaSeg) if (s < HOLO.MAXS) seg(a, b, c); }
  for (const R of HOLO.rects || []) {
    const c = cc(R.est === 'act' ? HCOL.act : R.est === 'dim' ? '#8c9a93' : '#dff3e7'), y = R.est === 'act' ? 1.4 : 1.25;
    const a = new THREE.Vector3(R.a.x, y, R.a.z), b = new THREE.Vector3(R.b.x, y, R.a.z), c2 = new THREE.Vector3(R.b.x, y, R.b.z), d2 = new THREE.Vector3(R.a.x, y, R.b.z);
    seg(a, b, c); seg(b, c2, c); seg(c2, d2, c); seg(d2, a, c);
  }
  if ((S.fase === 'G' || HOLO.focoX) && (HOLO.focoX || S.D.foco)) {
    const r = HOLO.focoX ? HOLO.radioX : 0.5 * L.campo.ukm, c = cc(HCOL.act), f0 = HOLO.focoX || S.D.foco;
    for (let i = 0; i < 48; i++) { const a0 = i / 48 * Math.PI * 2, a1 = (i + 1) / 48 * Math.PI * 2; seg(new THREE.Vector3(f0.x + Math.cos(a0) * r, 1.3, f0.z + Math.sin(a0) * r), new THREE.Vector3(f0.x + Math.cos(a1) * r, 1.3, f0.z + Math.sin(a1) * r), c); }
  }
  // Piezas con profundidad: anillos, tubos por las tuberías, bandas y aspas de contaminado, cuentas que recorren el frente
  let na = 0, nt = 0, nbd = 0, ncu = 0;
  const tubo = (a, b, r, c) => {
    if (nt >= 320) return;
    _hv.subVectors(b, a); const l = _hv.length(); if (l < 0.01) return;
    _hq.setFromUnitVectors(_UP, _hv.normalize()); _hm.compose(a, _hq, _hs.set(r, l, r));
    HOLO.tubos.setMatrixAt(nt, _hm); HOLO.tubos.setColorAt(nt++, c);
  };
  for (const o of HOLO.nodos.values()) {
    const e = o.esc; if (e <= 0.01) continue;
    const c = cc(o.est === 'act' ? '#3ff09a' : o.est === 'err' ? '#ff6a4d' : o.est === 'dim' ? '#9aa8a1' : '#e9fff2');
    if (o.anillo && na < 64) { _hm.compose(o.anillo.p, _hq.identity(), _hs.set(o.anillo.r * e, 1, o.anillo.r * e)); HOLO.anillos.setMatrixAt(na, _hm); HOLO.anillos.setColorAt(na++, c); }
    if (o.tallo) tubo(o.tallo[0], o.tallo[1], 0.05, c);
    if (o.banda && nbd < 32) { _hm.compose(o.banda, _hq.identity(), _hs.set(e, 1, e)); HOLO.bandas.setMatrixAt(nbd, _hm); HOLO.bandas.setColorAt(nbd++, cc('#ff5a3c')); }
    if (o.aspa) {
      const rc = cc('#ff5a3c'), L2 = 1.55 * e;
      for (const sg of [1, -1]) tubo(_hs.set(o.aspa.x - L2, o.aspa.y, o.aspa.z - sg * L2).clone(), new THREE.Vector3(o.aspa.x + L2, o.aspa.y, o.aspa.z + sg * L2), 0.16, rc);
    }
  }
  const rutas = HOLO.rutas || [];
  rutas.forEach((ru, i) => {
    const c = cc(ru.est === 'act' ? '#3ff09a' : ru.est === 'err' ? '#ff6a4d' : '#a7b5ae'), r = ru.est === 'dim' ? 0.1 : 0.22;
    for (let j = 1; j < ru.pts.length; j++) tubo(ru.pts[j - 1], ru.pts[j], r, c);
    if (ru.cuenta && ncu < 24) {
      const u = anim ? ((ahora / 1000) * 0.4 + i * 0.29) % 1 : 0.5;
      puntoRuta(ru.pts, u, _hv); _hm.compose(_hv, _hq.identity(), _hs.set(1, 1, 1));
      HOLO.cuentas.setMatrixAt(ncu, _hm); HOLO.cuentas.setColorAt(ncu++, _hb); pulsos = pulsos || anim;
    }
  });
  for (const [im, n] of [[HOLO.anillos, na], [HOLO.tubos, nt], [HOLO.bandas, nbd], [HOLO.cuentas, ncu]]) { im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  HOLO.lineas.geometry.setDrawRange(0, s * 2);
  HOLO.lineas.geometry.attributes.position.needsUpdate = true; HOLO.lineas.geometry.attributes.color.needsUpdate = true;
  HOLO.cajas.count = nb; HOLO.cajas.instanceMatrix.needsUpdate = true; if (HOLO.cajas.instanceColor) HOLO.cajas.instanceColor.needsUpdate = true;
  HOLO.barras.count = nbar; HOLO.barras.instanceMatrix.needsUpdate = true; if (HOLO.barras.instanceColor) HOLO.barras.instanceColor.needsUpdate = true;
  HOLO.puntas.count = np; HOLO.puntas.instanceMatrix.needsUpdate = true; if (HOLO.puntas.instanceColor) HOLO.puntas.instanceColor.needsUpdate = true;
  let mueve = pulsos;
  if (!mueve) for (const o of HOLO.nodos.values()) if (o.pos.distanceToSquared(o.meta) > 0.0004 || (o.vivo ? o.esc < 1 : true)) { mueve = true; break; }
  return mueve;
}

/* ================================================================== */
/* Etiquetas HTML: prioridad, máximo visible y sin solapes             */
/* ================================================================== */
const ETQ = new Map();
function etiqueta(clave, texto, pos, o) {
  if (!S.ui) return;
  o = o || {};
  let e = ETQ.get(clave);
  if (!e) {
    if (ETQ.size > 40) return;
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    S.ui.capa.appendChild(el);
    e = { el, txt: null };
    ETQ.set(clave, e);
  }
  const cl = 'e3d-etq ' + (o.clase || '');
  if (e.el.className !== cl) { e.el.className = cl; e.txt = null; }
  if (e.txt !== texto) {
    e.el.innerHTML = escHTML(texto).replace(/(\d[\d.,:]*(?:\s?%|\.º)?)/g, '<span class="e3d-n">$1</span>');
    e.txt = texto; e.w = 0;
  }
  e.pos = pos; e.prio = o.prio || 2; e.soloRayos = !!o.soloRayos; e.sinRayos = !!o.sinRayos;
  e.hasta = o.seg ? performance.now() + (o.seg * 1000) / Math.sqrt(S.vel) : (o.hasta || 0);
  e.t = performance.now();
  S.sucio = true;
}
function quitarEtiqueta(clave) { const e = ETQ.get(clave); if (e) { e.el.remove(); ETQ.delete(clave); } }
function purgarTemporales() { for (const [k, e] of ETQ) if (e.hasta) { e.el.remove(); ETQ.delete(k); } }
function limpiarEtiquetas() { for (const e of ETQ.values()) e.el.remove(); ETQ.clear(); }
const _p = new THREE.Vector3();
function moverEtiquetas(ahora, w, h) {
  const cand = [];
  for (const [k, e] of ETQ) {
    if (e.hasta && ahora > e.hasta) { e.el.remove(); ETQ.delete(k); continue; }
    if ((e.soloRayos && !HOLO.activo) || (e.sinRayos && HOLO.activo)) { e.el.style.display = 'none'; continue; }
    const p = typeof e.pos === 'function' ? e.pos() : e.pos;
    _p.copy(p).project(S.camara);
    if (_p.z > 1 || _p.x < -1.05 || _p.x > 1.05 || _p.y < -1.05 || _p.y > 1.05) { e.el.style.display = 'none'; continue; }
    e.x = (_p.x * 0.5 + 0.5) * w; e.y = (-_p.y * 0.5 + 0.5) * h;
    cand.push(e);
  }
  cand.sort((a, b) => b.prio - a.prio || b.t - a.t);
  const max = S.modo === 'mapa' ? 0 : (w < 520 || S.movil ? 3 : 5), puestos = [], Z = zonaLibre(w, h);
  const placas = HOLO.mezcla > 0.5 ? (HOLO.pantalla || []) : [];
  let n = 0;
  for (const e of cand) {
    if (n >= max) { e.el.style.display = 'none'; continue; }
    if (!e.w) { e.el.style.display = ''; e.w = e.el.offsetWidth; e.h = e.el.offsetHeight; }
    let ok = false, x = clamp(e.x - e.w / 2, Z.x0, Math.max(Z.x0, Z.x1 - e.w)), y = e.y - e.h;
    for (const dy of [0, -(e.h + 4), e.h + 4, -2 * (e.h + 4), 2 * (e.h + 4), -3 * (e.h + 4)]) {
      const r = { x, y: clamp(y + dy, Z.y0, Math.max(Z.y0, Z.y1 - e.h)), w: e.w, h: e.h };
      if (!puestos.some((q) => solapa(r, q, 4)) && !placas.some((q) => solapa(r, q, 3))) { puestos.push(r); y = r.y; ok = true; n++; break; }
    }
    if (!ok) { e.el.style.display = 'none'; continue; }
    e.el.style.display = '';
    e.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }
}

/* Etiquetas vivas de cada fase (como mucho unas pocas, agrupadas) */
function etiquetasVivas() {
  const f = S.fase, D = S.D, todo = f === 'final';
  if (S.modo === 'mapa') return;
  if (f === 'C' || todo) {
    D.colas.forEach((cola, q) => {
      const nombre = D.separada ? (q ? 'Cola de suelo' : 'Cola de vuelo') : D.porVariedad ? (q ? 'Cola royal' : 'Cola picual') : 'Cola';
      const nq = nodosColaRitmo(q).length;
      etiqueta('cola' + q, nq ? `${nombre}: ${nq} ${nq === 1 ? 'tractor' : 'tractores'}` : `${nombre}: vacía`, slotCola(q, 0).add(new THREE.Vector3(-2, 4.4, 0)), { clase: nq > 4 ? 'e3d-etq--error' : '', prio: 5 });
    });
    etiqueta('patio', `Patio en ${D.patio}: ${D.montones.length} montones${D.degradados ? ' · ' + D.degradados + ' degradados' : ''}`, new THREE.Vector3(L.patio.x + 5, 3.4, L.patio.z + 7), { clase: D.degradados ? 'e3d-etq--error' : 'e3d-etq--sec', prio: 4 });
  }
  if (f === 'D' || todo) {
    const u = D.ultimaMolienda;
    etiqueta('tolvas', `Tolvas: ${D.molidos} ${f === 'D' ? 'partidas molidas' : 'lotes molidos'}${u ? ' · última ' + corto(u.id) + ' (' + u.origen + ')' : ''}`, new THREE.Vector3(19, 6.4, 5.8), { clase: '', prio: todo ? 3 : 5 });
    if (f === 'D' && D.litros) etiqueta('litros', `${fmt.format(Math.round(D.litros))} L a depósitos`, new THREE.Vector3(L.dep.x0 - 3, 4, 3), { clase: 'e3d-etq--sec', prio: 2, sinRayos: true });
  }
  if (f === 'F') {
    etiqueta('cerrados', `${D.cierres} cerrados · ${D.contamCerrados} contaminados${D.escapes ? ' · ' + D.escapes + ' escapan' : ''}`, new THREE.Vector3(77, 0.5, 14.6), { clase: D.escapes ? 'e3d-etq--error' : '', prio: 4 });
  }
  if (f === 'G') etiqueta('gtot', `Focos ${D.focos.length ? D.focosATiempo + ' de ' + D.focos.length + ' a tiempo' : 'pendientes'} · ${D.parDentro} parcelas a < 500 m`, new THREE.Vector3(-91, 4, -28), { clase: '', prio: 4 });
  if (f === 'H' || todo) {
    etiqueta('arch', `Archivo: ${fmt.format(D.accesos)} accesos${D.consultasH ? ' · ' + fmt1.format(D.accesos / D.consultasH) + ' por consulta' : ''}`, new THREE.Vector3(L.archivo.x, todo ? 7.8 : 0, L.archivo.z + (todo ? 0 : 12)), { prio: todo ? 2 : 5 });
    if (D.palets.length) etiqueta('muelle', `Muelle: ${D.palets.length} palés`, new THREE.Vector3(L.muelle.x - 2, 5, L.muelle.z + 11), { clase: 'e3d-etq--sec', prio: 2 });
  }
}

/* ================================================================== */
/* Pantalla de registro (A y B)                                        */
/* ================================================================== */
function dibujarPantalla() {
  const Pn = S.M.pantalla, Dd = S.D;
  /* En A y B mira a su cámara, junto a la cola; en el resto se arrima a la báscula y se pone de frente */
  const ab = S.fase === 'A' || S.fase === 'B', px = L.recepX + (ab ? 0 : 3.4);
  Pn.mallas.forEach((m) => { m.position.x = px; m.rotation.y = ab ? -0.4 : 0.1; }); Pn.post.forEach((m, i) => { const s = i ? 4.4 : -4.4; m.position.x = px + s + (ab ? 0.15 : 0); m.position.z = ab ? -4.95 + s * 0.42 : -4.9 - s * 0.1; });
  const firma = `${S.fase}|${Math.floor(S.simT)}|${Dd.pesados}|${Dd.molidos}|${Dd.montones.length}|${Dd.colas.map((q) => q.length).join(',')}`;
  if (firma !== Pn.firma) { Pn.firma = firma; Pn.sucia = true; }
  if (!Pn.sucia) return;
  // Como mucho cuatro veces por segundo: subir el cartel a la tarjeta en cada cuadro dejaba el juego a 25 imágenes por segundo
  const ya = performance.now(); if (Pn.t && ya - Pn.t < 250) return; Pn.t = ya;
  Pn.sucia = false;
  const c = Pn.ctx, W = 640, H = 360, D = S.D, R = D.reg;
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
  c.fillStyle = P.uja; c.fillRect(0, 0, W, 46);
  c.fillStyle = '#ffffff'; c.font = '600 30px "Source Sans 3", "Segoe UI", Arial, sans-serif';
  c.fillText(S.fase === 'A' ? 'El Orden · ' + (({ insercion: 'inserción y binaria', mezcla: 'mezcla y binaria' })[decFase('A').metodo] || 'búsqueda lineal') : S.fase === 'B' ? 'Registro de lotes · El Orden' : 'Patio y molienda', 18, 33);
  c.textAlign = 'right'; c.fillText(hhmm(S.simT), W - 18, 31); c.textAlign = 'left';
  c.font = '18px "JetBrains Mono", Consolas, monospace';
  let y = 74; const qR = cuentaRitmo('tu', uRitmo()), zR = cuentaRitmo('ref', uRitmo());
  if (S.fase === 'A' || S.fase === 'B') {
    c.font = '700 40px "Source Sans 3", "Segoe UI", Arial, sans-serif'; c.fillStyle = qR.cola > 4 ? P.error : P.tinta;
    c.fillText(`${RITMO.nombre[S.fase]} ${qR.at} · En cola ${qR.cola} · ${fmt1.format(qR.min)} min`, 18, 96, W - 36);
    if (D.rit && D.rit.R.hay) { c.fillStyle = P.uja; c.font = '700 36px "Source Sans 3", "Segoe UI", Arial, sans-serif'; c.fillText(`Referencia ${zR.at} · ${zR.cola} en cola`, 18, 140); y = 196; } else y = 158;
    c.fillStyle = P.tinta; c.fillRect(18, y - 42, W - 36, 2.5); c.font = '600 34px "Source Sans 3", "Segoe UI", Arial, sans-serif';
  }
  if (S.fase !== 'A' && S.fase !== 'B') {
    /* Dos datos grandes: los de la cola ya los da el marcador */
    const FU = '"Source Sans 3", "Segoe UI", Arial, sans-serif';
    [['en el patio', D.montones.length], ['molidos', D.molidos]].forEach(([k, v], i) => {
      const yy = 180 + i * 142; c.fillStyle = P.tinta; c.font = '700 132px "JetBrains Mono", Consolas, monospace'; c.textAlign = 'right'; c.fillText(String(v), 270, yy);
      c.font = '600 62px ' + FU; c.textAlign = 'left'; c.fillStyle = '#4a4f4c'; c.fillText(k, 300, yy - 8);
    });
    Pn.tex.needsUpdate = true; return;
  }
  if (S.fase === 'B') {
    const celdas = R.est === 'lista' ? Math.min(R.n, 24) : 24, lado = 21, porFila = 24;
    const nombre = R.est === 'estatico' ? `Vector estático · cap. ${fmt.format(R.cap)}` : R.est === 'lista' ? 'Lista enlazada' : `Vector ${R.est === 'k' ? '+' + R.k : '×2'} · cap. ${fmt.format(R.cap)}`;
    c.fillStyle = P.tinta; c.fillText(`${nombre} · ${fmt.format(R.n)} lotes`, 18, y, W - 36); y += 18;
    const ocup = R.est === 'lista' ? celdas : Math.round(celdas * Math.min(1, R.n / Math.max(1, R.cap)));
    for (let i = 0; i < celdas; i++) {
      const x = 18 + (i % porFila) * (lado + 4), yy = y + Math.floor(i / porFila) * (lado + 4);
      c.fillStyle = P.tinta; c.strokeStyle = P.tinta; c.lineWidth = 2;
      if (i < ocup) c.fillRect(x, yy, lado, lado); else c.strokeRect(x + 0.75, yy + 0.75, lado - 1.5, lado - 1.5);
    }
    y += Math.ceil(celdas / porFila) * (lado + 4) + 34;
    c.fillStyle = R.perdidos ? P.error : P.tinta; c.fillText(`Realojos ${R.realojos} · Perdidos ${R.perdidos}`, 18, y); y += 46;
  }
  for (const l of R.lineas.slice(-(Math.max(1, Math.floor((H - 8 - y) / 46) + 1)))) {
    c.fillStyle = l.mala ? P.error : P.tinta;
    c.fillText(l.texto, 18, y, W - 36);
    y += 46;
  }
  Pn.tex.needsUpdate = true;
}

/* ================================================================== */
/* Decisiones que cambian la maqueta                                   */
/* ================================================================== */
function configurarMaqueta(animado) {
  const M = S.M, D = S.D;
  M.basculas.forEach((g, b) => {
    const sA = b < D.nB ? 1 : 0, zA = b < D.nB ? basculaZ(b) : (g.position.z || 7);
    if (animado && !S.reducido) {
      g.userData = { sDe: g.visible ? g.scale.x : 0, sA, zDe: g.visible ? g.position.z : zA, zA, t0: performance.now() };
      if (!g.visible) { g.position.set(L.basculaX, 0, zA); g.scale.setScalar(0.001); g.visible = true; }
    } else { g.userData = {}; g.visible = sA === 1; g.scale.setScalar(1); g.position.set(L.basculaX, 0, zA); }
  });
  // Rejilla de la malla o del quadtree (fase G)
  const dG = decFase('G'), ver = S.fase === 'G' || (S.fase === 'final' && dG.metodo);
  if (M.rejilla) { S.escena.remove(M.rejilla); M.rejilla.geometry.dispose(); M.rejilla.material.dispose(); M.rejilla = null; }
  M.rejillaSeg = null;
  const met = dG.metodo || dG.indice || 'malla';
  if (ver && met !== 'exhaustiva') {
    const segs = [], x0 = L.campo.x0, z0 = L.campo.z0, W = L.campo.w, Dd = L.campo.d, y = 0.25;
    const seg = (a, b, c2, d2) => segs.push([new THREE.Vector3(a, y, b), new THREE.Vector3(c2, y, d2)]);
    seg(x0, z0, x0 + W, z0); seg(x0, z0 + Dd, x0 + W, z0 + Dd); seg(x0, z0, x0, z0 + Dd); seg(x0 + W, z0, x0 + W, z0 + Dd);
    if (met === 'quadtree') {
      const cap = clamp(parseInt(dG.capacidad, 10) || 4, 1, 256), centros = Array.from({ length: NPAR }, (_, k) => posParcela(k));
      const div = (x, z, w, d, lista, prof) => {
        if (lista.length <= cap || prof > 6) return;
        const hw = w / 2, hd = d / 2;
        seg(x + hw, z, x + hw, z + d); seg(x, z + hd, x + w, z + hd);
        for (const [ox, oz] of [[0, 0], [hw, 0], [0, hd], [hw, hd]]) div(x + ox, z + oz, hw, hd, lista.filter((p) => p.x >= x + ox && p.x < x + ox + hw && p.z >= z + oz && p.z < z + oz + hd), prof + 1);
      };
      div(x0, z0, W, Dd, centros, 0);
    } else {
      const cel = clamp((parseFloat(dG.celda) || 500) / 1000 * L.campo.ukm, 0.8, 40);
      for (let x = x0 + cel; x < x0 + W - 0.01; x += cel) seg(x, z0, x, z0 + Dd);
      for (let z = z0 + cel; z < z0 + Dd - 0.01; z += cel) seg(x0, z, x0 + W, z);
    }
    M.rejillaSeg = segs.slice(0, 600);
    /* Listones claros: una línea de un píxel se perdía entre los olivos */
    const g = mergeGeometries(M.rejillaSeg.map(([a, b]) => caja3(Math.abs(b.x - a.x) + 0.16, 0.1, Math.abs(b.z - a.z) + 0.16, (a.x + b.x) / 2, 0.75, (a.z + b.z) / 2)));
    M.rejilla = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#fff6df' })); S.escena.add(M.rejilla);
  }
  // Tubería general nave → explanada de depósitos
  const gen = [[new THREE.Vector3(L.nave.x + L.nave.w / 2, 1.2, 3), new THREE.Vector3(L.dep.x0 - 2.5, 1.2, 3)],
    [new THREE.Vector3(L.dep.x0 - 2.5, 1.2, -1.1), new THREE.Vector3(L.dep.x0 - 2.5, 1.2, 12.9)],
    [new THREE.Vector3(L.nave.x - 2, 0.6, 14.2), new THREE.Vector3(L.nave.x - 2, 0.6, 20)]];
  gen.forEach(([a, b], i) => { tuboEntre(M.general, i, a, b, 1); M.general.setColorAt(i, cc('#c9ced0')); });
  M.general.count = gen.length; M.general.instanceMatrix.needsUpdate = true; M.general.instanceColor.needsUpdate = true;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function tuboEntre(im, i, a, b, grosor) {
  _d.subVectors(b, a); const len = _d.length();
  _q.setFromUnitVectors(_up, _d.normalize());
  _m.compose(a, _q, _s.set(grosor, len, grosor));
  im.setMatrixAt(i, _m);
}

/* ================================================================== */
/* Avance del tiempo y animación                                       */
/* ================================================================== */
function reiniciarDia() {
  limpiarEtiquetas();
  HOLO.nodos.clear();
  S.D = nuevoEstado();
  S.simT = S.t0; S.idx = 0; S.fin = false; S.ultimoTick = -1; S.opsIdx = null; S.trIdx = {};
  configurarMaqueta();
  planRitmo();
  iniciarHeap();
  S.M.pantalla.sucia = true;
}
function avanzarEventos(hasta, inst) {
  while (S.idx < S.eventos.length && S.eventos[S.idx].t <= hasta) { aplicar(S.eventos[S.idx], inst); S.idx++; }
}
function moverHacia(obj, dt, vel) {
  if (!obj.ruta || !obj.ruta.length) return true;
  const objetivo = obj.ruta[0];
  _d.subVectors(objetivo, obj.pos);
  const dist = _d.length(), paso = vel * dt;
  if (dist <= paso || dist < 0.01) { obj.recorrido = (obj.recorrido || 0) + dist; obj.pos.copy(objetivo); obj.ruta.shift(); return obj.ruta.length === 0; }
  if (obj.head !== undefined && (Math.abs(_d.x) + Math.abs(_d.z)) > 0.05) {
    const h = Math.atan2(-_d.z, _d.x);
    let dh = h - obj.head; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    obj.head += dh * Math.min(1, dt * 8);
  }
  obj.pos.addScaledVector(_d, paso / dist);
  obj.recorrido = (obj.recorrido || 0) + paso;
  obj.mueve = true;
  return false;
}
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fx = new THREE.Vector3(1, 0, 0);
function flujo(pts, n, malo) {
  const D = S.D; if (D.flujos.length > 14) D.flujos.shift();
  const tramos = []; let len = 0;
  for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); tramos.push(l); len += l; }
  D.flujos.push({ pts, tramos, len, s: 0, n, malo });
}
function puntoEn(f, d, out) {
  for (let i = 0; i < f.tramos.length; i++) {
    if (d <= f.tramos[i] || i === f.tramos.length - 1) return out.lerpVectors(f.pts[i], f.pts[i + 1], clamp(d / f.tramos[i], 0, 1));
    d -= f.tramos[i];
  }
  return out;
}
function soltarAceituna(tol) {
  const D = S.D, [x, z] = L.tolvas[tol];
  for (let i = 0; i < 22 && D.particulas.length < 180; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 1.1;
    D.particulas.push({ pos: new THREE.Vector3(x + Math.cos(a) * r, 5.6 + Math.random() * 1.6, z + Math.sin(a) * r), vel: new THREE.Vector3(0, -Math.random() * 2, 0), cx: x, cz: z });
  }
}
function animar(dt) {
  const D = S.D, vel = S.vel, sv = Math.sqrt(vel);
  animarRitmo(dt);
  for (const tr of D.transitos.slice()) {
    if (moverHacia(tr, dt, 12 * sv)) {
      D.transitos.splice(D.transitos.indexOf(tr), 1);
      D.pulso = D.pulso || [0, 0, 0, 0]; D.pulso[tr.tol] = 1;
      soltarAceituna(tr.tol);
    }
  }
  for (let i = D.particulas.length - 1; i >= 0; i--) {
    const p = D.particulas[i];
    p.vel.y -= 4.9 * vel * dt;
    p.pos.addScaledVector(p.vel, dt * sv);
    p.pos.x += (p.cx - p.pos.x) * Math.min(1, dt * 2.5 * sv);
    p.pos.z += (p.cz - p.pos.z) * Math.min(1, dt * 2.5 * sv);
    if (p.pos.y < (p.piso || 3.0)) D.particulas.splice(i, 1);
  }
  for (let i = D.flujos.length - 1; i >= 0; i--) { const f = D.flujos[i]; f.s += dt * 9 * sv; if (f.s - f.n * 1.1 > f.len) D.flujos.splice(i, 1); }
  for (let i = D.polvo.length - 1; i >= 0; i--) { const p = D.polvo[i]; p.vida += dt; p.pos.y += dt * 0.5; if (p.vida > p.max) D.polvo.splice(i, 1); }
  // Humo de las chimeneas (vive con el bucle)
  if (!S.reducido) {
    D.humoT = (D.humoT || 0) - dt;
    if (D.humoT <= 0 && D.humo.length < (S.movil ? 30 : 70)) {
      D.humoT = 0.28;
      for (const c of S.M.chimeneas) D.humo.push({ pos: c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4)), vida: 0, max: 5 + Math.random() * 2 });
      if (S.M.vapor && D.humo.length < (S.movil ? 38 : 88)) D.humo.push({ pos: S.M.vapor.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5)), vida: 0, max: 2.2 + Math.random(), vapor: true });
    }
  }
  for (let i = D.humo.length - 1; i >= 0; i--) { const p = D.humo[i]; p.vida += dt; p.pos.y += dt * (p.vapor ? 1.9 : 1.3); p.pos.x += dt * 0.55; if (p.vida > p.max) D.humo.splice(i, 1); }
  for (const m of D.montones) if (m.ap < 1) m.ap = Math.min(1, m.ap + dt * 3 * sv);
  for (const b of D.bot) { if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * sv * 0.8); if (b.sondeo > 0) b.sondeo = Math.max(0, b.sondeo - dt * sv); }
  for (const p of D.par) if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * sv);
  for (const c of D.caj) if (c.flash > 0) c.flash = Math.max(0, c.flash - dt * sv * 0.7);
  for (const dep of D.dep) dep.nivel += (dep.meta - dep.nivel) * Math.min(1, dt * 3);
  for (const pl of D.palets) moverHacia(pl, dt, 6 * sv);   // ronda 2: a paso de carretilla
  if (D.general) D.general = Math.max(0, D.general - dt * sv * 1.5);
  if (D.pulso) for (let i = 0; i < 4; i++) D.pulso[i] = Math.max(0, D.pulso[i] - dt * sv * 2);
}
function asentar() {
  const D = S.D;
  animarRitmo(0);
  D.transitos.length = 0; D.particulas.length = 0; D.flujos.length = 0; D.polvo.length = 0;
  for (const pl of D.palets) { if (pl.ruta.length) pl.pos.copy(pl.ruta[pl.ruta.length - 1]); pl.ruta = []; }
  for (const m of D.montones) m.ap = 1;
  for (const dep of D.dep) dep.nivel = dep.meta;
  for (const b of D.bot) { b.flash = 0; b.sondeo = 0; }
  if (D.botActual >= 0) D.bot[D.botActual].flash = 1;
  for (const p of D.par) p.flash = 0;
  for (const c of D.caj) c.flash = 0;
  D.general = 0; D.pulso = null;
}

/* ================================================================== */
/* Volcado a las mallas instanciadas                                   */
/* ================================================================== */
const _c = new THREE.Color();
const _mw = new THREE.Matrix4(), _ml = new THREE.Matrix4(), _qr = new THREE.Quaternion(), _v2 = new THREE.Vector3();
const _ejeX = new THREE.Vector3(1, 0, 0), _ejeZ = new THREE.Vector3(0, 0, 1);
const RUEDAS = [[0.55, 0.78, 0.84, 0.78, 0.42], [0.55, 0.78, -0.84, 0.78, 0.42], [2.2, 0.46, 0.76, 0.46, 0.3], [2.2, 0.46, -0.76, 0.46, 0.3], [-1.95, 0.52, 1.12, 0.52, 0.3], [-1.95, 0.52, -1.12, 0.52, 0.3]];
function marcar(...ims) { for (const im of ims) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } }

function volcar() {
  const M = S.M, D = S.D;
  // Tractores
  let n = 0, nP = 0, nL = 0;
  const quat = new THREE.Quaternion();
  if (M.kt) volcarTractoresKenney(D.tractores);
  else for (const t of D.tractores) {
    const rec = t.recorrido || 0;
    quat.setFromAxisAngle(_up, t.head).multiply(_qr.setFromAxisAngle(_ejeX, Math.sin(rec * 1.7) * 0.035));
    _m.compose(_v.copy(t.pos).setY(Math.abs(Math.sin(rec * 2.3)) * 0.05), quat, _s.set(1, 1, 1));
    M.tCuerpo.setMatrixAt(n, _m); M.tCab.setMatrixAt(n, _m); M.tTecho.setMatrixAt(n, _m); M.tRem.setMatrixAt(n, _m);
    if (t.tipo === 'suelo') M.tPlana.setMatrixAt(nL++, _m); else M.tPico.setMatrixAt(nP++, _m);
    for (let w = 0; w < 6; w++) {
      const [x, y, z, rr, ww] = RUEDAS[w];
      _ml.compose(_v2.set(x, y, z), _qr.setFromAxisAngle(_ejeZ, -rec / rr), _s.set(rr, rr, ww));
      _mw.multiplyMatrices(_m, _ml); M.tRueda.setMatrixAt(n * 6 + w, _mw);
    }
    n++;
  }
  if (!M.kt) {
    M.tCuerpo.count = M.tCab.count = M.tTecho.count = M.tRem.count = n; M.tRueda.count = n * 6; M.tPico.count = nP; M.tPlana.count = nL;
    marcar(M.tCuerpo, M.tCab, M.tTecho, M.tRem, M.tRueda, M.tPico, M.tPlana);
  }

  // Montones
  let degr = 0;
  D.montones.forEach((m, i) => {
    if (i >= 64) return;
    const p = posMonton(m, i), dg = degradacion(m);
    if (dg >= 1) degr++;
    const ap = suave(m.ap), hy = p.h * (dg >= 1 ? 0.62 : 1) * ap, rr = p.r * (dg >= 1 ? 1.12 : 1);
    _m.compose(_v.set(p.x, p.y + (1 - ap) * 2.5, p.z), _q.setFromAxisAngle(_up, i * 1.3), _s.set(rr * 1.08, Math.max(0.01, hy * 1.4), rr * 1.08));
    M.montones.setMatrixAt(i, _m);
    _c.copy(cc(m.tipo === 'suelo' ? '#7a6148' : '#5b4468')).lerp(cc(P.degradado), dg);
    M.montones.setColorAt(i, _c);
    volcarAceitunasMonton(i, p.x, p.y + (1 - ap) * 2.5, p.z, rr * 1.08, Math.max(0.01, hy * 1.4), m.tipo, dg);
  });
  if (M.monAc) { M.monAc.im.count = Math.min(64, D.montones.length) * M.monAc.por; marcar(M.monAc.im); }
  D.degradados = degr;
  M.montones.count = Math.min(64, D.montones.length); marcar(M.montones);

  // Lotes en tránsito y tolvas
  let nc = 0, nl = 0;
  for (const tr of D.transitos) { _m.compose(tr.pos, _q.identity(), _s.set(1, 1, 1)); if (tr.forma === 'losa') M.trLosa.setMatrixAt(nl++, _m); else M.trCubo.setMatrixAt(nc++, _m); }
  M.trCubo.count = nc; M.trLosa.count = nl; marcar(M.trCubo, M.trLosa);
  M.tolvas.forEach((g, i) => { const p = D.pulso ? D.pulso[i] : 0; const vb = S.reducido ? 0 : Math.sin(U_TIEMPO.value * 38 + i) * 0.012 * (0.3 + p); g.scale.set(1 + p * 0.12 + vb, 1 - vb, 1 + p * 0.12 - vb); });

  // Botellas
  for (let k = 0; k < NBOT; k++) {
    const b = D.bot[k], p = posBotella(k), s = b.flash > 0 ? 1.3 : b.vista ? 1.15 : b.sondeo > 0 ? 1.08 : 1;
    _m.compose(p, _q.identity(), _s.set(s, s, s)); M.botellas.setMatrixAt(k, _m);
    M.botellas.setColorAt(k, cc(b.cerrada ? '#c98f80' : b.flash > 0 ? P.uja2 : b.sondeo > 0 ? '#ece8dc' : b.vista ? P.ujaClaro : P.botella));
  }
  marcar(M.botellas);
  if (D.botActual >= 0 && D.bot[D.botActual].flash > 0) M.aroBot.position.copy(posBotella(D.botActual)).add(_v.set(0, 1.55, 0)); else M.aroBot.position.y = -50;

  // Depósitos
  let na = 0, nx = 0, nf = 0;
  for (let k = 0; k < NDEP; k++) {
    const dep = D.dep[k], p = posDeposito(k);
    _m.makeTranslation(p.x, 0, p.z);
    M.depCuerpo.setMatrixAt(k, _m); M.depTecho.setMatrixAt(k, _m); M.depPata.setMatrixAt(k, _m);
    const c = dep.bloq ? '#d9a092' : dep.orden ? '#c4e0cc' : '#ffffff';
    M.depCuerpo.setColorAt(k, cc(c)); M.depTecho.setColorAt(k, cc(c));
    _m.compose(_v.set(p.x + Math.sin(0.5) * 1.53, 0.4, p.z + Math.cos(0.5) * 1.53), _q.identity(), _s.set(1, Math.max(0.02, dep.nivel * 5.6), 1)); M.depNivel.setMatrixAt(k, _m);
    _m.makeTranslation(p.x, 0.3 + dep.nivel * 5.8, p.z); M.depBanda.setMatrixAt(k, _m);
    dep.cae = dep.orden || dep.bloq ? lerp(dep.cae == null ? 5 : dep.cae, 0, S.reducido ? 1 : 0.12) : 5; const cy = dep.cae;
    if (dep.orden) { _m.makeTranslation(p.x, 7.3 + cy, p.z); M.aros.setMatrixAt(na++, _m); }
    if (dep.bloq) for (const s of [-1, 1]) { _q.setFromAxisAngle(_up, s * Math.PI / 4); _m.compose(_v.set(p.x, 7.45 + cy, p.z), _q, _s.set(1, 1, 1)); M.aspas.setMatrixAt(nx++, _m); }
    if (dep.foco) { _m.makeTranslation(p.x, 8.4 + cy + (S.reducido ? 0 : Math.sin(U_TIEMPO.value * 2.5 + k) * 0.2), p.z); M.focos.setMatrixAt(nf++, _m); }
  }
  const holoV = HOLO.mezcla > 0.5;
  M.aros.count = holoV ? 0 : na; M.aspas.count = holoV ? 0 : nx; M.focos.count = holoV ? 0 : nf;
  marcar(M.depCuerpo, M.depTecho, M.depPata, M.depNivel, M.depBanda, M.aros, M.aspas, M.focos);
  numerosDeposito();

  // Tuberías entre depósitos
  let nt = 0, nv = 0;
  const pintar = (a, b, est) => {
    if (nt >= 64) return;
    const pa = posDeposito(a).setY(0.7), pb = posDeposito(b).setY(0.7);
    tuboEntre(M.tubos, nt, pa, pb, est === 'visitada' ? 1.5 : 1);
    M.tubos.setColorAt(nt++, cc(est === 'visitada' ? P.uja2 : est === 'cerrada' ? '#8a8f8c' : '#c9ced0'));
    if (est === 'cerrada' && nv < 32) { _m.makeTranslation((pa.x + pb.x) / 2, 0.7, (pa.z + pb.z) / 2); M.valvulas.setMatrixAt(nv++, _m); }
  };
  const vistas = new Set();
  for (const [a, b] of ARISTAS_DEP) {
    const k = claveArista(a, b); vistas.add(k);
    let ar = D.aristas.get(k);
    if (!ar && D.dep[a].bloq && D.dep[b].bloq && S.fase === 'F') ar = { est: 'cerrada' };
    pintar(a, b, ar ? ar.est : '');
  }
  for (const [k, ar] of D.aristas) if (!vistas.has(k)) pintar(ar.a, ar.b, ar.est);
  M.tubos.count = nt; M.valvulas.count = nv; marcar(M.tubos, M.valvulas);
  for (let i = 0; i < 2; i++) M.general.setColorAt(i, cc(D.general > 0 ? P.aceite : '#c9ced0'));
  marcar(M.general);

  // Parcelas, banderas y focos de repilo
  let nb = 0;
  for (let k = 0; k < NPAR; k++) {
    const p = D.par[k], pos = posParcela(k), alto = p.dentro ? 4 : p.ex ? 2.4 : 1;
    _m.compose(_v.set(pos.x, 0.08 * alto, pos.z), _q.identity(), _s.set(1, alto, 1)); M.parcelas.setMatrixAt(k, _m);
    M.parcelas.setColorAt(k, cc(p.flash > 0 ? P.uja2 : p.dentro ? '#5fc795' : p.ex ? P.parcelaEx : P.parcela));
    if (p.dentro) { _m.makeTranslation(pos.x - 0.7, 0.6, pos.z + 0.5); M.astas.setMatrixAt(nb, _m); M.banderas.setMatrixAt(nb, _m); nb++; }
  }
  M.astas.count = M.banderas.count = nb;
  const verG = S.fase === 'G' || S.fase === 'final';
  let npn = 0;
  D.focos.forEach((fo, i) => {
    if (!verG) return;
    _m.makeTranslation(fo.p.x, 0, fo.p.z); M.pines.setMatrixAt(npn++, _m);
    const c = M.circulos[i]; c.visible = true; c.position.set(fo.p.x, 0.35, fo.p.z); c.scale.setScalar(0.5 * L.campo.ukm);
    c.material.color.copy(cc(fo.ok ? P.uja : P.error));
  });
  for (let i = verG ? D.focos.length : 0; i < M.circulos.length; i++) M.circulos[i].visible = false;
  if (verG && !D.focos.length && D.foco) { _m.makeTranslation(D.foco.x, 0, D.foco.z); M.pines.setMatrixAt(npn++, _m); }
  M.pines.count = npn;
  marcar(M.parcelas, M.astas, M.banderas, M.pines);

  // Cajones del archivo y palés
  for (let k = 0; k < NCAJ; k++) {
    const c = D.caj[k], pos = posCajon(k), sale = c.flash > 0 ? 0.9 * c.flash + 0.3 : c.acc ? 0.3 : 0;
    _m.makeTranslation(pos.x, pos.y, pos.z + sale); M.cajones.setMatrixAt(k, _m);
    M.cajones.setColorAt(k, cc(c.flash > 0 ? P.uja2 : c.acc ? P.ujaClaro : P.cajon));
  }
  marcar(M.cajones);
  D.palets.forEach((pl, i) => { _m.makeTranslation(pl.pos.x, pl.pos.y, pl.pos.z); M.palets.setMatrixAt(i, _m); });
  M.palets.count = D.palets.length; marcar(M.palets);
  // Carretillas que cargan el camión del mercado: cada palé en camino va en las horquillas de una
  if (M.carretillasH) {
    let nk = 0;
    for (const pl of D.palets) {
      if (!pl.ruta.length || nk >= 3) continue;
      const h = pl.head || 0;
      _q.setFromAxisAngle(_up, h); _m.compose(_v.set(pl.pos.x - Math.cos(h) * 1.55, 0, pl.pos.z + Math.sin(h) * 1.55), _q, _s.set(1, 1, 1));
      M.carretillasH.setMatrixAt(nk++, _m);
    }
    M.carretillasH.count = nk; marcar(M.carretillasH);
  }

  volcarRitmo();
  // Partículas
  const np = Math.min(180, D.particulas.length);
  for (let i = 0; i < np; i++) { const p = D.particulas[i]; _m.compose(p.pos, _q.setFromAxisAngle(_up, p.pos.y * 3), _s.set(1, 1, 1)); M.part.setMatrixAt(i, _m); }
  M.part.count = np;
  let ng = 0;
  for (const f of D.flujoR ? [D.flujoR, ...D.flujos] : D.flujos) for (let j = 0; j < f.n && ng < 120; j++) {
    const d = f.s - j * 1.1; if (d < 0 || d > f.len) continue;
    puntoEn(f, Math.min(f.len, d + 0.25), _fa); puntoEn(f, Math.max(0, d - 0.25), _fb); puntoEn(f, d, _v); _fa.sub(_fb); if (_fa.lengthSq() < 1e-6) _fa.set(1, 0, 0);
    const gr = (f.g ? 0.82 : 0.66) * (j === 0 ? 1.25 : 0.45 + 0.55 * Math.sqrt(1 - j / f.n)) * (1 + (S.reducido ? 0 : 0.1 * Math.sin(U_TIEMPO.value * 9 - j * 0.9)));
    _m.compose(_v, _q.setFromUnitVectors(_fx, _fa.normalize()), _s.set(j === 0 ? 1.7 : 2.9, gr, gr)); M.gotas.setMatrixAt(ng, _m); M.gotas.setColorAt(ng, cc(f.malo ? P.error : P.aceite)); ng++;
  }
  M.gotas.count = ng;
  const vol = (lista, im, s0, s1) => {
    let i = 0;
    for (const p of lista) { if (i >= im.instanceMatrix.count) break; const u = p.vida / p.max, s = lerp(s0, s1, u) * (u > 0.7 ? (1 - u) / 0.3 : 1) * (p.gris ? 0.17 : p.vapor ? 0.42 : 1); _m.compose(p.pos, _q.identity(), _s.set(s, s, s)); if (im === M.humo) im.setColorAt(i, cc(p.gris ? '#8b857d' : '#ffffff')); im.setMatrixAt(i++, _m); }
    im.count = i;
  };
  vol(D.polvo, M.polvo, 0.5, 1.5); vol(D.humo, M.humo, 0.9, 3.2);
  marcar(M.part, M.gotas, M.polvo, M.humo);
  animarBasculas();
}

/* Números del orden de cierre sobre los depósitos */
function numerosDeposito() {
  const M = S.M, D = S.D;
  for (let k = 0; k < NDEP; k++) {
    const dep = D.dep[k];
    let s = M.numeros[k];
    if (!dep.orden || HOLO.mezcla > 0.5) { if (s) s.visible = false; continue; }
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ toneMapped: false, depthTest: true })); M.numeros[k] = s; S.escena.add(s); }
    const t = texturaTexto(String(dep.orden), dep.foco ? 'numErr' : 'num');
    if (s.material.map !== t) { s.material.map = t; s.material.needsUpdate = true; }
    const p = posDeposito(k); s.position.set(p.x, 9.3, p.z); s.scale.set(1.5 * t.userData.aspecto / 1.25, 1.5, 1); s.visible = true;
  }
}
function animarBasculas() {
  const ahora = performance.now(), D = S.D;
  let activo = false;
  // La plataforma baja un poco mientras pesa un tractor parado encima
  S.M.basculas.forEach((g) => {
    const pl = g.children[0]; if (!pl) return;
    if (pl.userData.y0 === undefined) pl.userData.y0 = pl.position.y;
    const pesa = D && g.visible && D.tractores.some((t) => (t.estado === 'bascula' || t.estado === 'paso') && !t.ruta.length && Math.abs(t.pos.z - g.position.z) < 1.8 && Math.abs(t.pos.x - g.position.x) < 4);
    g.hunde = lerp(g.hunde || 0, pesa ? 1 : 0, S.reducido ? 1 : 0.12);
    pl.position.y = pl.userData.y0 - 0.1 * g.hunde;
    if (g.luces) { const oc = g.hunde > 0.4; if (g.luces.ocupada !== oc) { g.luces.ocupada = oc; g.luces.roja.color.set(oc ? '#ff4b3a' : '#4a1c16'); g.luces.verde.color.set(oc ? '#173b22' : '#47e07c'); } }
    if (g.barrera) { g.alza = lerp(g.alza, pesa ? 0 : 1, S.reducido ? 1 : 0.06); g.barrera.rotation.x = -1.3 * suave(clamp(g.alza, 0, 1)); }
    if (Math.abs(g.hunde - (pesa ? 1 : 0)) > 0.01) activo = true;
  });
  for (const g of S.M.basculas) {
    const u = g.userData; if (!u.t0) continue;
    const k = clamp((ahora - u.t0) / 400, 0, 1), e = inOut(k), sc = Math.max(0.001, lerp(u.sDe, u.sA, e));
    g.scale.set(sc, sc, sc); g.position.z = lerp(u.zDe, u.zA, e); g.visible = sc > 0.002;
    if (k >= 1) u.t0 = 0; else activo = true;
  }
  return activo;
}

/* Trabajo acumulado: cajones de aceituna sin atender apilados delante de cada lugar con una práctica sin hacer. Uno más cada dos días, hasta quince */
function volcarAtraso(enMapa) {
  const M = S.M; let A = M.atraso;
  if (!A) {
    if (!enMapa) return;
    const hace = (geo, color) => { const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }), 120); im.castShadow = true; im.frustumCulled = false; im.count = 0; S.escena.add(im); return im; };
    A = M.atraso = { caja: hace(new THREE.BoxGeometry(2.3, 1.5, 2).translate(0, 0.75, 0), '#d9b06c'), fruto: hace(new THREE.BoxGeometry(1.95, 0.3, 1.65).translate(0, 1.5, 0), '#43283a') };
  }
  A.caja.visible = A.fruto.visible = enMapa; if (!enMapa) return;
  let n = 0;
  for (const id in M.lugares) {
    const Lg = M.lugares[id], d = estadoLugar(id).cola || 0; if (!d) continue;
    const k = Math.min(15, Math.ceil(d / 2)), base = Math.min(5, k);
    for (let i = 0; i < k && n < 120; i++) {
      _m.compose(_v.set(Lg.c.x + (i % 5 - (base - 1) / 2) * 2.5, 0.06 + Math.floor(i / 5) * 1.62, Lg.c.z + Lg.r * 0.95), _q.setFromAxisAngle(_up, ((i * 5) % 3 - 1) * 0.05), _s.set(1, 1, 1));
      A.caja.setMatrixAt(n, _m); A.fruto.setMatrixAt(n, _m); n++;
    }
  }
  for (const im of [A.caja, A.fruto]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
}

/* Lugares del mapa */
function volcarLugares() {
  const M = S.M, enMapa = S.modo === 'mapa', t = performance.now() / 1000;
  if (M.olivarMapa) M.olivarMapa.forEach((o) => { o.visible = enMapa && !S.irA; });
  volcarCadena(enMapa && !S.irA, t);
  volcarAtraso(enMapa && !S.irA);
  for (const id in M.lugares) {
    const Lg = M.lugares[id], st = estadoLugar(id);
    Lg.g.visible = enMapa;
    if (!enMapa) continue;
    const sobre = S.hover === id;
    Lg.velo.visible = st.estado === 'bloqueado' || sobre;
    Lg.velo.material.color.copy(cc(sobre ? '#ffffff' : '#d8d4cc')); Lg.velo.material.opacity = sobre ? (st.estado === 'bloqueado' ? 0.7 : 0.32) : 0.58;
    Lg.candado.visible = st.estado === 'bloqueado';
    Lg.anillo.visible = st.estado === 'disponible';
    Lg.gota.visible = Lg.corona.visible = false;
    if (st.estado === 'disponible') {
      const k = S.reducido ? 0.5 : (t * 0.6) % 1;
      Lg.anillo.scale.setScalar(Lg.r * (0.55 + 0.4 * k)); Lg.anillo.material.opacity = S.reducido ? 0.8 : 0.85 * (1 - k);
    }
    if (st.estado === 'superado' && st.categoria) {
      const C = CATEGORIAS[st.categoria];
      Lg.gota.visible = true; Lg.gota.material.color.copy(cc(C.color));
      const f = S.reducido ? 0 : Math.sin(t * 1.4 + Lg.c.x) * 0.35;
      Lg.gota.scale.set(4.4 * C.escala[0], 4.4 * C.escala[1], 4.4 * C.escala[2]); Lg.gota.position.y = 10 + f;
      Lg.gota.rotation.y = S.reducido ? 0 : t * 0.5;
      Lg.gota.rotation.z = S.reducido ? 0 : Math.sin(t * 0.9 + Lg.c.z) * 0.06;
      Lg.corona.visible = st.categoria === 'virgen_extra'; Lg.corona.scale.setScalar(2); Lg.corona.position.y = 10 + f + 4.4 * C.escala[1] * 1.48 + 1.2;
    } else if (st.estado === 'superado') { Lg.gota.visible = true; Lg.gota.material.color.copy(cc(CATEGORIAS.virgen.color)); }
    if (Lg.marca) {
      Lg.marca.visible = Lg.gota.visible;
      if (Lg.marca.visible) {
        if (Lg.marca.userData.y == null) Lg.marca.userData.y = alturaTejado(Lg.c.x, Lg.c.z);   // la peana se apoya en el tejado si cae sobre un edificio
        const y0 = Lg.marca.userData.y; Lg.marca.position.y = y0; Lg.gota.position.y = Math.max(Lg.gota.position.y, y0 + 5);
        Lg.marca.userData.poste.scale.y = Math.max(1, Lg.gota.position.y - y0 - 0.2);
        if (Lg.corona.visible) Lg.corona.position.y = Lg.gota.position.y + 4.4 * CATEGORIAS[estadoLugar(id).categoria].escala[1] * 1.48 + 1.2;
      }
    }
    if (Lg.candado.visible) Lg.candado.quaternion.copy(S.camara.quaternion);
    Lg.contorno.visible = S.hover === id;
    Lg.contorno.material.color.copy(cc(S.hover === id ? '#ffffff' : P.uja));
  }
}
function estadoLugar(id) {
  const v = S.estadosMapa[id];
  if (!v) return { estado: 'disponible' };
  if (typeof v === 'string') return { estado: v === 'superado' || v === 'disponible' || v === 'bloqueado' ? v : 'disponible', categoria: catNorm(v) };
  return { estado: v.estado || (v.categoria ? 'superado' : 'disponible'), categoria: catNorm(v.categoria), cola: v.cola > 0 ? v.cola : 0 };
}
function textoEstadoLugar(id) {
  const st = estadoLugar(id);
  if (st.cola) { const n = Math.max(1, Math.round(st.cola)); return `${n} ${n === 1 ? 'día acumulado' : 'días acumulados'}`; }
  return st.estado === 'bloqueado' ? 'bloqueado' : st.estado === 'superado' ? (st.categoria ? CATEGORIAS[st.categoria].nombre.toLowerCase() : 'superado') : 'disponible';
}

/* ================================================================== */
/* Luz: día de la simulación y atardecer en la vista general           */
/* ================================================================== */
const _cA = new THREE.Color(), _cB = new THREE.Color();
function luz() {
  const M = S.M, general = S.modo === 'mapa' || S.general;
  const u = general ? 0.83 : lerp(0.08, 0.92, clamp((S.simT - S.t0) / Math.max(1, S.t1 - S.t0), 0, 1));
  const elev = Math.sin(u * Math.PI), k = Math.pow(1 - elev, 1.3);
  // Sol bajo y lateral (unos 35° en las horas centrales) que recorre el cielo con la hora simulada
  // En el mapa, hora dorada: sol de poniente bajo, sombras largas y resplandor cálido en el horizonte
  const dorada = S.modo === 'mapa';
  const az = dorada ? 1.05 : lerp(-1.15, 1.15, u), al = THREE.MathUtils.degToRad(dorada ? 15 : 20 + 15 * elev);
  _v.set(-Math.sin(az) * Math.cos(al) - 0.35, Math.sin(al), Math.cos(az) * Math.cos(al) * 0.75).normalize();
  const t = S.vista ? S.vista.t : _v2.set(0, 0, 0);
  M.sol.target.position.copy(t);
  M.sol.position.copy(t).addScaledVector(_v, 200);
  M.sol.color.copy(cc('#fff3e2')).lerp(cc('#ffb877'), dorada ? 0.62 : k * 0.75);
  M.sol.intensity = dorada ? 3.1 : 2.6 + 0.9 * elev;
  M.hemi.intensity = DET.nivel ? 1.05 : 1.75;
  M.hemi.color.copy(cc('#cfe3f0')).lerp(cc('#d9cdf0'), 0.25 + k * 0.2);
  M.hemi.groundColor.copy(cc(GUION.tierra));
  M.cieloU.uArriba.value.copy(cc('#98bcdc')).lerp(cc('#a8b8cf'), k);
  M.cieloU.uHorizonte.value.copy(cc('#efdcc0')).lerp(cc('#f3c592'), k * 0.85);
  M.cieloU.uMedio.value.copy(M.cieloU.uHorizonte.value).lerp(M.cieloU.uArriba.value, 0.55);
  if (dorada) { M.cieloU.uArriba.value.copy(cc('#8fb8db')); M.cieloU.uMedio.value.copy(cc('#bcd6ea')); M.cieloU.uHorizonte.value.copy(cc('#f3e3c9')); M.hemi.color.lerp(cc('#f0d2b4'), 0.35); }
  M.cieloU.uDesp.value = dorada ? 0.62 : 0;   // en el mapa la cámara mira hacia abajo: el degradado se sube para que se vea tras la sierra
  const no = S.noche = !general && (S.fase === 'A' || S.fase === 'B') && S.t1 - S.t0 < 1440 ? suave(clamp(((S.simT % 1440) / 60 - 18.2) / 1.6, 0, 1)) : 0;
  if (DET.nivel) S.escena.environmentIntensity = 0.55 * (1 - 0.62 * no);
  if (no > 0) {
    M.sol.intensity *= 1 - 0.66 * no; M.sol.color.lerp(cc('#ff8a45'), 0.75 * no); M.hemi.intensity *= 1 - 0.42 * no; M.hemi.color.lerp(cc('#8f9bd0'), 0.75 * no);
    M.cieloU.uArriba.value.lerp(cc('#56659c'), 0.8 * no); M.cieloU.uMedio.value.lerp(cc('#c48f9a'), 0.7 * no); M.cieloU.uHorizonte.value.lerp(cc('#e79a63'), 0.7 * no);
  }
  if (M.charcos) {
    const K = M.charcos; K.im.visible = no > 0.02;
    if (K.cab.emissive) { K.cab.emissive.copy(cc('#ffd48a')); K.cab.emissiveIntensity = 2.2 * no; }
    if (K.im.visible) {
      K.im.material.opacity = 0.9 * no; let n = 0;
      K.farolas.forEach(([x, z], i) => { _m.compose(_v2.set(x + (i % 2 ? -1.2 : 1.2), 0.2, z), _q.identity(), _s.set(13, 1, 13)); K.im.setMatrixAt(n++, _m); });
      for (const tr of (S.D && S.D.tractores) || []) { if (n >= K.im.instanceMatrix.count) break; _m.compose(_v2.set(tr.pos.x + Math.cos(tr.head) * 4.6, 0.22, tr.pos.z - Math.sin(tr.head) * 4.6), _q.setFromAxisAngle(_up, tr.head), _s.set(8 * (tr.esc || 1), 1, 4.4 * (tr.esc || 1))); K.im.setMatrixAt(n++, _m); }
      K.im.count = n; K.im.instanceMatrix.needsUpdate = true;
    }
  }
  _cA.copy(M.cieloU.uHorizonte.value);
  S.escena.fog.color.copy(_cA);
  if (M.calimaU) { M.calimaU.uLejos.value.copy(_cA); M.calimaU.uCerca.value.copy(_cA).lerp(cc(GUION.tierraC), 0.45); }
  if (M.calima) M.calima.visible = !dorada;   // mapa: maqueta de estudio, sin llanura; fondo liso del color del cielo bajo
  M.sierras.forEach((m, i) => { m.visible = m.userData.mapa === dorada; m.material.color.copy(cc(m.userData.base)).lerp(dorada ? M.cieloU.uMedio.value : _cA, dorada ? 0.12 + 0.12 * (i % 3) : 0.18 + 0.1 * i); });
  const dc = S.camara.position.distanceTo(t);
  S.escena.fog.near = dc * 1.3 + 20; S.escena.fog.far = dc * 4.2 + 120;
  M.cielo.position.copy(S.camara.position);
  if (M.sol.castShadow) {
    const semi = clamp(Math.round(dc * 0.7 / 10) * 10, 40, 110);
    if (semi !== M.semi) {
      const c = M.sol.shadow.camera; c.left = c.bottom = -semi; c.right = c.top = semi; c.updateProjectionMatrix(); M.semi = semi;
      M.sol.shadow.normalBias = 0.03 + semi * 0.004;
    }
  }
}

/* ================================================================== */
/* Cámara                                                              */
/* ================================================================== */
function vistaDe(nombre) { const v = VISTAS[nombre]; return { t: new THREE.Vector3(...v.t), d: v.d, az: v.az, po: v.po }; }
function vistaMeta() {
  if (S.modo === 'mapa') return vistaDe(S.irA ? (LUGARES[S.irA] ? LUGARES[S.irA].vista : 'TODO') : 'MAPA');
  if (S.general) return vistaDe('TODO');
  if (S.fase !== 'final' || S.reducido) return vistaDe(S.fase === 'D' && !HOLO.activo ? (S.anchoEsc / S.altoEsc < 0.9 ? 'DMV' : 'DM') : S.fase === 'F' && S.anchoEsc / S.altoEsc < 0.9 ? 'FV' : VISTA_FASE[S.fase] || 'TODO');
  const u = clamp((S.simT - S.t0) / Math.max(1, S.t1 - S.t0), 0, 1) * (RECORRIDO.length - 1);
  const i = Math.min(RECORRIDO.length - 2, Math.floor(u)), f = suave(clamp((u - i) * 1.6 - 0.3, 0, 1));
  const a = vistaDe(RECORRIDO[i]), b = vistaDe(RECORRIDO[i + 1]);
  return { t: a.t.lerp(b.t, f), d: lerp(a.d, b.d, f), az: lerp(a.az, b.az, f), po: lerp(a.po, b.po, f) };
}
function transicion() {
  if (!S.vista || S.reducido) return;
  // Ronda 3: vuelo más largo cuanto más lejos está el destino (1,2 s a 2,2 s), con entrada y salida suaves
  const lejos = S.vista.t.distanceTo(vistaMeta().t);
  S.trans = { desde: { t: S.vista.t.clone(), d: S.vista.d, az: S.vista.az, po: S.vista.po }, t0: performance.now(), dur: clamp(1200 + lejos * 8, 1200, 2200) };
}
const _pc = new THREE.Vector3();
/* Vuelo de la cámara del usuario hacia otro giro, acercamiento o punto */
function volar(a, dur) {
  const U = S.usuario, de = { az: U.az, po: U.po, zoom: U.zoom, mov: (U.mov || _cero).clone() }, fin = { az: a.az != null ? a.az : U.az, po: a.po != null ? a.po : U.po, zoom: a.zoom != null ? a.zoom : U.zoom, mov: (a.mov || U.mov || _cero).clone() };
  S.iner = null;
  if (S.reducido || !S.listo) { S.vuelo = null; S.usuario = fin; } else S.vuelo = { de, a: fin, t0: performance.now(), dur: dur || 420 };
  tocarCamara(); S.sucio = true; if (S.listo && S.ui) { if (S.reducido) pintar(0); else despertar(); }
}
function movidaCamara() { const U = S.usuario; return Math.abs(U.az) > 0.06 || Math.abs(U.po) > 0.06 || Math.abs(U.zoom - 1) > 0.06 || (!!U.mov && U.mov.length() > 1.5); }
const _sue = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function sueloEn(ev, out) {
  const r = S.renderer.domElement.getBoundingClientRect();
  _ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); _ray.setFromCamera(_ndc, S.camara);
  const p = _ray.ray.intersectPlane(_sue, out); return p && p.distanceTo(S.camara.position) < 600 ? p : null;
}
/* Desplazamiento con el que, al acercar, el punto señalado se queda donde estaba */
function movHacia(p, f) {
  const m = (S.usuario.mov || _cero).clone(); if (!p || !S.vista) return m;
  m.x = clamp(m.x + (p.x - S.vista.t.x - m.x) * (1 - f), -90, 90); m.z = clamp(m.z + (p.z - S.vista.t.z - m.z) * (1 - f), -90, 90); return m;
}
function colocarCamara(dt) {
  const meta = vistaMeta();
  let mueve = false;
  if (S.vuelo) {
    const F = S.vuelo, k = clamp((performance.now() - F.t0) / F.dur, 0, 1), e = inOut(k), U = S.usuario;
    U.az = lerp(F.de.az, F.a.az, e); U.po = lerp(F.de.po, F.a.po, e); U.zoom = lerp(F.de.zoom, F.a.zoom, e); (U.mov || (U.mov = new THREE.Vector3())).lerpVectors(F.de.mov, F.a.mov, e);
    if (k >= 1) S.vuelo = null; mueve = true;
  } else if (S.iner && dt > 0) {
    const I = S.iner, U = S.usuario, q = Math.exp(-dt * 4.5);
    if (I.mueve) desplazar(I.vx * dt, I.vy * dt); else girar(I.vx * dt, I.vy * dt);
    I.vx *= q; I.vy *= q; if (Math.hypot(I.vx, I.vy) < 12) S.iner = null; mueve = true;
  }
  if (!S.vista || dt < 0 || S.reducido) { S.vista = meta; S.trans = null; }
  else if (S.trans) {
    const k = clamp((performance.now() - S.trans.t0) / S.trans.dur, 0, 1), e = inOut(k), A = S.trans.desde;
    S.vista = { t: A.t.clone().lerp(meta.t, e), d: lerp(A.d, meta.d, e), az: lerp(A.az, meta.az, e), po: lerp(A.po, meta.po, e) };
    if (k >= 1) S.trans = null;
    mueve = true;
  } else { S.vista = meta; mueve = S.fase === 'final' && S.play && S.modo !== 'mapa'; }
  let V = S.usuario.mov ? { ...S.vista, t: S.vista.t.clone().add(S.usuario.mov) } : S.vista; const U = { az: S.usuario.az, po: S.usuario.po, zoom: S.usuario.zoom };
  if (S.celeb) {
    const k = clamp((performance.now() - S.celeb.t0) / S.celeb.dur, 0, 1), b = Math.sin(k * Math.PI);
    if (!S.reducido) { U.az += b * 0.55; U.zoom *= 1 - 0.18 * b; U.po -= 0.06 * b; }
    S.celeb.halos.forEach(([h, r]) => { h.visible = true; h.material.opacity = S.reducido ? 0.9 : 0.9 * Math.sqrt(b); h.scale.setScalar(r * (S.reducido ? 1 : 0.92 + 0.08 * Math.sin(k * Math.PI * 4))); });
    if (k >= 1 && !S.reducido) { S.celeb.halos.forEach(([h]) => { h.visible = false; }); S.celeb = null; }
    mueve = true;
  }
  // Márgenes del HUD: el encuadre se centra en la zona libre y se aleja lo justo para caber
  const W = S.anchoEsc || 1, Hh = S.altoEsc || 1, Mg = margenEf(W, Hh);
  const fw = Math.max(200, W - Mg.izquierda - Mg.derecha), fh = Math.max(160, Hh - Mg.arriba - Mg.abajo);
  // Ronda 4: el encuadre de fase es determinista. Sale de la caja fija de cada vista y del formato del lienzo,
  // no de los paneles del HUD ni del contenido animado (antes los márgenes cambiantes movían la cámara).
  if (!S.trans) V = acercar(V, dt, W / Hh < 0.9);
  if (ACERCA.w) mueve = true;
  const asp = W / Hh, ajuste = clamp(1.6 / asp, 1, 2.15);
  // En el mapa la peana se encuadra sobre el ancho completo (como una lámina) y sin desplazar en vertical: los paneles flotan encima
  const enMapa = S.modo === 'mapa' && !S.irA;
  const ox = 0, oy = 0, vw = S.camara.view;
  if (ox || oy) { if (!vw || !vw.enabled || vw.offsetX !== -ox || vw.offsetY !== -oy || vw.fullWidth !== W || vw.fullHeight !== Hh) S.camara.setViewOffset(W, Hh, -ox, -oy, W, Hh); }
  else if (vw && vw.enabled) S.camara.clearViewOffset();
  const mapa = S.modo === 'mapa' && !S.irA;
  // Mapa: maqueta fotografiada en estudio. FOV estrecho (32°), unos 38° sobre la horizontal y distancia que hace
  // que la peana ocupe ~88 % del ancho libre; luego se ajusta el cabeceo para apoyar el corte frontal en el borde inferior.
  const fov = mapa ? 32 : 38;
  if (S.camara.fov !== fov) { S.camara.fov = fov; S.camara.updateProjectionMatrix(); }
  if (mapa && (W / Hh < 0.9 || Hh < 500) && !S.trans) {
    const K = encuadreVertical(W, Hh), m = S.usuario.mov || _cero, dv = K.d * U.zoom, a = K.az + U.az, p = clamp(K.po + U.po, 0.3, 1.1); _pc.copy(K.t).add(m);
    S.camara.position.set(_pc.x + dv * Math.sin(p) * Math.sin(a), _pc.y + dv * Math.cos(p), _pc.z + dv * Math.sin(p) * Math.cos(a)); S.camara.lookAt(_pc);
    return mueve;
  }
  const tanH = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const dMapa = (DIO.x1 - DIO.x0) / (0.97 * 2 * tanH * (W / Hh)) + 48;
  const d = (mapa ? dMapa : V.d * ajuste) * U.zoom, az = V.az + U.az, po = mapa ? clamp((W / Hh > 1.2 ? 0.76 : 0.66) + U.po, 0.45, 1.2) : clamp(V.po + U.po, 0.25, 1.32);
  S.camara.position.set(V.t.x + d * Math.sin(po) * Math.sin(az), V.t.y + d * Math.cos(po), V.t.z + d * Math.sin(po) * Math.cos(az));
  S.camara.lookAt(V.t);
  if (mapa) {
    S.camara.updateMatrixWorld(); _pc.set((DIO.x0 + DIO.x1) / 2, DIO.base - 1, DIO.z1).applyMatrix4(S.camara.matrixWorldInverse);
    const actual = Math.atan2(_pc.y, -_pc.z), meta = Math.atan(-(W / Hh > 1.2 ? 0.97 : 0.5) * tanH);
    S.camara.rotateX(actual - meta);
  }
  return mueve;
}
/* Desplazamiento sobre el suelo: lo que se agarra sigue al cursor */
const _pan = new THREE.Vector3();
function desplazar(dx, dy) {
  const c = S.camara, dist = S.vista ? c.position.distanceTo(_pan.copy(S.vista.t).add(S.usuario.mov || _cero)) : 60;
  const k = (2 * dist * Math.tan(THREE.MathUtils.degToRad(c.fov / 2))) / (S.altoEsc || 1), incl = Math.max(0.35, Math.abs(c.getWorldDirection(_pan).y));
  const az = (S.vista ? S.vista.az : 0) + S.usuario.az, m = S.usuario.mov || (S.usuario.mov = new THREE.Vector3());
  const ax = -dx * k, ad = -dy * k / incl;
  m.x = clamp(m.x + ax * Math.cos(az) + ad * Math.sin(az), -90, 90); m.z = clamp(m.z - ax * Math.sin(az) + ad * Math.cos(az), -90, 90);
}
const _cero = new THREE.Vector3();
function girar(dx, dy) { S.usuario.az = clamp(S.usuario.az - dx * 0.007, -1.0, 1.0); S.usuario.po = clamp(S.usuario.po - dy * 0.005, -0.5, 0.35); }
function engancharPuntero(canvas) {
  let arrastre = 0, tM = 0, vx = 0, vy = 0;
  canvas.addEventListener('dblclick', (ev) => {
    if (S.modo === 'mapa') return;
    const o = objetoEn(ev), p = o ? new THREE.Vector3(o.x, 0, o.z) : sueloEn(ev, new THREE.Vector3()); if (!p) return;
    const z = clamp(S.usuario.zoom * 0.55, 0.35, 1.9); volar({ zoom: z, mov: movHacia(p, z / S.usuario.zoom * 0.35) }, 620);
  });
  canvas.addEventListener('pointerleave', () => { if (S.hovObj) { S.hovObj = null; S.sucio = true; despertar(); } });
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button > 2 && ev.pointerType === 'mouse') return;
    if (ev.button === 1) ev.preventDefault();
    canvas.setPointerCapture(ev.pointerId); tocarCamara(); S.iner = S.vuelo = null; vx = vy = 0; tM = performance.now();
    // Botón derecho, central o Mayús: desplaza la cámara; el izquierdo la gira
    const mueve = ev.pointerType === 'mouse' && (ev.button !== 0 || ev.shiftKey);
    if (mueve) canvas.style.cursor = 'grabbing';
    S.puntero.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, mueve }); arrastre = 0;
  });
  const fin = (ev) => {
    const p = S.puntero.get(ev.pointerId); S.puntero.delete(ev.pointerId); if (p && p.mueve) canvas.style.cursor = '';
    const toque = p && !p.mueve && ev.type === 'pointerup' && arrastre < (ev.pointerType === 'mouse' ? 6 : 12);
    if (toque && S.modo === 'mapa') { const l = lugarEn(ev); if (l) elegirLugar(l); }
    else if (toque) { const o = objetoEn(ev); if (o) abrirFicha(o); else cerrarFicha(); }
    else if (p && ev.type === 'pointerup' && !S.puntero.size && !S.reducido && performance.now() - tM < 60 && Math.hypot(vx, vy) > 90) { const l = Math.min(1, 1400 / Math.hypot(vx, vy)); S.iner = { vx: vx * l, vy: vy * l, mueve: p.mueve }; despertar(); }
  };
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.addEventListener('pointerup', fin); canvas.addEventListener('pointercancel', fin);
  canvas.addEventListener('pointermove', (ev) => {
    const p = S.puntero.get(ev.pointerId);
    if (!p) { if (S.modo === 'mapa') { const l = lugarEn(ev); if (l !== S.hover) { S.hover = l; canvas.style.cursor = l ? 'pointer' : ''; S.sucio = true; despertar(); } }
      else if (ev.pointerType === 'mouse') { const o = objetoEn(ev), k = o ? o.k + o.id : ''; if (k !== (S.hovObj || '')) { S.hovObj = k || null; canvas.style.cursor = k ? 'pointer' : ''; S.sucio = true; despertar(); } }
      return; }
    tocarCamara(); const dx = ev.clientX - p.x, dy = ev.clientY - p.y; arrastre += Math.abs(dx) + Math.abs(dy);
    { const t = performance.now(), d = Math.max(8, t - tM) / 1000; tM = t; vx = lerp(vx, dx / d, 0.4); vy = lerp(vy, dy / d, 0.4); }
    if (S.puntero.size >= 2) {
      const otros = [...S.puntero.entries()].filter(([k]) => k !== ev.pointerId)[0][1];
      const antes = Math.hypot(p.x - otros.x, p.y - otros.y), ahora = Math.hypot(ev.clientX - otros.x, ev.clientY - otros.y);
      if (antes > 0) S.usuario.zoom = clamp(S.usuario.zoom * antes / ahora, 0.35, 1.9);
    } else if (p.mueve) desplazar(dx, dy);
    else girar(dx, dy);
    p.x = ev.clientX; p.y = ev.clientY;
    S.sucio = true; despertar();
  });
  canvas.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey && !S.montado) return;
    ev.preventDefault(); tocarCamara();
    S.vuelo = S.iner = null; const z0 = S.usuario.zoom, z1 = clamp(z0 * Math.exp(ev.deltaY * 0.0015), 0.35, 1.9);
    if (S.modo !== 'mapa' && z1 < z0) S.usuario.mov = movHacia(sueloEn(ev, new THREE.Vector3()), z1 / z0);   // se acerca a donde señala el cursor
    S.usuario.zoom = z1;
    S.sucio = true; despertar();
  }, { passive: false });
}
const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2();
function lugarEn(ev) {
  const r = S.renderer.domElement.getBoundingClientRect();
  _ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  _ray.setFromCamera(_ndc, S.camara);
  const hits = _ray.intersectObjects(Object.values(S.M.lugares).map((l) => l.hit), false);
  return hits.length ? hits[0].object.userData.lugar : null;
}
/* ================================================================== */
/* Fichas: cada pieza de la maqueta explica qué es en la estructura     */
/* ================================================================== */
const nomDep = (k) => 'D-' + String(k + 1).padStart(2, '0');
const pct = (v) => Math.round(clamp(v, 0, 1) * 100) + ' %';
/* Piezas que se pueden tocar en la fase actual: clase, identificador, centro, radio de acierto y radio del aro */
function piezas() {
  const D = S.D, f = S.fase, r = [], todo = f === 'final'; if (!D || S.modo === 'mapa') return r;
  const pon = (k, id, x, y, z, ra, aro, o) => r.push({ k, id, x, y, z, ra, aro: aro || ra, o });
  if ('ABC'.includes(f) || todo) {
    for (const t of D.tractores) { const a = t.head; pon('tractor', t.id, t.pos.x - Math.cos(a) * 1.6, 1.4, t.pos.z + Math.sin(a) * 1.6, 2.7, 3.6, t); }
    for (let b = 0; b < D.nB; b++) pon('bascula', b, L.basculaX, 0.2, basculaZ(b), 1.7, 3.4);
  }
  if (f === 'B') for (let i = 0; i < 12; i++) pon('albaran', i, -38 + i * 1.55, 0.6, 1.7, 0.85, 0.95);
  if (f === 'C' || todo) D.montones.slice(0, 64).forEach((m, i) => { const p = posMonton(m, i); pon('monton', m.id, p.x, p.y + 0.7, p.z, p.r, p.r * 1.25, m); });
  if (f === 'D' && D.mont) D.mont.a.forEach((l) => pon('lote', l.id, l.p.x, l.p.y + 0.8, l.p.z, 1, 1.15, l));
  if (f === 'D' || todo) L.tolvas.forEach(([x, z], i) => pon('tolva', i, x, 4.4, z, 1.9, 2.2));
  if (f === 'E') { for (let i = 0; i < CASILLEROS.n; i++) pon('casilla', i, xCasillero(i), 0.3, CASILLEROS.z, 0.48, 0.62); }
  if (f === 'E' || todo) for (let k = 0; k < NBOT; k++) { const p = posBotella(k); pon('botella', k, p.x, p.y + 0.4, p.z, 0.42, 0.5); }
  if (f === 'F' || f === 'D' || todo) for (let k = 0; k < NDEP; k++) { const p = posDeposito(k); pon('deposito', k, p.x, 2.2, p.z, 1.6, 2.1); pon('deposito', k, p.x, 5, p.z, 1.6, 2.1); }
  if (f === 'G' || todo) { D.focos.forEach((o, i) => pon('foco', o.id, o.p.x, 1.6, o.p.z, 1.2, 1.5, o)); for (let k = 0; k < NPAR; k++) { const p = posParcela(k); pon('parcela', k, p.x, 0.1, p.z, 1.45, 1.8); } }
  if (f === 'H' || todo) for (let k = 0; k < NCAJ; k++) { const p = posCajon(k); pon('cajon', k, p.x, p.y, p.z, 0.65, 0.8); }
  return r;
}
const _esf = new THREE.Sphere(), _pt = new THREE.Vector3();
function objetoEn(ev) {
  if (!S.listo || !S.D) return null;
  const r = S.renderer.domElement.getBoundingClientRect(); if (!r.width) return null;
  _ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); _ray.setFromCamera(_ndc, S.camara);
  let mejor = null, dm = 1e9; const dedo = ev.pointerType && ev.pointerType !== 'mouse' ? 1.3 : 1;
  for (const o of piezas()) { _esf.center.set(o.x, o.y, o.z); _esf.radius = o.ra * dedo; if (!_ray.ray.intersectSphere(_esf, _pt)) continue; const d = _pt.distanceTo(S.camara.position); if (d < dm) { dm = d; mejor = o; } }
  return mejor;
}
const plural = (n, a, b) => fmt.format(n) + ' ' + (n === 1 ? a : b);
/* Título, datos en vivo y papel en la estructura */
function datosFicha(o) {
  const D = S.D, f = S.fase, x = o.o;
  if (o.k === 'tractor') {
    const j = D.rit && D.rit.T.find((t) => t.id === x.id), q = j ? nodosColaRitmo(j.q) : [], i = q.findIndex((n) => n.id === x.id), filas = [['Carga', x.tipo === 'suelo' ? 'aceituna de suelo' : 'aceituna de vuelo']];
    filas.push(['Ahora', x.estado === 'bascula' ? 'en la báscula' : i >= 0 ? `${ordinal(i + 1)} de ${q.length} en la cola` : x.estado === 'cola' ? 'llega a la báscula' : x.vuelco > 0.05 ? 'descargando' : 'ya pesado']);
    const m = decFase('A').metodo, R = D.reg;
    const t = i === 0 ? 'Es el frente de la cola: el próximo en salir.' : i > 0 ? `Nodo de la cola. Entra por el final y sale cuando salgan ${i === 1 ? 'el que tiene' : `los ${i} que tiene`} delante (FIFO).`
      : x.estado === 'bascula' && f === 'A' ? (m === 'lineal' || !m ? 'Se busca a su socio en el padrón de uno en uno, desde el principio: O(n).' : 'Se busca a su socio por el centro del padrón ordenado, descartando la mitad cada vez: O(log n).')
      : x.estado === 'bascula' && f === 'B' ? (R.est === 'lista' ? 'Su lote se apunta en un nodo nuevo de la lista.' : 'Su lote se apunta en la siguiente posición libre del vector.') : x.estado === 'cola' ? 'Todavía no ha entrado en la cola: lo hará por el final.' : 'Ya ha salido de la cola: su sitio lo ocupa el siguiente.';
    return { t: 'Lote ' + corto(x.id), f: filas, e: t };
  }
  if (o.k === 'bascula') { const t = D.tractores.find((v) => v.estado === 'bascula' && Math.abs(v.pos.z - basculaZ(o.id)) < 2), c = D.rit ? cuentaRitmo('tu', uRitmo()) : null;
    return { t: D.nB > 1 ? `Báscula ${o.id + 1} de ${D.nB}` : 'Báscula', f: [['Pesando', t ? 'lote ' + corto(t.id) : 'nadie'], ...(c ? [['Atendidos', fmt.format(c.at)], ['En cola', fmt.format(c.cola)]] : [])], e: 'Cada vez que queda libre, saca al primero de la cola. Si una operación tarda, la cola crece detrás.' }; }
  if (o.k === 'albaran') { const R = D.reg, li = R.est === 'lista';
    return { t: li ? `Nodo ${o.id + 1} de la lista` : `Posición ${o.id} del vector`, f: [['Lotes apuntados', fmt.format(R.n)], ...(li ? [] : [['Capacidad', fmt.format(R.cap)], ['Realojos', fmt.format(R.realojos)]])],
      e: li ? (o.id ? `Guarda un lote y un puntero al siguiente. Para llegar aquí hay que pasar por ${o.id === 1 ? 'el anterior' : `los ${o.id} anteriores`}.` : 'Es la cabecera: de aquí parte cualquier recorrido.') : 'Se llega directamente por el índice, sin pasar por los anteriores: O(1).' }; }
  if (o.k === 'monton') { const n = D.montones.length, i = D.montones.indexOf(x), pila = D.patio === 'pila', dg = degradacion(x);
    return { t: 'Montón ' + corto(x.id), f: [['Aceituna', 'de ' + x.tipo], ['Descargado', hhmm(x.t)], ['Deterioro', pct(dg)]],
      e: f === 'final' ? 'Sale cuando le toca según el orden de molienda que elegiste en la fase D.' : pila ? (i === n - 1 ? 'Es la cima de la pila: el próximo en molerse, aunque sea el último que llegó (LIFO).' : `Tiene ${plural(n - 1 - i, 'montón', 'montones')} por encima en la pila. Cuanto más abajo, más se estropea.`) : i === 0 ? 'Es el frente de la cola: el más antiguo y el próximo en molerse (FIFO).' : `Tiene ${plural(i, 'montón', 'montones')} delante en la cola. Sale en el orden en que llegó.` }; }
  if (o.k === 'lote') { const X = D.mont, i = X.a.indexOf(x); if (i < 0) return null; const n = X.a.length, num = (k) => X.a[k] ? 'lote ' + (X.a[k].clave + 1) : '', hs = [2 * i + 1, 2 * i + 2].filter((k) => k < n);
    return { t: 'Lote ' + (x.clave + 1), f: X.fila ? [['Aceituna', 'de ' + x.tipo], ['Puesto', `${i + 1} de ${n}`]] : [['Posición del vector', String(i)], ['Padre', i ? num((i - 1) >> 1) : 'ninguno'], ['Hijos', hs.length ? hs.map(num).join(' y ') : 'ninguno']],
      e: X.fila ? (i ? 'Espera en el orden del patio, sin mirar cuál corre más prisa.' : 'Es el siguiente: se muele por orden, no por prioridad.') : i ? `Nunca va antes que su padre. Está en la posición ${i}; su padre, en la ${(i - 1) >> 1}: (i − 1) / 2.` : 'Es la raíz del montículo: el más prioritario y el próximo en molerse. Al sacarlo, el último sube aquí y se recoloca en O(log n).' }; }
  if (o.k === 'tolva') return { t: 'Tolva ' + (o.id + 1), f: [['Partidas recibidas', fmt.format(D.porTolva[o.id])], ['Molidas en total', fmt.format(D.molidos)]], e: 'Recibe lo que decide el orden de molienda. Si encontrar la partida cuesta, la tolva se vacía y la línea se para.' };
  if (o.k === 'deposito') { const d = D.dep[o.id], ve = [...D.aristas.values()].filter((a) => a.a === o.id || a.b === o.id).map((a) => nomDep(a.a === o.id ? a.b : a.a));
    if (f !== 'F') return { t: 'Depósito ' + nomDep(o.id), f: [['Nivel', pct(d.nivel)]], e: 'El aceite llega de la almazara. En la fase F, cada depósito es un vértice de un grafo.' };
    return { t: 'Depósito ' + nomDep(o.id), f: [['Estado', d.foco ? 'contaminado' + (d.bloq ? ', cerrado' : '') : d.bloq ? 'sano, pero cerrado' : d.orden ? 'visitado' : 'sin visitar'], ...(d.orden ? [['Orden de visita', ordinal(d.orden)]] : []), ...(ve.length ? [['Aristas recorridas', ve.slice(0, 4).join(', ')]] : [])],
      e: 'Es un vértice del grafo y cada trasiego, una arista. ' + (/bfs/i.test(decFase('F').recorrido || '') ? 'BFS usa una cola: visita antes los más cercanos al foco.' : 'DFS usa una pila: sigue un camino hasta el final antes de volver.') }; }
  if (o.k === 'casilla') { const c = caminoHash(), k = c.camino.indexOf(o.id), n = c.camino.length;
    return { t: `Casilla ${o.id} de la tabla`, f: [['Estado', hash01(o.id * 13.7 + 3) < c.alfa ? 'ocupada' : 'libre'], ...(c.u && k >= 0 ? [['Última búsqueda', k === n - 1 ? 'termina aquí' : `${ordinal(k + 1)} sondeo`]] : []), ['Ocupación (α)', String(c.alfa).replace('.', ',')]],
      e: 'La función hash da la primera casilla. Si está ocupada por otra clave, ' + ({ cuadratico: 'se prueba a 1, 4, 9… casillas de distancia.', doble: 'una segunda función da el tamaño del salto.' }[c.modo] || 'se prueba la siguiente, y se forman grupos cada vez más largos.') }; }
  if (o.k === 'botella') { const b = D.bot[o.id]; return { t: 'Botella ' + (o.id + 1), f: [['Consultas', fmt.format(b.vista)], ['Estado', b.cerrada ? 'retirada de la venta' : b.flash > 0 ? 'consultándose ahora' : b.vista ? 'ya consultada' : 'sin consultar']], e: 'Su código es la clave de la tabla hash: lleva al lote y al depósito sin recorrer todas las botellas.' }; }
  if (o.k === 'foco') return { t: String(x.id).replace('foco-', 'Foco de repilo '), f: [['Parcelas cerca', x.n != null ? fmt.format(x.n) : '–'], ['Operaciones', fmt.format(x.ops || 0)], ['Respuesta', x.ok ? 'a tiempo' : 'fuera de límite']], e: ({ exhaustiva: 'Se ha medido la distancia a todas las parcelas del padrón: O(n).', quadtree: 'El quadtree descarta de una vez los cuadrantes que no tocan el círculo.' })[decFase('G').metodo] || 'Solo se miran las parcelas de las celdas que toca el círculo de 500 m.' };
  if (o.k === 'parcela') { const p = D.par[o.id]; return { t: 'Parcela ' + (o.id + 1), f: [['Estado', p.dentro ? 'a menos de 500 m de un foco' : p.ex ? 'examinada' : 'sin examinar']], e: ({ exhaustiva: 'Con la búsqueda exhaustiva se mira en todos los avisos, aunque esté lejos.', quadtree: 'Está en una hoja del quadtree: solo se mira si su cuadrante toca el círculo.' })[decFase('G').metodo] || 'Pertenece a una celda de la malla: solo se mira si su celda toca el círculo.' }; }
  if (o.k === 'cajon') { const g = decFase('H'), q = g.org || g.organizacion; return { t: 'Bloque ' + (o.id + 1) + ' del archivo', f: [['Lecturas', fmt.format(D.caj[o.id].acc)]], e: ({ secuencial: 'En un fichero secuencial se leen todos los bloques hasta dar con el dato.', denso: 'El índice dice en qué bloque está el dato; luego se lee solo ese.' })[q] || 'Es un bloque de disco. En el árbol B cada nodo ocupa uno: con pocos niveles bastan pocas lecturas.' }; }
  return null;
}
function buscarPieza(k, id) { return piezas().find((o) => o.k === k && o.id === id) || null; }
function abrirFicha(o) {
  if (!S.ui) return; const d = datosFicha(o); if (!d) return;
  S.sel = { k: o.k, id: o.id }; let el = S.ui.ficha;
  if (!el) {
    el = S.ui.ficha = document.createElement('div'); el.className = 'e3d-ficha'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Detalle de la pieza');
    el.innerHTML = '<div class="e3d-ficha-c"><b></b><button type="button" data-fi="-1" aria-label="Anterior"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5L4 6l3.5 3.5"/></svg></button><button type="button" data-fi="1" aria-label="Siguiente"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5L8 6 4.5 9.5"/></svg></button><button type="button" data-fi="x" aria-label="Cerrar"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg></button></div><dl></dl><p></p>';
    el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-fi]'); if (!b) return; ev.stopPropagation(); if (b.dataset.fi === 'x') cerrarFicha(); else pasarFicha(+b.dataset.fi); });
    S.ui.escenario.appendChild(el);
  }
  el.hidden = false; el._h = ''; S.fiPos = null;
  anunciar(`${d.t}. ${d.f.map((x) => x.join(': ')).join('. ')}. ${d.e}`);
  S.sucio = true; if (S.reducido) pintar(0); else despertar();
}
/* Recorre las piezas de la misma clase, en el orden de la estructura */
function pasarFicha(s) {
  if (!S.sel) return; const v = [], vistos = new Set();
  for (const o of piezas()) if (o.k === S.sel.k && !vistos.has(o.id)) { vistos.add(o.id); v.push(o); }
  const i = v.findIndex((o) => o.id === S.sel.id); if (v.length) abrirFicha(v[(i + s + v.length) % v.length]);
}
function cerrarFicha() { if (!S.sel) return false; S.sel = null; if (S.ui && S.ui.ficha) S.ui.ficha.hidden = true; S.sucio = true; if (S.listo && S.ui && !S.reducido) despertar(); return true; }
function aroDe(n, color) {
  if (S.M[n]) return S.M[n];
  const m = S.M[n] = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 8, 56).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }));
  m.renderOrder = 6; m.visible = false; m.frustumCulled = false; S.escena.add(m); return m;
}
function ponerAro(m, o, k) { m.visible = !!o; if (o) { const alto = o.k === 'botella' || o.k === 'cajon' ? o.y : o.k === 'monton' ? o.y - 0.5 : o.k === 'tolva' ? 2.6 : 0.3; m.position.set(o.x, alto, o.z); const e = o.aro * k; m.scale.set(e, 1, e); } }
/* Antes de pintar: aros de lo señalado y lo elegido */
function volcarFicha() {
  const a = aroDe('aroSel', '#ffd34d'), b = aroDe('aroHov', '#ffffff'); if (S.modo === 'mapa') { a.visible = b.visible = false; cerrarFicha(); return; }
  if (!S.sel && !S.hovObj) { a.visible = b.visible = false; return; }
  const v = piezas(); S.selO = S.sel ? v.find((o) => o.k === S.sel.k && o.id === S.sel.id) : null;
  if (S.sel && !S.selO) cerrarFicha();
  ponerAro(a, S.selO, S.reducido ? 1 : 1 + 0.05 * Math.sin(U_TIEMPO.value * 5)); ponerAro(b, S.hovObj ? v.find((o) => o.k + o.id === S.hovObj) : null, 1);
  if (b.visible && S.sel && S.hovObj === S.sel.k + S.sel.id) b.visible = false;
}
/* Después de pintar: el texto se actualiza y la ficha sigue a la pieza por el hueco libre */
function moverFicha(w, h) {
  const ui = S.ui, rc = ui.recentrar;
  if (rc) { const si = movidaCamara() && !S.celeb && !S.vuelo && S.modo !== 'mapa'; if (rc.hidden === si) rc.hidden = !si; if (si) { const Z = zonaLibre(w, h); rc.style.left = ((Z.x0 + Z.x1) / 2).toFixed(0) + 'px'; rc.style.top = (w < 700 && Z.y0 > 50 ? Math.max(Z.y0, 128) : Z.y0 + 4).toFixed(0) + 'px'; } }
  if (!S.sel || !S.selO || !ui.ficha) return;
  const el = ui.ficha, d = datosFicha(S.selO); if (!d) { cerrarFicha(); return; }
  const cab = escHTML(d.t), dl = d.f.map(([a, b]) => `<div><dt>${escHTML(a)}</dt><dd>${escHTML(b)}</dd></div>`).join(''), txt = escHTML(d.e), hu = cab + dl + txt;
  if (el._h !== hu) { el._h = hu; el.querySelector('b').innerHTML = cab; el.querySelector('dl').innerHTML = dl; el.querySelector('p').innerHTML = txt; el._w = 0; }
  if (!el._w) { el._w = el.offsetWidth; el._a = el.offsetHeight; }
  const Z = zonaLibre(w, h); _p.set(S.selO.x, S.selO.y + 1, S.selO.z).project(S.camara);
  const px = (_p.x * 0.5 + 0.5) * w, py = (-_p.y * 0.5 + 0.5) * h, lim = (v, a, b) => clamp(v, a, Math.max(a, b)); let x, y;
  if (w < 700) { const y0 = Z.y0 > 50 ? Math.max(Z.y0, 196) : Z.y0; x = (w - el._w) / 2; y = py < (y0 + Z.y1) / 2 ? Math.max(y0, Z.y1 - el._a) : y0; }   // en el móvil, bajo los botones de arriba o sobre las cartas
  else { x = px + 46 + el._w < Z.x1 ? px + 46 : px - 46 - el._w; x = lim(x, Z.x0, Z.x1 - el._w); y = lim(py - el._a * 0.6, Z.y0, Z.y1 - el._a); }
  const P0 = S.fiPos; if (!P0 || S.reducido) S.fiPos = { x, y }; else { P0.x = lerp(P0.x, x, 0.22); P0.y = lerp(P0.y, y, 0.22); if (Math.hypot(P0.x - x, P0.y - y) > 0.6) S.sucio = true; }
  el.style.transform = `translate(${S.fiPos.x.toFixed(1)}px,${S.fiPos.y.toFixed(1)}px)`;
}

function elegirLugar(id) {
  if (estadoLugar(id).estado === 'bloqueado') { anunciar(`${LUGARES[id].nombre}: bloqueado.`); return; }
  if (S.cbLugar) { try { S.cbLugar(id); } catch (e) { /* la llamada es del motor */ } }
}

/* ================================================================== */
/* Post-procesado ligero: MSAA, tilt-shift opcional, viñeta, rayos X   */
/* ================================================================== */
function crearPost() {
  if (S.movil) return null;
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const u = { tDiffuse: { value: rt.texture }, uRes: { value: new THREE.Vector2(2, 2) }, uTilt: { value: 0 }, uCentro: { value: 0.5 }, uRayos: { value: 0 } };
  const m = new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTilt; uniform float uCentro; uniform float uRayos; varying vec2 vUv;
void main(){
  vec4 c = texture2D(tDiffuse, vUv);
  if (uTilt > 0.001) {
    float b = smoothstep(0.16, 0.55, abs(vUv.y - uCentro)) * uTilt * 2.2;
    if (b > 0.05) {
      vec3 acc = c.rgb; float w = 1.0;
      for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982 + 0.39; vec2 o = vec2(cos(a), sin(a)) * b / uRes;
        acc += texture2D(tDiffuse, vUv + o).rgb + 0.6 * texture2D(tDiffuse, vUv + 2.0 * o).rgb; w += 1.6; }
      c.rgb = acc / w;
    }
  }
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float rx = uRayos * clamp(c.a, 0.0, 1.0);
  c.rgb = mix(c.rgb, vec3(l), rx * 0.08) * (1.0 - 0.04 * rx);   // ronda 5: la vista de datos casi no apaga el mundo
  c.rgb = max(vec3(0.0), mix(vec3(l), c.rgb, 1.14)) * vec3(1.05, 1.015, 0.95) * 1.05;   // saturación y luz cálida en todas las fases
  vec2 q = vUv - 0.5; c.rgb *= 1.0 - dot(q, q) * 0.2;
  gl_FragColor = vec4(c.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); quad.frustumCulled = false;
  const esc = new THREE.Scene(); esc.add(quad);
  // Oclusión ambiental GTAO sutil (al low-poly le da volumen); a media resolución y solo en escritorio
  const rt2 = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
  let gtao = null;
  try {
    gtao = new GTAOPass(S.escena, S.camara, 2, 2);
    gtao.output = GTAOPass.OUTPUT.Default; gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  } catch (e) { gtao = null; }
  return { rt, rt2, gtao, aoOn: !!gtao, u, m, esc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
}
function renderizar() {
  const r = S.renderer, Pp = S.post;
  HOLO.mezcla = lerp(HOLO.mezcla, HOLO.activo ? 1 : 0, S.reducido ? 1 : 0.15);
  if (Math.abs(HOLO.mezcla - (HOLO.activo ? 1 : 0)) < 0.01) HOLO.mezcla = HOLO.activo ? 1 : 0;
  if (HOLO.suelo) {
    HOLO.suelo.visible = HOLO.mezcla > 0.02;
    const bl = Pp ? THREE.CustomBlending : THREE.NormalBlending;
    for (const m of HOLO.matsSuelo) { m.opacity = m.userData.op * HOLO.mezcla; if (m.blending !== bl) { m.blending = bl; m.needsUpdate = true; } }
  }
  if (Pp) {
    r.setRenderTarget(Pp.rt); r.render(S.escena, S.camara); r.setRenderTarget(null);
    if (Pp.gtao && Pp.aoOn) {
      const fuera = [S.M.vivo && S.M.vivo.haz, ...(S.M.vivo ? S.M.vivo.chapas : []), S.M.polvo, S.M.humo, S.M.charcos && S.M.charcos.im, S.M.aroSel, S.M.aroHov, ...(S.M.sierras || []), S.M.vidrio, S.M.nubes && S.M.nubes.im, ...(S.M.numeros || [])].filter((o) => o && o.visible); for (const o of fuera) o.visible = false;
      const vs = HOLO.suelo ? HOLO.suelo.visible : false, vm = S.M.aves ? S.M.aves.im.visible : false;
      if (HOLO.suelo) HOLO.suelo.visible = false;
      if (S.M.aves) S.M.aves.im.visible = false;
      Pp.gtao.render(r, Pp.rt2, Pp.rt); r.setRenderTarget(null);
      for (const o of fuera) o.visible = true;
      if (HOLO.suelo) HOLO.suelo.visible = vs;
      if (S.M.aves) S.M.aves.im.visible = vm;
      Pp.u.tDiffuse.value = Pp.rt2.texture;
    } else Pp.u.tDiffuse.value = Pp.rt.texture;
    Pp.u.uTilt.value = 0;   // el tilt-shift ensuciaba la maqueta: desactivado
    if (Pp.u.uTilt.value) { _p.set(15, 0, -19).project(S.camara); Pp.u.uCentro.value = clamp(_p.y * 0.5 + 0.5, 0.2, 0.8); }
    Pp.u.uRayos.value = HOLO.mezcla;
    r.render(Pp.esc, Pp.cam);
  } else {
    r.toneMappingExposure = 1.06 - 0.04 * HOLO.mezcla;
    r.render(S.escena, S.camara);
    r.toneMappingExposure = 1;
  }
  if (HOLO.mezcla > 0.02) {
    HOLO.escena.traverse((o) => { if (o.material) o.material.opacity = o.isSprite ? o.material.opacity : (o === HOLO.cajas ? (S.fase === 'G' ? 0.5 : 0.22) : o === HOLO.barras ? 0.8 : 0.95) * HOLO.mezcla; });
    r.autoClear = false; r.render(HOLO.escena, S.camara); r.autoClear = true;
  }
}

/* ================================================================== */
/* Bucle                                                               */
/* ================================================================== */
function activo() { return S.listo && S.ui && S.visible && S.docVisible && !S.reducido; }
function despertar() {
  if (S.reducido && S.listo) { if (S.ui) pintar(0); return; }
  if (!S.raf && activo()) { S.ultimo = performance.now(); S.raf = requestAnimationFrame(cuadro); }
}
function cuadro(ahora) {
  S.raf = 0;
  if (!activo()) return;
  /* como mucho 30 imágenes por segundo: la escena se ve igual y la tarjeta gráfica trabaja la mitad */
  const tope = 1000 / (S.modo === 'mapa' && !S.play ? 20 : 30) - 3, dR = ahora - (S.rafAnt || 0); S.rafAnt = ahora;
  if (dR > 3 && dR < 40) S.periodo = Math.min((S.periodo || 40) * 1.001, dR);
  if (ahora - S.ultimo < tope) { S.raf = requestAnimationFrame(cuadro); return; }
  const bruto = ahora - S.ultimo, dt = Math.min(0.1, bruto / 1000);
  S.ultimo = ahora;
  if (S.quieta !== (S.modo !== 'mapa' && !S.play)) { S.ema = 0; S.nAd = 0; S.probando = null; ajustarTamano(); }
  const per = S.periodo || 1000 / 60;
  if (!S.quieta) adaptar(Math.max(1, 1000 / 60 + bruto - Math.ceil(tope / per) * per)); /* 16,7 = va al ritmo previsto; lo que pase de ahí es retraso */
  let ocupado = S.modo === 'mapa' || (S.D && S.D.humo.length > 0);
  if (S.play && !S.fin && S.modo !== 'mapa') {
    S.simT = S.vivoReal ? Math.max(S.simT, minutoReal()) : S.simT + Math.min(1, bruto / 1000) * S.rate * S.vel;   // el día sigue al reloj de verdad aunque haya pocos cuadros por segundo
    avanzarEventos(S.simT, false);
    if (S.simT >= S.t1) finDia();
    ocupado = true;
  }
  const D = S.D;
  if (D && (D.ritVivo || D.transitos.length || D.particulas.length || D.flujos.length || D.polvo.length || D.palets.some((p) => p.ruta.length) || D.montones.some((m) => m.ap < 1) || S.M.basculas.some((g) => g.userData.t0))) ocupado = true;
  if (D) animar(dt);
  if (animarVida(dt)) ocupado = true;
  if (animarPractica(dt)) ocupado = true;
  if (animarMaquinaria(dt)) ocupado = true;
  const cam = colocarCamara(dt);
  let holo = false;
  if (HOLO.activo || HOLO.mezcla > 0.02) holo = actualizarHolo(dt) || Math.abs(HOLO.mezcla - (HOLO.activo ? 1 : 0)) > 0.01;
  if (ocupado || cam || holo || S.sucio || [...ETQ.values()].some((e) => e.hasta)) {
    pintar(dt);
    S.cuentaF++;
    if (ahora - S.marcaF > 1000) { S.fps = Math.round(S.cuentaF * 1000 / (ahora - S.marcaF)); S.cuentaF = 0; S.marcaF = ahora; }
  } else { S.cuentaF = 0; S.marcaF = ahora; }
  tick();
  if (ahora - S.ultimoAria > 1500) actualizarAria(false);
  pintarMedidor(ahora);
  if (S.play || ocupado || cam || holo || S.sucio || [...ETQ.values()].some((e) => e.hasta)) S.raf = requestAnimationFrame(cuadro);
}
/* Escala de resolución adaptativa: baja si el cuadro pasa de 20 ms, sube con margen */
function adaptar(ms) {
  if (ms > 150 || ms <= 0) return;                  // pestaña ralentizada o primer cuadro: no cuenta
  S.ema = S.ema ? S.ema * 0.9 + ms * 0.1 : ms;
  S.nAd = (S.nAd || 0) + 1;
  if (S.medidor) { S.medidor.n = (S.medidor.n || 0) + 1; }
  if (S.nAd < 45) return;
  S.nAd = 0;
  let e = S.escala || 1;
  // A 60 Hz el cuadro nunca baja de 16,7 ms: se sube con menos de 18,5 y se baja con más de 25.
  // Si al bajar no se gana velocidad, el freno no son los píxeles: se recupera la nitidez y no se vuelve a tocar.
  if (S.nitidezFija) return;
  const PR = S.probando;
  if (PR) {
    if (S.ema > PR.ema * 0.88) { S.escala = 1; S.nitidezFija = true; S.probando = null; if (S.post && S.post.gtao) S.post.aoOn = true; ajustarTamano(); return; }
    S.probando = null;
  }
  if (S.ema > 25 && e > 0.65) { S.probando = { ema: S.ema }; S.escTope = Math.max(0.5, e - 0.05); e = Math.max(0.65, e - 0.2); if (S.post) S.post.aoOn = false; }
  else if (S.ema < 18.5 && e < (S.escTope || 1)) e = Math.min(S.escTope || 1, e + 0.1);
  if (e !== S.escala) { S.escala = e; ajustarTamano(); }
}
function pintarMedidor(ahora) {
  const m = S.medidor; if (!m || !S.renderer) return;
  if (ahora - (m.t || 0) < 500) return;
  const fps = m.t ? Math.round((m.n || 0) * 1000 / (ahora - m.t)) : 0;
  m.t = ahora; m.n = 0;
  m.el.textContent = `${fps} fps · ${S.ema ? S.ema.toFixed(1) : '–'} ms · ${Math.round((S.anchoEsc || 0) * S.renderer.getPixelRatio())}×${Math.round((S.altoEsc || 0) * S.renderer.getPixelRatio())} · ${S.renderer.info.render.calls} llamadas`;
  if (m.el.parentNode !== S.ui.escenario) S.ui.escenario.appendChild(m.el);
}
/* minuto del día de verdad, en la escala de los eventos (minutos desde la medianoche del primer día de la fase) */
function minutoReal() {
  const d = new Date();
  return Math.floor(S.t0 / 1440) * 1440 + d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}
/* coloca la maqueta en el minuto tt sin reproducir lo anterior */
function saltarA(tt) {
  tt = clamp(tt, S.t0, S.t1);
  limpiarEtiquetas(); HOLO.nodos.clear();
  S.D = nuevoEstado(); configurarMaqueta(true); iniciarHeap();
  S.idx = 0; S.simT = tt; S.trIdx = {};
  avanzarEventos(tt, true); asentar();
  S.fin = tt >= S.t1; S.M.pantalla.sucia = true; S.sucio = true;
}
function finDia() {
  S.simT = S.t1; S.fin = true; S.play = false;
  purgarTemporales(); actualizarControles(); actualizarAria(true); tick(true);
}
function tick(fin) {
  if (!S.onTick || S.modo === 'mapa') return;
  const m = Math.floor(S.simT * 2);
  if (m === S.ultimoTick && !fin) return;
  S.ultimoTick = m;
  try { S.onTick(S.simT, { fin: !!fin || S.fin, fase: S.fase }); } catch (e) { /* la llamada es del motor */ }
}
function pintar(dt) {
  S.sucio = false;
  if (S.D) { volcar(); volcarVivo(dt || 0); etiquetasVivas(); dibujarPantalla(); }
  volcarLugares();
  if (dt === 0) colocarCamara(-1);
  if (dt === 0 && (HOLO.activo || HOLO.mezcla > 0)) actualizarHolo(-1);
  U_TIEMPO.value = S.reducido ? 0 : performance.now() / 1000;
  volcarDetalleCerca();
  volcarPractica();
  volcarCasilleros();
  luz();
  volcarCelebracion();
  volcarFicha();
  renderizar();
  if (S.medidor) pintarMedidor(performance.now());
  const r = S.ui.escenario.getBoundingClientRect();
  moverEtiquetas(performance.now(), r.width, r.height);
  moverLugares(r.width, r.height);
  moverFicha(r.width, r.height);
  if (S.ui.reloj) S.ui.reloj.textContent = hhmm(S.simT);
}

/* ================================================================== */
/* Interfaz HTML                                                       */
/* ================================================================== */
function crearUI(cont, montado) {
  if (S.uis.has(cont)) return S.uis.get(cont);
  const raiz = document.createElement('div');
  if (montado) {
    raiz.className = 'e3d-mont';
    raiz.innerHTML = `<div class="e3d-escenario"><div class="e3d-capa"></div><div class="e3d-lugares" role="group" aria-label="Lugares de la cooperativa"></div><button type="button" class="e3d-recentrar" data-acc="vista" hidden>Recentrar la vista</button></div><p class="e3d-oculto" aria-live="polite"></p>`;
  } else {
    raiz.className = 'e3d';
    raiz.innerHTML = `
    <div class="e3d-barra">
      <div class="e3d-grupo">
        <button type="button" class="e3d-btn e3d-btn--pri" data-acc="play">Reproducir</button>
        <button type="button" class="e3d-btn" data-acc="reiniciar">Reiniciar</button>
      </div>
      <div class="e3d-grupo" role="group" aria-label="Velocidad">
        <span class="e3d-rot" aria-hidden="true">Velocidad</span>
        <button type="button" class="e3d-btn" data-vel="1" aria-pressed="true" aria-label="Velocidad por 1">×1</button>
        <button type="button" class="e3d-btn" data-vel="4" aria-pressed="false" aria-label="Velocidad por 4">×4</button>
        <button type="button" class="e3d-btn" data-vel="16" aria-pressed="false" aria-label="Velocidad por 16">×16</button>
      </div>
      <div class="e3d-grupo">
        <button type="button" class="e3d-btn" data-acc="rayos" aria-pressed="false" aria-keyshortcuts="D">Vista de datos</button>
        <button type="button" class="e3d-btn" data-acc="general" aria-pressed="false">Vista general</button>
        <button type="button" class="e3d-btn" data-acc="vista">Recentrar</button>
      </div>
      <div class="e3d-reloj"><span class="e3d-rot">Reloj</span><b aria-live="off">--:--</b></div>
    </div>
    <div class="e3d-escenario"><div class="e3d-capa"></div><div class="e3d-lugares"></div></div>
    <div class="e3d-pie">
      <ul class="e3d-leyenda" aria-label="Leyenda"></ul>
      <p class="e3d-estado"></p>
      <p class="e3d-ayuda">Arrastra para girar la maqueta · Ctrl + rueda o pellizco para acercar · D: vista de datos.</p>
      <p class="e3d-oculto" aria-live="polite"></p>
    </div>`;
  }
  cont.appendChild(raiz);
  setTimeout(pintarCarga, 0);
  const q = (s) => raiz.querySelector(s);
  const ui = {
    raiz, montado: !!montado, escenario: q('.e3d-escenario'), capa: q('.e3d-capa'), lugaresCapa: q('.e3d-lugares'),
    reloj: q('.e3d-reloj b'), leyenda: q('.e3d-leyenda'), estado: q('.e3d-estado'), vivo: q('[aria-live="polite"]'),
    recentrar: q('.e3d-recentrar'), play: q('[data-acc="play"]'), barra: q('.e3d-barra'), ayuda: q('.e3d-ayuda'), botonesLugar: {}
  };
  for (const id in LUGARES) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'e3d-lugar'; b.dataset.lugar = id; b.hidden = true;
    b.addEventListener('click', () => elegirLugar(id));
    b.addEventListener('focus', () => { S.hover = id; S.sucio = true; despertar(); });
    b.addEventListener('blur', () => { if (S.hover === id) { S.hover = null; S.sucio = true; despertar(); } });
    b.addEventListener('mouseenter', () => { S.hover = id; S.sucio = true; despertar(); });
    ui.lugaresCapa.appendChild(b); ui.botonesLugar[id] = b;
  }
  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b || S.ui !== ui || b.dataset.lugar) return;
    if (b.dataset.vel) { Escena3D.velocidad(+b.dataset.vel); }
    else if (b.dataset.acc === 'play') {
      if (S.fin) { reiniciarDia(); S.play = true; } else S.play = !S.play;
      actualizarControles(); anunciar(S.play ? 'Reproduciendo el día.' : `En pausa a las ${hhmm(S.simT)}.`); despertar();
    } else if (b.dataset.acc === 'reiniciar') {
      reiniciarDia(); S.play = !S.reducido;
      if (S.reducido) { avanzarEventos(Infinity, true); S.simT = S.t1; asentar(); }
      actualizarControles(); anunciar('Día reiniciado.'); S.sucio = true; despertar();
    } else if (b.dataset.acc === 'vista') Escena3D.recentrar();
    else if (b.dataset.acc === 'general') { transicion(); S.general = !S.general; b.setAttribute('aria-pressed', String(S.general)); S.sucio = true; despertar(); }
    else if (b.dataset.acc === 'rayos') Escena3D.rayosX(!HOLO.activo);
  });
  if (!montado) raiz.addEventListener('keydown', (ev) => { if ((ev.key === 'd' || ev.key === 'D') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && S.ui === ui) { ev.preventDefault(); Escena3D.rayosX(!HOLO.activo); } });
  S.uis.set(cont, ui);
  return ui;
}
function moverLugares(w, h) {
  const ui = S.ui; if (!ui || !ui.lugaresCapa) return;
  const enMapa = S.modo === 'mapa';
  for (const id in ui.botonesLugar) {
    const b = ui.botonesLugar[id], Lg = S.M.lugares[id];
    if (!enMapa) { if (!b.hidden) b.hidden = true; continue; }
    b.hidden = false;
    const st = textoEstadoLugar(id);
    const fl = (FASES_LUGAR[id] || []).join(' '), html = `<span class="e3d-lf" aria-hidden="true">${fl}</span>` + (w < 520 || h < 500 ? `${LUGARES[id].nombre}` : `${LUGARES[id].nombre}<small>${st}</small>`);
    if (b.innerHTML !== html) { b.innerHTML = html; b.setAttribute('aria-label', `${LUGARES[id].nombre} (fase ${fl.replace(' ', ' y ')}): ${st}`); b.dataset.estado = estadoLugar(id).estado; }
    const atr = estadoLugar(id).cola ? '1' : ''; if ((b.dataset.atraso || '') !== atr) { if (atr) b.dataset.atraso = atr; else delete b.dataset.atraso; }
    _p.copy(Lg.c).setY(4).project(S.camara);
    b._x = (_p.x * 0.5 + 0.5) * w; b._y = (-_p.y * 0.5 + 0.5) * h;
    b.classList.toggle('vis', S.hover === id || estadoLugar(id).estado !== 'bloqueado');
  }
  if (!enMapa) return;
  // Sin solapes entre rótulos ni con los paneles: cada uno va al hueco libre más cercano a su sitio
  const ahora = performance.now();
  if (!S.obst || ahora - S.obstT > 400) {
    S.obstT = ahora; const r0 = ui.escenario.getBoundingClientRect(); S.obst = [];
    document.querySelectorAll('.jg-barra .jgc, .jg-obj, .jg-mando, .jg-acc, .jg-mano .mano, .jg-sig').forEach((x) => { const r = x.getBoundingClientRect(); if (r.width && r.height && r.top < r0.bottom) S.obst.push({ x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height }); });
  }
  const Z = zonaLibre(w, h), puestos = [], lista = Object.values(ui.botonesLugar), fin = document.querySelector('.sobre-3d .lugar-final');
  if (fin && fin.offsetParent) {
    if (w < 700 || h < 500) { fin._x = w / 2; fin._y = Z.y0 + 34; lista.push(fin); }
    else { const r = fin.getBoundingClientRect(), r0 = ui.escenario.getBoundingClientRect(); puestos.push({ x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height }); }
  }
  const libre = (r) => !puestos.some((q) => solapa(r, q, 4)) && !S.obst.some((q) => solapa(r, q, 4));
  lista.sort((p1, p2) => (p2 === fin) - (p1 === fin) || p1._x - p2._x).forEach((b) => {
    // si no cabe con su nombre, se queda solo con las letras de la fase (el nombre sigue en aria-label y al pasar por encima)
    let x, y, r, hecho = false;
    for (const corto of b === fin ? [false] : [false, true]) {
      b.classList.toggle('e3d-min', corto);
      const bw = b.offsetWidth || 120, bh = b.offsetHeight || 26;
      const sx = (v) => clamp(v, 6 + bw / 2, Math.max(6 + bw / 2, w - 6 - bw / 2)), sy = (v) => clamp(v, Z.y0 - 10 + bh / 2, Math.max(Z.y0 + bh / 2, Z.y1 + 10 - bh / 2));
      x = sx(b._x); y = sy(b._y); r = { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh }; hecho = libre(r);
      for (let ra = 0; !hecho && ra < 16; ra++) for (let k = 0; k < 12 && !hecho; k++) {
        const an = -Math.PI / 2 + k * Math.PI / 6 * (k % 2 ? 1 : -1), cx = sx(b._x + Math.cos(an) * (ra + 1) * 16), cy = sy(b._y + Math.sin(an) * (ra + 1) * 14), q = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
        if (libre(q)) { x = cx; y = cy; r = q; hecho = true; }
      }
      if (hecho) break;
    }
    puestos.push(r);
    if (b === fin) { b.style.setProperty('left', x.toFixed(1) + 'px', 'important'); b.style.setProperty('top', y.toFixed(1) + 'px', 'important'); }
    else { b.style.left = x.toFixed(1) + 'px'; b.style.top = y.toFixed(1) + 'px'; }
  });
}
function anunciar(txt) { if (S.ui && S.ui.vivo) S.ui.vivo.textContent = txt; }
function actualizarControles() {
  const ui = S.ui; if (!ui || !ui.barra) return;
  ui.play.textContent = S.fin ? 'Ver de nuevo' : S.play ? 'Pausa' : 'Reproducir';
  ui.play.setAttribute('aria-label', S.fin ? 'Ver de nuevo el día' : S.play ? 'Pausar' : 'Reproducir el día');
  ui.barra.querySelectorAll('[data-vel]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.vel === S.vel)));
  ui.barra.querySelectorAll('[data-vel],[data-acc="play"]').forEach((b) => { b.disabled = S.reducido; });
  const r = ui.barra.querySelector('[data-acc="rayos"]'); if (r) r.setAttribute('aria-pressed', String(HOLO.activo));
  ui.ayuda.textContent = S.reducido ? 'Movimiento reducido: se muestra el estado al final del día, sin animación.' : 'Arrastra para girar la maqueta · Ctrl + rueda o pellizco para acercar · D: vista de datos.';
}

function leyendaFase(f) {
  const it = [], add = (forma, c, txt) => it.push([forma, c, txt]), D = S.D;
  if (HOLO.activo) add('holo', P.uja2, 'Vista de datos: nodos y punteros de la estructura');
  if (f === 'final') {
    add('tractor', P.tractor, 'Tractor'); add('pico', P.vuelo, 'Montón fresco'); add('viejo', P.degradado, 'Montón degradado (achatado)');
    add('tolva', P.acero, 'Tolva'); add('nivel', P.aceite, 'Nivel de aceite'); add('palet', P.palet, 'Palé servido');
    return it;
  }
  if (f === 'A' || f === 'B' || f === 'C') { add('tractor', P.tractor, 'Tractor con remolque'); add('pico', P.vuelo, 'Aceituna de vuelo (carga en pico)'); add('plana', P.suelo, 'Aceituna de suelo (carga plana)'); }
  if (f === 'A' || f === 'B') add('pantalla', '#fff', 'Pantalla de registro');
  if (f === 'B') { add('cubo', P.tinta, 'Hueco ocupado'); add('perdido', P.error, 'Lote perdido (aspa)'); }
  if (f === 'C') { add('bascula', '#b9bec0', `Báscula (${D ? D.nB : 1})`); add('pico', P.vuelo, 'Montón fresco (cono)'); add('viejo', P.degradado, 'Montón degradado (achatado y marrón)'); }
  if (f === 'D') { add('tolva', P.acero, 'Tolva'); add('cubo', P.vuelo, 'Partida de vuelo (cubo)'); add('losa', P.suelo, 'Partida de suelo (losa)'); add('nivel', P.aceite, 'Nivel de aceite'); }
  if (f === 'E') { add('botella', P.botella, 'Botella con código'); add('botellaAro', P.uja2, 'Consultada ahora (aro y mayor)'); add('botella', '#ece8dc', 'Sondeo intermedio'); add('botella', P.ujaClaro, 'Ya consultada'); }
  if (f === 'F') { add('anillo', '#c4e0cc', 'Depósito recorrido (aro y número)'); add('aspa', '#d9a092', 'Depósito cerrado (aspa)'); add('foco', P.error, 'Contaminado (triángulo)'); add('tuberia', P.uja2, 'Tubería recorrida'); add('nivel', P.aceite, 'Nivel de aceite'); }
  if (f === 'G') { add('parcela', P.parcela, 'Parcela'); add('parcela', P.parcelaEx, 'Examinada (elevada)'); add('bandera', P.uja2, 'A menos de 500 m (bandera)'); add('circulo', P.uja, 'Radio de 500 m del foco'); const m = decFase('G').metodo || 'malla'; if (m !== 'exhaustiva') add('malla', P.gris, m === 'quadtree' ? 'Celdas del quadtree' : 'Celdas de la malla'); }
  if (f === 'H') { add('cajon', P.cajon, 'Bloque en disco'); add('cajon', P.ujaClaro, 'Bloque leído (sale)'); add('palet', P.palet, 'Palé servido en el muelle'); }
  return it;
}
function pintarLeyenda() {
  if (!S.ui || !S.ui.leyenda) return;
  S.ui.leyenda.innerHTML = leyendaFase(S.fase).map(([f, c, t]) => `<li>${icono(f, c)}<span>${t}</span></li>`).join('');
}
function textoDecisiones() {
  const f = S.fase, D = S.D;
  if (f === 'A') { const m = decFase('A').metodo; return m ? ({ lineal: 'búsqueda lineal', insercion: 'ordenar por inserción y buscar con binaria', mezcla: 'ordenar por mezcla y buscar con binaria' })[m] || m : ''; }
  if (f === 'B') { const R = D.reg; return R.est === 'estatico' ? `vector estático de ${R.cap}` : R.est === 'lista' ? 'lista enlazada' : R.est === 'k' ? `vector dinámico +${R.k}` : 'vector dinámico ×2'; }
  if (f === 'C') return `${D.nB} ${D.nB === 1 ? 'báscula' : 'básculas'}, ${D.separada ? 'colas separadas de vuelo y suelo' : 'cola única FIFO'}, patio en ${D.patio}`;
  if (f === 'D') { const d = decFase('D'); return d.orden ? `orden de molienda ${d.orden}${d.indice ? ', índice ' + d.indice.toUpperCase() : ''}` : ''; }
  if (f === 'E') { const d = decFase('E'); return d.sondeo ? `sondeo ${d.sondeo}${d.alfa ? ', α ' + String(d.alfa).replace('.', ',') : ''}` : ''; }
  if (f === 'F') { const d = decFase('F'); return d.recorrido ? `recorrido ${String(d.recorrido).toUpperCase()}${d.valvulas ? ', se cierra ' + d.valvulas : ''}` : ''; }
  if (f === 'G') { const d = decFase('G'); return `método ${d.metodo || 'malla'}`; }
  if (f === 'H') { const d = decFase('H'), o = d.org || d.organizacion; return o ? `histórico en ${({ secuencial: 'fichero secuencial', denso: 'índice denso', arbolb: 'árbol B' })[o] || o}` : ''; }
  return '';
}
function textoEstado() {
  const f = S.fase, D = S.D, R = D.reg, partes = [];
  const qR = cuentaRitmo('tu', uRitmo()), enCola = qR.cola;
  if (f === 'A') partes.push(`Lotes cuadrados ${D.cuadres}`);
  if (f === 'B') partes.push(`Lotes en registro ${R.n}`, R.est === 'lista' ? 'Lista enlazada' : `Capacidad ${R.cap}`, `Realojos ${R.realojos}`, `Perdidos ${R.perdidos}`);
  const Rs = S.fin || S.reducido ? S.resumen : null;
  if (f === 'C' || f === 'final') partes.push(`En cola ${enCola}`, `Atendidos ${qR.at}`, `Espera media ${Rs && Rs.esperaMin != null ? fmt1.format(Rs.esperaMin) + ' min' : D.esperaN ? fmt1.format(D.esperaSum / D.esperaN) + ' min' : '–'}`, `Patio ${D.montones.length} (${D.degradados || 0} degradados)`);
  if (f === 'D' || f === 'final') { partes.push(`Molidos ${D.molidos}`); if (D.litros) partes.push(`Litros ${fmt.format(Math.round(D.litros))}`); }
  if (f === 'E') partes.push(`Consultas ${D.consultasBot}`, `Sondeo medio ${Rs && Rs.sondeoMedio != null ? Rs.sondeoMedio.toFixed(2).replace('.', ',') : D.consultasBot ? (D.sondeos / D.consultasBot).toFixed(2).replace('.', ',') : '–'}`);
  if (f === 'F') partes.push(`Cerrados ${D.cierres}`, `Contaminados cerrados ${D.contamCerrados}`, `Salidas retenidas ${D.retenidos}`, `Escapan ${D.escapes}`);
  if (f === 'G') partes.push(`Focos ${D.focos.length}`, `A tiempo ${D.focosATiempo}`, `Parcelas a menos de 500 m ${D.parDentro}`);
  if (f === 'H') partes.push(`Consultas ${fmt.format(D.consultasH)}`, `Accesos ${fmt.format(D.accesos)}`, `Por consulta ${Rs && Rs.accesosMedios != null ? fmt1.format(Rs.accesosMedios) : D.consultasH ? fmt1.format(D.accesos / D.consultasH) : '–'}`);
  return partes.join(' · ');
}
function actualizarAria(forzar) {
  if (!S.ui || !S.renderer) return;
  S.ultimoAria = performance.now();
  let lbl;
  if (S.modo === 'mapa') lbl = 'Mapa de la cooperativa: ' + Object.keys(LUGARES).map((id) => `${LUGARES[id].nombre} ${textoEstadoLugar(id)}`).join(', ') + '.';
  else if (S.D) {
    const est = textoEstado();
    if (S.ui.estado) S.ui.estado.textContent = est;
    const dec = textoDecisiones();
    lbl = `Vista 3D de la cooperativa, fase ${S.fase}: ${TITULO[S.fase]}. ${S.fin || S.reducido ? 'Estado al final del día' : 'Reloj ' + hhmm(S.simT)}. ${dec ? 'Decisiones: ' + dec + '. ' : ''}${est}.${HOLO.activo ? ' Vista de datos activa.' : ''}`;
    if (forzar && S.fin) anunciar(`Fin del día. ${est}.`);
  } else lbl = 'Vista 3D de la cooperativa.';
  S.renderer.domElement.setAttribute('aria-label', lbl);
}

/* ================================================================== */
/* Renderer compartido y ciclo de vida                                 */
/* ================================================================== */
function iniciar() {
  if (S.listo || S.sinWebGL) return S.listo;
  inyectarCSS();
  if (!hayWebGL2()) { S.sinWebGL = true; return false; }
  try {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    S.movil = window.matchMedia('(max-width: 700px), (pointer: coarse) and (max-width: 1024px)').matches;
    S.renderer = new THREE.WebGLRenderer({ antialias: S.movil, powerPreference: 'high-performance' });
    S.renderer.setPixelRatio(Math.min(dpr, 1));
    S.renderer.shadowMap.enabled = !S.movil;
    S.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    S.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    S.renderer.toneMappingExposure = 1.0;
    S.renderer.outputColorSpace = THREE.SRGBColorSpace;
  } catch (e) { S.sinWebGL = true; S.renderer = null; return false; }
  DET.nivel = elegirDetalle(S.renderer);
  if (DET.nivel) try { crearTexturas(S.renderer); } catch (e) { DET.nivel = 0; console.warn('Escena3D: sin texturas de detalle', e); }
  const cv = S.renderer.domElement;
  cv.setAttribute('role', 'img');
  cv.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); if (S.ui) mostrarAviso(S.ui, 'Se ha perdido el contexto gráfico. Recarga la página para volver a ver la maqueta; la simulación no se ve afectada.'); });
  construirMundo();
  S.post = crearPost();
  cargarKenney();
  engancharPuntero(cv);
  S.io = new IntersectionObserver((ents) => { for (const e of ents) if (S.ui && e.target === S.ui.escenario) { S.visible = e.isIntersecting; if (S.visible) despertar(); else soltarDianas(); } }, { threshold: 0.05 });
  S.ro = new ResizeObserver(() => ajustarTamano());
  S.onVis = () => { S.docVisible = document.visibilityState !== 'hidden'; if (S.docVisible) despertar(); };
  document.addEventListener('visibilitychange', S.onVis);
  S.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  S.reducido = quiereReducido();
  S.onMq = () => { S.reducido = quiereReducido(); if (S.fase && S.modo !== 'mapa') Escena3D.reproducir(S.fase, S.eventosOriginales, S.dec); else S.sucio = true; despertar(); };
  S.mq.addEventListener('change', S.onMq);
  if (/[?&]fps(&|=|$)/.test(location.search)) {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:absolute;left:50%;top:88px;transform:translateX(-50%);z-index:5;font:12px/1.3 "JetBrains Mono",Consolas,monospace;background:rgba(31,35,32,.82);color:#fff;padding:3px 7px;pointer-events:none';
    S.medidor = { el };
  }
  S.listo = true;
  return true;
}
/* Fuera de la vista no hacen falta las dianas del posprocesado ni la sombra (unos 400 MB a 4K): se sueltan y, al volver, three las crea otra vez */
function soltarDianas() {
  if (S.post) { const p = S.post; p.rt.dispose(); p.rt2.dispose(); if (p.gtao) { const w = S.renderer.domElement.width >> 1, h = S.renderer.domElement.height >> 1; p.gtao.setSize(2, 2); p.gtao.setSize(Math.max(2, w), Math.max(2, h)); } }
  const sol = S.M && S.M.sol; if (sol && sol.shadow && sol.shadow.map) { sol.shadow.map.dispose(); sol.shadow.map = null; }
  for (const t of TEX.values()) t.dispose(); TEX.clear();
  for (const sp of HOLO.sprites || []) { sp.visible = false; sp.material.map = null; sp.material.needsUpdate = true; }
  S.sucio = true;
}
function ajustarTamano() {
  if (!S.ui || !S.renderer) return;
  const r = S.ui.escenario.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  // Resolución nativa de la pantalla, hasta 4K (3840×2160 = 8,3 Mpx); si el equipo no llega, la escala adaptativa la baja
  S.prMax = Math.min(window.devicePixelRatio || 1, S.movil ? 2 : 3, Math.sqrt((S.movil ? 2.6e6 : 8.3e6) / (r.width * r.height)));
  S.escala = clamp(S.escala || 1, 0.5, 1);
  // Con el día parado no hace falta velocidad: la imagen quieta se ve siempre a resolución completa
  S.quieta = S.modo !== 'mapa' && !S.play;
  S.renderer.setPixelRatio(Math.max(0.5, S.prMax * (S.quieta ? 1 : S.escala)));
  S.renderer.setSize(r.width, r.height, false);
  S.altoEsc = r.height; S.anchoEsc = r.width;
  if (S.post) {
    const pr = S.renderer.getPixelRatio(), w = Math.round(r.width * pr), h = Math.round(r.height * pr);
    const ms = 4;
    if (S.post.rt.samples !== ms) { S.post.rt.dispose(); S.post.rt.samples = ms; }
    S.post.rt.setSize(w, h); S.post.rt2.setSize(w, h); S.post.u.uRes.value.set(w, h);
    if (S.post.gtao) { const k = DET.nivel > 1 ? 1.4 : 2; S.post.gtao.setSize(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))); }
  }
  S.camara.aspect = r.width / r.height;
  S.camara.updateProjectionMatrix();
  for (const e of ETQ.values()) e.w = 0;
  S.sucio = true;
  if (S.reducido) pintar(0); else despertar();
}
function mostrarAviso(ui, txt) {
  let av = ui.escenario.querySelector('.e3d-aviso');
  if (!av) { av = document.createElement('div'); av.className = 'e3d-aviso'; av.setAttribute('role', 'note'); ui.escenario.appendChild(av); }
  av.innerHTML = `<p>${txt}</p>`;
}
function fotografiarAnterior() {
  const ui = S.ui; if (!ui || !S.renderer) return;
  try {
    pintar(0);
    const img = document.createElement('img');
    /* A 1280 px y en JPEG: una foto a 4K ocupaba 33 MB por fase visitada */
    const cv = S.renderer.domElement, ft = lienzo(Math.min(1280, cv.width), Math.round(Math.min(1280, cv.width) * cv.height / cv.width));
    ft.getContext('2d').drawImage(cv, 0, 0, ft.width, ft.height);
    img.className = 'e3d-foto'; img.src = ft.toDataURL('image/jpeg', 0.86);
    img.alt = S.renderer.domElement.getAttribute('aria-label') || 'Vista 3D en pausa';
    ui.escenario.insertBefore(img, ui.capa);
  } catch (e) { /* sin foto: no pasa nada */ }
  limpiarEtiquetas();
  if (ui.barra) ui.barra.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  if (ui.ayuda) ui.ayuda.textContent = 'Vista en pausa: la maqueta se muestra ahora en otra fase.';
  if (S.io) S.io.unobserve(ui.escenario);
  if (S.ro) S.ro.unobserve(ui.escenario);
}
/* Coloca el canvas compartido en el contenedor y deja listos los observadores */
function activarContenedor(cont, montado) {
  inyectarCSS();
  if (!montado && cont.hidden) { cont.hidden = false; S.desocultados.add(cont); }
  const ok = iniciar();
  if (S.ui && S.cont !== cont) fotografiarAnterior();
  const ui = crearUI(cont, montado);
  const vieja = ui.escenario.querySelector('img.e3d-foto'); if (vieja) vieja.remove();
  S.cont = cont; S.ui = ui;
  if (!ok) {
    if (ui.barra) ui.barra.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    mostrarAviso(ui, 'Tu navegador no puede mostrar la maqueta en 3D (WebGL no está disponible). La simulación y el cuadro de mando funcionan igual.');
    if (ui.leyenda) ui.leyenda.innerHTML = '';
    if (ui.ayuda) ui.ayuda.textContent = '';
    return false;
  }
  if (ui.barra) ui.barra.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  const av = ui.escenario.querySelector('.e3d-aviso'); if (av) av.remove();
  const cv = S.renderer.domElement;
  if (cv.parentNode !== ui.escenario) ui.escenario.insertBefore(cv, ui.capa);
  S.io.observe(ui.escenario); S.ro.observe(ui.escenario);
  return true;
}
function cargarEventos(eventos, decisiones) {
  S.eventosOriginales = Array.isArray(eventos) ? eventos : [];
  S.eventos = S.eventosOriginales.filter((e) => e && typeof e.t === 'number').slice().sort((a, b) => a.t - b.t);
  S.dec = decisiones && typeof decisiones === 'object' ? decisiones : {};
  const ts = S.eventos.map((e) => e.t);
  S.t0 = ts.length ? Math.min(...ts) - 8 : 8 * 60;
  S.t1 = ts.length ? Math.max(...ts) + 15 : 9 * 60;
  S.rate = Math.max(1, (S.t1 - S.t0) / 48);
}

const Escena3D = {
  version: 2,
  /* ---------- v2: mundo a pantalla completa ---------- */
  montar(contenedor) {
    const cont = typeof contenedor === 'string' ? document.querySelector(contenedor) : contenedor;
    if (!cont) return false;
    S.montado = cont;
    const ok = activarContenedor(cont, true);
    if (ok) { ajustarTamano(); S.sucio = true; if (S.reducido) pintar(0); else despertar(); }
    return ok;
  },
  mapa(estados) {
    S.estadosMapa = estados || {};
    if (!S.ui) { if (!S.montado) return; activarContenedor(S.montado, true); }
    if (!S.listo) return;
    if (S.modo !== 'mapa' || S.irA) transicion();
    cerrarFicha(); S.hovObj = null; S.vuelo = S.iner = null; S.usuario = { az: 0, po: 0, zoom: 1 };
    S.modo = 'mapa'; S.irA = null; S.play = false; S.general = false;
    limpiarEtiquetas();
    if (!S.D) { S.fase = S.fase || 'C'; S.eventos = []; S.t0 = 0; S.t1 = 1; S.D = nuevoEstado(); configurarMaqueta(); }
    actualizarAria(false); S.sucio = true;
    if (S.reducido) pintar(0); else despertar();
  },
  onLugar(cb) { S.cbLugar = typeof cb === 'function' ? cb : null; },
  irA(lugar) {
    if (!S.listo || !(LUGARES[lugar] || lugar === 'cooperativa')) return;
    transicion(); S.irA = lugar; S.hover = null;
    S.sucio = true; if (S.reducido) pintar(0); else despertar();
  },
  velocidad(v) {
    const n = Number(v); if (!(n > 0)) return S.vel;
    S.vel = clamp(n, 0.25, 64); actualizarControles(); return S.vel;
  },
  pausa(b) {
    if (!S.listo) return;
    S.play = b === undefined ? !S.play : !b;
    if (S.play && S.fin) { reiniciarDia(); }
    actualizarControles(); despertar();
    return !S.play;
  },
  /* Zonas ocupadas por el HUD flotante, en píxeles del escenario: el encuadre, las placas y las etiquetas las evitan */
  margenes(m) {
    const v = (x) => Math.max(0, Math.round(+x || 0));
    m = m || {};
    S.margen = { arriba: v(m.arriba), derecha: v(m.derecha), abajo: v(m.abajo), izquierda: v(m.izquierda) };
    for (const e of ETQ.values()) e.w = 0;
    S.sucio = true;
    if (S.listo && S.ui) { if (S.reducido) pintar(0); else despertar(); }
  },
  rayosX(activar, estado) {
    const cambia = HOLO.activo !== !!activar;
    HOLO.activo = !!activar;
    if (estado !== undefined && estado !== null) HOLO.estado = estado;
    if (!S.listo) return;
    if (cambia) {
      actualizarControles(); pintarLeyenda(); actualizarAria(false);
      anunciar(HOLO.activo ? 'Vista de datos activada.' : 'Vista de datos desactivada.');
    }
    S.sucio = true;
    if (S.reducido) { HOLO.mezcla = HOLO.activo ? 1 : 0; pintar(0); } else despertar();
  },
  /* Cámara y fichas: teclado del juego */
  mover(dx, dy) { if (!S.listo || S.modo === 'mapa') return; const m = (S.usuario.mov || _cero).clone(); desplazar(-dx * 70, -dy * 70); const n = S.usuario.mov.clone(); S.usuario.mov = m; volar({ mov: n }, 240); },
  acercar(f) { if (!S.listo) return; volar({ zoom: clamp((S.vuelo ? S.vuelo.a.zoom : S.usuario.zoom) * f, 0.35, 1.9) }, 260); },
  recentrar() { if (S.listo) volar({ az: 0, po: 0, zoom: 1, mov: _cero }, 620); },
  cerrarFicha() { return cerrarFicha(); },
  piezas() { return piezas().map((o) => ({ k: o.k, id: o.id, px: Escena3D._proyectar(o.x, o.y, o.z).slice(0, 2) })); },
  ficha(k, id) { const o = buscarPieza(k, id); if (o) abrirFicha(o); return !!o; },
  /* Movimiento aunque el sistema pida reducirlo; se recuerda en este navegador */
  movimiento(b) { try { if (b) localStorage.setItem(CLAVE_MOV, '1'); else localStorage.removeItem(CLAVE_MOV); } catch (e) { /* sin almacenamiento: solo esta vez */ } if (S.listo) { S.reducido = quiereReducido(); S.sucio = true; despertar(); } },
  /* ---------- reproducción (v1 y v2) ---------- */
  reproducir(fase, eventos, decisiones, opciones) {
    const f = FASES.includes(String(fase)) ? String(fase) : null;
    if (!f) return;
    const o = opciones || {};
    let cont = S.montado;
    if (!cont) { cont = document.querySelector(`.escena3d[data-fase="${f}"]`); if (!cont) return; }
    const ok = activarContenedor(cont, !!S.montado);
    S.fase = f; S.vivoReal = false;
    cargarEventos(eventos, decisiones);
    if (!ok) { if (S.ui.reloj) S.ui.reloj.textContent = hhmm(S.t1); return; }
    if (o.velocidad) S.vel = clamp(Number(o.velocidad) || 1, 0.25, 64);
    S.resumen = o.resumen && typeof o.resumen === 'object' ? o.resumen : null;
    S.practica = normPractica(o.practica); S.opsIdx = null; S.trIdx = {};
    S.onTick = typeof o.onTick === 'function' ? o.onTick : (S.montado ? S.onTick : null);
    transicion(); S.modo = 'fase'; S.irA = null; S.usuario = { az: 0, po: 0, zoom: 1 }; S.general = false; S.celeb = null;
    S.M.halos.forEach((h) => { h.visible = false; });
    if (S.ui.barra) S.ui.barra.querySelector('[data-acc="general"]').setAttribute('aria-pressed', 'false');
    S.ema = 0; S.nAd = -60;   // los primeros cuadros cargan texturas: no cuentan para la nitidez
    cerrarFicha(); S.vuelo = S.iner = null;
    reiniciarDia();
    pintarLeyenda();
    if (S.reducido) { avanzarEventos(Infinity, true); S.simT = S.t1; S.fin = false; asentar(); S.play = false; }
    else S.play = o.pausado ? false : true;
    actualizarControles();
    ajustarTamano();
    actualizarAria(false);
    if (S.reducido) { pintar(0); tick(true); } else despertar();
  },
  /* después de simular, la cooperativa sigue en tiempo real: la maqueta muestra lo que pasa a esta hora y avanza minuto a minuto.
     Antes de abrir espera a la hora de apertura; después del cierre se queda como acabó el día */
  enVivo(activar) {
    S.vivoReal = !!activar;
    if (!S.vivoReal || !S.listo || !S.fase || !S.ui || S.modo === 'mapa') return false;
    const t = minutoReal();
    saltarA(t);
    S.play = !S.reducido && t < S.t1;
    pintarLeyenda(); actualizarControles(); actualizarAria(false);
    if (S.reducido) pintar(0); else despertar();
    tick(true);
    return { estado: t < S.t0 ? 'antes' : t >= S.t1 ? 'cerrada' : 'abierta', abre: hhmm(S.t0), cierra: hhmm(S.t1) };
  },
  actualizar(eventos, decisiones) {
    if (!S.listo || !S.fase || !S.ui || S.modo === 'mapa') return;
    const t = S.simT, fin = S.fin;
    cargarEventos(Array.isArray(eventos) ? eventos : S.eventosOriginales, decisiones || S.dec);
    const tt = S.reducido || fin ? S.t1 : clamp(t, S.t0, S.t1);
    limpiarEtiquetas(); HOLO.nodos.clear();
    S.D = nuevoEstado();
    configurarMaqueta(true);
    iniciarHeap();
    S.idx = 0; S.simT = tt; S.trIdx = {};
    avanzarEventos(tt, true);
    asentar();
    S.fin = !S.reducido && tt >= S.t1;
    S.M.pantalla.sucia = true;
    pintarLeyenda(); actualizarControles(); actualizarAria(false);
    S.sucio = true;
    if (S.reducido) pintar(0); else despertar();
  },
  /* ---------- práctica del estudiante (contrato v3) ---------- */
  modoComparar(activar) {
    S.comparar = !!activar; if (S.D && S.listo) { const x = S.D.rit ? S.D.rit.uX : 0; planRitmo(); S.D.rit.uX = x; }
    // La estructura se ve trabajando en el mundo: el modo comparar enciende la vista de datos (y la deja como estaba al salir)
    if (S.comparar && S.practica && S.listo && !HOLO.activo) { S.rayosPorComparar = true; Escena3D.rayosX(true); }
    else if (!S.comparar && S.rayosPorComparar) { S.rayosPorComparar = false; if (HOLO.activo) Escena3D.rayosX(false); }
    if (S.comparar && !S.practica) anunciar('Modo comparar: aún no hay práctica cargada.');
    else if (S.practica) { const V = textoVeredicto(S.practica.k, S.practica.valida); anunciar(S.comparar ? `Tu código frente a la referencia. ${V.txt}` : 'Modo comparar desactivado.'); }
    S.sucio = true; if (S.reducido) pintar(0); else despertar();
    return S.comparar;
  },
  practica(p) {
    S.practica = normPractica(p); S.opsIdx = null; S.trIdx = {}; if (S.D && S.listo) { const x = S.D.rit ? S.D.rit.uX : 0; planRitmo(); S.D.rit.uX = x; animarRitmo(0); }
    S.sucio = true; if (S.listo && S.ui) { if (S.reducido) pintar(0); else despertar(); }
    return S.practica ? Object.assign({}, S.practica) : null;
  },
  celebrar(fase, categoria) {
    if (!S.listo || !S.ui) return;
    const f = FASES.includes(String(fase)) ? String(fase) : S.fase;
    const cat = catNorm(categoria);
    const lugares = f === 'final' ? ['patio', 'almazara', 'depositos', 'mercado'] : [LUGAR_FASE[f] || 'patio'];
    S.M.halos.forEach((h) => { h.visible = false; h.material.color.copy(cc(cat ? CATEGORIAS[cat].color : P.uja)); });
    S.celeb = { t0: performance.now(), dur: 2600, halos: lugares.map((l, i) => { const [x, z, r] = centroLugar(l), h = S.M.halos[i]; h.position.set(x, 0.4, z); return [h, r * 1.05]; }) };
    anunciar(cat ? `Categoría lograda: ${CATEGORIAS[cat].nombre.toLowerCase()}.` : 'Objetivo cumplido en este eslabón.');
    S.sucio = true;
    if (S.reducido) pintar(0); else despertar();
  },
  detener() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0; S.play = false;
    limpiarEtiquetas(); HOLO.nodos.clear();
    if (S.io) S.io.disconnect(); if (S.ro) S.ro.disconnect();
    if (S.onVis) document.removeEventListener('visibilitychange', S.onVis);
    if (S.mq && S.onMq) S.mq.removeEventListener('change', S.onMq);
    const tirar = (esc) => esc && esc.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); }
      if (o.isInstancedMesh) o.dispose();
    });
    tirar(S.escena); tirar(HOLO.escena);
    if (S.post) { S.post.rt.dispose(); S.post.rt2.dispose(); if (S.post.gtao) S.post.gtao.dispose(); S.post.m.dispose(); }
    for (const t of TEX.values()) t.dispose(); TEX.clear();
    if (DET.rt) DET.rt.dispose(); if (DET.env) DET.env.dispose(); DET.rt = DET.env = DET.tex.value = null; MATS_KIT.clear();
    if (S.renderer) { S.renderer.domElement.remove(); S.renderer.dispose(); S.renderer.forceContextLoss(); }
    for (const ui of S.uis.values()) ui.raiz.remove();
    for (const c of S.desocultados) c.hidden = true;
    HOLO.activo = false; HOLO.mezcla = 0; HOLO.estado = null;
    Object.assign(S, {
      listo: false, sinWebGL: false, renderer: null, escena: null, camara: null, M: null, fase: null, eventos: [], dec: {},
      cont: null, ui: null, desocultados: new Set(), uis: new Map(), io: null, ro: null, mq: null, onVis: null, onMq: null, D: null,
      vista: null, trans: null, celeb: null, general: false, montado: null, modo: 'fase', irA: null, hover: null, post: null, onTick: null
    });
  },
  /* ---------- diagnóstico (fuera del contrato) ---------- */
  _proyectar(x, y, z) { const v = new THREE.Vector3(x, y, z).project(S.camara); return [Math.round((v.x * 0.5 + 0.5) * S.anchoEsc), Math.round((-v.y * 0.5 + 0.5) * S.altoEsc), S.camara.view && S.camara.view.enabled ? [S.camara.view.offsetX, S.camara.view.offsetY] : null, S.vista && S.vista.t.toArray().map(Math.round)]; },
  _ritmo(v) { const u = v != null ? v : uRitmo(); if (v != null) colocarTractores(v, 0); return { u: +u.toFixed(1), tu: cuentaRitmo('tu', u), ref: cuentaRitmo('ref', u), R: S.D.rit && S.D.rit.R, resumen: S.resumen && Object.keys(S.resumen).length, tractores: S.D.tractores.map((t) => [+t.pos.x.toFixed(1), +t.pos.z.toFixed(1), t.estado]) }; },
  _diag() {
    if (!S.renderer) return { webgl: !S.sinWebGL };
    let mallas = 0; S.escena.traverse((o) => { if (o.isMesh || o.isLineSegments || o.isSprite) mallas++; });
    return { fps: S.fps, movil: S.movil, sombras: S.renderer.shadowMap.enabled, post: !!S.post, olivos: S.M.olivos, mallas, llamadas: S.renderer.info.render.calls, triangulos: S.renderer.info.render.triangles, pixelRatio: +S.renderer.getPixelRatio().toFixed(2), escala: S.escala, ema: S.ema && +S.ema.toFixed(1), fase: S.fase, horas: [S.t0, S.simT, S.t1].map((v) => Math.round(v || 0)), noche: +(S.noche || 0).toFixed(2), modo: S.modo, reloj: hhmm(S.simT), fin: S.fin, rayos: HOLO.activo, estado: S.D ? textoEstado() : '' };
  },
  _holo() { return [...HOLO.nodos].map(([k, o]) => [k, o.pos.toArray().map((v) => +v.toFixed(1)), o.txt, o.est, +o.esc.toFixed(2)]); },
  _medir(n = 60) {
    if (!S.renderer) return null;
    const gl = S.renderer.getContext(), px = new Uint8Array(4), t = performance.now();
    for (let i = 0; i < n; i++) { if (S.D) animar(1 / 60); colocarCamara(1 / 60); if (HOLO.activo) actualizarHolo(1 / 60); pintar(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    return +((performance.now() - t) / n).toFixed(2);
  },
  _paso(seg) {
    if (!S.renderer || S.reducido) return;
    for (let k = 0; k < seg * 30; k++) {
      if (S.play && !S.fin && S.modo !== 'mapa') { S.simT += S.rate * S.vel / 30; avanzarEventos(S.simT, false); if (S.simT >= S.t1) finDia(); }
      if (S.D) animar(1 / 30);
      colocarCamara(1 / 30);
      if (HOLO.activo) actualizarHolo(1 / 30);
    }
    if (S.trans) S.trans.t0 -= 5000;
    HOLO.mezcla = HOLO.activo ? 1 : 0;
    colocarCamara(1 / 30);
    pintar(1 / 30); actualizarAria(false); tick();
  }
};

window.Escena3D = Escena3D;
export default Escena3D;
