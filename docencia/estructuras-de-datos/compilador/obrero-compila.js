/* Obrero que compila: mantiene Clang en memoria y devuelve el programa en WebAssembly. No ejecuta nada. */
const T = 'wasm32-wasip1', VERSION = 'olivo-cpp-2', BASE = new URL('./', import.meta.url);
const GZ = { 'llvm.core.wasm': ['nucleo.bin', 'application/wasm'], 'llvm-resources.tar': ['recursos.bin', 'application/octet-stream'] };
const PESOS = {}; let tarea = 0;
const avisa = () => { let t = 0, d = 0; for (const k in PESOS) { t += PESOS[k][1]; d += PESOS[k][0]; } postMessage({ tarea, progreso: { hecho: d, total: t } }); };
const fetchOriginal = self.fetch.bind(self);
async function trae(nombre) {
  const url = new URL(nombre, BASE).href; let cache = null, r = null;
  try { cache = await caches.open(VERSION); r = await cache.match(url); } catch (e) { cache = null; }
  if (r) return r;
  r = await fetchOriginal(url);
  if (!r.ok) throw new Error('No se ha podido descargar ' + nombre + ' (' + r.status + ').');
  const total = +r.headers.get('content-length') || 0, lee = r.body.getReader(), trozos = []; let n = 0;
  PESOS[nombre] = [0, total];
  for (;;) { const { done, value } = await lee.read(); if (done) break; trozos.push(value); n += value.length; PESOS[nombre] = [n, Math.max(total, n)]; avisa(); }
  const b = new Blob(trozos);
  if (cache) { try { await cache.put(url, new Response(b)); } catch (e) { /* sin espacio: se vuelve a descargar otro día */ } }
  return new Response(b);
}
const abre = r => r.body.pipeThrough(new DecompressionStream('gzip'));
/* el paquete de Clang pide sus ficheros con fetch: se le sirven comprimidos y guardados en el navegador */
self.fetch = async (u, o) => {
  const n = String(u.href || u).split('/').pop();
  if (GZ[n]) return new Response(abre(await trae(GZ[n][0])), { headers: { 'content-type': GZ[n][1] } });
  return fetchOriginal(u, o);
};
let preparado = null, runClang = null, sistema = null;
const pon = (t, ruta, v) => { const p = ruta.split('/'); let n = t; for (const x of p.slice(0, -1)) n = n[x] ??= {}; n[p.at(-1)] = v; };
function prepara() {
  return preparado ??= (async () => {
    const [m, s] = await Promise.all([import('./bundle.js'), trae('sistema.bin').then(r => new Response(abre(r)).arrayBuffer()), trae('nucleo.bin'), trae('recursos.bin')]);
    const b = new Uint8Array(s), n = new DataView(s).getUint32(0, true), t = {};
    for (const [r, o, l] of JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n)))) pon(t, r, b.subarray(4 + n + o, 4 + n + o + l));
    sistema = t.sys; runClang = m.runClang;
  })().catch(e => { preparado = null; throw e; });
}
async function compila(ficheros, diag) {
  const t = { sys: sistema }; for (const k in ficheros) pon(t, k, ficheros[k]);
  let err = ''; const d = new TextDecoder(), c = b => { if (b && err.length < 60000) err += d.decode(b); };
  const args = ['clang++', '-std=c++20', ...(diag ? ['-O1', '-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG', '-fsanitize=null,alignment,bounds,pointer-overflow,integer-divide-by-zero,return', '-fsanitize-recover=all', '-fno-sanitize-recover=return', '-fsanitize-ignorelist=banco/fuera.txt', '-fsanitize-coverage=edge,trace-pc-guard', '-fsanitize-coverage-ignorelist=banco/fuera.txt', '-ftrivial-auto-var-init=pattern', '-Wl,-z,stack-size=4194304'] : ['-O2']), '--target=' + T, '--sysroot=/sys', '-nostdinc++', '-isystem', '/sys/include/' + T + '/eh/c++/v1', '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false',
    '-fno-color-diagnostics', '-ferror-limit=12', '-Wall', '-Wno-unused-parameter', '-Ibanco', '-Isrc', ...Object.keys(ficheros).filter(k => k.endsWith('.cpp')), '-lunwind', diag ? '-Wl,--strip-debug' : '-Wl,--strip-all', '-o', 'a.wasm'];
  try { const o = await runClang(args, t, { stdout: c, stderr: c }); return { wasm: o['a.wasm'], salida: err }; } catch (e) { return { wasm: null, salida: err || String(e.message || e) }; }
}
onmessage = async ({ data }) => {
  tarea = data.tarea;
  try {
    await prepara();
    if (data.hacer === 'prepara') return postMessage({ tarea, listo: true });
    postMessage({ tarea, compilando: true });
    const r = await compila(data.ficheros, data.diag);
    postMessage({ tarea, resultado: r });
  } catch (e) { postMessage({ tarea, fallo: String(e.message || e) }); }
};
