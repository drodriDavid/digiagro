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
  parcela: '#a77a4c', parcelaEx: '#efe6d4'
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
const fmt = new Intl.NumberFormat('es-ES');
const fmt1 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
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
  C: { t: [-8, 2, 0], d: 52, az: 0.12, po: 0.98 },   // ronda 1: la cola de tractores entra en cuadro (es la estructura)
  D: { t: [29, 14.8, 6], d: 60, az: -0.62, po: 1.08 },   // ronda 5: franja libre arriba para el montículo y el AVL
  E: { t: [31.4, 0.2, 24.8], d: 27, az: 0.04, po: 0.98 },   // ronda 4: casilleros y botellero enteros
  F: { t: [64, 6, -2], d: 58, az: 0.14, po: 0.78 },
  G: { t: [-71, 0, -50], d: 42, az: 0.12, po: 0.9 },
  H: { t: [95, 2, -2], d: 32, az: -0.4, po: 1.02 },
  TODO: { t: [22, 0, 3], d: 100, az: -0.12, po: 1.0 },
  MAPA: { t: [20, 0, -4], d: 150, az: 0.0, po: 1.2 }
};
const VISTA_FASE = { A: 'AB', B: 'AB', C: 'C', D: 'D', E: 'E', F: 'F', G: 'G', H: 'H', final: 'TODO' };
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
.e3d-capa{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.e3d-etq{position:absolute;left:0;top:0;font-size:13px;line-height:1.25;background:rgba(255,255,255,.92);border:1px solid ${P.marco};padding:2px 7px;white-space:nowrap;color:${P.tinta};will-change:transform}
.e3d-etq .e3d-n{font-family:'JetBrains Mono',ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;font-size:12.5px}
.e3d-etq--uja{border-color:${P.uja};color:${P.uja};font-weight:600}
.e3d-etq--error{border-color:${P.error};color:${P.error};font-weight:600}
.e3d-etq--sec{color:${P.gris}}
.e3d-lugares{position:absolute;inset:0;pointer-events:none}
.e3d-lugar{position:absolute;left:0;top:0;pointer-events:auto;font:inherit;font-size:14px;font-weight:600;background:rgba(255,255,255,.92);border:1px solid ${P.marco};color:${P.tinta};padding:3px 9px;border-radius:2px;cursor:pointer;white-space:nowrap;transform:translate(-50%,-50%);opacity:.0;transition:opacity .2s}
.e3d-lugar.vis,.e3d-lugar:focus-visible,.e3d-lugar:hover{opacity:1}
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
/* Ayudas de construcción                                              */
/* ================================================================== */
const mat = (c, extra) => new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, extra || {}));
function malla(geo, m, x, y, z, padre) {
  const o = new THREE.Mesh(geo, typeof m === 'string' ? mat(m) : m);
  o.position.set(x, y, z);
  (padre || S.escena).add(o);
  return o;
}
/* Caja con chaflán: ExtrudeGeometry con un bisel de un segmento */
function geoBisel(w, h, d, b) {
  b = Math.min(b, w / 4, h / 4, d / 4);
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
function texturaDe(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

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
  const M = {}; S.M = M;

  // Luces
  M.hemi = new THREE.HemisphereLight('#dfe9f2', P.tierraB, 1.6);
  E.add(M.hemi);
  const sol = new THREE.DirectionalLight('#fff1dc', 2.4);
  E.add(sol, sol.target);
  if (!S.movil) {
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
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
    const tops = [], X = mapa ? 560 : 2400, base = mapa ? -40 : -30;
    for (let x = -X; x <= X; x += paso) {
      const ruido = 0.42 + 0.33 * Math.abs(Math.sin(x * (mapa ? 0.011 : 0.0037) * sem + sem)) + 0.25 * Math.abs(Math.sin(x * (mapa ? 0.03 : 0.011) + 1.7 * sem));
      const bulto = pico ? pico * Math.exp(-Math.pow((x + (mapa ? 30 : 120)) / (mapa ? 85 : 230), 2)) : 0;
      tops.push([x, alto * ruido + bulto + (hash01(x * 0.37 + sem) - 0.5) * alto * 0.12, z + Math.sin(x * 0.02) * (mapa ? 6 : 18)]);
    }
    const pos = [], colv = [], a0 = mapa ? 0 : 1;
    for (let i = 0; i < tops.length - 1; i++) {
      // Dos bandas por columna: cresta facetada (vertiente de sol más clara) y falda que se funde con la niebla
      const [xa, ya, za] = tops[i], [xb, yb, zb] = tops[i + 1], f1 = yb > ya ? 1 : 0.84, f2 = yb > ya ? 0.9 : 0.76, f3 = 0.86;
      const ja = (hash01(i * 3.1 + sem) - 0.5) * paso * 0.5, jb = (hash01((i + 1) * 3.1 + sem) - 0.5) * paso * 0.5;
      const ma = base + (ya - base) * 0.58, mb = base + (yb - base) * 0.58, am = mapa ? 0.92 : 1;
      pos.push(xa + ja, ma, za, xa, ya, za, xb, yb, zb, xa + ja, ma, za, xb, yb, zb, xb + jb, mb, zb);
      colv.push(f1, f1, f1, am, f1, f1, f1, 1, f1, f1, f1, 1, f2, f2, f2, am, f2, f2, f2, 1, f2, f2, f2, am);
      pos.push(xa, base, za, xa + ja, ma, za, xb + jb, mb, zb, xa, base, za, xb + jb, mb, zb, xb, base, zb);
      colv.push(f3, f3, f3, a0, f3, f3, f3, am, f3, f3, f3, am, f3, f3, f3, a0, f3, f3, f3, am, f3, f3, f3, a0);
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
  const farolas = [[-40, -3], [-40, 17], [-10, 24.5], [12, 24.5], [40, 24.5], [70, 24.5], [100, 24.5], [84, -20], [44, -10]];
  const fusteG = new THREE.CylinderGeometry(0.09, 0.13, 5.6, 6); fusteG.translate(0, 2.8, 0);
  const cabezaG = geoBisel(1.1, 0.22, 0.42, 0.06); cabezaG.translate(0.45, 5.6, 0);
  const fim = new THREE.InstancedMesh(fusteG, mat('#55585a'), farolas.length), cim = new THREE.InstancedMesh(cabezaG, mat('#3f4244'), farolas.length);
  farolas.forEach(([x, z], i) => { m4.makeRotationY(i % 2 ? Math.PI : 0).setPosition(x, 0, z); fim.setMatrixAt(i, m4); cim.setMatrixAt(i, m4); });
  E.add(fim, cim);

  // Recepción: caseta y pantalla de registro
  M.caseta = nave(-14, -6, 6, 4.5, 3.4, P.chapa, null);
  caja(0.3, 6.4, 0.3, '#55585a', L.recepX - 5, 0, -4.6); caja(0.3, 6.4, 0.3, '#55585a', L.recepX + 5, 0, -4.6);
  const lz = lienzo(640, 360), tex = texturaDe(lz);
  const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 6.3), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  pantalla.position.set(L.recepX, 5.4, -4.3); pantalla.rotation.y = -0.4;
  const trasera = cajaB(11.6, 6.7, 0.25, P.tinta, 0, 0, 0, 0.06); trasera.position.set(L.recepX, 5.4, -4.48); trasera.rotation.y = -0.4;
  E.add(pantalla);
  M.pantalla = { lienzo: lz, ctx: lz.getContext('2d'), tex, sucia: true };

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
    const g = new THREE.CylinderGeometry(0.55, 0.8, h, 8); g.translate(0, h / 2, 0);
    M.chimeneasProc.push(malla(g, '#8d8478', x, 0, z), caja(1.9, 0.3, 1.9, '#6f675d', x, h - 0.2, z));
    return new THREE.Vector3(x, h + 0.2, z);
  });
  // Respiradero de la almazara: de él sale el vapor de la batidora
  const N_ = L.nave;
  M.vapor = new THREE.Vector3(N_.x + 3, N_.h + 2.6, N_.z - 2);
  malla(new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8).translate(0, 0.8, 0), '#9aa1a4', M.vapor.x, N_.h + 1.0, M.vapor.z);
  malla(new THREE.CylinderGeometry(0.75, 0.75, 0.18, 8), '#6c7378', M.vapor.x, N_.h + 2.7, M.vapor.z);
  // Montones de orujo y de hueso junto a la almazara
  const monG = new THREE.ConeGeometry(1, 1, 11); monG.translate(0, 0.5, 0);
  const orujo = malla(monG, P.orujo, 22, 0, -13); orujo.scale.set(5, 2.6, 4);
  const hueso = malla(monG, P.hueso, 13, 0, -12); hueso.scale.set(3, 1.8, 2.6);

  // Estantería de botellas (bodega)
  const B = L.botellas, anchoEst = B.cols * B.dx + 0.8;
  for (let f = 0; f < B.filas; f++) cajaB(anchoEst, 0.14, 1.15, P.tronco, B.x0 + anchoEst / 2 - 0.4, 0.5 + f * 1.25, B.z, 0.04);
  cajaB(0.18, 4.2, 1.15, P.tronco, B.x0 - 0.45, 0, B.z, 0.05); cajaB(0.18, 4.2, 1.15, P.tronco, B.x0 + anchoEst - 0.35, 0, B.z, 0.05);
  const perfil = [[0, 0], [0.26, 0], [0.27, 0.6], [0.12, 0.8], [0.1, 0.98], [0, 0.98]].map(([a, b]) => new THREE.Vector2(a, b));
  M.botellas = instanciada(new THREE.LatheGeometry(perfil, 10), NBOT, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.05 }));
  M.botellas.count = NBOT;

  // Depósitos de acero inoxidable (instanciados), nivel visible, aros, aspas, focos
  const acero = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
  const cuerpoG = new THREE.CylinderGeometry(1.45, 1.45, 6, 14); cuerpoG.translate(0, 3.3, 0);
  const techoG = new THREE.ConeGeometry(1.5, 0.9, 14); techoG.translate(0, 6.75, 0);
  const patasG = new THREE.CylinderGeometry(1.2, 1.3, 0.3, 12); patasG.translate(0, 0.15, 0);
  M.depCuerpo = instanciada(cuerpoG, NDEP, acero); M.depTecho = instanciada(techoG, NDEP, acero.clone());
  M.depPata = instanciada(patasG, NDEP, mat('#6f7472'));
  M.depCuerpo.count = M.depTecho.count = M.depPata.count = NDEP;
  M.depBanda = instanciada(new THREE.CylinderGeometry(1.48, 1.48, 0.26, 14), NDEP, mat(P.aceite)); M.depBanda.count = NDEP;
  construirExtrasDeposito();
  const nivelG = new THREE.BoxGeometry(0.32, 1, 0.14); nivelG.translate(0, 0.5, 0);
  M.depNivel = instanciada(nivelG, NDEP, mat(P.aceite)); M.depNivel.count = NDEP;
  const marcoNivel = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 5.6, 0.08), mat(P.tinta), NDEP);
  for (let k = 0; k < NDEP; k++) { const p = posDeposito(k); m4.makeTranslation(p.x, 3.3, p.z + 1.47); marcoNivel.setMatrixAt(k, m4); }
  E.add(marcoNivel);
  const aroG = new THREE.TorusGeometry(1.75, 0.13, 6, 28); aroG.rotateX(Math.PI / 2);
  M.aros = instanciada(aroG, NDEP, mat(P.uja));
  M.aspas = instanciada(geoBisel(3.4, 0.3, 0.4, 0.06), NDEP * 2, mat(P.tinta));
  const focoG = new THREE.ConeGeometry(0.75, 1.2, 3); focoG.rotateX(Math.PI); focoG.translate(0, 0.6, 0);
  M.focos = instanciada(focoG, NDEP, mat(P.error));
  M.numeros = [];

  // Tuberías, válvulas y tubería general
  const tuboG = new THREE.CylinderGeometry(0.2, 0.2, 1, 8); tuboG.translate(0, 0.5, 0);
  M.tubos = instanciada(tuboG, 64, new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.5, roughness: 0.4 }));
  M.valvulas = instanciada(geoBisel(0.8, 0.8, 0.8, 0.1), 32, mat(P.error));
  M.general = instanciada(new THREE.CylinderGeometry(0.28, 0.28, 1, 8).translate(0, 0.5, 0), 6, new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.5, roughness: 0.4 }));

  // Mercado: muelle, camión, archivo
  const Mu = L.muelle;
  cajaB(14, 1.2, 12, P.hormigon, Mu.x, 0, Mu.z, 0.15);
  M.camionProc = [cajaB(2.8, 3, 2.9, P.tractor, Mu.x + 2, 0.4, Mu.z + 9.6, 0.25), cajaB(1.2, 1.2, 2.7, P.cristal, Mu.x + 3.05, 1.9, Mu.z + 9.6, 0.1),
    cajaB(9.2, 0.5, 3.1, P.remolque, Mu.x - 4, 1.0, Mu.z + 9.6, 0.08), cajaB(9.2, 3.2, 0.12, P.remolque, Mu.x - 4, 1.5, Mu.z + 11.1, 0.03)];
  const ruedaC = new THREE.CylinderGeometry(0.6, 0.6, 0.42, 10); ruedaC.rotateX(Math.PI / 2);
  for (const x of [-7.2, -5.6, 2]) for (const s of [-1, 1]) M.camionProc.push(malla(ruedaC, P.rueda, Mu.x + x, 0.6, Mu.z + 9.6 + s * 1.45));
  const A = L.archivo;
  cajaB(12.4, 6.2, 0.5, P.nave, A.x, 0, A.z - 2.3, 0.12);
  cajaB(0.5, 6.2, 4.6, P.nave, A.x - 6.1, 0, A.z, 0.12); cajaB(0.5, 6.2, 4.6, P.nave, A.x + 6.1, 0, A.z, 0.12);
  cajaB(13.4, 0.45, 5.4, P.teja, A.x, 6.2, A.z, 0.1);
  M.cajones = instanciada(geoBisel(1.25, 1.05, 1.6, 0.08), NCAJ, mat('#ffffff')); M.cajones.count = NCAJ;

  // Campo: parcelas, banderas, focos de repilo con su círculo de 500 m, malla/quadtree
  M.parcelas = instanciada(geoBisel(2.7, 0.16, 2.9, 0.05), NPAR, mat('#ffffff')); M.parcelas.count = NPAR;
  const astaG = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 4); astaG.translate(0, 1.3, 0);
  const banderaG = new THREE.BoxGeometry(1.0, 0.6, 0.05); banderaG.translate(0.5, 2.25, 0);
  M.astas = instanciada(astaG, NPAR, mat(P.tinta)); M.banderas = instanciada(banderaG, NPAR, mat(P.uja2));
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
  const rueda = new THREE.CylinderGeometry(1, 1, 1, 12); rueda.rotateX(Math.PI / 2);
  M.tCuerpo = instanciada(cuerpo, MAXT, mat(P.tractor));
  M.tCab = instanciada(cab, MAXT, new THREE.MeshStandardMaterial({ color: P.cristal, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.55 }));
  M.tTecho = instanciada(techo, MAXT, mat('#2c3a30'));
  M.tRem = instanciada(rem, MAXT, mat(P.remolque));
  M.tPico = instanciada(pico, MAXT, mat(P.vuelo));
  M.tPlana = instanciada(planaG, MAXT, mat(P.suelo));
  M.tRueda = instanciada(rueda, MAXT * 6, mat(P.rueda));

  // Montones, lotes en tránsito, palés
  M.montones = instanciada(new THREE.ConeGeometry(1, 1, 8, 2).translate(0, 0.5, 0).toNonIndexed(), 64, mat('#ffffff'));
  construirAceitunasMonton();
  M.trCubo = instanciada(geoRacimo(S.movil ? 10 : 18, 0.55, 0.45, 3), 16, matPlano());
  M.trLosa = instanciada(geoBisel(1.5, 0.45, 1.5, 0.08), 16, mat(P.suelo));
  M.palets = instanciada(geoBisel(1.4, 1.0, 1.2, 0.08), 36, mat(P.palet));
  M.carretillasH = instanciada(geoCarretilla(), 3, matPlano()); M.carretillasH.count = 0;
  const aroB = new THREE.TorusGeometry(0.45, 0.07, 6, 18); aroB.rotateX(Math.PI / 2);
  M.aroBot = malla(aroB, P.uja, 0, -50, 0);

  // Partículas: aceituna, gotas de aceite, polvo y humo
  M.part = instanciada(geoRacimo(3, 0.12, 0.08, 5).translate(0, -0.1, 0), 180, matPlano());
  M.gotas = instanciada(new THREE.IcosahedronGeometry(0.34, 0), 120, mat(P.aceite, { emissive: '#3a3300' }));
  M.polvo = instanciada(new THREE.IcosahedronGeometry(0.42, 0), S.movil ? 50 : 140, new THREE.MeshLambertMaterial({ color: '#dcc7a3', flatShading: true }));
  M.humo = instanciada(new THREE.IcosahedronGeometry(0.62, 0), S.movil ? 40 : 90, new THREE.MeshLambertMaterial({ color: '#f4f1ea', emissive: '#4a4845', flatShading: true }));
  M.polvo.castShadow = M.humo.castShadow = false;

  // Halos de logro
  M.halos = [0, 1, 2, 3].map(() => {
    const h = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 96), new THREE.MeshBasicMaterial({ color: P.uja, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    h.rotation.x = -Math.PI / 2; h.position.y = 0.4; h.visible = false; E.add(h); return h;
  });

  construirLugares();
  construirVida();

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
const CAMINOS = [[-121, 7, -42, 7, 9], [-71, -35, -71, 4, 4.6], [-42, 27, 110, 27, 4.6], [110, 27, 151, 27, 5], [-104, 7, -110, -99, 4], [126, 27, 132, -99, 4]];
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
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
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
    for (let k = 0; k < 3; k++) { cols[(i + k) * 3] = ct.r; cols[(i + k) * 3 + 1] = ct.g; cols[(i + k) * 3 + 2] = ct.b; olv[i + k] = o; }
  }
  sgn.setAttribute('color', new THREE.BufferAttribute(cols, 3)); sgn.setAttribute('aOlivar', new THREE.BufferAttribute(olv, 1)); sgn.computeVertexNormals(); sg.dispose();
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
  const corte = new THREE.Mesh(gc, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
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
  { r: [-11, -2, 15, 16], sin: ['O'] },
  { r: [42, -8, 84, 16], sin: [] },
  { r: [86, -15, 107, 15], sin: [] }
];
function materialSolera(r) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff' });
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
      if (s.hueco && s.hueco[0] === k) { tramo(ax, az, ax, s.hueco[1]); tramo(ax, s.hueco[2], bx, bz); } else tramo(ax, az, bx, bz);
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
  const mm = new THREE.Mesh(mergeGeometries([amar, blanco]), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  mm.receiveShadow = true; E.add(mm);
  // Charcos de alpechín (brillantes) y aceituna caída junto al patio
  const charcos = [];
  [[21, 1.5, 1.6], [23.5, 9.5, 1.1], [16.5, 13.5, 0.9], [44.5, 13, 1.2], [-6, 14.5, 0.8]].forEach(([x, z, r], k) => {
    const g = new THREE.CircleGeometry(1, 14), p = g.attributes.position;
    for (let i = 1; i < p.count; i++) { const f = r * (0.75 + 0.45 * hash01(i * 2.3 + k * 7)); p.setXY(i, p.getX(i) * f * 1.3, p.getY(i) * f); }
    charcos.push(g.rotateX(-Math.PI / 2).rotateY(k).translate(x, ALTO + 0.008, z));
  });
  const ch = new THREE.Mesh(mergeGeometries(charcos), new THREE.MeshPhongMaterial({ color: '#6a5140', specular: '#b0a08a', shininess: 80, polygonOffset: true, polygonOffsetFactor: -1 }));
  ch.receiveShadow = true; E.add(ch);
  // Aceituna caída: grupitos de 5 a 8 junto a los focos de trasiego (nunca sueltas)
  const focos = [[16.8, 2], [16.8, 6.5], [17, 11]], r = prng(31), nG = S.movil ? 1 : 2, gs = [];
  focos.forEach(([fx, fz], f) => { for (let g = 0; g < nG; g++) { const a = r() * 6.28, d = r() * 1.3, x = fx + Math.cos(a) * d, z = Math.min(15.6, fz + Math.sin(a) * d);
    gs.push(geoRacimo(5 + Math.floor(r() * 4), 0.22, 0.02, f * 10 + g).translate(x, ALTO - 0.02, z)); } });
  const ac = new THREE.Mesh(mergeGeometries(gs), matPlano()); ac.receiveShadow = true; E.add(ac);
}

