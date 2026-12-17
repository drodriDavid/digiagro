/* Compilador: el estudiante sube su código C++ y se compila y ejecuta en SU navegador. El servidor nunca lo ejecuta.
   Compilador.disponible() -> { ok, motivo }
   Compilador.plantilla(p) -> Promise<{ banco:{}, src:{} }>   (ficheros que se esperan y su esqueleto)
   Compilador.prepara(alProgreso) -> Promise                  ({hecho,total} en bytes, solo la primera vez)
   Compilador.ejecuta({ practica, ficheros:{'TablaHash.h':'...'}, entrada, alEstado, segundos }) -> Promise<
       { ok:true, json, salida, avisos } |
       { ok:false, donde:'codigo'|'compila'|'ejecuta'|'sistema', mensaje, errores:[{fichero,linea,col,texto,ayuda}], salida } >
   Compilador.pruebas({ practica, ficheros, alEstado }) -> Promise<{ ok:true, partes:[{nombre, estado:'bien'|'mal'|'sin', texto}], avisos, salida } | lo mismo que ejecuta si falla>
       prueba cada función por separado (pruebas.json); si una deja el programa a medias, sigue con la siguiente.
   alEstado(fase, dato): 'descarga' {hecho,total} | 'compila' | 'ejecuta' | 'busca' (la línea en la que se cae). Compilador.cancela() detiene lo que haya en marcha.
   El json que devuelve es texto NO fiable: pásalo por Juego.validarPractica y escapa todo lo que muestres. */
