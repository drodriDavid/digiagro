// Gemelo interactivo: un tramo de la nave 1 exportado de la escena de Omniverse (escena.json + escena.bin) unido a los
// datos de la simulación (gemelo.json): día de diciembre cada 5 min, campo de temperatura y aire de Warp, escenarios de
// ventilación, riego y maduración. Se carga solo cuando se pulsa el botón.
import * as THREE from '../natureye/vendor/three.module.min.js';
import { OrbitControls } from '../natureye/vendor/OrbitControls.js';

const caja = document.querySelector('.sg-3d');
if (caja) {
  const base = caja.dataset.base;
  const ver = caja.dataset.v ? '?v=' + caja.dataset.v : '';
  const boton = caja.querySelector('.sg-3d-cargar');
  const estado = caja.querySelector('.sg-3d-estado');
  boton.addEventListener('click', () => { boton.disabled = true; iniciar().catch(e => { estado.textContent = 'No se ha podido cargar el modelo 3D.'; console.error(e); }); });

  const fmt = (x, d = 1) => x.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
  const hhmm = (t) => { const m = Math.round(t * 5) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const rocio = (t, hr) => { const a = 17.27, b = 237.3, g = a * t / (b + t) + Math.log(Math.max(hr, 1) / 100); return b * g / (a - g); };

  // escala de color para la temperatura (azul frío, amarillo templado, rojo cálido), legible sobre fondo claro
  const ESC = [[0, [49, 104, 168]], [0.35, [92, 173, 196]], [0.55, [236, 220, 120]], [0.75, [235, 146, 64]], [1, [190, 48, 40]]];
  function color(f) {
    f = Math.min(1, Math.max(0, f));
    for (let i = 1; i < ESC.length; i++) if (f <= ESC[i][0]) {
      const [a, ca] = ESC[i - 1], [b, cb] = ESC[i]; const t = (f - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * t));
    }
    return ESC[ESC.length - 1][1];
  }

  async function iniciar() {
    estado.textContent = 'Cargando el modelo…';
    const [meta, bin, G] = await Promise.all([
      fetch(base + 'escena.json' + ver).then(r => r.json()),
      fetch(base + 'escena.bin' + ver).then(r => r.arrayBuffer()),
      fetch(base + 'gemelo.json' + ver).then(r => r.json()),
    ]);
    const lienzo = caja.querySelector('.sg-3d-lienzo');
    const render = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    render.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    render.outputColorSpace = THREE.SRGBColorSpace;
    render.toneMapping = THREE.ACESFilmicToneMapping; render.toneMappingExposure = 1.05;
    render.shadowMap.enabled = true; render.shadowMap.type = THREE.PCFSoftShadowMap;
    lienzo.appendChild(render.domElement);

    const escena = new THREE.Scene();
    const FONDO_DIA = new THREE.Color(0xeef2ef), FONDO_NOCHE = new THREE.Color(0xc3ccd3);
    escena.background = FONDO_DIA.clone();
    escena.fog = new THREE.Fog(0xeef2ef, 18, 45);
    const cielo = new THREE.HemisphereLight(0xf4f8ff, 0x6b5a44, 1.25); escena.add(cielo);
    const sol = new THREE.DirectionalLight(0xfff3df, 2.4);
    sol.position.set(-6, 14, 5); sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    const s = 7; Object.assign(sol.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 40 });
    sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.02;
    escena.add(sol); escena.add(sol.target);

    // ---------- geometría de la nave
    const cargador = new THREE.TextureLoader();
    const texCache = {};
    function textura(id, alfa) {
      const k = id + (alfa ? 'a' : '');
      if (!texCache[k]) {
        const t = cargador.load(base + 'tex/' + id + (alfa ? '.png' : '.jpg') + ver);
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
        if (!alfa) t.colorSpace = THREE.SRGBColorSpace;
        texCache[k] = t;
      }
      return texCache[k];
    }
    const mats = meta.materiales.map(m => {
      const p = { color: new THREE.Color(...m.color), roughness: m.rug ?? 0.6, metalness: m.metal ?? 0 };
      if (m.mapa) p.map = textura(m.mapa, false);
      if (m.mundo) p.color.multiplyScalar(1.15);
      if (m.alfa) { p.alphaMap = textura(m.alfa, true); p.alphaTest = 0.5; p.side = THREE.DoubleSide; }
      if ((m.opacidad ?? 1) < 1) { p.transparent = true; p.opacity = m.opacidad; p.depthWrite = false; p.side = THREE.DoubleSide; }
      if (!p.side) p.side = THREE.DoubleSide;
      return new THREE.MeshStandardMaterial(p);
    });
    const vista = (r, T) => new T(bin, r[0], r[1]);
    function geometria(d) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(vista(d.p, Float32Array), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(vista(d.nr, Int8Array), 3, true));
      if (d.uv) g.setAttribute('uv', new THREE.BufferAttribute(vista(d.uv, Float32Array), 2));
      g.setIndex(new THREE.BufferAttribute(vista(d.i, d.i[2] === 2 ? Uint16Array : Uint32Array), 1));
      return g;
    }
    const grupo = new THREE.Group(); escena.add(grupo);

    // ventiladores del tramo: las piezas que caben en el círculo de las aspas giran sobre su eje
    const VEN = G.ventiladores.filter(v => Math.abs(v.c[0]) < 2.7).map(v => {
      const piv = new THREE.Group(); piv.position.set(...v.c); grupo.add(piv);
      return { ...v, piv, eje: new THREE.Vector3(...v.eje).normalize(), ang: 0, vel: 0 };
    });
    let tierra = null;
    for (const k of meta.estaticas) {
      const d = meta.mallas[k]; const g = geometria(d); const m = new THREE.Mesh(g, mats[d.m]);
      m.castShadow = false; m.receiveShadow = true;
      if (d.n === 'Tierra') tierra = m;
      g.computeBoundingBox(); const bb = g.boundingBox, cen = bb.getCenter(new THREE.Vector3()), rad = bb.getSize(new THREE.Vector3()).length() / 2;
      const v = VEN.find(v => cen.distanceTo(v.piv.position) + rad < v.r * 1.25);
      if (v) { m.position.copy(v.piv.position).negate(); v.piv.add(m); } else grupo.add(m);
    }

    // plantas (instancias); se guardan los frutos de tomate para la maduración
    const M = new THREE.Matrix4();
    const FRUTOS = [];                       // {im, v, k}
    const matFruto = {};                     // v -> k -> material
    for (const [ruta, pr] of Object.entries(meta.protos)) {
      const mv = ruta.match(/Plantas\/Proto_(\d)/); const v = mv ? +mv[1] : -1;
      for (const k of pr.mallas) {
        const d = meta.mallas[k];
        const im = new THREE.InstancedMesh(geometria(d), mats[d.m], pr.inst.length);
        pr.inst.forEach((a, j) => { M.fromArray(a); im.setMatrixAt(j, M); });
        im.castShadow = true; im.receiveShadow = true; grupo.add(im);
        const mt = d.n.match(/^Tomates(\d)$/);
        if (v >= 0 && mt) { FRUTOS.push({ im, v, k: +mt[1] }); (matFruto[v] ||= {})[+mt[1]] = mats[d.m]; }
      }
    }
    const matDe = (v, k) => (matFruto[v] && matFruto[v][k]) || (matFruto[0] && matFruto[0][k]) || null;

    // ---------- campo de temperatura a 1,5 m y corrientes de aire
    const C = G.campo, NI = C.ni, NK = C.nk, [x0, x1, z0, z1] = C.caja;
    const pix = new Uint8Array(NI * NK * 4);
    const texT = new THREE.DataTexture(pix, NI, NK, THREE.RGBAFormat);
    texT.magFilter = THREE.LinearFilter; texT.minFilter = THREE.LinearFilter; texT.colorSpace = THREE.SRGBColorSpace;
    const gq = new THREE.BufferGeometry();
    gq.setAttribute('position', new THREE.Float32BufferAttribute([x0, C.y, z0, x1, C.y, z0, x1, C.y, z1, x0, C.y, z1], 3));
    gq.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    gq.setIndex([0, 2, 1, 0, 3, 2]);
    const capaT = new THREE.Mesh(gq, new THREE.MeshBasicMaterial({ map: texT, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    capaT.renderOrder = 2; capaT.visible = false; escena.add(capaT);
    const campoAct = { T: new Float32Array(NI * NK), u: new Float32Array(NI * NK), w: new Float32Array(NI * NK) };
    const deq = (a, lo, hi) => lo + a / 255 * (hi - lo);
    function mezclaCampo(A, B, t) {           // A, B: {T,u,w} cuantizados; t en [0,1]
      for (let n = 0; n < NI * NK; n++) {
        campoAct.T[n] = deq(A.T[n] * (1 - t) + B.T[n] * t, C.Tmin, C.Tmax);
        campoAct.u[n] = deq(A.u[n] * (1 - t) + B.u[n] * t, -C.Vmax, C.Vmax);
        campoAct.w[n] = deq(A.w[n] * (1 - t) + B.w[n] * t, -C.Vmax, C.Vmax);
      }
      if (!capaT.visible) return;
      const lo = 8, hi = 22;                  // escala fija de la leyenda
      for (let i = 0; i < NI; i++) for (let k = 0; k < NK; k++) {
        const c = color((campoAct.T[i * NK + k] - lo) / (hi - lo)), o = (k * NI + i) * 4;
        pix[o] = c[0]; pix[o + 1] = c[1]; pix[o + 2] = c[2]; pix[o + 3] = 255;
      }
      texT.needsUpdate = true;
    }
    function muestra(arr, x, z) {             // interpolación bilineal en el corte
      const fi = (x - x0) / (x1 - x0) * (NI - 1), fk = (z - z0) / (z1 - z0) * (NK - 1);
      if (fi < 0 || fk < 0 || fi > NI - 1 || fk > NK - 1) return 0;
      const i = Math.floor(fi), k = Math.floor(fk), a = fi - i, b = fk - k, i2 = Math.min(i + 1, NI - 1), k2 = Math.min(k + 1, NK - 1);
      return arr[i * NK + k] * (1 - a) * (1 - b) + arr[i2 * NK + k] * a * (1 - b) + arr[i * NK + k2] * (1 - a) * b + arr[i2 * NK + k2] * a * b;
    }
    // partículas: trazos cortos que siguen el viento del corte (velocidad exagerada x4 para que se vea)
    const NP = 1800, TRAZO = 0.16;
    const pp = new Float32Array(NP * 6), vida = new Float32Array(NP), alto = new Float32Array(NP);
    const nace = (n) => { pp[n * 6] = x0 + Math.random() * (x1 - x0); pp[n * 6 + 2] = z0 + Math.random() * (z1 - z0); alto[n] = C.y + (Math.random() - 0.5) * 0.5; vida[n] = 2 + Math.random() * 4; };
    for (let n = 0; n < NP; n++) nace(n);
    const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    const capaAire = new THREE.LineSegments(gp, new THREE.LineBasicMaterial({ color: 0x0b4f80, transparent: true, opacity: 0.9, depthWrite: false }));
    capaAire.renderOrder = 3; capaAire.visible = false; capaAire.frustumCulled = false; escena.add(capaAire);
    function mueveAire(dt) {
      for (let n = 0; n < NP; n++) {
        let x = pp[n * 6], z = pp[n * 6 + 2];
        const u = muestra(campoAct.u, x, z), w = muestra(campoAct.w, x, z), sp = Math.hypot(u, w) + 1e-6;
        x += u * dt * 4; z += w * dt * 4; vida[n] -= dt;
        if (vida[n] < 0 || x < x0 || x > x1 || z < z0 || z > z1) { nace(n); x = pp[n * 6]; z = pp[n * 6 + 2]; }
        const L = TRAZO * Math.min(1, sp / 0.25 + 0.25);
        pp[n * 6] = x; pp[n * 6 + 1] = alto[n]; pp[n * 6 + 2] = z;
        pp[n * 6 + 3] = x - u / sp * L; pp[n * 6 + 4] = alto[n]; pp[n * 6 + 5] = z - w / sp * L;
      }
      gp.attributes.position.needsUpdate = true;
    }

    // ---------- riego: suelo mojado, charcos bajo las filas y gotas durante los pulsos
    const FILAS_X = [-0.53, 2.02, -2.15, -0.29, 2.19, -1.93];
    const charcos = new THREE.Group(); escena.add(charcos);
    const matCharco = new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.78, depthWrite: false });
    let semilla = 7; const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    const CHARCOS = [];
    for (const x of FILAS_X) for (let z = -4.0; z < 4.0; z += 0.32) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), matCharco);
      m.rotation.x = -Math.PI / 2; m.position.set(x + (azar() - 0.5) * 0.18, 0.026, z + azar() * 0.2);
      const r = 0.05 + azar() * 0.12; m.scale.set(r * (1 + azar() * 0.8), r, 1); m.userData.u = azar(); m.visible = false;
      charcos.add(m); CHARCOS.push(m);
    }
    const tierraBase = tierra ? { c: tierra.material.color.clone(), r: tierra.material.roughness } : null;
    if (tierra) tierra.material = tierra.material.clone();
    const NG = 500, gotas = new Float32Array(NG * 3), gv = new Float32Array(NG);
    for (let n = 0; n < NG; n++) { const f = FILAS_X[n % 6]; gotas[n * 3] = f; gotas[n * 3 + 1] = -1; gotas[n * 3 + 2] = -4 + Math.random() * 8; }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gotas, 3));
    const capaGotas = new THREE.Points(gg, new THREE.PointsMaterial({ color: 0x3d8fd1, size: 0.035, transparent: true, opacity: 0.9, depthWrite: false }));
    capaGotas.frustumCulled = false; escena.add(capaGotas);
    const ALTO_FILA = [1.25, 1.45, 1.25, 0.44, 0.65, 0.44];

    // ---------- interfaz
    const hud = el('div', 'sg-g-hud');
    hud.innerHTML = `<div class="sg-g-reloj"><b>00:00</b><span>Día de diciembre simulado</span></div>
      <div class="sg-g-leyenda" hidden><span>Aire a 1,5 m</span><i></i><small><span>8 °C</span><span>15</span><span>22 °C</span></small></div>`;
    lienzo.appendChild(hud);
    const reloj = hud.querySelector('.sg-g-reloj b'), subreloj = hud.querySelector('.sg-g-reloj span'), leyenda = hud.querySelector('.sg-g-leyenda');
    const ficha = el('div', 'sg-g-ficha'); ficha.hidden = true; lienzo.appendChild(ficha);

    const panel = el('aside', 'sg-g-panel'); panel.setAttribute('aria-label', 'Panel del gemelo');
    panel.innerHTML = `
      <div class="sg-g-seg sg-g-modo" role="group" aria-label="Origen de los datos"><button type="button" data-modo="sim" aria-pressed="true">Día simulado</button><button type="button" data-modo="vivo" aria-pressed="false">En directo</button></div>
      <section class="sg-g-ahora" aria-live="polite"></section>
      <details open><summary>Capas</summary>
        <label><input type="checkbox" data-capa="sensores" checked> Sensores con su lectura</label>
        <label><input type="checkbox" data-capa="temp"> Temperatura del aire a 1,5 m</label>
        <label><input type="checkbox" data-capa="aire"> Corrientes de aire</label>
      </details>
      <details open><summary>Ventilación</summary>
        <select data-esc="vent" aria-label="Escenario de ventilación"><option value="-1">Como en el día simulado</option></select>
        <div class="sg-g-kpi" data-kpi="vent"></div>
      </details>
      <details><summary>Riego</summary>
        <div class="sg-g-seg" role="group" aria-label="Estrategia de riego">
          <button type="button" data-riego="fijo" aria-pressed="true">Calendario</button><button type="button" data-riego="demanda" aria-pressed="false">A demanda</button><button type="button" data-riego="recircula" aria-pressed="false">Recirculando</button>
        </div>
        <div class="sg-g-kpi" data-kpi="riego"></div>
      </details>
      <details><summary>Cosecha</summary>
        <div class="sg-g-seg" role="group" aria-label="Clima para la maduración">
          <button type="button" data-clima="0" aria-pressed="true">Clima actual</button><button type="button" data-clima="1" aria-pressed="false">Calefacción nocturna</button>
        </div>
        <label class="sg-g-sem">Semanas desde hoy <output>0</output><input type="range" min="0" max="4" step="1" value="0" data-sem></label>
        <div class="sg-g-kpi" data-kpi="cosecha"></div>
      </details>
      <details><summary>Alertas del día <span class="sg-g-num"></span></summary><ol class="sg-g-alertas"></ol></details>
      <details class="sg-g-solovivo" hidden open><summary>Alertas en directo</summary><ol class="sg-g-alertas" data-vivo><li>Sin alertas recibidas.</li></ol></details>
      <details class="sg-g-solovivo sg-g-hist" hidden open><summary>Histórico guardado</summary>
        <div class="sg-g-seg" role="group" aria-label="Periodo"><button type="button" data-dias="1" aria-pressed="true">24 h</button><button type="button" data-dias="7" aria-pressed="false">7 días</button><button type="button" data-dias="31" aria-pressed="false">31 días</button></div>
        <select aria-label="Variable"><option value="T_C">Temperatura (°C)</option><option value="HR_pct">Humedad relativa (%)</option><option value="DPV_kPa">DPV (kPa)</option></select>
        <canvas role="img" aria-label="Histórico de lecturas"></canvas><p aria-live="polite"></p>
        <a href="directo/historico.csv?dias=31" download>Descargar los últimos 31 días (CSV)</a>
      </details>`;
    caja.querySelector('.sg-3d-marco').appendChild(panel);

    const tiempo = el('div', 'sg-g-tiempo');
    tiempo.innerHTML = `<button type="button" class="sg-g-play" aria-label="Reproducir el día"><span></span></button>
      <div class="sg-g-pista"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="287" step="0.1" value="96" aria-label="Hora del día"></div>
      <select aria-label="Velocidad"><option value="0.5">Lento</option><option value="1" selected>Normal</option><option value="2.5">Rápido</option></select>`;
    lienzo.after(tiempo);
    if (matchMedia('(max-width: 600px)').matches) panel.querySelectorAll('details[open]:not(.sg-g-solovivo)').forEach(d => d.open = false);
    const play = tiempo.querySelector('.sg-g-play'), barra = tiempo.querySelector('input'), velSel = tiempo.querySelector('select');
    const ahoraBox = panel.querySelector('.sg-g-ahora');

    // ---------- alertas: la misma lógica que el nodo de borde (umbral con histéresis por sensor)
    const ALERTAS = [];
    G.sensores.forEach((S, si) => {
      const [lo, hi] = G.dpv_cultivo[S.cultivo] || [0.3, 1.3];
      const tipos = { 'DPV alto': [d => d.dpv > hi, d => d.dpv < hi - 0.1], 'DPV bajo': [d => d.dpv < lo, d => d.dpv > lo + 0.1], 'Riesgo de condensación': [d => d.t - d.pr < 1, d => d.t - d.pr > 2] };
      for (const [tipo, [entra, sale]] of Object.entries(tipos)) {
        let ini = -1, peor = null;
        for (let n = 0; n <= S.T.length; n++) {
          const d = n < S.T.length ? { t: S.T[n], dpv: S.DPV[n], pr: rocio(S.T[n], S.HR[n]) } : null;
          if (ini < 0 && d && entra(d)) { ini = n; peor = d; }
          else if (ini >= 0) {
            if (d && (tipo === 'DPV alto' ? d.dpv > peor.dpv : d.dpv < peor.dpv)) peor = d;
            if (!d || sale(d)) { ALERTAS.push({ si, tipo, ini, fin: n - 1, dpv: peor.dpv }); ini = -1; }
          }
        }
      }
    });
    ALERTAS.sort((a, b) => a.ini - b.ini);
    const lista = panel.querySelector('.sg-g-alertas');
    panel.querySelector('.sg-g-num').textContent = ALERTAS.length ? `(${ALERTAS.length})` : '';
    if (!ALERTAS.length) lista.innerHTML = '<li>Ningún sensor salió de su rango.</li>';
    ALERTAS.forEach(a => {
      const S = G.sensores[a.si]; const li = el('li');
      li.innerHTML = `<button type="button"><b>${hhmm(a.ini)}–${hhmm(a.fin)}</b> ${a.tipo} en ${S.cultivo.toLowerCase()} <small>(${S.id.replace('_', ' ')}, mín. ${fmt(a.dpv, 2)} kPa)</small></button>`;
      if (a.tipo === 'DPV alto') li.querySelector('small').textContent = `(${S.id.replace('_', ' ')}, máx. ${fmt(a.dpv, 2)} kPa)`;
      li.querySelector('button').addEventListener('click', () => { pausa(); fija(a.ini); abreFicha(a.si, true); });
      lista.appendChild(li);
    });

    // ---------- sensores: etiqueta flotante con la lectura y ficha al pulsar
    const ETQ = G.sensores.map((S, si) => {
      const b = el('button', 'sg-g-etq'); b.type = 'button';
      b.addEventListener('click', () => abreFicha(si, false)); hud.appendChild(b);
      return { b, p: new THREE.Vector3(...S.p) };
    });
    let fichaSi = -1;
    function abreFicha(si, volar) {
      fichaSi = si; ficha.hidden = false;
      if (volar) { const p = ETQ[si].p; vuela([p.x + 0.9, p.y + 0.35, p.z + 1.6, p.x, p.y - 0.3, p.z]); }
      pintaFicha();
    }
    function estadoSensor(si, n) {
      const S = G.sensores[si], [lo, hi] = G.dpv_cultivo[S.cultivo] || [0.3, 1.3], v = modo === 'vivo' ? VIVO[S.id] : null;
      const t = v ? v.T_C : S.T[n], hr = v ? v.HR_pct : S.HR[n], d = v ? v.DPV_kPa : S.DPV[n], pr = rocio(t, hr);
      const nivel = t - pr < 1 ? 'mal' : (d < lo || d > hi) ? 'aviso' : 'bien';
      return { t, hr, d, pr, nivel, lo, hi };
    }
    function pintaFicha() {
      if (fichaSi < 0) return;
      const S = G.sensores[fichaSi], n = Math.min(287, Math.round(T)), e = estadoSensor(fichaSi, n);
      const txt = { bien: 'Dentro de rango', aviso: e.d < e.lo ? 'Aire demasiado húmedo para el cultivo' : 'Aire demasiado seco para el cultivo', mal: 'Riesgo de condensación en hoja' }[e.nivel];
      ficha.innerHTML = `<button type="button" class="sg-g-cierra" aria-label="Cerrar">×</button>
        <h4>${S.id.replace('_', ' ')} <span>${S.cultivo}</span></h4>
        <p class="sg-g-nivel ${e.nivel}">${txt}</p>${modo === 'vivo' ? `<p class="sg-g-pie">${VIVO[S.id] ? `Dato recibido hace ${VIVO[S.id].hace_s} s por MQTT; el nodo descartó ${VIVO[S.id].descartadas} lecturas erróneas en este periodo.` : 'Sin datos de este sensor.'}</p>` : ''}
        <dl><div><dt>Temperatura</dt><dd>${fmt(e.t)} °C</dd></div><div><dt>Humedad</dt><dd>${fmt(e.hr, 0)} %</dd></div>
        <div><dt>DPV</dt><dd>${fmt(e.d, 2)} kPa</dd></div><div><dt>Punto de rocío</dt><dd>${fmt(e.pr)} °C</dd></div></dl>
        <canvas width="520" height="150" aria-label="Evolución del DPV en el día"></canvas>
        <p class="sg-g-pie">DPV en 24 h; la banda verde es el rango del cultivo (${fmt(e.lo, 1)}–${fmt(e.hi, 1)} kPa).</p>`;
      ficha.querySelector('.sg-g-cierra').onclick = () => { ficha.hidden = true; fichaSi = -1; };
      const cv = ficha.querySelector('canvas'), g = cv.getContext('2d'), W = cv.width, H = cv.height, mx = Math.max(1.6, ...S.DPV);
      const Y = v => H - 8 - v / mx * (H - 16), X = i => i / 287 * W;
      g.fillStyle = 'rgba(0,115,54,.12)'; g.fillRect(0, Y(e.hi), W, Y(e.lo) - Y(e.hi));
      g.strokeStyle = '#1d3a2b'; g.lineWidth = 2.5; g.beginPath(); S.DPV.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))); g.stroke();
      g.strokeStyle = '#c0392b'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(n), 0); g.lineTo(X(n), H); g.stroke();
      if (modo === 'vivo') { g.fillStyle = '#c0392b'; (HIST[S.id] || []).forEach(([tt, v]) => { g.beginPath(); g.arc(X(tt), Y(v), 3.5, 0, 7); g.fill(); }); }
      g.fillStyle = '#5f6b64'; g.font = '20px Lato, sans-serif'; ['0 h', '6 h', '12 h', '18 h'].forEach((s, i) => g.fillText(s, X(i * 72) + 4, H - 10));
    }

    // ---------- pista del tiempo: radiación y temperatura exterior, con las alertas marcadas
    const cvT = tiempo.querySelector('canvas');
    function pintaPista() {
      const r = cvT.getBoundingClientRect(), W = cvT.width = Math.round(r.width * devicePixelRatio), H = cvT.height = Math.round(r.height * devicePixelRatio), g = cvT.getContext('2d');
      const E = G.exterior, X = i => i / 287 * W, rmx = Math.max(...E.rad) || 1;
      g.fillStyle = 'rgba(236,190,60,.35)'; g.beginPath(); g.moveTo(0, H);
      E.rad.forEach((v, i) => g.lineTo(X(i), H - v / rmx * H * 0.85)); g.lineTo(W, H); g.fill();
      const tl = Math.min(...E.T), th = Math.max(...E.T);
      g.strokeStyle = '#2b6c9e'; g.lineWidth = 1.5 * devicePixelRatio; g.beginPath();
      E.T.forEach((v, i) => { const y = H - 4 - (v - tl) / (th - tl + 1e-6) * (H * 0.75); i ? g.lineTo(X(i), y) : g.moveTo(X(i), y); }); g.stroke();
      g.fillStyle = '#c0392b'; ALERTAS.forEach(a => g.fillRect(X(a.ini), 0, Math.max(2, X(a.fin) - X(a.ini)), 3 * devicePixelRatio));
    }
    new ResizeObserver(pintaPista).observe(cvT);

    // ---------- estado de los escenarios
    const esc = { vent: -1, riego: 'fijo', clima: 0, sem: 0 };
    const selV = panel.querySelector('[data-esc=vent]');
    G.campo.vent.forEach((v, i) => selV.add(new Option(v.nombre, i)));
    selV.addEventListener('change', () => { esc.vent = +selV.value; if (esc.vent >= 0 && !panel.querySelector('[data-capa=aire]').checked) { panel.querySelector('[data-capa=aire]').click(); } actualiza(true); pintaKpi(); });
    panel.querySelectorAll('[data-riego]').forEach(b => b.addEventListener('click', () => {
      esc.riego = b.dataset.riego; panel.querySelectorAll('[data-riego]').forEach(x => x.setAttribute('aria-pressed', x === b)); suelo(); pintaKpi();
    }));
    panel.querySelectorAll('[data-clima]').forEach(b => b.addEventListener('click', () => {
      esc.clima = +b.dataset.clima; panel.querySelectorAll('[data-clima]').forEach(x => x.setAttribute('aria-pressed', x === b)); madura(); pintaKpi();
    }));
    const sem = panel.querySelector('[data-sem]'), semOut = panel.querySelector('.sg-g-sem output');
    sem.addEventListener('input', () => { esc.sem = +sem.value; semOut.textContent = sem.value; madura(); pintaKpi(); });
    panel.querySelectorAll('[data-capa]').forEach(c => c.addEventListener('change', () => {
      const on = c.checked;
      if (c.dataset.capa === 'temp') { capaT.visible = on; leyenda.hidden = !on; actualiza(true); }
      if (c.dataset.capa === 'aire') capaAire.visible = on;
      if (c.dataset.capa === 'sensores') ETQ.forEach(e => e.b.hidden = !on);
    }));

    function suelo() {
      const D = G.riego, f = Math.min(1, D[esc.riego].drenaje_L_m2 / D.fijo.drenaje_L_m2);
      if (tierra && tierraBase) { tierra.material.color.copy(tierraBase.c).multiplyScalar(1 - 0.45 * Math.sqrt(f)); tierra.material.roughness = tierraBase.r - (tierraBase.r - 0.35) * f; }
      CHARCOS.forEach(m => m.visible = m.userData.u < f * 0.75 - 0.05);
    }
    function madura() {
      const D = G.maduracion, gd = D.escenarios[esc.clima].gd_dia * 7 * esc.sem;
      for (const F of FRUTOS) {
        const vr = F.k >= 3 ? 1 : 0, c0 = F.k % 3, g = F.v * 2 + vr; let c;
        if (c0 === 0) c = 0;
        else if (c0 === 1) c = gd >= D.u_p[g] * D.pinton_rojo ? 0 : 1;
        else c = gd >= D.u_v[g] * D.verde_pinton + D.pinton_rojo ? 0 : (gd >= D.u_v[g] * D.verde_pinton ? 1 : 2);
        const m = matDe(F.v, c + 3 * vr); if (m) F.im.material = m;
      }
    }
    const rojos = (e, s) => e.maduros_hoy + e.por_semana.slice(0, s).reduce((a, b) => a + b, 0);
    function pintaKpi() {
      const V = G.campo.vent, k = panel.querySelector('[data-kpi=vent]');
      if (esc.vent < 0) k.innerHTML = '<p>Ventiladores apagados y ventana cerrada, como en el día simulado. Elige otra opción para ver el aire que mueve.</p>';
      else {
        const a = V[0].kpi, b = V[esc.vent].kpi, d = (x, y, n, u) => { const s = y - x; return `${fmt(y, n)} ${u}${esc.vent ? ` <small>${s >= 0 ? '+' : '−'}${fmt(Math.abs(s), n)}</small>` : ''}`; };
        k.innerHTML = `<dl><div><dt>Temperatura del cultivo</dt><dd>${d(a.T_cultivo, b.T_cultivo, 1, '°C')}</dd></div><div><dt>Humedad</dt><dd>${d(a.HR_cultivo, b.HR_cultivo, 0, '%')}</dd></div>
          <div><dt>Velocidad del aire</dt><dd>${d(a.v_aire_ms, b.v_aire_ms, 2, 'm/s')}</dd></div><div><dt>Uniformidad</dt><dd>${d(a.uniformidad * 100, b.uniformidad * 100, 0, '%')}</dd></div>
          <div><dt>Consumo (8 h)</dt><dd>${fmt(b.kWh_dia_8h, 0)} kWh</dd></div></dl><p>Régimen estacionario al mediodía, simulado con NVIDIA Warp. Las diferencias son respecto a todo apagado y cerrado.</p>`;
      }
      const R = G.riego[esc.riego], r = panel.querySelector('[data-kpi=riego]');
      r.innerHTML = `<dl><div><dt>Agua al día en la nave</dt><dd>${fmt(R.nave_L_dia, 0)} L</dd></div><div><dt>Drenaje que se tira</dt><dd>${fmt(R.drenaje_L_m2, 2)} L/m²</dd></div>
        ${esc.riego !== 'fijo' ? `<div><dt>Ahorro frente al calendario</dt><dd>${fmt(G.riego.ahorro_pct[esc.riego], 0)} %</dd></div>` : ''}</dl>
        <p>${esc.riego === 'fijo' ? 'Cuatro riegos a hora fija: sobra agua y el drenaje moja el suelo.' : esc.riego === 'demanda' ? 'Riega cuando la radiación acumulada lo pide.' : 'Riega a demanda y reutiliza el drenaje: el suelo queda seco.'} Las gotas se ven en la hora de cada riego.</p>`;
      const E = G.maduracion.escenarios, c = panel.querySelector('[data-kpi=cosecha]'), a1 = rojos(E[0], esc.sem), a2 = rojos(E[1], esc.sem);
      c.innerHTML = `<dl><div><dt>Tomates rojos en las 6 filas</dt><dd>${a1.toLocaleString('es-ES')} <small>clima actual</small></dd></div>
        <div><dt></dt><dd>${a2.toLocaleString('es-ES')} <small>con calefacción ${a2 > a1 ? '+' + (a2 - a1).toLocaleString('es-ES') : ''}</small></dd></div></dl>
        <p>Los frutos del modelo cambian de color con el tiempo térmico (${fmt(E[esc.clima].gd_dia, 2)} °C·día al día).</p>`;
    }

    // ---------- tiempo
    let T = 96, corre = false, vel = 1;       // T en pasos de 5 min
    const pausa = () => { corre = false; play.classList.remove('on'); play.setAttribute('aria-label', 'Reproducir el día'); };
    play.addEventListener('click', () => { corre = !corre; play.classList.toggle('on', corre); play.setAttribute('aria-label', corre ? 'Pausar' : 'Reproducir el día'); });
    barra.addEventListener('input', () => { fija(+barra.value); });
    velSel.addEventListener('change', () => vel = +velSel.value);
    function fija(t) { T = t; barra.value = t; actualiza(true); }
    let ultCampo = -1;
    function actualiza(forzar) {
      const h = T / 12, n = Math.min(287, Math.round(T)), E = G.exterior;
      reloj.textContent = hhmm(T);
      // sol y cielo
      const h0 = Math.floor(h) % 24, h1 = (h0 + 1) % 24, f = h - Math.floor(h);
      const elv = G.sol[h0][0] * (1 - f) + G.sol[h1][0] * f, az = G.sol[h0][1] * (1 - f) + (G.sol[h1][1] < G.sol[h0][1] - 180 ? G.sol[h1][1] + 360 : G.sol[h1][1]) * f;
      const g = Math.max(0, E.rad[n]) / Math.max(...E.rad), e = THREE.MathUtils.degToRad(Math.max(elv, 3)), a = THREE.MathUtils.degToRad(az);
      sol.position.set(-Math.sin(a) * Math.cos(e) * 14, Math.sin(e) * 14, Math.cos(a) * Math.cos(e) * 14);
      sol.intensity = elv > 0 ? 0.3 + 2.6 * g : 0; sol.color.setHSL(0.09, 0.8, 0.82 + 0.12 * g);
      cielo.intensity = 0.45 + 0.85 * Math.min(1, g * 1.6);
      escena.background.copy(FONDO_NOCHE).lerp(FONDO_DIA, Math.min(1, g * 2)); escena.fog.color.copy(escena.background);
      subreloj.textContent = modo === 'vivo' ? (vivoOk ? (vivoSim ? 'En directo: nodo de borde simulado' : 'En directo: sensores del invernadero') : 'Sin conexión con el servidor del gemelo') : elv > 0 ? `Sol a ${fmt(elv, 0)}°, ${fmt(E.rad[n], 0)} W/m² fuera` : 'Noche';
      // campo
      const key = esc.vent >= 0 ? 'v' + esc.vent : Math.round(T * 4);
      if (forzar || key !== ultCampo) {
        ultCampo = key;
        if (esc.vent >= 0) { const V = G.campo.vent[esc.vent]; mezclaCampo(V, V, 0); }
        else { const D = G.campo.dia; mezclaCampo({ T: D.T[h0], u: D.u[h0], w: D.w[h0] }, { T: D.T[h1], u: D.u[h1], w: D.w[h1] }, f); }
      }
      // ventiladores
      const ventOn = esc.vent >= 0 ? G.campo.vent[esc.vent].vent : E.vent[n] > 0.5;
      VEN.forEach(v => v.obj = ventOn ? 14 : 0);
      // etiquetas de sensores
      ETQ.forEach((q, si) => { const s = estadoSensor(si, n); q.b.className = 'sg-g-etq ' + s.nivel; q.b.innerHTML = `<b>${fmt(s.t)} °C</b><span>${fmt(s.hr, 0)} %</span>`; q.b.setAttribute('aria-label', `${G.sensores[si].id}, ${G.sensores[si].cultivo}: ${fmt(s.t)} grados, ${fmt(s.hr, 0)} % de humedad`); });
      // riego
      const R = G.riego[esc.riego], regando = R.pulsos.some(p => T >= p && T < p + 6);
      riegoActivo = regando;
      // panel «ahora»
      const es = G.sensores.map((_, si) => estadoSensor(si, n));
      const tin = es.reduce((s, x) => s + x.t, 0) / es.length, hin = es.reduce((s, x) => s + x.hr, 0) / es.length;
      const act = modo === 'vivo' ? es.filter(x => x.nivel !== 'bien').length : ALERTAS.filter(a => n >= a.ini && n <= a.fin).length;
      ahoraBox.innerHTML = `<h4>${modo === 'vivo' ? 'En directo' : 'Ahora en la nave'}</h4><dl>
        <div><dt>Dentro</dt><dd>${fmt(tin)} °C <small>${fmt(hin, 0)} %</small></dd></div><div><dt>Fuera${modo === 'vivo' ? ' (simulado)' : ''}</dt><dd>${fmt(E.T[n])} °C <small>${fmt(E.HR[n], 0)} %</small></dd></div>
        <div><dt>Ventiladores</dt><dd>${ventOn ? 'Encendidos' : 'Apagados'}</dd></div><div><dt>Ventana</dt><dd>${esc.vent >= 0 ? (G.campo.vent[esc.vent].ventana ? 'Abierta al 50 %' : 'Cerrada') : (E.ventana[n] > 0 ? 'Abierta' : 'Cerrada')}</dd></div>
        <div><dt>Riego</dt><dd>${regando ? 'Regando' : 'En espera'}</dd></div><div><dt>Alertas activas</dt><dd class="${act ? 'hay' : ''}">${act}</dd></div></dl>`;
      if (fichaSi >= 0) pintaFicha();
    }
    let riegoActivo = false;
    function mueveGotas(dt) {
      capaGotas.visible = riegoActivo || gotas.some((_, i) => i % 3 === 1 && gotas[i] > 0);
      for (let n = 0; n < NG; n++) {
        const k = n % 6; let y = gotas[n * 3 + 1];
        if (y <= 0.03) { if (riegoActivo && Math.random() < dt * 3) { y = ALTO_FILA[k] - 0.02; gv[n] = 0; gotas[n * 3 + 2] = -4 + Math.random() * 8; } else { gotas[n * 3 + 1] = -1; continue; } }
        gv[n] += 9.8 * dt * 0.35; y -= gv[n] * dt; gotas[n * 3 + 1] = y;
      }
      gg.attributes.position.needsUpdate = true;
    }

    // ---------- cámara y vistas
    const cam = new THREE.PerspectiveCamera(48, 16 / 9, 0.05, 120);
    const ctl = new OrbitControls(cam, render.domElement);
    ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.maxPolarAngle = Math.PI * 0.495; ctl.minDistance = 0.3; ctl.maxDistance = 22;
    const vistas = {};
    caja.querySelectorAll('[data-vista]').forEach(b => {
      const v = b.dataset.vista.split(',').map(Number);
      vistas[b.dataset.nombre] = v;
      b.addEventListener('click', () => vuela(v));
    });
    const inicial = Object.values(vistas)[0] || [6, 4, 7, 0, 1, 0];
    cam.position.set(inicial[0], inicial[1], inicial[2]); ctl.target.set(inicial[3], inicial[4], inicial[5]); ctl.update();
    let anim = null;
    function vuela(v) {
      const p0 = cam.position.clone(), t0 = ctl.target.clone(), p1 = new THREE.Vector3(v[0], v[1], v[2]), t1 = new THREE.Vector3(v[3], v[4], v[5]);
      const ini = performance.now(), dur = 1300;
      anim = (ahora) => {
        let t = Math.min(1, (ahora - ini) / dur); t = t * t * (3 - 2 * t);
        cam.position.lerpVectors(p0, p1, t); ctl.target.lerpVectors(t0, t1, t);
        if (t >= 1) anim = null;
      };
    }
    function tam() {
      const w = lienzo.clientWidth, h = lienzo.clientHeight;
      render.setSize(w, h, false); cam.aspect = w / h; cam.fov = Math.min(72, 48 / Math.min(1, cam.aspect / 1.2)); cam.updateProjectionMatrix();
    }
    new ResizeObserver(tam).observe(lienzo); tam();

    const pv = new THREE.Vector3();
    function etiquetas() {
      const w = lienzo.clientWidth, h = lienzo.clientHeight;
      const puestas = [];                     // las etiquetas que se pisan con otra más cercana se ocultan
      ETQ.map(q => { pv.copy(q.p).project(cam); return { q, x: (pv.x + 1) / 2 * w, y: (1 - pv.y) / 2 * h, z: pv.z, fuera: pv.z > 1 || Math.abs(pv.x) > 1.05 || Math.abs(pv.y) > 1.05 }; })
        .sort((a, b) => a.z - b.z).forEach(e => {
          const bw = e.q.b.offsetWidth || 60, bh = e.q.b.offsetHeight || 20;
          const choca = puestas.some(p => Math.abs(p.x - e.x) < (bw + p.w) / 2 + 2 && Math.abs(p.y - e.y) < bh + 2);
          const oculta = e.fuera || choca || (e.x < 170 && e.y < 75);      // tampoco debajo del reloj
          e.q.b.style.visibility = oculta ? 'hidden' : '';
          if (!oculta) { puestas.push({ x: e.x, y: e.y, w: bw }); e.q.b.style.transform = `translate(${e.x}px, ${e.y}px) translate(-50%, -100%)`; }
        });
    }

    // ---------- en directo: el servicio del gemelo recibe por MQTT lo que publica el nodo de borde
    let modo = 'sim', VIVO = {}, HIST = {}, vivoOk = false, vivoSim = true, temporizador = null;
    const listaVivo = panel.querySelector('[data-vivo]'), soloVivo = panel.querySelectorAll('.sg-g-solovivo');
    const horaMadrid = (s) => { const p = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(s * 1000)); const g = k => +p.find(x => x.type === k).value; return (g('hour') * 60 + g('minute') + g('second') / 60) / 5; };
    async function sondea() {
      try {
        const r = await fetch('directo/estado', { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
        const d = await r.json(); vivoOk = true; VIVO = {};
        for (const [id, x] of Object.entries(d.sensores)) if (x.ultima && x.hace_s < 180) {
          VIVO[id] = { ...x.ultima, hace_s: x.hace_s };
          const h = (HIST[id] ||= []), tt = horaMadrid(x.ultima.ts); if (!h.length || h[h.length - 1][0] !== tt) h.push([tt, x.ultima.DPV_kPa]); if (h.length > 400) h.shift();
        }
        if (!Object.keys(VIVO).length) vivoOk = false;
        vivoSim = Object.values(VIVO).some(v => v.simulado);
        listaVivo.innerHTML = d.alertas.length ? d.alertas.slice(0, 15).map(a => `<li><button type="button" data-s="${a.sensor}"><b>${hhmm(horaMadrid(a.ts))}</b> ${{ DPV_alto: 'DPV alto', DPV_bajo: 'DPV bajo', condensacion: 'Riesgo de condensación' }[a.tipo] || a.tipo} <small>(${a.sensor.replace('_', ' ')}, ${fmt(a.T_C)} °C, ${fmt(a.HR_pct, 0)} %)</small></button></li>`).join('') : '<li>Sin alertas recibidas.</li>';
        listaVivo.querySelectorAll('button').forEach(b => b.onclick = () => { const si = G.sensores.findIndex(S => S.id === b.dataset.s); if (si >= 0) abreFicha(si, true); });
        T = horaMadrid(d.ahora); barra.value = T;
      } catch (e) { vivoOk = false; VIVO = {}; }
      actualiza(true);
    }
    // histórico: lo que el servicio ha ido guardando (media de los sensores y banda entre el mínimo y el máximo)
    const cajaH = panel.querySelector('.sg-g-hist'), cvH = cajaH.querySelector('canvas'), varH = cajaH.querySelector('select'), pieH = cajaH.querySelector('p');
    let histo = null, histT = 0, diasH = 1, pideH = 0;
    async function cargaHist() {
      const turno = ++pideH; histT = Date.now();
      try {
        const r = await fetch(`directo/historico?dias=${diasH}`); if (!r.ok) throw new Error(r.status);
        const d = await r.json(); if (turno !== pideH) return; histo = d;
        // la ficha de cada sensor arranca con lo ya guardado hoy, no solo con lo recibido desde que se abrió la página
        if (d.dias === 1) { const t0 = d.ahora - horaMadrid(d.ahora) * 300; for (const [id, f] of Object.entries(d.sensores)) HIST[id] = f.filter(x => x[0] >= t0).map(x => [horaMadrid(x[0]), x[7]]); }
      } catch (e) { if (turno !== pideH) return; histo = null; }
      pintaHist();
    }
    function pintaHist() {
      const W = cvH.width = Math.round(cvH.clientWidth * devicePixelRatio), H = cvH.height = Math.round(cvH.clientHeight * devicePixelRatio); if (!W) return;
      const g = cvH.getContext('2d'), k = devicePixelRatio, tramos = new Map(), c = 1 + 3 * varH.selectedIndex, nd = varH.value === 'DPV_kPa' ? 2 : varH.value === 'T_C' ? 1 : 0, u = { T_C: '°C', HR_pct: '%', DPV_kPa: 'kPa' }[varH.value];
      if (!histo) { pieH.textContent = 'No se puede leer el histórico ahora. Se volverá a intentar en 2 minutos.'; return; }
      for (const f of Object.values(histo.sensores)) for (const x of f) { const t = tramos.get(x[0]) || { s: 0, n: 0, a: Infinity, b: -Infinity }; t.s += x[c]; t.n++; t.a = Math.min(t.a, x[c + 1]); t.b = Math.max(t.b, x[c + 2]); tramos.set(x[0], t); }
      const P = [...tramos].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, m: v.s / v.n, a: v.a, b: v.b }));
      if (!P.length) { pieH.textContent = 'Todavía no hay lecturas guardadas en este periodo.'; return; }
      const lo = Math.min(...P.map(p => p.a)), hi = Math.max(...P.map(p => p.b)), m = (hi - lo) * 0.08 || 0.5, izq = 34 * k, ab = 16 * k;
      const X = t => izq + (t - histo.desde) / (histo.ahora - histo.desde) * (W - izq - 4 * k), Y = v => 4 * k + (hi + m - v) / (hi - lo + 2 * m) * (H - ab - 4 * k);
      g.font = `${11 * k}px Lato, sans-serif`; g.fillStyle = '#5f6b64'; g.strokeStyle = '#dbe6df'; g.lineWidth = k; g.textAlign = 'right'; g.textBaseline = 'middle';
      [lo, (lo + hi) / 2, hi].forEach(v => { g.beginPath(); g.moveTo(izq, Y(v)); g.lineTo(W, Y(v)); g.stroke(); g.fillText(fmt(v, nd), izq - 4 * k, Y(v)); });
      const eje = t => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...(histo.dias === 1 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }) }).format(new Date(t * 1000));
      g.textBaseline = 'bottom'; [['left', histo.desde], ['center', (histo.desde + histo.ahora) / 2], ['right', histo.ahora]].forEach(([al, t]) => { g.textAlign = al; g.fillText(eje(t), X(t), H); });
      const grupos = []; P.forEach((p, i) => { if (!i || p.t - P[i - 1].t > histo.paso_s * 2.5) grupos.push([]); grupos[grupos.length - 1].push(p); });     // un hueco sin datos corta la línea
      for (const G1 of grupos) {
        g.fillStyle = 'rgba(0,115,54,.16)'; g.beginPath(); G1.forEach(p => g.lineTo(X(p.t), Y(p.b))); [...G1].reverse().forEach(p => g.lineTo(X(p.t), Y(p.a))); g.fill();
        g.strokeStyle = g.fillStyle = '#007336'; g.lineWidth = 2 * k; g.beginPath(); G1.forEach(p => g.lineTo(X(p.t), Y(p.m))); g.stroke();
        if (G1.length === 1) { g.beginPath(); g.arc(X(G1[0].t), Y(G1[0].m), 2.5 * k, 0, 7); g.fill(); }
      }
      const origen = histo.simulado && histo.real ? 'Mezcla lecturas simuladas y reales; el CSV las distingue.' : histo.simulado ? 'Lecturas del nodo simulado.' : 'Lecturas de los sensores.';
      pieH.textContent = `Media de los sensores; la banda va del mínimo (${fmt(lo, nd)} ${u}) al máximo (${fmt(hi, nd)} ${u}). ${origen} Se guarda desde el ${new Date(histo.primero * 1000).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' })}.`;
      cvH.setAttribute('aria-label', pieH.textContent);
    }
    cajaH.querySelectorAll('[data-dias]').forEach(b => b.addEventListener('click', () => { diasH = +b.dataset.dias; cajaH.querySelectorAll('[data-dias]').forEach(x => x.setAttribute('aria-pressed', x === b)); cargaHist(); }));
    varH.addEventListener('change', pintaHist);
    new ResizeObserver(() => { if (modo === 'vivo') pintaHist(); }).observe(cajaH);
    panel.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => {
      modo = b.dataset.modo; panel.querySelectorAll('[data-modo]').forEach(x => x.setAttribute('aria-pressed', x === b));
      const vivo = modo === 'vivo'; soloVivo.forEach(x => x.hidden = !vivo); barra.disabled = vivo; play.disabled = vivo; velSel.disabled = vivo; tiempo.classList.toggle('vivo', vivo);
      clearInterval(temporizador);
      if (vivo) { pausa(); if (esc.vent >= 0) { selV.value = '-1'; esc.vent = -1; pintaKpi(); } sondea(); cargaHist(); temporizador = setInterval(() => { sondea(); if (Date.now() - histT > 120000) cargaHist(); }, 5000); } else actualiza(true);
    }));

    if (location.search.includes('depura')) window.__gemelo = { VEN, FRUTOS, ALERTAS, CHARCOS, fija };
    suelo(); madura(); pintaKpi(); actualiza(true);
    caja.classList.add('activo'); estado.textContent = '';
    let prev = performance.now();
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    render.setAnimationLoop((ahora) => {
      const dt = Math.min(0.05, (ahora - prev) / 1000); prev = ahora;
      if (corre && modo !== 'vivo') { T += dt * 8 * vel; if (T > 287) T = 0; barra.value = T; actualiza(false); }
      if (anim) anim(ahora);
      VEN.forEach(v => { v.vel += (v.obj - v.vel) * Math.min(1, dt * 0.8); v.ang += v.vel * dt; v.piv.quaternion.setFromAxisAngle(v.eje, v.ang); });
      if (capaAire.visible && !quieto) mueveAire(dt);
      mueveGotas(dt);
      if (capaT.visible) { const d = Math.abs(cam.position.y - C.y); capaT.material.opacity = 0.62 * THREE.MathUtils.smoothstep(d, 0.15, 1.4); }
      ctl.update(); render.render(escena, cam); etiquetas();
    });
  }
}