/* Carretilla elevadora a lo Kenney (no está en los kits): chasis amarillo, contrapeso, mástil y horquillas */
function geoCarretilla() {
  const p = [], c = [], pz = (g, h) => { p.push(g); c.push(h); };
  pz(bisel3(2.2, 0.9, 1.3, 0.14, 0, 0.75, 0), '#f2b630'); pz(bisel3(0.7, 1.1, 1.3, 0.14, -0.95, 0.85, 0), '#3c3d45');
  for (const z of [-0.55, 0.55]) { pz(caja3(0.1, 1.5, 0.1, 0.55, 1.95, z), '#3c3d45'); pz(caja3(0.1, 1.5, 0.1, -0.55, 1.95, z), '#3c3d45'); }
  pz(bisel3(1.3, 0.1, 1.3, 0.03, 0, 2.72, 0), '#3c3d45'); pz(bisel3(0.5, 0.45, 0.8, 0.08, -0.1, 1.42, 0), '#2f3a44');
  for (const z of [-0.45, 0.45]) pz(caja3(0.12, 3.0, 0.12, 1.2, 1.6, z), '#5a5f66');
  for (const z of [-0.32, 0.32]) pz(caja3(1.2, 0.07, 0.16, 1.85, 0.35, z), '#5a5f66');
  for (const [x, z, rr] of [[0.7, 0.62, 0.38], [0.7, -0.62, 0.38], [-0.75, 0.62, 0.32], [-0.75, -0.62, 0.32]]) pz(new THREE.CylinderGeometry(rr, rr, 0.3, 8).rotateX(Math.PI / 2).translate(x, rr, z), '#2a2a2e');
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
  pon(geoCarretilla(), 11.2, 0.4, Math.PI * 0.92);
  pon(sacos, 7.6, 0.3, 0.1); pon(sacos, 6.2, 0.4, -0.15);
  [0, 1, 2, 3].forEach((k) => { pon(vacio, 4.4, 0.35, 0.05 * k).position.y = 0.08 + k * 0.2; });
  // Báscula: palés y sacos junto a la oficina
  pon(sacos, -20.5, -3.2, 0.3); pon(vacio, -22, -3.4, 0.9);
  const vent = unir([bisel3(1.9, 1.3, 0.22, 0.06, -12.4, 1.75, -3.62), caja3(1.5, 0.95, 0.05, -12.4, 1.78, -3.49), bisel3(2.1, 0.12, 0.5, 0.04, -12.4, 1.08, -3.4), bisel3(2.3, 0.1, 0.8, 0.03, -12.4, 2.55, -3.3)], ['#e9e4da', '#2f3a44', '#9aa1a4', GUION.chapa]);
  const mv = new THREE.Mesh(vent, mp); mv.castShadow = !S.movil; E.add(mv);
  { const c = lienzo(256, 64), g = c.getContext('2d'); g.fillStyle = P.uja; g.fillRect(0, 0, 256, 64); g.fillStyle = '#fff'; g.font = '700 34px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BÁSCULA', 128, 34); plano(texturaDe(c), 2.4, 0.6, -15.2, 2.35, -3.6, 0); }
  pon(sacos, -9.4, 15.1, 0.2); pon(sacos, -7.9, 15.2, -0.1);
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
  pz(new THREE.CylinderGeometry(1.75, 0.38, 2.3, 8).translate(0, 3.75, 0), '#d5dadc');
  pz(new THREE.CylinderGeometry(1.84, 1.84, 0.24, 8).translate(0, 4.98, 0), '#9aa1a4');
  pz(new THREE.CylinderGeometry(1.62, 1.62, 0.1, 8).translate(0, 5.0, 0), '#4a3550');            // boca llena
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
  const mn = new THREE.Mesh(mergeGeometries(ps), new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -1 }));
  E.add(mn);
}
/* Aceitunas sobre los montones del patio (dos tonos: envero violeta y negro) */
function construirAceitunasMonton() {
  const n = S.movil ? 64 * 5 : 64 * 16, im = instanciada(geoAceituna(0.11), n, new THREE.MeshLambertMaterial({ flatShading: true }));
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
    pz(new THREE.CylinderGeometry(0.9, 1.1, 1.1, 8).translate(cx + 4, 0.55, cz + 8), '#e9e3d6');    // pozo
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
    const cau = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); cau.receiveShadow = true; E.add(cau);
    // Adelfas: matas de verde oscuro con flores rosas, a ambas orillas
    const ad = [], ac = [];
    pts.forEach(([x, z], i) => { if (i % 2) return; for (const s of [-1, 1]) { const ox = x + s * (3.2 + hash01(i * 3 + s) * 1.2), oz = z + (hash01(i * 7 + s) - 0.5) * 2, yy = altura(ox, oz), r = 0.9 + hash01(i * 11 + s) * 0.5;
      ad.push(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.9, 1).translate(ox, yy + r * 0.8, oz)); ac.push('#4f6a3a');
      for (let k = 0; k < 4; k++) { const a = k * 1.7 + i; ad.push(new THREE.IcosahedronGeometry(0.17, 0).translate(ox + Math.cos(a) * r * 0.8, yy + r * (1.1 + 0.25 * (k % 2)), oz + Math.sin(a) * r * 0.8)); ac.push(k % 2 ? '#e58fb0' : '#f3b6cb'); } } });
    meter(unir(ad, ac));
  }
  // Tendido eléctrico junto al camino de llegada: postes de madera y cables con catenaria
  { const postes = [], cables = []; let prev = null;
    for (let x = -118; x <= -44; x += 18.5) { const z = 1.6, y = altura(x, z);
      postes.push(new THREE.CylinderGeometry(0.13, 0.17, 7.5, 6).translate(x, y + 3.75, z), caja3(0.12, 0.12, 2.0, x, y + 7.1, z));
      if (prev) for (const dz of [-0.85, 0, 0.85]) { const seg = 10; for (let k = 0; k < seg; k++) { const t0 = k / seg, t1 = (k + 1) / seg, s0 = Math.sin(Math.PI * t0) * 0.9, s1 = Math.sin(Math.PI * t1) * 0.9;
        const a = new THREE.Vector3(lerp(prev[0], x, t0), lerp(prev[1], y, t0) + 7.2 - s0, z + dz), b = new THREE.Vector3(lerp(prev[0], x, t1), lerp(prev[1], y, t1) + 7.2 - s1, z + dz);
        cables.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.025, 3, false)); } }
      prev = [x, y]; }
    meter(unir(postes, postes.map((_, i) => (i % 2 ? '#4a4f55' : '#7a5b40'))));
    meter(unir(cables, cables.map(() => '#2a2b30')), false);
  }
  // Cartel de acceso al pie del camino, en el borde de la peana
  { const c = lienzo(512, 160), g = c.getContext('2d'); g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, 512, 160); g.fillStyle = P.uja; g.fillRect(0, 0, 512, 26); g.fillRect(0, 134, 512, 26);
    g.fillStyle = P.tinta; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 50px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillText('Olivarera El Orden', 256, 66);
    g.font = '600 30px "Source Sans 3","Segoe UI",Arial,sans-serif'; g.fillStyle = '#4c4345'; g.fillText('S. Coop. And.', 256, 108);
    const x = -110, z = 13.2, y = altura(x, z);
    meter(unir([caja3(0.18, 3.4, 0.18, x - 2.4, y + 1.7, z), caja3(0.18, 3.4, 0.18, x + 2.4, y + 1.7, z), bisel3(5.6, 1.9, 0.14, 0.04, x, y + 3.0, z - 0.1)], ['#6b4a33', '#6b4a33', '#3c3d45']));
    plano(texturaDe(c), 5.3, 1.65, x, y + 3.0, z + 0.0, 0); }
  // Montón de hoja y ramón de la limpiadora, junto al patio (decorado; no cuenta como aceituna)
  meter(unir([new THREE.ConeGeometry(2.3, 1.5, 9, 2).translate(4.6, 0.83, -2.4), new THREE.ConeGeometry(1.4, 0.9, 8, 1).translate(6.6, 0.53, -1.6)], ['#8a8a4c', '#7a7a42']));
  // Recolección viva: olivo con mantos verdes, dos vareadores y un remolque esperando
  { const [x0, z0] = RECO, y0 = altura(x0, z0), V = geoOlivo(0), mats = S.M.matsOlivo;
    const t = new THREE.Mesh(V.tronco, mats.tronco), k = new THREE.Mesh(V.copa, materialCopaSuelta());
    for (const o of [t, k]) { o.position.set(x0, y0, z0); o.scale.setScalar(1.15 * ESC_RECO); o.castShadow = !S.movil; E.add(o); }
    const manto = new THREE.Mesh(new THREE.CircleGeometry(4.2, 9).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#3f8a52', flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    manto.position.set(x0 + 0.5, y0 + 0.07, z0 + 0.4); manto.scale.set(1.2 * ESC_RECO, 1, ESC_RECO); manto.receiveShadow = true; E.add(manto);
    const ac = []; for (let i = 0; i < 40; i++) { const a = hash01(i * 3.3) * 6.28, r = Math.sqrt(hash01(i * 5.1)) * 3.6 * ESC_RECO; ac.push(geoAceituna(0.1).translate(x0 + 0.5 + Math.cos(a) * r * 1.2, y0 + 0.14, z0 + 0.4 + Math.sin(a) * r)); }
    meter(unir(ac, ac.map((_, i) => TONOS_ACEITUNA[i % 2])), false);
    const muneco = unir([
      bisel3(0.17, 0.62, 0.2, 0.04, 0, 0.31, 0.12), bisel3(0.17, 0.62, 0.2, 0.04, 0, 0.31, -0.12), bisel3(0.36, 0.66, 0.58, 0.08, 0, 0.95, 0),
      bisel3(0.46, 0.46, 0.46, 0.1, 0, 1.55, 0), new THREE.CylinderGeometry(0.4, 0.4, 0.05, 8).translate(0, 1.8, 0), new THREE.CylinderGeometry(0.22, 0.25, 0.2, 8).translate(0, 1.9, 0)
    ], ['#4a4f5e', '#4a4f5e', '#b5643f', '#e2b088', '#d9c28a', '#d9c28a']);
    const vareo = new THREE.CylinderGeometry(0.035, 0.035, 4.2, 4).translate(0, 2.1, 0);
    M.vareadores = [[x0 + 2.6 * ESC_RECO, z0 + 1.6 * ESC_RECO, 2.6], [x0 - 2.2 * ESC_RECO, z0 + 2.4 * ESC_RECO, -0.5]].map(([x, z, giro], i) => {
      const g = new THREE.Group(); g.position.set(x, altura(x, z) + 0.05, z); g.rotation.y = giro; g.scale.setScalar(ESC_RECO);
      const cuerpo = new THREE.Mesh(muneco, mp); cuerpo.castShadow = !S.movil;
      const palo = new THREE.Mesh(vareo, new THREE.MeshLambertMaterial({ color: '#c9a66b', flatShading: true })); palo.position.set(0.1, 1.2, 0.3); palo.rotation.x = -0.5;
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
  for (let k = 0; k < NDEP; k++) { const q = posDeposito(k); for (let j = 0; j < 8; j++) { const a = j / 8 * 6.283; pz(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 6).translate(q.x + Math.cos(a) * 1.28, 0.34, q.z + Math.sin(a) * 1.28), '#4a4f55'); } }
  // Rejillas de desagüe en las soleras
  for (const [x, z] of [[-28, 10.5], [-20, 3.8], [0, 4], [8, 13], [50, 1], [66, 8], [76, -4], [95, 6]]) {
    pz(caja3(1.4, 0.03, 0.5, x, 0.1, z), '#3c3d45'); for (let k = 0; k < 6; k++) pz(caja3(0.05, 0.035, 0.44, x - 0.55 + k * 0.22, 0.115, z), '#8a9296');
  }
  // Tornillería de las tolvas y las básculas
  for (const [x, z] of L.tolvas) for (let j = 0; j < 8; j++) { const a = j / 8 * 6.283; pz(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 6).rotateX(Math.PI / 2).translate(x + Math.cos(a) * 1.8, 4.98, z + Math.sin(a) * 1.8), '#4a4f55'); }
  const m = new THREE.Mesh(unir(p, c), matPlano()); E.add(m);
  // Manchas de aceite (oscuras y algo brillantes) junto a depósitos, almazara y muelle
  const man = [];
  [[47, 6], [55, -1.5], [60.5, 13], [71, 6], [80, 0], [38.5, 15], [41.5, 9], [26, 15.5], [-12, 8.5], [-25, 5.5]].forEach(([x, z], k) => {
    const g = new THREE.CircleGeometry(1, 10), q = g.attributes.position;
    for (let i = 1; i < q.count; i++) { const f = 0.5 + 0.5 * hash01(i * 1.9 + k * 5); q.setXY(i, q.getX(i) * f * 1.1, q.getY(i) * f * 0.8); }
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
  return { k: isFinite(k) && k > 0 ? clamp(k, 0.1, 50) : 1, valida: p.valida !== false, etiqueta: String(p.etiqueta || 'Tu implementación').slice(0, 48), traza: traza && traza.length ? traza : null, eventos, lista: T ? T.eventos : null, sumas: T && T.sumas || null };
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
function extraCola() { const k = kPractica(); return k > 1.12 ? Math.min(6, Math.round((k - 1) * 2.5)) : 0; }
function textoVeredicto(k, valida) {
  if (!valida) return { nivel: 'lento', txt: 'No válida: no supera las pruebas y el día se reproduce con la referencia.' };
  if (k > 1.12) return { nivel: 'lento', txt: `Más lento: ×${fmt1.format(k)} operaciones: más espera${S.fase === 'C' ? `, +${extraCola()} en cola` : ''} y la aceituna pierde categoría.` };
  if (k < 0.9) return { nivel: 'igual', txt: `Más rápido: ×${fmt1.format(k)} operaciones frente a la referencia.` };
  return { nivel: 'igual', txt: 'A la par de la referencia.' };
}
/* Mundo: cola fantasma de la referencia (C), tractores de más por el sobrecoste, rastro de saltos del hash (E) */
function geoTractorFantasma() {
  return unir([caja3(2.1, 1.0, 1.6, 0.6, 0.95, 0), caja3(1.0, 1.0, 1.2, 0.2, 1.9, 0), caja3(1.2, 0.6, 1.4, 2.2, 0.75, 0),
    new THREE.CylinderGeometry(0.78, 0.78, 0.4, 10).rotateX(Math.PI / 2).translate(0.5, 0.78, 0.84), new THREE.CylinderGeometry(0.78, 0.78, 0.4, 10).rotateX(Math.PI / 2).translate(0.5, 0.78, -0.84),
    caja3(3.6, 0.9, 1.9, -2.4, 1.0, 0)], ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff']);
}
function construirPractica() {
  const M = S.M;
  M.fantasma = new THREE.InstancedMesh(geoTractorFantasma(), new THREE.MeshLambertMaterial({ color: '#1f9a5f', emissive: '#00704a', emissiveIntensity: 0.3, transparent: true, opacity: 0.35, depthWrite: false }), 12);
  M.fantasma.count = 0; M.fantasma.frustumCulled = false; M.fantasma.renderOrder = 3; S.escena.add(M.fantasma);
  M.saltos = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 6).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#e39a12', toneMapped: false }), 96);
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
    const n = Math.min(12, D.colas.reduce((s, c) => s + c.length, 0)), zf = Math.max(...(L.carriles[D.colas.length] || [7])) + 4.6;
    for (let i = 0; i < n; i++) { _m.compose(_v.set(L.colaX0 - 13 - i * L.sepCola, 0.02, zf), _q.identity(), _s.set(1, 1, 1)); M.fantasma.setMatrixAt(nf++, _m); }
  }
  M.fantasma.count = nf; marcar(M.fantasma);
  if (nf) etiqueta('fantasma', `referencia · ${nf} en cola`, new THREE.Vector3(L.colaX0 - 13 - (nf - 1) * L.sepCola / 2, 3.6, Math.max(...(L.carriles[D.colas.length] || [7])) + 4.6), { clase: 'e3d-etq--sec', prio: 4 });
  else quitarEtiqueta('fantasma');
}
/* Tractores de más por el sobrecoste del código del estudiante: se suman a la cola visible, con un rótulo */
function tractoresSobrecoste() {
  const D = S.D, n = S.fase === 'C' && S.modo !== 'mapa' && S.D ? extraCola() : 0;
  if (!n) { quitarEtiqueta('sobrecoste'); return []; }
  const base = D.colas.reduce((s, c) => s + c.length, 0), out = [];
  for (let i = 0; i < n; i++) out.push({ id: 'sc' + i, tipo: i % 2 ? 'suelo' : 'vuelo', pos: new THREE.Vector3(L.colaX0 - (base + i) * L.sepCola, 0, carrilZ(0)), head: 0, recorrido: 0 });
  const ult = out[out.length - 1].pos;
  etiqueta('sobrecoste', `más lento: +${n} en cola por tu código (×${fmt1.format(kPractica())}) · la aceituna espera y pierde categoría`, new THREE.Vector3(ult.x + (n - 1) * L.sepCola / 2, 4.6, ult.z), { clase: 'e3d-etq--error', prio: 5 });
  return out;
}

/* ================================================================== */
/* Ronda nocturna 1: maquinaria viva, hojas y celebración sobria        */
/* ================================================================== */
const DECANTER = { x: 45, z: 17.2 };
function construirMaquinaria(E) {
  const M = S.M;
  // Aceitunas que avanzan por las cintas: la de alimentación (foso → tolvas) y las cuatro de salida de las tolvas
  const cintas = [[12.5, 18, 1.88, 5.8], ...L.tolvas.map(([, z]) => [19.8, 25.4, 2.42, z])];
  const porCinta = S.movil ? 5 : 12;
  M.cintas = { lista: cintas, n: porCinta, im: instanciada(geoAceituna(0.16), cintas.length * porCinta, matPlano()) };
  M.cintas.im.count = cintas.length * porCinta;
  for (let i = 0; i < M.cintas.im.count; i++) M.cintas.im.setColorAt(i, cc(TONOS_ACEITUNA[i % 2]));
  M.cintas.im.castShadow = false; E.add(M.cintas.im);
  // Rodillos de cabeza de las cintas (giran)
  const rod = new THREE.CylinderGeometry(0.2, 0.2, 1.0, 10).rotateX(Math.PI / 2);
  M.rodillos = { pos: cintas.flatMap(([x0, x1, y, z]) => [[x0, y - 0.2, z], [x1, y - 0.2, z]]), im: instanciada(rod, cintas.length * 2, mat('#4a4f55')) };
  M.rodillos.im.count = M.rodillos.pos.length; E.add(M.rodillos.im);
  // Decantador horizontal (centrífuga) con bastidor, bandas que giran, caño y bandeja de acero donde cae el hilo de aceite
  const g = new THREE.Group(); g.position.set(DECANTER.x, 0, DECANTER.z); E.add(g);
  const p = [], c = [], pz = (geo, h) => { p.push(geo); c.push(h); };
  pz(bisel3(5.6, 0.5, 2.0, 0.06, 0, 0.25, 0), '#cfc8bb');
  for (const x of [-2.1, 2.1]) pz(caja3(0.35, 1.2, 1.4, x, 1.1, 0), '#7a8186');
  pz(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 12).rotateZ(Math.PI / 2).translate(-3.1, 1.6, 0), '#3d6a48');      // motor
  pz(caja3(0.9, 0.5, 0.9, 2.3, 2.45, 0.35), '#9aa1a4');                                                                   // salida
  pz(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8).rotateX(Math.PI / 2).translate(2.3, 2.3, 1.05), '#c9ced0');          // caño
  pz(bisel3(1.6, 0.5, 1.2, 0.05, 2.3, 0.75, 1.75), '#b9c0c3');                                                            // bandeja
  pz(caja3(1.4, 0.04, 1.0, 2.3, 0.98, 1.75), P.aceite);
  const fijo = new THREE.Mesh(unir(p, c), matPlano()); fijo.castShadow = fijo.receiveShadow = !S.movil; g.add(fijo);
  const tambor = new THREE.Mesh(unir([new THREE.CylinderGeometry(0.7, 0.62, 4.0, 16).rotateZ(Math.PI / 2),
    ...[-1.4, -0.5, 0.4, 1.3].map((x) => new THREE.CylinderGeometry(0.73, 0.73, 0.16, 16).rotateZ(Math.PI / 2).translate(x, 0, 0)),
    caja3(3.6, 0.1, 0.12, 0, 0.7, 0)], ['#d3d8da', '#8f969a', '#8f969a', '#8f969a', '#8f969a', '#5d6266']), matPlano());
  tambor.position.set(0, 1.75, 0); tambor.castShadow = !S.movil; g.add(tambor);
  // Hilo dorado: cilindro fino que tiembla y gotas que caen por él
  const hilo = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1, 8).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#e0a92a', toneMapped: false }));
  hilo.position.set(2.3, 2.25, 1.5); g.add(hilo);
  const gotas = instanciada(new THREE.SphereGeometry(0.075, 6, 4), 6, new THREE.MeshBasicMaterial({ color: '#f2c24b', toneMapped: false })); gotas.count = 6; g.add(gotas);
  M.decanter = { tambor, hilo, gotas, ang: 0 };
  // Hojas de olivo que caen y giran cerca del encuadre (solo escritorio)
  if (!S.movil) {
    const hoja = new THREE.PlaneGeometry(0.16, 0.05);
    const im = instanciada(hoja, 36, new THREE.MeshLambertMaterial({ color: '#6f7d4a', side: THREE.DoubleSide }));
    im.count = 36; im.frustumCulled = false; E.add(im);
    const r = prng(77);
    M.hojas = { im, lista: Array.from({ length: 36 }, () => ({ p: new THREE.Vector3(), v: 0.5 + r() * 0.5, f: r() * 6.28, w: 1 + r() * 2, vida: -1, r })) };
  }
  // Gota dorada de la celebración
  const gota = new THREE.Mesh(geoGota(), new THREE.MeshLambertMaterial({ color: '#c98a0b', emissive: '#a86a00', emissiveIntensity: 0.6 }));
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
  const cv = lienzo(512, 128), g = cv.getContext('2d');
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
    new THREE.Vector3(C.x0, 2.2, C.z), { clase: u && !u.ok ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 6 });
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
    }
    return g;
  });
  return mergeGeometries(gs, false);
}
const caja3 = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const bisel3 = (w, h, d, b, x, y, z) => geoBisel(w, h, d, b).translate(x, y, z);
const matPlano = (extra) => new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true, flatShading: true }, extra || {}));