var Compilador = (function () {
  'use strict';
  var base = (function () { var s = document.currentScript; return s ? new URL('./', s.src).href : new URL('compilador/', location.href).href; })();
  var VER = (function () { var s = document.currentScript; return s ? new URL(s.src).search : ''; })();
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
    obrero = new Worker(base + 'obrero-compila.js' + VER, { type: 'module' });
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
    [/expected ';' after (class|struct)/, 'Falta el punto y coma que cierra la clase: acaba en «};».'],
    [/is a pointer; did you mean to use '->'/, 'Es un puntero: usa -> en lugar del punto.'],
    [/is not a pointer; did you mean to use '\.'/, 'No es un puntero: usa un punto en lugar de ->.'],
    [/too few arguments to function call/, 'A la llamada le faltan parámetros.'], [/too many arguments to function call/, 'A la llamada le sobran parámetros.'],
    [/'([^']+)' is a private member of '([^']+)'/, '«$1» es privado en «$2»: usa un método público o declara la clase como friend.'],
    [/cannot assign to (non-static data member|variable).*const/, 'Intentas cambiar un dato desde un método const: quita el const o no lo modifiques ahí.'],
    [/use of class template '([^']+)' requires template arguments/, 'A «$1» le falta el tipo: escribe «$1<T>» o el tipo que guarde.'],
    [/missing 'typename'/, 'Escribe typename delante de ese tipo, porque depende de la plantilla.'],
    [/unknown type name '([^']+)'/, 'No se conoce el tipo «$1»: revisa el nombre, el #include o si falta std::.'],
    [/out-of-line definition of '([^']+)' does not match/, 'La definición de «$1» no coincide con su declaración: compara parámetros y const.'],
    [/invalid operands to binary expression/, 'Esos dos tipos no se pueden operar así: puede faltar un * para leer el dato o un operador en la clase.'],
    [/subscripted value is not an array/, 'Solo se puede usar [ ] con un vector, un puntero o una clase con operator[].'],
    [/indirection requires pointer operand/, 'Usas * con algo que no es un puntero.'],
    [/is not a function or function pointer/, 'Usas paréntesis con algo que no es una función: quizá es un atributo con el mismo nombre.'],
    [/using the result of an assignment as a condition/, 'Has escrito = (asignar) donde seguramente querías == (comparar).'],
    [/comparison result unused|expression result unused/, 'Esta línea calcula algo y no lo usa: quizá querías asignarlo con =.'],
    [/has empty body/, 'Hay un punto y coma justo detrás del if, for o while: el bloque de debajo no depende de él.'],
    [/void function '([^']+)' should not return a value/, '«$1» está declarada como void y no puede devolver un valor.'],
    [/(class member cannot be redeclared|redeclaration of|duplicate member)/, 'Ese nombre ya está declarado en el mismo sitio.'],
    [/reference to non-static member function must be called/, 'Es un método: faltan los paréntesis ().'],
    [/used in loop condition not modified in loop body|variables? .* not modified in loop body/, 'La variable de la condición no cambia dentro del bucle: puede no acabar nunca.'],
    [/duplicate symbol/, 'La misma función está definida en dos ficheros: deja una, o márcala como inline.'],
    [/expected expression/, 'Falta algo en esta expresión: un valor, un paréntesis o un operador que sobra.'],
    [/expected '\)'/, 'Falta cerrar un paréntesis.'], [/expected '\('/, 'Falta abrir un paréntesis.'],
    [/expected member name or ';'/, 'La declaración está incompleta: falta el nombre, el tipo o un punto y coma.'],
    [/type specifier is required/, 'Falta el tipo en esta declaración.'],
    [/expected ';'/, 'Falta un punto y coma, quizá en la línea anterior.'],
    [/use of undeclared identifier '([^']+)'/, '«$1» no está declarado: revisa el nombre o si falta un #include.'],
    [/no member named '([^']+)'/, 'No existe el miembro «$1»: el banco o tu código lo usan, pero la clase no lo tiene.'],
    [/no matching (member )?function for call to '([^']+)'/, 'La llamada a «$2» no coincide con sus parámetros.'],
    [/no viable constructor or deduction guide/, 'Falta el tipo entre < > o no hay un constructor con esos parámetros.'],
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
      var w = new Worker(base + 'obrero-ejecuta.js' + VER, { type: 'module' });
      function fin(r) { clearTimeout(t); w.terminate(); enMarcha = null; bien(r); }
      var t = setTimeout(function () { fin({ ok: false, donde: 'ejecuta', tiempo: true, mensaje: 'Tu programa lleva más de ' + seg + ' segundos y lo he detenido. Suele ser un bucle que no termina.', errores: [], salida: '' }); }, seg * 1000);
      enMarcha = function () { fin({ ok: false, donde: 'ejecuta', cancelado: true, mensaje: 'Has detenido la ejecución.', errores: [], salida: '' }); };
      w.onerror = function () { fin({ ok: false, donde: 'sistema', mensaje: 'El navegador no ha podido ejecutar el programa.', errores: [], salida: '' }); };
      w.onmessage = function (e) {
        var d = e.data;
        if (d.error) return fin({ ok: false, donde: 'ejecuta', mensaje: CAIDA[d.error] || 'El programa ha fallado al ejecutarse: ' + d.error, caida: true, errores: [], salida: d.salida });
        if (d.codigo !== 0 || !d.json) { var m = d.salida.match(/^Error: (.*)$/m); return fin({ ok: false, donde: 'ejecuta', excepcion: !!m, mensaje: m ? 'El programa ha lanzado una excepción: ' + m[1] + porque(m[1]) : 'El programa ha terminado sin escribir el resultado.', errores: [], salida: d.salida }); }
        fin({ ok: true, json: d.json, salida: d.salida });
      };
      w.postMessage({ wasm: wasm, entrada: o.entrada, practica: o.practica }, [wasm.buffer]);
    });
  }
  /* una tanda de pruebas desde la n.º «desde»; alLinea recibe cada línea al momento. Se corta si pasa «seg» sin decir nada */
  function tanda(wasm, desde, rota, seg, alLinea) {
    return new Promise(function (bien) {
      var w = new Worker(base + 'obrero-ejecuta.js' + VER, { type: 'module' }), t = 0;
      function fin(r) { clearTimeout(t); w.terminate(); enMarcha = null; bien(r); }
      function reloj() { clearTimeout(t); t = setTimeout(function () { fin({ error: 'no termina: lleva más de ' + seg + ' segundos. Suele ser un bucle o una recursión que no acaba.', salida: '' }); }, seg * 1000); }
      enMarcha = function () { fin({ cancelado: true }); };
      w.onerror = function () { fin({ sistema: true }); };
      w.onmessage = function (e) {
        var d = e.data; if (d.linea) { reloj(); alLinea(d.linea); return; }
        fin({ error: d.error ? (CAIDA[d.error] || 'El programa ha fallado: ' + d.error) : d.codigo ? 'El programa se ha cerrado antes de acabar la prueba.' : '', salida: d.salida });
      };
      reloj(); w.postMessage({ wasm: wasm, entrada: desde + ' ' + rota, practica: 'P', pruebas: true });
    });
  }
  function pruebaPartes(wasm, est) {
    var v = [], rota = 0, sal = '', cae = null;
    function sigue(desde) {
      var ult = -1, base1 = false, abierta = false;
      return tanda(wasm, desde, rota, 8, function (l) {
        var c = l.split('|'), i = +c[1], x = c.slice(2).join('|'); if (!(i >= 0 && i < 60)) return;
        if (c[0] === 'B' || c[0] === 'P') { v[i] = { n: i, nombre: x, estado: 'mal', texto: '' }; ult = i; base1 = c[0] === 'B'; abierta = true; est('partes', x); }
        else if (c[0] === 'S') v[i] = { nombre: x, estado: 'sin', texto: '' };
        else if (v[i] && c[0] === 'OK') { v[i].estado = 'bien'; abierta = false; }
        else if (v[i] && c[0] === 'MAL') { v[i].texto = x; abierta = false; if (base1) rota = 1; }
      }).then(function (r) {
        sal += r.salida || ''; if (r.cancelado || r.sistema) return r;
        if (!r.error) return {};
        if (!abierta || ult < desde) return { sistema: true };
        if (!cae) cae = { i: ult, rota: base1 ? 0 : rota, lento: /^no termina/.test(r.error) };
        v[ult].texto = r.error.charAt(0).toLowerCase() + r.error.slice(1); if (base1) rota = 1; return sigue(ult + 1);
      });
    }
    return sigue(0).then(function (r) {
      if (r.cancelado) return { ok: false, donde: 'ejecuta', cancelado: true, mensaje: 'Has detenido las pruebas.', errores: [], salida: '' };
      v = v.filter(Boolean); if (r.sistema || !v.length) return { ok: false, donde: 'sistema', mensaje: 'No se han podido hacer las pruebas. Vuelve a intentarlo.', errores: [], salida: sal };
      return { ok: true, partes: v, salida: sal, cae: cae };
    });
  }
  var pruebasJson = null;
  function bancoPruebas(p) {
    return (pruebasJson || (pruebasJson = fetch(base + 'pruebas.json' + VER).then(function (r) { if (!r.ok) throw new Error('No se han podido cargar las pruebas.'); return r.json(); }).catch(function (e) { pruebasJson = null; throw e; })))
      .then(function (x) { return { 'Pruebas.h': x.comun, 'main.cpp': x[p] }; });
  }
  function pruebas(o) { o.pruebas = true; return ejecuta(o); }
  /* ---------- diagnóstico: en qué línea se cae el programa, o por dónde iba si no acaba ---------- */
  var DIAG = "// Diagnóstico: si tu programa se cae, se vuelve a compilar con estas comprobaciones para saber en qué línea pasa.\n#include <cstddef>\n#include <cstdlib>\n#include <cstring>\n#include <new>\n#define SIN __attribute__((no_sanitize(\"undefined\", \"coverage\"), noinline, optnone))\n__attribute__((import_module(\"olivo\"), import_name(\"fallo\"))) extern \"C\" void olivo_fallo(int que, const char* f, unsigned l, unsigned c, unsigned dir);\n__attribute__((import_module(\"olivo\"), import_name(\"tic\"))) extern \"C\" void olivo_tic();\nstruct Sitio { const char* f; unsigned l, c; };\nstruct Tipo { Sitio s; const void* t; unsigned char al, k; };\nstatic unsigned pasos = 0;\nextern \"C\" {\nSIN void __ubsan_handle_type_mismatch_v1(Tipo* d, unsigned long p) { olivo_fallo(1, d->s.f, d->s.l, d->s.c, (unsigned)p); }\nSIN void __ubsan_handle_pointer_overflow(Sitio* d, unsigned long b, unsigned long r) { if (!b && r) olivo_fallo(1, d->f, d->l, d->c, 0); }\nSIN void __ubsan_handle_out_of_bounds(Sitio* d, unsigned long i) { olivo_fallo(2, d->f, d->l, d->c, (unsigned)i); }\nSIN void __ubsan_handle_divrem_overflow(Sitio* d, unsigned long, unsigned long b) { olivo_fallo(3, d->f, d->l, d->c, (unsigned)b); }\nSIN void __ubsan_handle_missing_return(Sitio* d) { olivo_fallo(4, d->f, d->l, d->c, 0); __builtin_trap(); }\nSIN void __ubsan_handle_alignment_assumption(void*, unsigned long, unsigned long, unsigned long) {}\nSIN void __sanitizer_cov_trace_pc_guard(unsigned*) { if (!(++pasos & 0x3FFFFF)) olivo_tic(); }\nSIN void __sanitizer_cov_trace_pc_guard_init(unsigned*, unsigned*) {}\n}\n#ifndef CON_PRUEBAS\nnamespace {\nstruct Cab { unsigned marca, n, vec, hueco; };\nunsigned long long guardado = 0;\nSIN void* pide(std::size_t n, unsigned vec) {\n    Cab* c = n > 1500000000u ? nullptr : (Cab*)std::malloc(n + sizeof(Cab) + 8);\n    if (!c) throw std::bad_alloc();\n    c->marca = 0x600D600Du; c->n = (unsigned)n; c->vec = vec; std::memset(c + 1, 0xCD, n); std::memset((char*)(c + 1) + n, 0xFB, 8);\n    return c + 1;\n}\nSIN void suelta(void* p, unsigned) {\n    if (!p) return;\n    if ((unsigned)(unsigned long)p & 7) { olivo_fallo(9, nullptr, 0, 0, (unsigned)(unsigned long)p); return; }\n    Cab* c = (Cab*)p - 1;\n    if (c->marca == 0xDEADDEADu) { olivo_fallo(7, nullptr, 0, 0, 0); return; }\n    if (c->marca != 0x600D600Du) { olivo_fallo(9, nullptr, 0, 0, 0); return; }\n    for (int i = 0; i < 8; i++) if (((unsigned char*)p)[c->n + i] != 0xFB) { olivo_fallo(6, nullptr, 0, 0, 0); break; }\n    c->marca = 0xDEADDEADu; std::memset(p, 0xDD, c->n);\n    if (guardado < 60000000) guardado += c->n + 24; else std::free(c);\n}\n}\nSIN void* operator new(std::size_t n) { return pide(n, 0); }\nSIN void* operator new[](std::size_t n) { return pide(n, 1); }\nSIN void operator delete(void* p) noexcept { suelta(p, 0); }\nSIN void operator delete[](void* p) noexcept { suelta(p, 1); }\nSIN void operator delete(void* p, std::size_t) noexcept { suelta(p, 0); }\nSIN void operator delete[](void* p, std::size_t) noexcept { suelta(p, 1); }\n#endif\n";
  var NADIE = /^(if|for|while|switch|catch|return|sizeof|new|delete|throw|else|do)$/;
  /* funciones que define el estudiante: nombre -> {fichero, linea} de su primera definición */
  function definidas(fs) {
    var v = {}; Object.keys(fs).forEach(function (k) {
      var t = fs[k].replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, function (x) { return x.replace(/[^\n]/g, ' '); }), r = /(~?[A-Za-z_]\w*|operator\s*[^\s\w(]+(?:\(\))?)\s*\(([^;{}()]|\([^;{}()]*\))*\)\s*(?:const|noexcept|override|\s)*(?::[^;{}]*)?\{/g, m;
      while ((m = r.exec(t))) { var n = m[1].replace(/\s/g, ''); if (!NADIE.test(n) && !Object.prototype.hasOwnProperty.call(v, n)) v[n] = { fichero: k, linea: t.slice(0, m.index).split('\n').length }; r.lastIndex = m.index + m[0].length; }
    }); return v;
  }
  /* «VDinamico<int>::insertar(int const&)» -> { clase:'VDinamico', fn:'insertar' } */
  function marco(l) {
    var m = l.match(/^\s*(?:at )?(.*?)(?: \((?:wasm|http)|@)/), s = m && m[1].replace(/^[\w.-]*wasm\./, '').replace(/\(anonymous namespace\)::/g, '').replace(/\[abi:\w+\]/g, ''); if (!s) return null;
    var a; do { a = s; s = s.replace(/(^|[^<r])<[^<>]*>/g, '$1'); } while (a !== s);
    s = s.replace(/\(.*$/, '').replace(/^.*\s(?=\S*$)/, ''); var p = s.split('::'), fn = p.pop(); return { clase: (p.pop() || ''), fn: fn };
  }
  function susMarcos(pila, defs, fs) {
    var todo = Object.keys(fs).map(function (k) { return fs[k]; }).join('\n');
    return (pila || []).map(marco).filter(function (x) { return x && Object.prototype.hasOwnProperty.call(defs, x.fn) && (!x.clase || new RegExp('\\b(class|struct|namespace)\\s+' + x.clase.replace(/\W/g, '') + '\\b').test(todo)); });
  }
  function hallazgoTxt(h, f) {
    var en = f ? ' en ' + f.fn + '()' : '';
    if (h.que === 1) {
      var d = h.dir, x = d < 4096 ? ['Usas un puntero nulo', 'Ese puntero vale nullptr al llegar aquí. Comprueba el caso vacío o el último nodo antes de usarlo con -> o *.'] : (d >>> 24) === 0xDD && ((d >>> 16) & 255) === 0xDD ? ['Usas memoria que ya has liberado', 'El nodo o bloque del que sale ese puntero ya pasó por delete. Guarda lo que necesites antes de borrarlo.'] : (d >>> 24) === 0xCD || d > 0xFFFF0000 || (d >>> 24) === 0xAA ? ['Usas un puntero al que no has dado valor', 'Inicialízalo a nullptr al declararlo o en el constructor.'] : ['Usas un puntero que no apunta a un dato válido', 'Puede salir de un índice fuera del vector o de un puntero sin inicializar.'];
      return x;
    }
    return { 2: ['Índice fuera del vector', 'El índice vale ' + (h.dir | 0) + ' y el vector no tiene esa posición.'], 3: ['Divides entre cero', 'El divisor vale 0. Si es un tamaño, comprueba antes que la estructura no esté vacía.'],
      4: ['Falta un return', 'La función ha llegado al final sin devolver nada.'], 6: ['Escribes más allá del final de un bloque reservado con new', 'Se ha notado al liberarlo' + en + '. Revisa los índices: el último válido es el tamaño reservado menos uno.'],
      7: ['Liberas dos veces la misma memoria', 'Dos objetos comparten el puntero o no lo has puesto a nullptr tras el delete. Suele faltar la copia profunda.'], 9: ['Haces delete de algo que no se reservó con new', 'Revisa que el puntero sea el que devolvió new, sin moverlo.'],
      8: ['El programa seguía aquí cuando lo he detenido', 'Comprueba que el bucle avanza en cada vuelta y que su condición llega a ser falsa.'] }[h.que] || null;
  }
  /* compila otra vez con comprobaciones y repite la ejecución; devuelve el error con su sitio, o null si no se puede precisar */
  function diagnostica(o, f, prueba, lento, est) {
    var defs = definidas(o.ficheros), g = {}, k; for (k in f) g[k] = f[k]; g['banco/diagnostico.cpp'] = (o.pruebas ? '#define CON_PRUEBAS\n' : '') + DIAG; est('busca');
    g['banco/fuera.txt'] = 'src:/sys/*\nsrc:*/include/c++/*\n';
    /* que las funciones del estudiante no se integren en otras: así se sabe en cuál se cae. #line conserva sus números de línea */
    Object.keys(o.ficheros).forEach(function (n) {
      var q = 'src/' + n, l = g[q].split(/\r?\n/), i = -1; l.forEach(function (x, j) { if (/^\s*#\s*(include|pragma\s+once)/.test(x)) i = j; });
      l.splice(i + 1, 0, '#pragma clang attribute push(__attribute__((noinline)), apply_to = function)', '#line ' + (i + 2) + ' "src/' + n + '"'); g[q] = l.join('\n') + '\n#pragma clang attribute pop\n';
    });
    return pide({ hacer: 'compila', ficheros: g, diag: true }, function () {}).then(function (r) {
      var wasm = r.resultado.wasm; if (!wasm) return null;
      return new Promise(function (bien) {
        var w = new Worker(base + 'obrero-ejecuta.js' + VER, { type: 'module' }), h = null, t = setTimeout(function () { fin(null); }, 30000);
        function fin(x) { clearTimeout(t); w.terminate(); enMarcha = null; bien(x); }
        enMarcha = function () { fin(null); }; w.onerror = function () { fin(h); };
        w.onmessage = function (e) {
          var d = e.data; if (d.linea) { if (prueba && +d.linea.split('|')[1] > prueba.i) fin(null); return; }
          if (d.hallazgo) { fin(d.hallazgo); return; }
          fin(d.error ? { que: d.error === 'pila' ? 10 : 11, pila: d.pila, stl: (String(d.salida).match(/assertion .* failed: (.*)/) || [])[1] || '' } : null);
        };
        w.postMessage({ wasm: wasm, entrada: prueba ? prueba.i + ' ' + prueba.rota : o.entrada, practica: prueba ? 'P' : o.practica, pruebas: !!prueba, diag: { seg: lento ? 8 : 20, funciones: Object.keys(defs) } }, [wasm.buffer]);
      });
    }).then(function (h) {
      if (!h) return null;
      var suyos = susMarcos(h.pila, defs, o.ficheros), f1 = suyos[0], x;
      if (h.que === 8 && !lento) return null;
      if (h.que === 10) { if (!f1) return null; x = ['La función ' + f1.fn + '() se llama a sí misma sin parar', 'Revisa el caso en el que debe terminar y que cada llamada trabaje con algo más pequeño.']; }
      else if (h.que === 11) { if (!f1) return null; 
        x = /empty/.test(h.stl) ? [f1.fn + '() saca o lee un elemento de un contenedor vacío', 'Comprueba empty() antes de llamar a front(), top(), back() o pop(). Mira también si vacio() responde bien.'] : /bounds|index|range/.test(h.stl) ? [f1.fn + '() usa una posición que el contenedor no tiene', 'El último índice válido es size() - 1. Si sale de una cuenta, aplícale el módulo.'] : /iterator/.test(h.stl) ? [f1.fn + '() usa un iterador que no es válido', 'No avances ni leas un iterador que ya es igual a end().'] : ['El programa se cae en ' + f1.fn + '()', 'Revisa los índices y los punteros que usa.'];
      }
      else x = hallazgoTxt(h, f1);
      if (!x) return null; var s = h.linea ? h : f1 && defs[f1.fn]; if (!s) return null;
      if (h.que === 8) x[0] = 'El programa seguía en ' + f1.fn + '() cuando lo he detenido';
      return { fichero: s.fichero, propio: true, linea: s.linea, col: h.linea ? h.col : 1, texto: x[0] + (h.linea && f1 ? ', en ' + f1.fn + '()' : ''), ayuda: x[1] };
    }).catch(function () { return null; });
  }
  var ocupado = false;
  function ejecuta(o) {
    var est = o.alEstado || function () {}, d = disponible();
    function no(donde, m, errs, sal) { return { ok: false, donde: donde, mensaje: m, errores: errs || [], salida: sal || '' }; }
    if (!d.ok) return Promise.resolve(no('sistema', d.motivo));
    if (ocupado) return Promise.resolve(no('sistema', 'Ya hay una ejecución en marcha.'));
    ocupado = true;
    return Promise.all([plantilla(o.practica), o.pruebas ? bancoPruebas(o.practica) : null]).then(function (ps) {
      var pl = ps[0], f = {}, tam = 0, k, falta = [];
      if (ps[1]) { f['banco/Contador.h'] = pl.banco['Contador.h']; for (k in ps[1]) f['banco/' + k] = ps[1][k]; } else for (k in pl.banco) f['banco/' + k] = pl.banco[k];
      for (k in pl.src) if (typeof o.ficheros[k] !== 'string') falta.push(k);
      if (falta.length) return no('codigo', 'Falta ' + falta.join(' y ') + '. Sube el fichero con ese mismo nombre.');
      for (k in o.ficheros) {
        if (!/^[A-Za-z0-9_]+\.(h|hpp|cpp)$/.test(k) || /^main\.cpp$/i.test(k) || pl.banco[k]) return no('codigo', /^main\.cpp$/i.test(k) || pl.banco[k] ? 'No hace falta subir ' + k + ': ya está incluido.' : 'No se puede subir ' + k + ': solo ficheros .h o .cpp, sin espacios ni acentos en el nombre.');
        f['src/' + k] = o.ficheros[k].replace(/^\uFEFF/, ''); tam += o.ficheros[k].length;
      }
      if (tam > MAX) return no('codigo', 'El código ocupa demasiado (más de 300 KB).');
      return pide({ hacer: 'compila', ficheros: f }, est).then(function (r) {
        r = r.resultado;
        if (!r.wasm) { var e = errores(r.salida, 'error'); Object.keys(o.ficheros).forEach(function (k) { if (e.some(function (x) { return x.fichero === k && /expected ';' after (class|struct)/.test(x.texto); })) return; var l = llaveDeMas(o.ficheros[k]); if (l && e.length) e.unshift({ fichero: k, propio: true, linea: l, col: 1, texto: 'La clase se cierra aquí, antes de tiempo', ayuda: 'Sobra una llave } en esta línea o justo encima. Los demás errores salen de este.' }); }); return no('compila', e.length ? 'Tu código no compila: ' + e.length + (e.length === 1 ? ' error.' : ' errores.') : 'Tu código no compila.', e, r.salida.slice(0, 8000)); }
        est(o.pruebas ? 'partes' : 'ejecuta');
        return (o.pruebas ? pruebaPartes(r.wasm, est) : ejecutaWasm(r.wasm, o, o.segundos || 30)).then(function (x) {
          x.avisos = errores(r.salida, 'warning').filter(function (a) { return a.propio; });
          if (!x.caida && !x.tiempo && !x.cae && !x.excepcion) return x;
          return diagnostica(o, f, x.cae, x.cae ? x.cae.lento : x.tiempo, est).then(function (e) { if (e) { if (x.cae) { x.partes.forEach(function (y) { if (y.n === x.cae.i) y.sitio = e; }); } else x.errores = [e]; } return x; });
        });
      });
    }).catch(function (e) { return no('sistema', e.message || String(e)); }).then(function (r) { ocupado = false; return r; });
  }
  function cancela() { if (enMarcha) enMarcha(); else if (ocupado) tira(new Error('Has cancelado.')); }
  return { disponible: disponible, plantilla: plantilla, prepara: prepara, ejecuta: ejecuta, pruebas: pruebas, cancela: cancela };
})();
