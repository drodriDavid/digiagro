/* Obrero de un solo uso: ejecuta el programa ya compilado con un disco en memoria. Sin red, sin acceso a la página ni al equipo.
   La página lo detiene si tarda demasiado. */
const MAX_SALIDA = 40000, MAX_FICHERO = 2e6;
class Fin extends Error { constructor(c) { super('fin'); this.codigo = c; } }
class Limite extends Error {}
class Hallado extends Error {}
Error.stackTraceLimit = 60;
function wasi(fs, alMomento) {
  const fds = [, , , { dir: 1 }], te = new TextEncoder(), td = new TextDecoder(); let salida = '', mem, resto = '';
  const dv = () => new DataView(mem.buffer), u8 = () => new Uint8Array(mem.buffer);
  const w = {
    args_sizes_get(c, s) { dv().setUint32(c, 1, true); dv().setUint32(s, 2, true); return 0; }, args_get(a, b) { dv().setUint32(a, b, true); u8().set([112, 0], b); return 0; },
    environ_sizes_get(c, s) { dv().setUint32(c, 0, true); dv().setUint32(s, 0, true); return 0; }, environ_get() { return 0; },
    clock_time_get(i, p, o) { dv().setBigUint64(o, BigInt(Math.round((i ? performance.now() : Date.now()) * 1e6)), true); return 0; }, clock_res_get(i, o) { dv().setBigUint64(o, 5000n, true); return 0; },
    random_get(p, n) { crypto.getRandomValues(u8().subarray(p, p + n)); return 0; }, proc_exit(c) { throw new Fin(c); }, sched_yield() { return 0; },
    fd_prestat_get(fd, o) { if (fd !== 3) return 8; dv().setUint32(o, 0, true); dv().setUint32(o + 4, 1, true); return 0; }, fd_prestat_dir_name(fd, p) { u8()[p] = 46; return 0; },
    fd_fdstat_get(fd, o) { const v = dv(); v.setUint8(o, fd < 3 ? 2 : fds[fd]?.dir ? 3 : 4); v.setUint16(o + 2, 0, true); v.setBigUint64(o + 8, 0x1fffffffn, true); v.setBigUint64(o + 16, 0x1fffffffn, true); return 0; }, fd_fdstat_set_flags() { return 0; },
    fd_filestat_get(fd, o) { const v = dv(); for (let i = 0; i < 64; i += 8) v.setBigUint64(o + i, 0n, true); v.setUint8(o + 16, fd < 3 ? 2 : 4); const f = fds[fd]; if (f?.n) v.setBigUint64(o + 32, BigInt(fs[f.n].length), true); return 0; }, path_filestat_get() { return 44; },
    path_open(d, df, p, l, of, rb, ri, ff, o) { const n = td.decode(u8().slice(p, p + l)).replace(/^\.\//, ''); if (!Object.hasOwn(fs, n)) { if (!(of & 1) || Object.keys(fs).length > 12) return 44; fs[n] = new Uint8Array(0); } if (of & 8) fs[n] = new Uint8Array(0); fds.push({ n, pos: 0 }); dv().setUint32(o, fds.length - 1, true); return 0; },
    fd_close(fd) { fds[fd] = undefined; return 0; }, fd_seek(fd, off, wh, o) { const f = fds[fd]; if (!f?.n) return fd < 3 ? 70 : 8; f.pos = Number(off) + (wh === 1 ? f.pos : wh === 2 ? fs[f.n].length : 0); dv().setBigUint64(o, BigInt(f.pos), true); return 0; },
    fd_read(fd, iv, n, o) { const f = fds[fd]; let t = 0; if (f?.n) for (let i = 0; i < n; i++) { const p = dv().getUint32(iv + 8 * i, true), l = dv().getUint32(iv + 8 * i + 4, true), x = fs[f.n].subarray(f.pos, f.pos + l); u8().set(x, p); f.pos += x.length; t += x.length; if (x.length < l) break; } dv().setUint32(o, t, true); return 0; },
    fd_write(fd, iv, n, o) {
      let t = 0; for (let i = 0; i < n; i++) {
        const p = dv().getUint32(iv + 8 * i, true), l = dv().getUint32(iv + 8 * i + 4, true), x = u8().slice(p, p + l); t += l;
        if (alMomento && fd === 1) { const ls = (resto + td.decode(x)).split('\n'); resto = ls.pop().slice(-4000); for (const s of ls) if (s.startsWith('@@')) postMessage({ linea: s.slice(2, 1200) }); else if (salida.length < MAX_SALIDA) salida += s + '\n'; }
        else if (fd < 3) { if (salida.length < MAX_SALIDA) salida += td.decode(x); }
        else { const f = fds[fd]; if (!f?.n) return 8; if (f.pos + l > MAX_FICHERO) throw new Limite('El programa escribe un fichero demasiado grande.'); const a = fs[f.n], b = new Uint8Array(Math.max(a.length, f.pos + l)); b.set(a); b.set(x, f.pos); fs[f.n] = b; f.pos += l; }
      } dv().setUint32(o, t, true); return 0;
    } };
  return { w, pon(m) { mem = m; }, salida: () => salida };
}
/* con diagnóstico: el programa avisa al usar un puntero malo y, si no acaba, se mira por dónde iba */
function vigila(diag, memoria) {
  const t0 = performance.now(), marcos = () => String(new Error().stack).split('\n').filter(l => /wasm/.test(l)).slice(0, 40); let dicho = false;
  const di = d => { dicho = true; postMessage({ hallazgo: d }); throw new Hallado('diagnóstico'); };
  return {
    fallo(que, f, l, c, dir) {
      if (dicho) return; const m = new Uint8Array(memoria().buffer); let n = ''; for (let i = f; f && m[i] && n.length < 200; i++) n += String.fromCharCode(m[i]);
      const pila = marcos(), src = /(^|\/)src\//.test(n);
      if (!src && !diag.funciones.some(x => pila.some(p => p.includes(x)))) return;
      di({ que, fichero: src ? n.replace(/^.*src\//, '') : '', linea: src ? l : 0, col: src ? c : 0, dir: dir >>> 0, pila });
    },
    tic() { if (!dicho && performance.now() - t0 > diag.seg * 1000) di({ que: 8, fichero: '', linea: 0, col: 0, dir: 0, pila: marcos() }); },
  };
}
onmessage = async ({ data: { wasm, entrada, practica, pruebas, diag } }) => {
  const fs = { ['datos/entrada_' + practica + '.txt']: new TextEncoder().encode(entrada) }, W = wasi(fs, pruebas);
  let codigo = 0, error = null, pila = null, inst = null; const V = diag && vigila(diag, () => inst.exports.memory);
  try {
    const m = await WebAssembly.compile(wasm), im = {};
    for (const i of WebAssembly.Module.imports(m)) (im[i.module] ??= {})[i.name] = (i.module === 'olivo' && V ? V[i.name] : W.w[i.name]) || (() => 52);
    inst = await WebAssembly.instantiate(m, im); W.pon(inst.exports.memory);
    inst.exports._start();
  } catch (e) {
    pila = diag ? String(e.stack).split('\n').filter(l => /wasm/.test(l)).slice(0, 40) : null;
    if (e instanceof Fin) codigo = e.codigo;
    else error = e instanceof RangeError || /stack|call stack/i.test(e.message) ? 'pila' : /out of bounds/i.test(e.message) ? 'memoria' : /divide/i.test(e.message) ? 'division' : /unreachable/i.test(e.message) ? 'abortado' : String(e.message || e);
  }
  const k = 'resultado_' + practica + '.json', j = fs[k] && new TextDecoder().decode(fs[k]);
  postMessage({ codigo, error, salida: W.salida(), json: j || null, pila });
};