/* ---------- Olivo de Jaén a lo Kenney: tronco grueso y retorcido, copa redonda en dos tonos ---------- */
/* Tres tipos: centenario de varios pies gruesos, adulto formado en vaso y joven con tutor */
function geoOlivo(vi) {
  const tipo = ['centenario', 'vaso', 'vaso', 'joven'][vi % 4], joven = tipo === 'joven', cent = tipo === 'centenario';
  const rnd = prng(101 + vi * 17), pies = cent ? 3 : 1, tron = [], tops = [], colT = [];
  tron.push(new THREE.CylinderGeometry(cent ? 0.62 : joven ? 0.16 : 0.42, cent ? 0.9 : joven ? 0.22 : 0.62, cent ? 0.5 : 0.3, 6).translate(0, cent ? 0.25 : 0.15, 0));
  if (joven) tron.push(caja3(0.07, 2.1, 0.07, 0.24, 1.05, 0.1));                                  // tutor
  for (let k = 0; k < pies; k++) {
    const a = k * 2.1 + rnd() * 0.6, sep = cent ? 0.3 : 0, h = cent ? 1.15 + rnd() * 0.3 : tipo === 'vaso' ? 0.75 + rnd() * 0.2 : 1.5, ab = cent ? 0.45 + rnd() * 0.25 : joven ? 0.05 : 0.15, pts = [];
    for (let j = 0; j <= 3; j++) { const u = j / 3; pts.push(new THREE.Vector3(Math.cos(a) * (sep + u * ab) + Math.sin(u * 4 + k * 2) * 0.12, 0.2 + u * h, Math.sin(a) * (sep + u * ab) + Math.cos(u * 3 + k) * 0.1)); }
    const curva = new THREE.CatmullRomCurve3(pts), r0 = cent ? 0.34 : joven ? 0.09 : 0.32;
    const tg = new THREE.TubeGeometry(curva, 4, r0, 5, false), p = tg.attributes.position, c = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i <= 4; i++) { curva.getPointAt(i / 4, c); const f = 1 - 0.38 * i / 4; for (let j = 0; j <= 5; j++) { const n = i * 6 + j; q.fromBufferAttribute(p, n).sub(c).multiplyScalar(f).add(c); p.setXYZ(n, q.x, q.y, q.z); } }
    tron.push(tg); tops.push(pts[3]);
    const nb = tipo === 'vaso' ? 3 : 2;
    for (let b = 0; b < nb; b++) {
      const ang = tipo === 'vaso' ? b / 3 * 6.283 + rnd() * 0.5 : a + (b ? 1.1 : -1.1) + rnd() * 0.4, l = (tipo === 'vaso' ? 1.0 : 0.7) * (joven ? 0.5 : 1) + rnd() * 0.4, p0 = pts[3];
      const p2 = new THREE.Vector3(p0.x + Math.cos(ang) * l, p0.y + (tipo === 'vaso' ? 0.8 : 0.45) * (joven ? 0.6 : 1) + rnd() * 0.25, p0.z + Math.sin(ang) * l);
      tron.push(new THREE.TubeGeometry(new THREE.LineCurve3(p0, p2), 1, r0 * (tipo === 'vaso' ? 0.55 : 0.42), 4, false)); tops.push(p2);
    }
  }
  const centro = tops.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / tops.length);
  // Copa: bultos redondeados, más ancha que alta; dos verdes oliva grisáceos (haz y envés plateado)
  const copas = [], cHaz = cc('#7d8a4e'), cMedio = cc('#66733f'), cEnves = cc('#9ea489'), tmp = new THREE.Color(), nGr = 4 + (vi % 3);
  const bulto = (ox, oy, oz, r, g) => {
    const ico = new THREE.IcosahedronGeometry(1, 1).toNonIndexed(), p = ico.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 1 + 0.13 * RUIDO.noise3d(x * 1.6 + g * 3.1, y * 1.6 + vi, z * 1.6);
      p.setXYZ(i, ox + x * r * f, oy + y * r * f * 0.74, oz + z * r * f);
    }
    ico.computeVertexNormals();
    const col = new Float32Array(p.count * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), cN = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i + 1).sub(cN.fromBufferAttribute(p, i)); b.fromBufferAttribute(p, i + 2).sub(cN);
      const ny = a.cross(b).normalize().y, h = hash01(i * 1.7 + g * 13 + vi * 7);
      if (ny < -0.3) tmp.copy(cEnves); else if (ny > 0.45) tmp.copy(cHaz).lerp(cEnves, h > 0.82 ? 0.45 : 0); else tmp.copy(cMedio).lerp(cHaz, h * 0.35);
      for (let k = 0; k < 3; k++) { col[(i + k) * 3] = tmp.r; col[(i + k) * 3 + 1] = tmp.g; col[(i + k) * 3 + 2] = tmp.b; }
    }
    ico.userData.colores = col; copas.push(ico);
  };
  // Silueta irregular: bultos de tamaños y alturas dispares, alguno descolgado
  const ec = joven ? 0.55 : cent ? 1.15 : 1;
  bulto(centro.x, centro.y + 0.75 * ec, centro.z, 1.05 * ec, 0);
  for (let g = 0; g < nGr; g++) { const ang = g / nGr * 6.28 + rnd() * 0.7, rad = (0.8 + rnd() * 0.5) * ec; bulto(centro.x + Math.cos(ang) * rad, centro.y + (0.25 + rnd() * 0.65) * ec, centro.z + Math.sin(ang) * rad, (0.6 + rnd() * 0.38) * ec, g + 1); }
  return { tronco: unir(tron, tron.map((_, i) => (joven && i === 1 ? '#c9a66b' : cent ? '#5f4d3c' : '#6e5a46'))), copa: unir(copas, copas.map(() => '#ffffff')) };
}
function materialCopa() {
  const m = matPlano();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTiempo = U_TIEMPO;
    sh.vertexShader = 'uniform float uTiempo;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n#ifdef USE_INSTANCING\n  float fase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;\n  float alt = max(position.y - 1.2, 0.0);\n  float racha = 0.65 + 0.35 * sin(uTiempo * 0.37 + fase * 0.2);\n  transformed.x += (sin(uTiempo * 1.3 + fase) * 0.07 + sin(uTiempo * 4.1 + position.z * 2.0) * 0.012) * alt * racha;\n  transformed.z += (cos(uTiempo * 1.05 + fase) * 0.045) * alt * racha;\n#endif');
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
    gr.forEach(([[x, z], i], j) => {
      const s = 0.9 + hash01(i * 7.1 + semilla) * 0.35;
      m4.compose(v.set(x, altura(x, z) - 0.04, z), q.setFromEuler(e.set(0, hash01(i * 3.3 + semilla) * 6.28, 0)), sc.set(s, s * (0.92 + hash01(i * 1.3) * 0.14), s));
      t.setMatrixAt(j, m4); k.setMatrixAt(j, m4);
      const b = 0.9 + hash01(i * 1.9 + semilla) * 0.16; k.setColorAt(j, c.setRGB(b, b, b * 0.97));
    });
    t.frustumCulled = k.frustumCulled = false; t.castShadow = k.castShadow = sombras; t.receiveShadow = k.receiveShadow = sombras;
    S.escena.add(t, k); mallas.push(t, k);
  });
  // Alcorque: círculo de tierra más oscura al pie de cada olivo
  const po = new THREE.InstancedMesh(new THREE.CircleGeometry(1.5, 7).rotateX(-Math.PI / 2), mats.poceta, lista.length);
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
  for (let k = 0; k < NPAR; k += 2) { const p = posParcela(k); pts.push([p.x + 0.9, p.z - 0.9]); }
  pts.sort((a, b) => Math.hypot(a[0] - 10, a[1] + 5) - Math.hypot(b[0] - 10, b[1] + 5));
  const lista = pts.slice(0, max);
  const V = Array.from({ length: 4 }, (_, i) => geoOlivo(i));
  const mats = { tronco: matPlano(), copa: materialCopa(), poceta: new THREE.MeshLambertMaterial({ color: '#8f6241', flatShading: true }) };
  instanciarOlivos(lista, V, mats, 0, !S.movil);
  const bandaV = S.movil ? banda.filter((_, i) => i % 6 === 0) : banda;
  const mapa = instanciarOlivos(bandaV, V, mats, 5, false);
  mapa.forEach((o) => { o.visible = false; });
  S.M.olivarMapa = mapa; S.M.olivos = lista.length + bandaV.length; S.M.matsOlivo = mats;
}

