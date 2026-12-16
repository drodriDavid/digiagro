/* Compilador: el estudiante sube su código C++ y se compila y ejecuta en SU navegador. El servidor nunca lo ejecuta.
   Compilador.disponible() -> { ok, motivo }
   Compilador.plantilla(p) -> Promise<{ banco:{}, src:{} }>   (ficheros que se esperan y su esqueleto)
   Compilador.prepara(alProgreso) -> Promise                  ({hecho,total} en bytes, solo la primera vez)
   Compilador.ejecuta({ practica, ficheros:{'TablaHash.h':'...'}, entrada, alEstado, segundos }) -> Promise<
       { ok:true, json, salida, avisos } |
       { ok:false, donde:'codigo'|'compila'|'ejecuta'|'sistema', mensaje, errores:[{fichero,linea,col,texto,ayuda}], salida } >
   alEstado(fase, dato): 'descarga' {hecho,total} | 'compila' | 'ejecuta'. Compilador.cancela() detiene lo que haya en marcha.
   El json que devuelve es texto NO fiable: pásalo por Juego.validarPractica y escapa todo lo que muestres. */
var Compilador = (function () {
  'use strict';
  var base = (function () { var s = document.currentScript; return s ? new URL('./', s.src).href : new URL('compilador/', location.href).href; })();
  var obrero = null, n = 0, espera = {}, plant = null, enMarcha = null, MAX = 300000;
  function disponible() {
    if (!/^https?:$/.test(location.protocol)) return { ok: false, motivo: 'Para compilar aquí, abre el juego desde la web. Desde un archivo puedes cargar el resultado que genera Visual Studio.' };
    if (typeof WebAssembly !== 'object' || typeof Worker !== 'function' || typeof DecompressionStream !== 'function') return { ok: false, motivo: 'Este navegador no puede compilar C++. Actualízalo o usa una versión reciente de Chrome, Edge, Firefox o Safari.' };
    /* programa mínimo con try_table: solo lo acepta un navegador con excepciones de WebAssembly */
    var b = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 8, 1, 6, 0, 31, 64, 0, 11, 11]);
    if (!WebAssembly.validate(b)) return { ok: false, motivo: 'Este navegador es algo antiguo para ejecutar tu código. Actualízalo, o carga el resultado que genera Visual Studio.' };
    return { ok: true };
  }
  function trabajador() {
    if (obrero) return obrero;
    obrero = new Worker(base + 'obrero-compila.js', { type: 'module' });
    obrero.onmessage = function (e) { var d = e.data, t = espera[d.tarea]; if (!t) return; if (d.progreso) t.est && t.est('descarga', d.progreso); else if (d.compilando) t.est && t.est('compila'); else { delete espera[d.tarea]; if (d.fallo) t.mal(new Error(d.fallo)); else t.bien(d); } };
    obrero.onerror = function (e) { tira(new Error('No se ha podido iniciar el compilador. ' + (e.message || ''))); };
    return obrero;
  }
  function tira(err) { if (obrero) { obrero.terminate(); obrero = null; } var v = espera; espera = {}; Object.keys(v).forEach(function (k) { v[k].mal(err); }); }
  function pide(msg, est) { return new Promise(function (bien, mal) { msg.tarea = ++n; espera[n] = { bien: bien, mal: mal, est: est }; trabajador().postMessage(msg); }); }
  function plantillas() { return plant || (plant = fetch(base + 'plantillas.json').then(function (r) { if (!r.ok) throw new Error('No se han podido cargar las plantillas.'); return r.json(); }).catch(function (e) { plant = null; throw e; })); }
  function plantilla(p) { return plantillas().then(function (x) { if (!x[p]) throw new Error('No hay plantilla de la ' + p + '.'); return x[p]; }); }
  function prepara(prog) { return pide({ hacer: 'prepara' }, function (f, d) { if (prog && f === 'descarga') prog(d); }); }
  var AYUDA = [
    [/expected ';'/, 'Falta un punto y coma, quizá en la línea anterior.'],
    [/use of undeclared identifier '([^']+)'/, '«$1» no está declarado: revisa el nombre o si falta un #include.'],
    [/no member named '([^']+)'/, 'No existe el miembro «$1»: el banco o tu código lo usan, pero la clase no lo tiene.'],
    [/no matching (member )?function for call to '([^']+)'/, 'La llamada a «$2» no coincide con sus parámetros.'],
    [/no matching constructor/, 'No hay un constructor con esos parámetros.'],
    [/expected '}'/, 'Falta cerrar una llave.'], [/extraneous closing brace/, 'Sobra una llave }: alguna función se cerró antes de tiempo. Empieza por aquí: los demás errores suelen salir de este.'], [/expected unqualified-id/, 'Puede sobrar o faltar una llave antes de esta línea.'],
    [/does not name a non-static data member/, 'La clase se ha cerrado antes de llegar a sus atributos: busca una llave } de más.'],
    [/all paths through this function will call itself/, 'Esta función se llama siempre a sí misma: falta el caso en el que termina.'],
    [/comparison of integers of different signs/, 'Comparas un entero con signo y otro sin signo: con un valor negativo da lo contrario de lo que esperas.'],
    [/is uninitialized when used/, 'Usas esa variable antes de darle un valor.'],
    [/(not marked const|discards qualifiers|drops 'const')/, 'Falta «const» en el método o en el parámetro.'],
    [/cannot initialize|no viable conversion|incompatible/, 'Los tipos no coinciden.'],
    [/undefined symbol: (.+)/, 'Has declarado «$1», pero falta su implementación.'],
    [/file not found/, 'No se encuentra ese fichero: súbelo junto al resto.'],
    [/non-void function does not return/, 'Falta un return en alguno de los caminos de la función.'],
    [/redefinition of '([^']+)'/, '«$1» está definido dos veces: comprueba que el fichero empieza por #pragma once.']];
  function ayuda(t) { for (var i = 0; i < AYUDA.length; i++) { var m = t.match(AYUDA[i][0]); if (m) return AYUDA[i][1].replace(/\$(\d)/g, function (_, k) { return m[+k] || ''; }); } return ''; }
  function errores(txt, tipo) {
    var v = [];
    txt.split('\n').forEach(function (l) {
      var m = l.match(/^(?:\/)?(src|banco)\/([^:]+):(\d+):(\d+): (fatal error|error|warning): (.*)$/), u = l.match(/undefined symbol: (.*)$/);
      if (m && (m[5] === 'warning') === (tipo === 'warning')) v.push({ fichero: m[2], propio: m[1] === 'src', linea: +m[3], col: +m[4], texto: m[6].replace(/ \[-W.*\]$/, ''), ayuda: ayuda(m[6]) });
      else if (u && tipo !== 'warning') v.push({ fichero: '', propio: true, linea: 0, col: 0, texto: l.replace(/^.*?error: /, ''), ayuda: ayuda(l) });
    });
    /* una llave de más desordena todo lo que sigue: primero el error que la señala */
    v.sort(function (a, b) { return /extraneous closing brace/.test(b.texto) - /extraneous closing brace/.test(a.texto); });
    return v;
  }
  /* línea en la que una llave de más cierra la clase antes de tiempo: un bloque class/struct de primer nivel que no acaba en «};». 0 si no hay */
  function llaveDeMas(t) {
    t = t.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, function (x) { return x.replace(/[^\n]/g, ' '); });
    for (var i = 0, n = 0, lin = 1, ini = 0, clase = false; i < t.length; i++) {
      var c = t[i]; if (c === '\n') lin++;
      else if (c === '{') { if (!n++) clase = /\b(class|struct)\b[^;{}()]*$/.test(t.slice(ini, i)); }
      else if (c === '}') { if (!n) return lin; if (!--n) { if (clase && !/^\s*;/.test(t.slice(i + 1))) return lin; ini = i + 1; } }
    }
    return 0;
  }
  var EXC = [[/Iterador al final/, ' Se ha leído un elemento más allá del último: suele pasar si insertaFin() no enlaza bien el primer nodo, cuando la lista aún está vacía, o si siguiente() avanza de más.'], [/posicion fuera de rango/, ' Se pide una posición que el vector no tiene: revisa que insertar() aumenta el número de elementos.'], [/bad_alloc|bad_array_new_length/, ' Se ha pedido demasiada memoria: revisa cómo crece la capacidad o si un bucle no deja de insertar.']];
  function porque(m) { for (var i = 0; i < EXC.length; i++) if (EXC[i][0].test(m)) return '.' + EXC[i][1]; return ''; }
  var CAIDA = { pila: 'Se ha llenado la pila: probablemente una recursión que no termina.', memoria: 'El programa ha accedido a memoria que no es suya: revisa índices y punteros.', division: 'El programa ha dividido entre cero.', abortado: 'El programa se ha detenido de golpe: revisa punteros nulos, índices, recursiones sin fin o un return que falta.' };
  function ejecutaWasm(wasm, o, seg) {
    return new Promise(function (bien) {
      var w = new Worker(base + 'obrero-ejecuta.js', { type: 'module' });
      function fin(r) { clearTimeout(t); w.terminate(); enMarcha = null; bien(r); }
      var t = setTimeout(function () { fin({ ok: false, donde: 'ejecuta', tiempo: true, mensaje: 'Tu programa lleva más de ' + seg + ' segundos y lo he detenido. Suele ser un bucle que no termina.', errores: [], salida: '' }); }, seg * 1000);
      enMarcha = function () { fin({ ok: false, donde: 'ejecuta', cancelado: true, mensaje: 'Has detenido la ejecución.', errores: [], salida: '' }); };
      w.onerror = function () { fin({ ok: false, donde: 'sistema', mensaje: 'El navegador no ha podido ejecutar el programa.', errores: [], salida: '' }); };
      w.onmessage = function (e) {
        var d = e.data;
        if (d.error) return fin({ ok: false, donde: 'ejecuta', mensaje: CAIDA[d.error] || 'El programa ha fallado al ejecutarse: ' + d.error, errores: [], salida: d.salida });
        if (d.codigo !== 0 || !d.json) { var m = d.salida.match(/^Error: (.*)$/m); return fin({ ok: false, donde: 'ejecuta', mensaje: m ? 'El programa ha lanzado una excepción: ' + m[1] + porque(m[1]) : 'El programa ha terminado sin escribir el resultado.', errores: [], salida: d.salida }); }
        fin({ ok: true, json: d.json, salida: d.salida });
      };
      w.postMessage({ wasm: wasm, entrada: o.entrada, practica: o.practica }, [wasm.buffer]);
    });
  }
  var ocupado = false;
  function ejecuta(o) {
    var est = o.alEstado || function () {}, d = disponible();
    function no(donde, m, errs, sal) { return { ok: false, donde: donde, mensaje: m, errores: errs || [], salida: sal || '' }; }
    if (!d.ok) return Promise.resolve(no('sistema', d.motivo));
    if (ocupado) return Promise.resolve(no('sistema', 'Ya hay una ejecución en marcha.'));
    ocupado = true;
    return plantilla(o.practica).then(function (pl) {
      var f = {}, tam = 0, k, falta = [];
      for (k in pl.banco) f['banco/' + k] = pl.banco[k];
      for (k in pl.src) if (typeof o.ficheros[k] !== 'string') falta.push(k);
      if (falta.length) return no('codigo', 'Falta ' + falta.join(' y ') + '. Sube el fichero con ese mismo nombre.');
      for (k in o.ficheros) {
        if (!/^[A-Za-z0-9_]+\.(h|hpp|cpp)$/.test(k) || /^main\.cpp$/i.test(k) || pl.banco[k]) return no('codigo', /^main\.cpp$/i.test(k) || pl.banco[k] ? 'No hace falta subir ' + k + ': ya está incluido.' : 'No se puede subir ' + k + ': solo ficheros .h o .cpp, sin espacios ni acentos en el nombre.');
        f['src/' + k] = o.ficheros[k].replace(/^\uFEFF/, ''); tam += o.ficheros[k].length;
      }
      if (tam > MAX) return no('codigo', 'El código ocupa demasiado (más de 300 KB).');
      return pide({ hacer: 'compila', ficheros: f }, est).then(function (r) {
        r = r.resultado;
        if (!r.wasm) { var e = errores(r.salida, 'error'); Object.keys(o.ficheros).forEach(function (k) { var l = llaveDeMas(o.ficheros[k]); if (l && e.length) e.unshift({ fichero: k, propio: true, linea: l, col: 1, texto: 'La clase se cierra aquí, antes de tiempo', ayuda: 'Sobra una llave } en esta línea o justo encima. Los demás errores salen de este.' }); }); return no('compila', e.length ? 'Tu código no compila: ' + e.length + (e.length === 1 ? ' error.' : ' errores.') : 'Tu código no compila.', e, r.salida.slice(0, 8000)); }
        est('ejecuta');
        return ejecutaWasm(r.wasm, o, o.segundos || 30).then(function (x) { x.avisos = errores(r.salida, 'warning').filter(function (a) { return a.propio; }); return x; });
      });
    }).catch(function (e) { return no('sistema', e.message || String(e)); }).then(function (r) { ocupado = false; return r; });
  }
  function cancela() { if (enMarcha) enMarcha(); else if (ocupado) tira(new Error('Has cancelado.')); }
  return { disponible: disponible, plantilla: plantilla, prepara: prepara, ejecuta: ejecuta, cancela: cancela };
})();