/* ---------- Depósitos: aros de refuerzo y escalera; pasarelas con barandilla ---------- */
function construirExtrasDeposito() {
  const piezas = [], cols = [];
  for (const y of [1.15, 2.9, 4.65]) { piezas.push(new THREE.TorusGeometry(1.5, 0.08, 4, 14).rotateX(Math.PI / 2).translate(0, y, 0)); cols.push('#a9b0b4'); }
  piezas.push(caja3(0.07, 6.3, 0.07, 1.6, 3.4, -0.26), caja3(0.07, 6.3, 0.07, 1.6, 3.4, 0.26)); cols.push('#6c7378', '#6c7378');
  for (let y = 0.6; y < 6.4; y += 0.45) { piezas.push(caja3(0.06, 0.06, 0.52, 1.6, y, 0)); cols.push('#6c7378'); }
  piezas.push(new THREE.CylinderGeometry(0.16, 0.16, 0.4, 6).rotateX(Math.PI / 2).translate(0, 0.7, 1.55)); cols.push(P.error);
  const im = new THREE.InstancedMesh(unir(piezas, cols), matPlano(), NDEP), m4 = new THREE.Matrix4();
  for (let k = 0; k < NDEP; k++) { const p = posDeposito(k); im.setMatrixAt(k, m4.makeTranslation(p.x, 0, p.z)); }
  im.castShadow = im.receiveShadow = !S.movil; S.escena.add(im);
  const D = L.dep, pas = [], xa = D.x0 - 2.2, xb = D.x0 + (D.porFila - 1) * D.dx + 2.2, l = xb - xa, xm = (xa + xb) / 2;
  for (const z0 of D.z) {
    const z = z0 - 2.05;
    pas.push(bisel3(l, 0.12, 0.9, 0.04, xm, 6.42, z));
    pas.push(caja3(l, 0.07, 0.07, xm, 7.35, z - 0.42));
    for (let x = xa; x <= xb + 0.01; x += D.dx / 2) pas.push(caja3(0.07, 0.95, 0.07, x, 6.9, z - 0.42));
    for (let x = xa; x <= xb + 0.01; x += D.dx * 2) pas.push(caja3(0.16, 6.4, 0.16, x, 3.2, z - 0.3));
  }
  const pm = new THREE.Mesh(unir(pas, pas.map(() => '#8a9296')), matPlano());
  pm.castShadow = pm.receiveShadow = !S.movil; S.escena.add(pm);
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
  const nubes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c9d4de', flatShading: true, fog: false }), bolas.length);
  nubes.frustumCulled = false; S.escena.add(nubes);
  M.nubes = { im: nubes, bolas };
  // Trabajadores: muñecos de cabeza grande, chaleco naranja y casco
  // Ronda 2: piernas y brazos aparte, con pivote en cadera y hombro, para un ciclo de paso de verdad
  const cuerpo = unir([
    bisel3(0.36, 0.66, 0.58, 0.08, 0, 0.95, 0),
    bisel3(0.46, 0.46, 0.46, 0.1, 0, 1.55, 0), new THREE.SphereGeometry(0.29, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.74, 0), new THREE.CylinderGeometry(0.33, 0.33, 0.04, 8).translate(0, 1.74, 0)
  ], ['#f08a24', '#e9b48c', '#f7f3e8', '#f7f3e8']);
  const nO = S.movil ? 4 : 7, tr = new THREE.InstancedMesh(cuerpo, matPlano(), nO); tr.castShadow = !S.movil; tr.frustumCulled = false; S.escena.add(tr);
  const pierna = new THREE.InstancedMesh(unir([bisel3(0.17, 0.62, 0.2, 0.04, 0, -0.31, 0), caja3(0.26, 0.1, 0.2, 0.04, -0.6, 0)], ['#3d4a5c', '#2a2b30']), matPlano(), nO * 2);
  const brazo = new THREE.InstancedMesh(unir([bisel3(0.14, 0.5, 0.14, 0.04, 0, -0.25, 0)], ['#e9b48c']), matPlano(), nO * 2);
  for (const im of [pierna, brazo]) { im.castShadow = !S.movil; im.frustumCulled = false; S.escena.add(im); }
  const zonas = [[-8, 12, 1, 14], [-20, -10, 0, 15], [16, 24, -2, 13], [-30, -18, -2, 2], [24, 40, 16, 19]];
  M.obreros = { im: tr, pierna, brazo, lista: Array.from({ length: nO }, (_, i) => { const z = zonas[i % zonas.length]; return { z, p: new THREE.Vector3(lerp(z[0], z[1], r()), 0, lerp(z[2], z[3], r())), meta: null, espera: r() * 2, fase: r() * 6, rot: r() * 6 }; }) };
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
  let k = 0;
  for (const w of M.obreros.lista) {
    let anda = false;
    if (w.espera > 0) w.espera -= dt;
    else {
      if (!w.meta) w.meta = new THREE.Vector3(lerp(w.z[0], w.z[1], Math.random()), 0, lerp(w.z[2], w.z[3], Math.random()));
      _bv.subVectors(w.meta, w.p); const d = _bv.length();
      if (d < 0.1) { w.meta = null; w.espera = 1.5 + Math.random() * 3.5; }
      else { w.p.addScaledVector(_bv.normalize(), Math.min(d, 1.3 * dt)); w.rot = Math.atan2(_bv.x, _bv.z); w.fase += dt * 7.5; anda = true; }
    }
    _bq.setFromAxisAngle(_up, w.rot + Math.PI / 2).multiply(_q.setFromAxisAngle(_bz, anda ? 0.06 : 0));
    _m.compose(_bc.set(w.p.x, anda ? Math.abs(Math.cos(w.fase)) * 0.06 : 0, w.p.z), _bq, _s.set(1, 1, 1)); M.obreros.im.setMatrixAt(k, _m);
    // Ciclo de paso: piernas en oposición (±28°) y brazos contrarios; parado, brazos quietos y un leve balanceo
    const sw = anda ? Math.sin(w.fase) : Math.sin(t * 1.3 + w.fase) * 0.06;
    for (let l = 0; l < 2; l++) {
      const sg = l ? 1 : -1;
      _mk.copy(_m).multiply(_mr.makeTranslation(0, 0.62, sg * 0.12)).multiply(_ml.makeRotationZ(sg * sw * 0.5)); M.obreros.pierna.setMatrixAt(k * 2 + l, _mk);
      _mk.copy(_m).multiply(_mr.makeTranslation(0, 1.23, sg * 0.36)).multiply(_ml.makeRotationZ(-sg * sw * 0.42)); M.obreros.brazo.setMatrixAt(k * 2 + l, _mk);
    }
    k++;
  }
  M.obreros.im.instanceMatrix.needsUpdate = true; M.obreros.pierna.instanceMatrix.needsUpdate = true; M.obreros.brazo.instanceMatrix.needsUpdate = true;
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
  const m = new THREE.MeshLambertMaterial({ map: hacerTex() });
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
    const t = recolorear(tex, (o) => { if (esNaranja(o)) { o.h = hh; o.s = ss; o.l = o.l * 0.78; return true; } return templar(o); });
    const im = instanciada(cuerpoG, MAXT, new THREE.MeshLambertMaterial({ map: t }));
    im.castShadow = im.receiveShadow = !S.movil; cuerpos.push(im);
  });
  const texR = recolorear(tex, templar), matR = new THREE.MeshLambertMaterial({ map: texR });
  piezas.filter((p) => /wheel/i.test(p.nombre)).forEach((p) => {
    // La rueda gira sobre su propio eje: geometría local centrada y matriz base = F · posición del nodo
    const g = p.nodo.geometry.clone(); g.computeBoundingBox();
    const cen = g.boundingBox.getCenter(new THREE.Vector3()); g.translate(-cen.x, -cen.y, -cen.z);
    const base = F.clone().multiply(p.nodo.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(cen.x, cen.y, cen.z));
    const radio = (g.boundingBox.max.y - g.boundingBox.min.y) / 2 * s;
    const im = instanciada(g, MAXT, matR); im.castShadow = !S.movil;
    ruedas.push({ im, base, radio });
  });
  // Remolque basculante: caja con chaflán, laterales y chasis, en la paleta plana de Kenney
  const rem = unir([
    bisel3(3.4, 0.22, 2.05, 0.06, -1.95, 0.95, 0), bisel3(3.4, 0.7, 0.12, 0.04, -1.95, 1.4, 0.98), bisel3(3.4, 0.7, 0.12, 0.04, -1.95, 1.4, -0.98),
    bisel3(0.12, 0.7, 2.05, 0.04, -3.62, 1.4, 0), bisel3(0.12, 0.7, 2.05, 0.04, -0.28, 1.4, 0),
    bisel3(3.0, 0.16, 0.18, 0.04, -1.95, 0.76, 0.62), bisel3(3.0, 0.16, 0.18, 0.04, -1.95, 0.76, -0.62), bisel3(0.8, 0.12, 0.16, 0.04, 0.12, 0.8, 0)
  ], ['#d9d4c7', '#c9503f', '#c9503f', '#c9503f', '#c9503f', '#3c3d45', '#3c3d45', '#3c3d45']);
  const remIm = instanciada(rem, MAXT, matPlano()); remIm.castShadow = remIm.receiveShadow = !S.movil;
  // Ruedas del remolque: la rueda delantera del tractor, a escala
  const r0 = ruedas.reduce((a, b) => (a && a.radio <= b.radio ? a : b), null);
  let remRuedas = null;
  if (r0) {
    const k = 0.5 / r0.radio, base = new THREE.Matrix4().makeTranslation(-1.95, 0.5, 0);
    const lados = [1.12, -1.12].map((z) => base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, z)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(s * k, s * k, s * k)));
    remRuedas = { im: instanciada(r0.im.geometry, MAXT * 2, matR), lados, radio: 0.5 };
    remRuedas.im.castShadow = !S.movil;
  }
  // Retira las piezas procedurales del tractor (la carga, pico o plana, se queda)
  for (const k of ['tCuerpo', 'tCab', 'tTecho', 'tRem', 'tRueda']) { S.escena.remove(M[k]); M[k].count = 0; }
  M.tPico.position.y = M.tPlana.position.y = -0.12;
  M.kt = { cuerpos, ruedas, rem: remIm, remRuedas };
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
  if (!M.ambiente) M.ambiente = [[-42.2, -2.6, 'vuelo', Math.PI / 2], [-38.6, -2.4, 'suelo', Math.PI / 2], [-35, -2.7, 'vuelo', Math.PI / 2], [-31.4, -2.5, 'suelo', Math.PI / 2], [-21.6, 14.7, 'vuelo', 0], [-104.5, 49.5, 'vuelo', 0]].map(([x, z, tipo, h], i) => ({ id: 'amb' + i, tipo, pos: new THREE.Vector3(x, 0, z), head: h, recorrido: 0 }));
  const sc = tractoresSobrecoste();
  lista = lista.slice(0, M.MAXT - M.ambiente.length - sc.length).concat(M.ambiente, sc);
  for (const t of lista) {
    const rec = t.recorrido || 0;
    // Suspensión: cabeceo y botes sobre el terreno al rodar; al ralentí, el motor hace vibrar el chasis
    const vib = S.reducido ? 0 : Math.sin(performance.now() * 0.045 + numId(t.id, 97)) * 0.012;
    quat.setFromAxisAngle(_up, t.head).multiply(_qr.setFromAxisAngle(_ejeX, Math.sin(rec * 1.7) * 0.045 + vib)).multiply(_qr.setFromAxisAngle(_ejeZ, Math.sin(rec * 0.9 + 1) * 0.03));
    _m.compose(_v.copy(t.pos).setY(Math.abs(Math.sin(rec * 2.3)) * 0.1 + Math.abs(vib) * 0.6), quat, _s.set(1, 1, 1));
    const pi = numId(t.id, 3);
    K.cuerpos[pi].setMatrixAt(cuenta[pi]++, _m); K.rem.setMatrixAt(n, _m);
    if (t.tipo === 'suelo') M.tPlana.setMatrixAt(nL++, _m); else M.tPico.setMatrixAt(nP++, _m);
    for (const w of K.ruedas) { _mr.makeRotationX(rec / w.radio); _mk.multiplyMatrices(_m, w.base).multiply(_mr); w.im.setMatrixAt(n, _mk); }
    if (K.remRuedas) for (const ld of K.remRuedas.lados) { _mr.makeRotationX(rec / K.remRuedas.radio); _mk.multiplyMatrices(_m, ld).multiply(_mr); K.remRuedas.im.setMatrixAt(nr++, _mk); }
    n++;
  }
  K.cuerpos.forEach((im, i) => { im.count = cuenta[i]; marcar(im); });
  K.rem.count = n; marcar(K.rem);
  for (const w of K.ruedas) { w.im.count = n; marcar(w.im); }
  if (K.remRuedas) { K.remRuedas.im.count = nr; marcar(K.remRuedas.im); }
  M.tPico.count = nP; M.tPlana.count = nL; marcar(M.tPico, M.tPlana);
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
    if (mod.chimenea) {
      M.chimeneasProc.forEach((m) => { m.visible = false; });
      M.chimeneas = [[39.5, -19.5, 14], [72, -22.5, 11]].map(([x, z, h]) => {
        const sy = h / 1.7, g = colocarModelo(mod.chimenea, mInd, x, z, 2.6, 0, sy);
        const b = new THREE.Box3().setFromObject(g);
        return new THREE.Vector3(x, b.max.y + 0.2, z);
      });
    }
  }
  if (mod.botella) {
    const p = piezasDe(mod.botella); const g = mergeGeometries(p.map((x) => { const q = x.g.clone(); for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }), false);
    g.computeBoundingBox(); const h = g.boundingBox.max.y - g.boundingBox.min.y; g.translate(0, -g.boundingBox.min.y, 0); g.scale(2.8, 0.98 / h, 2.8);
    M.botellas.geometry = g; M.botellas.material = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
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
  const banda = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.08, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), tramos.length);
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
    const mm = new THREE.Mesh(unir([new THREE.CylinderGeometry(2.1, 2.35, 0.36, 24).translate(0, 0.18, 0), new THREE.CylinderGeometry(1.75, 1.75, 0.06, 24).translate(0, 0.39, 0)], [P.uja, '#f4f1ea']), matPlano());
    const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1, 8).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: '#e9e4da' }));
    mm.castShadow = poste.castShadow = !S.movil; marca.add(mm, poste); marca.userData.poste = poste;
    const corona = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 8, 40), new THREE.MeshStandardMaterial({ color: '#d9c25a', metalness: 0.6, roughness: 0.3 }));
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

/* ---------------- Tractores ---------------- */
function carrilZ(q) { return L.carriles[S.D.colas.length][q]; }
function basculaZ(b) { return L.basculasZ[S.D.nB][clamp(b, 0, S.D.nB - 1)]; }
function nuevoTractor(id, tipo, x, z) {
  const D = S.D;
  if (D.tractores.length >= S.M.MAXT) return null;
  const t = { id, tipo: tipo === 'suelo' ? 'suelo' : 'vuelo', pos: new THREE.Vector3(x, 0, z), head: 0, ruta: [], estado: 'cola', espera: 0, recorrido: 0, polvoT: 0 };
  D.tractores.push(t);
  return t;
}
function quitarTractor(t) { const a = S.D.tractores, i = a.indexOf(t); if (i >= 0) a.splice(i, 1); }
const MAXV = 9;
const slotCola = (q, k) => new THREE.Vector3(L.colaX0 - k * L.sepCola, 0, carrilZ(q));
function sincronizarColas() {
  const D = S.D;
  D.colas.forEach((cola, q) => {
    cola.forEach((ent, k) => {
      if (k < MAXV) {
        if (!ent.tr) ent.tr = nuevoTractor(ent.id, ent.tipo, L.spawnX, carrilZ(q));
        if (ent.tr) { ent.tr.estado = 'cola'; ent.tr.ruta = [slotCola(q, k)]; }
      } else if (ent.tr) { quitarTractor(ent.tr); ent.tr = null; }
    });
    D.ocultos[q] = Math.max(0, cola.length - MAXV);
  });
}
/* Con la vista de datos encendida, la cola visible sigue a la instantánea del motor: placas, tractores y etiqueta salen del mismo estado */
function colaDesdeMotor(q, ns, tam) {
  const D = S.D; if (!D || q >= D.colas.length) return;
  const cola = D.colas[q], ids = ns.map((n) => String(n.etiqueta != null ? n.etiqueta : n.id));
  D.colaTam = D.colaTam || []; D.colaTam[q] = Math.max(tam || 0, ids.length);
  if (cola.length === ids.length && cola.every((x, i) => String(x.id) === ids[i])) return;
  const previo = new Map(cola.map((x) => [String(x.id), x])), quedan = new Set(ids);
  for (const x of cola) if (!quedan.has(String(x.id)) && x.tr) { quitarTractor(x.tr); x.tr = null; }
  D.colas[q] = ids.map((id, k) => previo.get(id) || { id, tipo: (ns[k].estado === 'suelo' ? 'suelo' : D.tipoLote.get(id) || 'vuelo'), tr: null, t: S.simT, nuevo: true });
  sincronizarColas();
  D.colas[q].forEach((x, k) => { if (x.nuevo && x.tr) { x.tr.pos.copy(slotCola(q, k)); x.tr.ruta = []; } x.nuevo = false; });
  S.sucio = true;
}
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
  return { x: L.patio.x - 4.5 + c * 3.1, y: 0, z: L.patio.z + 1.6 + f * 3.4, r: 1.3, h: 1.6 };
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
function pasoTractor(id, tipo, rechazo) {
  const D = S.D, z = 4 + (D.llegados % 2) * 6;
  const t = nuevoTractor(id, tipo, L.spawnX, z);
  if (!t) return;
  t.estado = 'paso'; t.ruta = [new THREE.Vector3(L.recepX + 2, 0, z)]; t.espera = 0.7;
  t.tras = rechazo ? [new THREE.Vector3(L.recepX - 10, 0, z + 1.5), new THREE.Vector3(L.spawnX, 0, z + 1.5)] : [new THREE.Vector3(-8, 0, z), new THREE.Vector3(2, 0, 7)];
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
      if (!inst) pasoTractor(e.id, 'vuelo', tipo === 'perdido');
      break;
    }
    case 'llegada': {
      D.llegados++;
      const tp = d.tipo === 'suelo' || d.origen === 'suelo' ? 'suelo' : 'vuelo';
      D.tipoLote.set(e.id, tp);
      if (S.fase === 'A' || S.fase === 'B') {
        lineaRegistro(`${hhmm(e.t)}  lote ${corto(e.id)}${d.kg ? '  ' + fmt.format(d.kg) + ' kg' : ''}`);
        if (!inst) pasoTractor(e.id, tp);
        break;
      }
      if (D.pasoSinCola) { if (!inst) pasoTractor(e.id, tp); break; }
      const q = typeof d.cola === 'number' ? clamp(d.cola, 0, D.colas.length - 1) : colaDe(tp, d.variedad);
      D.colas[q].push({ id: e.id, tipo: tp, tr: null, t: e.t });
      sincronizarColas();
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
      let t = ent && ent.tr;
      if (t && inst) { quitarTractor(t); t = null; }
      if (!t && !inst) t = nuevoTractor(e.id, (ent && ent.tipo) || D.tipoLote.get(e.id), L.colaX0, carrilZ(q));
      if (t) {
        t.estado = 'bascula'; t.ruta = [new THREE.Vector3(L.colaX0 + 3, 0, z), new THREE.Vector3(L.basculaX + 1.6, 0, z)]; t.espera = 0.9 * clamp(kPractica(), 1, 4);
        t.tras = [new THREE.Vector3(-8, 0, z), new THREE.Vector3(L.patio.x + 6, 0, 7)];
      }
      sincronizarColas();
      if (!inst && d.espera_min != null) etiqueta('kg' + b, `Báscula ${b + 1} · esperó ${d.espera_min} min`, new THREE.Vector3(L.basculaX + 2.4, 4.2, z - 2), { clase: d.espera_min > 20 ? 'e3d-etq--error' : 'e3d-etq--sec', prio: 3, seg: 1.4 });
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
    if (!inst) pasoTractor(e.id, 'vuelo');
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
    if (!inst) etiqueta('botella', `Código ${corto(e.id)} · ${s} ${s === 1 ? 'sondeo' : 'sondeos'}${e.a === 'no-existe' ? ' · no existe' : ''}`, posBotella(k).add(new THREE.Vector3(0, 1.5, 0)), { clase: e.a === 'no-existe' ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 4 });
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
    if (!inst) etiqueta('cajon', `Consulta ${D.consultasH} · ${n} ${n === 1 ? 'acceso' : 'accesos'} a disco`, posCajon(k0).add(new THREE.Vector3(0, 1.5, 1)), { clase: n > 6 ? 'e3d-etq--error' : 'e3d-etq--uja', prio: 4 });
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
const TEX = new Map();
function texturaTexto(txt, estilo, ord) {
  const clave = estilo + '|' + (ord || '') + '|' + txt;
  let t = TEX.get(clave);
  if (t) return t;
  if (TEX.size > 420) { for (const x of TEX.values()) x.dispose(); TEX.clear(); }
  const ex = ord ? 22 + String(ord).length * 15 : 0;
  const fs = 30, c = lienzo(Math.min(1000, Math.max(64, Math.ceil((txt.length + 2) * fs * 0.62) + 30) + ex), 52), g = c.getContext('2d');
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
  t = texturaDe(c); t.userData.aspecto = c.width / c.height;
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
  const barra = new THREE.CylinderGeometry(1, 1, 1, 6); barra.translate(0, 0.5, 0);
  HOLO.barras = new THREE.InstancedMesh(barra, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthTest: false, depthWrite: false, toneMapped: false }), 240);
  HOLO.barras.count = 0; HOLO.barras.frustumCulled = false; E.add(HOLO.barras);
  // Piezas del holograma que respetan la profundidad del mundo (se ocultan tras los depósitos).
  // Escriben alfa 0: el posprocesado lo usa como máscara para no desaturarlas.
  const Gs = new THREE.Group(); Gs.visible = false; S.escena.add(Gs); HOLO.suelo = Gs; HOLO.matsSuelo = [];
  const mSuelo = (op) => { const m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: op, depthWrite: false, toneMapped: false, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }); m.userData.op = op; HOLO.matsSuelo.push(m); return m; };
  const instS = (geo, n, op) => { const im = new THREE.InstancedMesh(geo, mSuelo(op), n); for (let i = 0; i < n; i++) im.setColorAt(i, cc('#ffffff')); im.count = 0; im.frustumCulled = false; im.renderOrder = 5; Gs.add(im); return im; };
  const aro = new THREE.TorusGeometry(1, 0.075, 6, 40); aro.rotateX(Math.PI / 2);
  HOLO.anillos = instS(aro, 64, 0.95);
  const tubo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); tubo.translate(0, 0.5, 0);
  HOLO.tubos = instS(tubo, 320, 0.92);
  HOLO.bandas = instS(new THREE.CylinderGeometry(1.53, 1.53, 0.7, 24, 1, true), 32, 0.9);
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
function enD(lado, u, v) { if (!fijoD()) { u *= 1.7; v *= 1.7; return enPlano(_vd.set(29, 33, 6), 'D', u + (lado < 0 ? 0 : 1), v); } /* estrecho: un solo árbol, centrado y más abierto */ return enPlano(_vd.set(29, 29.3, 6), 'D', (lado < 0 ? -10.6 : 6.2) + u, v); }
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
    const an = anclaEstructura(e, fase), ns = e.nodos || [], clave = (n) => 'x' + si + ':' + (n.etiqueta ? n.etiqueta + '#' + (n.id) : n.id);
    const porId = new Map(ns.map((n) => [n.id, n]));
    const titulo = String(e.titulo || '') + (e.nota ? ' · ' + e.nota : '');
    const tit = titulo.length > 46 ? titulo.slice(0, 44).replace(/[\s·,;:]+\S*$/, '') + '…' : titulo;
    const implicitas = !(e.aristas && e.aristas.length) && /^(cola|pila|lista)$/.test(e.tipo);
    if (an.modo === 'tractores') {
      const q = colaN++, vis = ns.slice(0, 10), ps = [];
      if (e.tipo === 'cola') colaDesdeMotor(Math.min(q, D.colas.length - 1), ns, e.punteros && e.punteros.tamano);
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
        ptr('tB', enPlano(c, 'AB', 0, 2.6), `lista enlazada · ${R.n} nodos`);
      } else {
        const ocup = Math.round(n * Math.min(1, R.n / Math.max(1, R.cap)));
        for (let i = 0; i < n; i++) nodo('b' + i, enPlano(c, 'AB', (i - 7.5) * 1.3, 0), i < ocup ? '■' : '', i < ocup ? (i === ocup - 1 ? 'act' : 'normal') : 'dim', 1.2, 0.9);
        ptr('tB', enPlano(c, 'AB', 0, 2.6), `${R.est === 'estatico' ? 'vector estático' : 'vector dinámico'} · ${R.n}/${R.cap}${R.perdidos ? ' · ' + R.perdidos + ' perdidos' : ''}`);
      }
    }
  }
  if (f === 'C' || f === 'final') {
    const colas = X && X.colas ? X.colas.map((c) => c.map((x) => ({ id: x.id, tipo: x.tipo }))) : D.colas;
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
      ptr('xh', enPlano(c, 'H', 0, 3.4), `índice denso · ${n} accesos`);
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
      ptr('bh', enPlano(c, 'H', 0, 4.8), `árbol B de orden ${m} · ${n} accesos`);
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
  if (f === 'A' || f === 'B') {
    const R = D.reg;
    etiqueta('pant', f === 'A' ? `Cuadre: ${D.cuadres} lotes · ${({ lineal: 'búsqueda lineal', insercion: 'inserción y binaria', mezcla: 'mezcla y binaria' })[decFase('A').metodo] || 'búsqueda lineal'}` : `Registro: ${R.n} lotes${R.perdidos ? ' · ' + R.perdidos + ' perdidos' : ''}`,
      new THREE.Vector3(L.recepX, 9.3, -4.3), { clase: R.perdidos ? 'e3d-etq--error' : '', prio: 5 });
  }
  if (f === 'C' || todo) {
    D.colas.forEach((cola, q) => {
      const nombre = D.separada ? (q ? 'Cola de suelo' : 'Cola de vuelo') : D.porVariedad ? (q ? 'Cola royal' : 'Cola picual') : 'Cola';
      const min = cola.length ? Math.max(0, Math.round(S.simT - (cola[0].t != null ? cola[0].t : S.simT))) : 0;
      const nq = HOLO.activo && D.colaTam && D.colaTam[q] != null ? D.colaTam[q] : cola.length;
      etiqueta('cola' + q, nq ? `${nombre}: ${nq} ${nq === 1 ? 'tractor' : 'tractores'}${HOLO.activo ? '' : ' · ' + min + ' min'}` : `${nombre}: vacía`, slotCola(q, 0).add(new THREE.Vector3(-2, 4.4, 0)), { clase: cola.length > 8 ? 'e3d-etq--error' : '', prio: 5 });
    });
    etiqueta('patio', `Patio en ${D.patio}: ${D.montones.length} montones${D.degradados ? ' · ' + D.degradados + ' degradados' : ''}`, new THREE.Vector3(L.patio.x + 5, 3.4, L.patio.z + 7), { clase: D.degradados ? 'e3d-etq--error' : 'e3d-etq--sec', prio: 4 });
  }
  if (f === 'D' || todo) {
    const u = D.ultimaMolienda;
    etiqueta('tolvas', `Tolvas: ${D.molidos} ${f === 'D' ? 'partidas molidas' : 'lotes molidos'}${u ? ' · última ' + corto(u.id) + ' (' + u.origen + ')' : ''}`, new THREE.Vector3(19, 6.4, 5.8), { clase: '', prio: todo ? 3 : 5 });
    if (f === 'D' && D.litros) etiqueta('litros', `${fmt.format(Math.round(D.litros))} L a depósitos`, new THREE.Vector3(L.dep.x0 - 3, 4, 3), { clase: 'e3d-etq--sec', prio: 2, sinRayos: true });
  }
  if (f === 'E') etiqueta('est', `${D.consultasBot} consultas · sondeo medio ${D.consultasBot ? (D.sondeos / D.consultasBot).toFixed(2).replace('.', ',') : '–'}`, new THREE.Vector3(L.botellas.x0 + 6, 4.8, L.botellas.z), { prio: 5 });
  if (f === 'F') {
    const orden = D.dep.map((d, k) => [d.orden, k]).filter(([o]) => o).sort((a, b) => a[0] - b[0]).map(([, k]) => 'D-' + String(k + 1).padStart(2, '0'));
    etiqueta('recorrido', orden.length ? `Cierre ${String(decFase('F').recorrido || 'bfs').toUpperCase()}: ${orden.slice(0, 5).join(' → ')}${orden.length > 5 ? ' …' : ''}` : 'Recorrido pendiente', new THREE.Vector3(63, 11.5, -3), { clase: 'e3d-etq--uja', prio: 5 });
    etiqueta('cerrados', `${D.cierres} cerrados · ${D.contamCerrados} contaminados${D.escapes ? ' · ' + D.escapes + ' escapan' : ''}`, new THREE.Vector3(63, 10, 12), { clase: D.escapes ? 'e3d-etq--error' : '', prio: 4 });
  }
  if (f === 'G') etiqueta('gtot', `Focos ${D.focos.length ? D.focosATiempo + ' de ' + D.focos.length + ' a tiempo' : 'pendientes'} · ${D.parDentro} parcelas a < 500 m`, new THREE.Vector3(-91, 4, -28), { clase: '', prio: 4 });
  if (f === 'H' || todo) {
    etiqueta('arch', `Archivo: ${D.accesos} accesos${D.consultasH ? ' · ' + fmt1.format(D.accesos / D.consultasH) + ' por consulta' : ''}`, new THREE.Vector3(L.archivo.x, 7.8, L.archivo.z), { prio: todo ? 2 : 5 });
    if (D.palets.length) etiqueta('muelle', `Muelle: ${D.palets.length} palés`, new THREE.Vector3(L.muelle.x - 2, 5, L.muelle.z + 11), { clase: 'e3d-etq--sec', prio: 2 });
  }
}

/* ================================================================== */
/* Pantalla de registro (A y B)                                        */
/* ================================================================== */
function dibujarPantalla() {
  const Pn = S.M.pantalla, Dd = S.D;
  const firma = `${S.fase}|${Math.floor(S.simT)}|${Dd.pesados}|${Dd.molidos}|${Dd.montones.length}|${Dd.colas.map((q) => q.length).join(',')}`;
  if (firma !== Pn.firma) { Pn.firma = firma; Pn.sucia = true; }
  if (!Pn.sucia) return;
  Pn.sucia = false;
  const c = Pn.ctx, W = 640, H = 360, D = S.D, R = D.reg;
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
  c.fillStyle = P.uja; c.fillRect(0, 0, W, 46);
  c.fillStyle = '#ffffff'; c.font = '600 24px "Source Sans 3", "Segoe UI", Arial, sans-serif';
  c.fillText(S.fase === 'A' ? 'Cuadre de socios · El Orden' : S.fase === 'B' ? 'Registro de lotes · El Orden' : 'Báscula · El Orden', 18, 31);
  c.textAlign = 'right'; c.fillText(hhmm(S.simT), W - 18, 31); c.textAlign = 'left';
  c.font = '18px "JetBrains Mono", Consolas, monospace';
  let y = 74;
  if (S.fase !== 'A' && S.fase !== 'B') {
    const enCola = D.colas.reduce((s2, q) => s2 + q.length, 0);
    const filas = [['Tractores en cola', String(enCola)], ['Pesados', String(D.pesados)], ['Espera media', D.esperaN ? fmt1.format(D.esperaSum / D.esperaN) + ' min' : '–'], ['Básculas abiertas', String(D.nB)], ['Patio', `${D.montones.length} montones (${D.patio})`], ['Molidos', String(D.molidos)]];
    c.font = '600 21px "Source Sans 3", "Segoe UI", Arial, sans-serif';
    for (const [k, v] of filas) {
      c.fillStyle = P.gris; c.textAlign = 'left'; c.fillText(k, 18, y + 8);
      c.fillStyle = P.tinta; c.textAlign = 'right'; c.font = '600 22px "JetBrains Mono", Consolas, monospace'; c.fillText(v, W - 18, y + 8);
      c.font = '600 21px "Source Sans 3", "Segoe UI", Arial, sans-serif'; c.fillStyle = '#dfe2dc'; c.fillRect(18, y + 20, W - 36, 1.5);
      y += 46;
    }
    c.textAlign = 'left'; Pn.tex.needsUpdate = true; return;
  }
  if (S.fase === 'B') {
    const celdas = R.est === 'lista' ? Math.min(R.n, 48) : 64, lado = 14, porFila = Math.floor((W - 36) / (lado + 3));
    const nombre = R.est === 'estatico' ? `Vector estático · cap. ${R.cap}` : R.est === 'lista' ? 'Lista enlazada' : `Vector ${R.est === 'k' ? '+' + R.k : '×2'} · cap. ${R.cap}`;
    c.fillStyle = P.tinta; c.fillText(`${nombre} · ${R.n} lotes`, 18, y); y += 14;
    const ocup = R.est === 'lista' ? celdas : Math.round(celdas * Math.min(1, R.n / Math.max(1, R.cap)));
    for (let i = 0; i < celdas; i++) {
      const x = 18 + (i % porFila) * (lado + 3), yy = y + Math.floor(i / porFila) * (lado + 3);
      c.fillStyle = P.tinta; c.strokeStyle = P.tinta; c.lineWidth = 1.5;
      if (i < ocup) c.fillRect(x, yy, lado, lado); else c.strokeRect(x + 0.75, yy + 0.75, lado - 1.5, lado - 1.5);
    }
    y += Math.ceil(celdas / porFila) * (lado + 3) + 24;
    c.fillText(`Realojos ${R.realojos}   Perdidos ${R.perdidos}`, 18, y); y += 26;
  }
  for (const l of R.lineas.slice(-(Math.max(1, Math.floor((H - y) / 27))))) {
    c.fillStyle = l.mala ? P.error : P.tinta;
    if (l.mala) { c.fillText('✕', 18, y); c.fillText(l.texto, 40, y); } else c.fillText(l.texto, 18, y);
    y += 27;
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
    const pts = []; M.rejillaSeg.forEach(([a, b]) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    M.rejilla = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: '#3b3330', dashSize: 0.6, gapSize: 0.4 }));
    M.rejilla.computeLineDistances(); S.escena.add(M.rejilla);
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
  // Lo que se ve sale del mismo estado que las etiquetas: fuera de la cola solo caben los que están pesando o saliendo
  { const fuera = D.tractores.filter((t) => t.estado !== 'cola'); for (let i = 0; i < fuera.length - (D.nB + 2); i++) quitarTractor(fuera[i]); }
  { const enCola = new Set(); D.colas.forEach((c) => c.forEach((x) => { if (x.tr) enCola.add(x.tr); })); for (const t of D.tractores.slice()) if (t.estado === 'cola' && !enCola.has(t)) quitarTractor(t); }
  const vT = 16 * sv, maxPolvo = S.M.polvo.count === undefined ? 140 : (S.movil ? 50 : 140);
  for (const t of D.tractores.slice()) {
    t.mueve = false;
    // Arranque y frenada: la velocidad sigue a una meta que cae al acercarse al final del tramo
    let resto = 0; if (t.ruta.length) { resto = t.pos.distanceTo(t.ruta[0]); for (let i = 1; i < t.ruta.length; i++) resto += t.ruta[i].distanceTo(t.ruta[i - 1]); }
    const meta = resto > 0 ? vT * clamp(resto / 7, 0.18, 1) : 0;
    t.v = S.reducido ? meta : (t.v || 0) + (meta - (t.v || 0)) * Math.min(1, dt * (meta > (t.v || 0) ? 1.6 : 4));
    const llego = moverHacia(t, dt, Math.max(t.v, resto > 0 ? vT * 0.12 : 0));
    if (t.mueve && !S.reducido) {
      t.polvoT -= dt;
      if (t.polvoT <= 0 && D.polvo.length < maxPolvo) {
        t.polvoT = 0.07;
        const c = Math.cos(t.head), s = Math.sin(t.head);
        D.polvo.push({ pos: new THREE.Vector3(t.pos.x - c * 3.8, 0.4, t.pos.z + s * 3.8 + (Math.random() - 0.5)), vida: 0, max: 1.3 + Math.random() * 0.5 });
      }
    }
    if (llego) {
      if (t.estado === 'bascula' || t.estado === 'paso') {
        t.espera -= dt * vel;
        if (t.espera <= 0) { t.estado = 'salida'; t.ruta = t.tras || [new THREE.Vector3(2, 0, 7)]; }
      } else if (t.estado === 'salida') quitarTractor(t);
    }
  }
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
    if (p.pos.y < 3.0) D.particulas.splice(i, 1);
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
  for (const t of D.tractores.slice()) {
    if (t.estado === 'cola' && t.ruta.length) { t.pos.copy(t.ruta[t.ruta.length - 1]); t.ruta = []; }
    else if (t.estado !== 'cola') quitarTractor(t);
  }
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
  M.tolvas.forEach((g, i) => { const p = D.pulso ? D.pulso[i] : 0; g.scale.set(1 + p * 0.12, 1, 1 + p * 0.12); });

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
    _m.compose(_v.set(p.x, 0.4, p.z + 1.53), _q.identity(), _s.set(1, Math.max(0.02, dep.nivel * 5.6), 1)); M.depNivel.setMatrixAt(k, _m);
    _m.makeTranslation(p.x, 0.3 + dep.nivel * 5.8, p.z); M.depBanda.setMatrixAt(k, _m);
    if (dep.orden) { _m.makeTranslation(p.x, 7.3, p.z); M.aros.setMatrixAt(na++, _m); }
    if (dep.bloq) for (const s of [-1, 1]) { _q.setFromAxisAngle(_up, s * Math.PI / 4); _m.compose(_v.set(p.x, 7.45, p.z), _q, _s.set(1, 1, 1)); M.aspas.setMatrixAt(nx++, _m); }
    if (dep.foco) { _m.makeTranslation(p.x, 8.4, p.z); M.focos.setMatrixAt(nf++, _m); }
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
    M.parcelas.setColorAt(k, cc(p.flash > 0 ? P.uja2 : p.dentro ? P.ujaClaro : p.ex ? P.parcelaEx : P.parcela));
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

  // Partículas
  const np = Math.min(180, D.particulas.length);
  for (let i = 0; i < np; i++) { const p = D.particulas[i]; _m.compose(p.pos, _q.setFromAxisAngle(_up, p.pos.y * 3), _s.set(1, 1, 1)); M.part.setMatrixAt(i, _m); }
  M.part.count = np;
  let ng = 0;
  for (const f of D.flujos) for (let j = 0; j < f.n && ng < 120; j++) {
    const d = f.s - j * 1.1; if (d < 0 || d > f.len) continue;
    puntoEn(f, d, _v); _m.compose(_v, _q.identity(), _s.set(1.1, 0.8, 1.1)); M.gotas.setMatrixAt(ng, _m); M.gotas.setColorAt(ng, cc(f.malo ? P.error : P.aceite)); ng++;
  }
  M.gotas.count = ng;
  const vol = (lista, im, s0, s1) => {
    let i = 0;
    for (const p of lista) { if (i >= im.instanceMatrix.count) break; const u = p.vida / p.max, s = lerp(s0, s1, u) * (u > 0.7 ? (1 - u) / 0.3 : 1) * (p.vapor ? 0.42 : 1); _m.compose(p.pos, _q.identity(), _s.set(s, s, s)); im.setMatrixAt(i++, _m); }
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

/* Lugares del mapa */
function volcarLugares() {
  const M = S.M, enMapa = S.modo === 'mapa', t = performance.now() / 1000;
  if (M.olivarMapa) M.olivarMapa.forEach((o) => { o.visible = enMapa && !S.irA; });
  volcarCadena(enMapa && !S.irA, t);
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
  return { estado: v.estado || (v.categoria ? 'superado' : 'disponible'), categoria: catNorm(v.categoria) };
}
function textoEstadoLugar(id) {
  const st = estadoLugar(id);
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
  M.hemi.intensity = 1.75;
  M.hemi.color.copy(cc('#cfe3f0')).lerp(cc('#d9cdf0'), 0.25 + k * 0.2);
  M.hemi.groundColor.copy(cc(GUION.tierra));
  M.cieloU.uArriba.value.copy(cc('#98bcdc')).lerp(cc('#a8b8cf'), k);
  M.cieloU.uHorizonte.value.copy(cc('#efdcc0')).lerp(cc('#f3c592'), k * 0.85);
  M.cieloU.uMedio.value.copy(M.cieloU.uHorizonte.value).lerp(M.cieloU.uArriba.value, 0.55);
  if (dorada) { M.cieloU.uArriba.value.copy(cc('#8fb8db')); M.cieloU.uMedio.value.copy(cc('#bcd6ea')); M.cieloU.uHorizonte.value.copy(cc('#f3e3c9')); M.hemi.color.lerp(cc('#f0d2b4'), 0.35); }
  M.cieloU.uDesp.value = dorada ? 0.62 : 0;   // en el mapa la cámara mira hacia abajo: el degradado se sube para que se vea tras la sierra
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
  if (S.fase !== 'final' || S.reducido) return vistaDe(VISTA_FASE[S.fase] || 'TODO');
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
function colocarCamara(dt) {
  const meta = vistaMeta();
  let mueve = false;
  if (!S.vista || dt < 0 || S.reducido) { S.vista = meta; S.trans = null; }
  else if (S.trans) {
    const k = clamp((performance.now() - S.trans.t0) / S.trans.dur, 0, 1), e = inOut(k), A = S.trans.desde;
    S.vista = { t: A.t.clone().lerp(meta.t, e), d: lerp(A.d, meta.d, e), az: lerp(A.az, meta.az, e), po: lerp(A.po, meta.po, e) };
    if (k >= 1) S.trans = null;
    mueve = true;
  } else { S.vista = meta; mueve = S.fase === 'final' && S.play && S.modo !== 'mapa'; }
  const V = S.vista, U = { az: S.usuario.az, po: S.usuario.po, zoom: S.usuario.zoom };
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
  const asp = W / Hh, ajuste = clamp(1.6 / asp, 1, 1.9);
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
function engancharPuntero(canvas) {
  let arrastre = 0;
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    canvas.setPointerCapture(ev.pointerId);
    S.puntero.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); arrastre = 0;
  });
  const fin = (ev) => {
    const p = S.puntero.get(ev.pointerId); S.puntero.delete(ev.pointerId);
    if (p && ev.type === 'pointerup' && arrastre < 6 && S.modo === 'mapa') { const l = lugarEn(ev); if (l) elegirLugar(l); }
  };
  canvas.addEventListener('pointerup', fin); canvas.addEventListener('pointercancel', fin);
  canvas.addEventListener('pointermove', (ev) => {
    const p = S.puntero.get(ev.pointerId);
    if (!p) { if (S.modo === 'mapa') { const l = lugarEn(ev); if (l !== S.hover) { S.hover = l; canvas.style.cursor = l ? 'pointer' : ''; S.sucio = true; despertar(); } } return; }
    const dx = ev.clientX - p.x, dy = ev.clientY - p.y; arrastre += Math.abs(dx) + Math.abs(dy);
    if (S.puntero.size >= 2) {
      const otros = [...S.puntero.entries()].filter(([k]) => k !== ev.pointerId)[0][1];
      const antes = Math.hypot(p.x - otros.x, p.y - otros.y), ahora = Math.hypot(ev.clientX - otros.x, ev.clientY - otros.y);
      if (antes > 0) S.usuario.zoom = clamp(S.usuario.zoom * antes / ahora, 0.55, 1.7);
    } else { S.usuario.az = clamp(S.usuario.az - dx * 0.007, -1.0, 1.0); S.usuario.po = clamp(S.usuario.po - dy * 0.005, -0.5, 0.35); }
    p.x = ev.clientX; p.y = ev.clientY;
    S.sucio = true; despertar();
  });
  canvas.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey && !S.montado) return;
    ev.preventDefault();
    S.usuario.zoom = clamp(S.usuario.zoom * Math.exp(ev.deltaY * 0.0015), 0.55, 1.7);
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
  const rt2 = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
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
      const vs = HOLO.suelo ? HOLO.suelo.visible : false, vm = S.M.aves ? S.M.aves.im.visible : false;
      if (HOLO.suelo) HOLO.suelo.visible = false;
      if (S.M.aves) S.M.aves.im.visible = false;
      Pp.gtao.render(r, Pp.rt2, Pp.rt); r.setRenderTarget(null);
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
  const bruto = ahora - S.ultimo, dt = Math.min(0.1, bruto / 1000);
  S.ultimo = ahora;
  adaptar(bruto);
  let ocupado = S.modo === 'mapa' || (S.D && S.D.humo.length > 0);
  if (S.play && !S.fin && S.modo !== 'mapa') {
    S.simT += dt * S.rate * S.vel;
    avanzarEventos(S.simT, false);
    if (S.simT >= S.t1) finDia();
    ocupado = true;
  }
  const D = S.D;
  if (D && (D.tractores.length || D.transitos.length || D.particulas.length || D.flujos.length || D.polvo.length || D.palets.some((p) => p.ruta.length) || D.montones.some((m) => m.ap < 1) || S.M.basculas.some((g) => g.userData.t0))) ocupado = true;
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
  if (S.play || ocupado || cam || holo || [...ETQ.values()].some((e) => e.hasta)) S.raf = requestAnimationFrame(cuadro);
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
  if (S.ema > 20 && S.post && S.post.aoOn) { S.post.aoOn = false; return; }
  if (S.ema > 20 && e > 0.5) e = Math.max(0.5, e - 0.15);
  else if (S.ema < 13 && e < 1) e = Math.min(1, e + 0.1);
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
  if (S.D) { volcar(); etiquetasVivas(); dibujarPantalla(); }
  volcarLugares();
  if (dt === 0) colocarCamara(-1);
  if (dt === 0 && (HOLO.activo || HOLO.mezcla > 0)) actualizarHolo(-1);
  U_TIEMPO.value = S.reducido ? 0 : performance.now() / 1000;
  volcarDetalleCerca();
  volcarPractica();
  volcarCasilleros();
  luz();
  volcarCelebracion();
  renderizar();
  if (S.medidor) pintarMedidor(performance.now());
  const r = S.ui.escenario.getBoundingClientRect();
  moverEtiquetas(performance.now(), r.width, r.height);
  moverLugares(r.width, r.height);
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
    raiz.innerHTML = `<div class="e3d-escenario"><div class="e3d-capa"></div><div class="e3d-lugares" role="group" aria-label="Lugares de la cooperativa"></div></div><p class="e3d-oculto" aria-live="polite"></p>`;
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
    play: q('[data-acc="play"]'), barra: q('.e3d-barra'), ayuda: q('.e3d-ayuda'), botonesLugar: {}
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
    } else if (b.dataset.acc === 'vista') { transicion(); S.usuario = { az: 0, po: 0, zoom: 1 }; S.sucio = true; despertar(); }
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
    const html = w < 520 ? `${LUGARES[id].nombre}` : `${LUGARES[id].nombre}<small>${st}</small>`;
    if (b.innerHTML !== html) { b.innerHTML = html; b.setAttribute('aria-label', `${LUGARES[id].nombre}: ${st}`); b.dataset.estado = estadoLugar(id).estado; }
    _p.copy(Lg.c).setY(4).project(S.camara);
    b._x = (_p.x * 0.5 + 0.5) * w; b._y = (-_p.y * 0.5 + 0.5) * h;
    b.classList.toggle('vis', S.hover === id || estadoLugar(id).estado !== 'bloqueado');
  }
  if (!enMapa) return;
  // Sin solapes: se recolocan en vertical, por orden de x
  const puestos = [];
  Object.values(ui.botonesLugar).sort((p1, p2) => p1._x - p2._x).forEach((b) => {
    const bw = b.offsetWidth || 120, bh = b.offsetHeight || 26;
    let y = b._y;
    const Z = zonaLibre(w, h), sx = (x) => clamp(x, Z.x0 + bw / 2, Math.max(Z.x0 + bw / 2, Z.x1 - bw / 2)), sy = (v) => clamp(v, Z.y0 + bh / 2, Math.max(Z.y0 + bh / 2, Z.y1 - bh / 2));
    let x = sx(b._x), hecho = false;
    const pasos = [0, bh + 4, -(bh + 4), 2 * (bh + 4), -2 * (bh + 4), 3 * (bh + 4), -3 * (bh + 4)];
    for (const dx of [0, bw * 0.55, -bw * 0.55]) {
      for (const dy of pasos) {
        const cx = sx(b._x + dx), cy = sy(b._y + dy), r = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
        if (!puestos.some((q) => r.x < q.x + q.w + 3 && r.x + r.w + 3 > q.x && r.y < q.y + q.h + 2 && r.y + r.h + 2 > q.y)) { puestos.push(r); x = cx; y = cy; hecho = true; break; }
      }
      if (hecho) break;
    }
    b.style.left = x.toFixed(1) + 'px';
    b.style.top = clamp(y, Z.y0 + bh / 2, Math.max(Z.y0 + bh / 2, Z.y1 - bh / 2)).toFixed(1) + 'px';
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
  const enCola = D.colas.reduce((a, c) => a + c.length, 0);
  if (f === 'A') partes.push(`Lotes cuadrados ${D.cuadres}`);
  if (f === 'B') partes.push(`Lotes en registro ${R.n}`, R.est === 'lista' ? 'Lista enlazada' : `Capacidad ${R.cap}`, `Realojos ${R.realojos}`, `Perdidos ${R.perdidos}`);
  const Rs = S.fin || S.reducido ? S.resumen : null;
  if (f === 'C' || f === 'final') partes.push(`En cola ${enCola}`, `Pesados ${D.pesados}`, `Espera media ${Rs && Rs.esperaMin != null ? fmt1.format(Rs.esperaMin) + ' min' : D.esperaN ? fmt1.format(D.esperaSum / D.esperaN) + ' min' : '–'}`, `Patio ${D.montones.length} (${D.degradados || 0} degradados)`);
  if (f === 'D' || f === 'final') { partes.push(`Molidos ${D.molidos}`); if (D.litros) partes.push(`Litros ${fmt.format(Math.round(D.litros))}`); }
  if (f === 'E') partes.push(`Consultas ${D.consultasBot}`, `Sondeo medio ${Rs && Rs.sondeoMedio != null ? Rs.sondeoMedio.toFixed(2).replace('.', ',') : D.consultasBot ? (D.sondeos / D.consultasBot).toFixed(2).replace('.', ',') : '–'}`);
  if (f === 'F') partes.push(`Cerrados ${D.cierres}`, `Contaminados cerrados ${D.contamCerrados}`, `Salidas retenidas ${D.retenidos}`, `Escapan ${D.escapes}`);
  if (f === 'G') partes.push(`Focos ${D.focos.length}`, `A tiempo ${D.focosATiempo}`, `Parcelas a menos de 500 m ${D.parDentro}`);
  if (f === 'H') partes.push(`Consultas ${D.consultasH}`, `Accesos ${D.accesos}`, `Por consulta ${Rs && Rs.accesosMedios != null ? fmt1.format(Rs.accesosMedios) : D.consultasH ? fmt1.format(D.accesos / D.consultasH) : '–'}`);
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
    S.renderer.setPixelRatio(S.movil ? 1 : Math.min(dpr, 1));
    S.renderer.shadowMap.enabled = !S.movil;
    S.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    S.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    S.renderer.toneMappingExposure = 1.0;
    S.renderer.outputColorSpace = THREE.SRGBColorSpace;
  } catch (e) { S.sinWebGL = true; S.renderer = null; return false; }
  const cv = S.renderer.domElement;
  cv.setAttribute('role', 'img');
  cv.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); if (S.ui) mostrarAviso(S.ui, 'Se ha perdido el contexto gráfico. Recarga la página para volver a ver la maqueta; la simulación no se ve afectada.'); });
  construirMundo();
  S.post = crearPost();
  cargarKenney();
  engancharPuntero(cv);
  S.io = new IntersectionObserver((ents) => { for (const e of ents) if (S.ui && e.target === S.ui.escenario) { S.visible = e.isIntersecting; if (S.visible) despertar(); } }, { threshold: 0.05 });
  S.ro = new ResizeObserver(() => ajustarTamano());
  S.onVis = () => { S.docVisible = document.visibilityState !== 'hidden'; if (S.docVisible) despertar(); };
  document.addEventListener('visibilitychange', S.onVis);
  S.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  S.reducido = S.mq.matches;
  S.onMq = () => { S.reducido = S.mq.matches; if (S.fase && S.modo !== 'mapa') Escena3D.reproducir(S.fase, S.eventosOriginales, S.dec); else S.sucio = true; despertar(); };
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
function ajustarTamano() {
  if (!S.ui || !S.renderer) return;
  const r = S.ui.escenario.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  // Presupuesto de píxeles: ~2,1 Mpx (1920×1080 a 1x) por la escala adaptativa
  S.prMax = S.movil ? 1 : Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2.1e6 / (r.width * r.height)));
  S.escala = clamp(S.escala || 1, 0.5, 1);
  S.renderer.setPixelRatio(Math.max(0.5, S.prMax * S.escala));
  S.renderer.setSize(r.width, r.height, false);
  S.altoEsc = r.height; S.anchoEsc = r.width;
  if (S.post) {
    const pr = S.renderer.getPixelRatio(), w = Math.round(r.width * pr), h = Math.round(r.height * pr);
    S.post.rt.setSize(w, h); S.post.rt2.setSize(w, h); S.post.u.uRes.value.set(w, h);
    if (S.post.gtao) S.post.gtao.setSize(Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2)));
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
    img.className = 'e3d-foto'; img.src = S.renderer.domElement.toDataURL('image/png');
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
  /* ---------- reproducción (v1 y v2) ---------- */
  reproducir(fase, eventos, decisiones, opciones) {
    const f = FASES.includes(String(fase)) ? String(fase) : null;
    if (!f) return;
    const o = opciones || {};
    let cont = S.montado;
    if (!cont) { cont = document.querySelector(`.escena3d[data-fase="${f}"]`); if (!cont) return; }
    const ok = activarContenedor(cont, !!S.montado);
    S.fase = f;
    cargarEventos(eventos, decisiones);
    if (!ok) { if (S.ui.reloj) S.ui.reloj.textContent = hhmm(S.t1); return; }
    if (o.velocidad) S.vel = clamp(Number(o.velocidad) || 1, 0.25, 64);
    S.resumen = o.resumen && typeof o.resumen === 'object' ? o.resumen : null;
    S.practica = normPractica(o.practica); S.opsIdx = null; S.trIdx = {};
    S.onTick = typeof o.onTick === 'function' ? o.onTick : (S.montado ? S.onTick : null);
    transicion(); S.modo = 'fase'; S.irA = null; S.usuario = { az: 0, po: 0, zoom: 1 }; S.general = false; S.celeb = null;
    S.M.halos.forEach((h) => { h.visible = false; });
    if (S.ui.barra) S.ui.barra.querySelector('[data-acc="general"]').setAttribute('aria-pressed', 'false');
    reiniciarDia();
    pintarLeyenda();
    if (S.reducido) { avanzarEventos(Infinity, true); S.simT = S.t1; S.fin = false; asentar(); S.play = false; }
    else S.play = o.pausado ? false : true;
    actualizarControles();
    ajustarTamano();
    actualizarAria(false);
    if (S.reducido) { pintar(0); tick(true); } else despertar();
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
    S.comparar = !!activar;
    // La estructura se ve trabajando en el mundo: el modo comparar enciende la vista de datos (y la deja como estaba al salir)
    if (S.comparar && S.practica && S.listo && !HOLO.activo) { S.rayosPorComparar = true; Escena3D.rayosX(true); }
    else if (!S.comparar && S.rayosPorComparar) { S.rayosPorComparar = false; if (HOLO.activo) Escena3D.rayosX(false); }
    if (S.comparar && !S.practica) anunciar('Modo comparar: aún no hay práctica cargada.');
    else if (S.practica) { const V = textoVeredicto(S.practica.k, S.practica.valida); anunciar(S.comparar ? `Tu código frente a la referencia. ${V.txt}` : 'Modo comparar desactivado.'); }
    S.sucio = true; if (S.reducido) pintar(0); else despertar();
    return S.comparar;
  },
  practica(p) {
    S.practica = normPractica(p); S.opsIdx = null; S.trIdx = {};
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
    if (S.renderer) { S.renderer.domElement.remove(); S.renderer.dispose(); }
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
  _diag() {
    if (!S.renderer) return { webgl: !S.sinWebGL };
    let mallas = 0; S.escena.traverse((o) => { if (o.isMesh || o.isLineSegments || o.isSprite) mallas++; });
    return { fps: S.fps, movil: S.movil, sombras: S.renderer.shadowMap.enabled, post: !!S.post, olivos: S.M.olivos, mallas, llamadas: S.renderer.info.render.calls, triangulos: S.renderer.info.render.triangles, pixelRatio: +S.renderer.getPixelRatio().toFixed(2), escala: S.escala, ema: S.ema && +S.ema.toFixed(1), fase: S.fase, modo: S.modo, reloj: hhmm(S.simT), fin: S.fin, rayos: HOLO.activo, estado: S.D ? textoEstado() : '' };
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
