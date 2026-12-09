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
    escena.fog = new THREE.Fog(0xeef2ef, 15, 42);
    const cielo = new THREE.HemisphereLight(0xf4f8ff, 0x6b5a44, 1.25); escena.add(cielo);
    const sol = new THREE.DirectionalLight(0xfff3df, 2.4);
    sol.position.set(-6, 14, 5); sol.castShadow = true;
    const movil = matchMedia('(max-width: 900px), (pointer: coarse)').matches;
    sol.shadow.mapSize.setScalar(movil ? 2048 : 4096); sol.shadow.radius = movil ? 2 : 3;
    const s = 7; Object.assign(sol.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 40 });
    sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.02;
    escena.add(sol); escena.add(sol.target);

    // luz ambiente de invernadero: techo y paredes de vidrio difuso, suelo de tierra; da brillo a frutos y metales
    const ambiente = new THREE.Scene(), luzA = (c, k, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); ambiente.add(m); };
    luzA(0xf3f7fb, 1.5, 20, 0.1, 20, 0, 6, 0); luzA(0xffefd2, 7, 5, 0.1, 7, -4, 5.7, 3);
    for (const l of [-1, 1]) { luzA(0xe6eee8, 0.85, 0.1, 12, 20, l * 10, 0, 0); luzA(0xe6eee8, 0.85, 20, 12, 0.1, 0, 0, l * 10); for (let i = -3; i < 4; i++) luzA(0x55605a, 0.5, 0.2, 12, 0.35, l * 9.6, 0, i * 2.6); }
    luzA(0x6a523c, 0.45, 20, 0.1, 20, 0, -3, 0);
    const pmrem = new THREE.PMREMGenerator(render); escena.environment = pmrem.fromScene(ambiente, 0.03).texture; pmrem.dispose();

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
    const PIQ = [], GOT = [], TAC = [];      // piquetas, tuberías de goteo y tacos: de ahí sale el agua
    for (const k of meta.estaticas) {
      const d = meta.mallas[k]; const g = geometria(d); const m = new THREE.Mesh(g, mats[d.m]);
      m.castShadow = d.n !== 'Tierra' && !mats[d.m].transparent; m.receiveShadow = true;
      if (d.n === 'Tierra') tierra = m;
      if (d.n === 'Piquetas') PIQ.push(m); if (d.n === 'Goteo') GOT.push(m); if (d.n === 'Tacos') TAC.push(m);
      g.computeBoundingBox(); const bb = g.boundingBox, cen = bb.getCenter(new THREE.Vector3()), rad = bb.getSize(new THREE.Vector3()).length() / 2;
      const v = VEN.find(v => cen.distanceTo(v.piv.position) + rad < v.r * 1.25);
      if (v) { m.position.copy(v.piv.position).negate(); v.piv.add(m); } else grupo.add(m);
    }

    // plantas (instancias); se guardan los frutos de tomate para la maduración
    const M = new THREE.Matrix4();
    // las plantas se mecen con el aire: el desplazamiento crece con la altura sobre la base (en metros)
    const viento = { t: { value: 0 }, a: { value: 0 } };
    const meceYa = new Set();
    function mece(mat) {
      if (meceYa.has(mat)) return; meceYa.add(mat);
      const hoja = !!mat.alphaMap; mat.customProgramCacheKey = () => hoja ? 'hoja' : 'planta';
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uVt = viento.t; sh.uniforms.uVa = viento.a;
        sh.vertexShader = 'uniform float uVt, uVa; varying float vDentro;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vDentro = 1.0;
          #ifdef USE_INSTANCING
          vDentro = smoothstep(0.02, 0.30, length(position.xz) * length(instanceMatrix[0].xyz));
          { float esc = length(instanceMatrix[0].xyz), h = clamp(position.y * esc, 0.0, 2.5), f = instanceMatrix[3].z * 2.3 + instanceMatrix[3].x;
            transformed.x += uVa * h * (sin(uVt * 2.6 + f) + 0.5 * sin(uVt * 5.3 + f * 2.0 + h * 2.0)) / esc; transformed.z += uVa * 0.5 * h * sin(uVt * 3.4 + f * 1.7) / esc; }
          #endif`);
        // dentro de la mata llega menos luz; las hojas dejan pasar la del sol por detrás
        sh.fragmentShader = 'varying float vDentro;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { float oc = mix(0.42, 1.0, vDentro); reflectedLight.indirectDiffuse *= oc; reflectedLight.indirectSpecular *= oc * oc * 0.45; reflectedLight.directDiffuse *= mix(0.75, 1.0, vDentro); }
          ${hoja ? `#if NUM_DIR_LIGHTS > 0
          { float tr = max(dot(-normal, directionalLights[0].direction), 0.0); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.95, 1.15, 0.35) * directionalLights[0].color * tr * 0.13 * mix(0.4, 1.0, vDentro); }
          #endif` : ''}`);
      };
    }
    const FRUTOS = [];                       // {im, v, k}
    const matFruto = {};                     // v -> k -> material
    for (const [ruta, pr] of Object.entries(meta.protos)) {
      const mv = ruta.match(/Plantas\/Proto_(\d)/); const v = mv ? +mv[1] : -1;
      for (const k of pr.mallas) {
        const d = meta.mallas[k];
        const im = new THREE.InstancedMesh(geometria(d), mats[d.m], pr.inst.length); mece(mats[d.m]);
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
    // trazos con volumen (una línea de un píxel no se ve): cada uno es una aguja orientada con el aire
    const EJEZ = new THREE.Vector3(0, 0, 1), vD = new THREE.Vector3(), vP = new THREE.Vector3(), vS = new THREE.Vector3(), qT = new THREE.Quaternion(), mT = new THREE.Matrix4(), cT = new THREE.Color();
    const aguja = new THREE.ConeGeometry(1, 1, 5).rotateX(-Math.PI / 2).translate(0, 0, 0.5);        // la punta ancha va delante
    function trazos(n, opacidad) {
      const im = new THREE.InstancedMesh(aguja, new THREE.MeshBasicMaterial({ transparent: true, opacity: opacidad, depthWrite: false, toneMapped: false }), n);
      im.frustumCulled = false; im.renderOrder = 3; im.visible = false; for (let i = 0; i < n; i++) im.setColorAt(i, cT.set(0xffffff)); escena.add(im); return im;
    }
    function pon(im, i, x, y, z, dx, dy, dz, largo, radio) {
      vD.set(-dx, -dy, -dz).normalize(); qT.setFromUnitVectors(EJEZ, vD); im.setMatrixAt(i, mT.compose(vP.set(x, y, z), qT, vS.set(radio, radio, largo)));
    }
    // aire a 1,5 m: sigue el campo de Warp (velocidad x4) y se colorea con su temperatura
    const NP = 800, capaAire = trazos(NP, 0.85), px = new Float32Array(NP), pz = new Float32Array(NP), vida = new Float32Array(NP), alto = new Float32Array(NP);
    const nace = (n) => { px[n] = x0 + Math.random() * (x1 - x0); pz[n] = z0 + Math.random() * (z1 - z0); alto[n] = C.y + (Math.random() - 0.5) * 0.9; vida[n] = 2 + Math.random() * 4; };
    for (let n = 0; n < NP; n++) nace(n);
    function mueveAire(dt) {
      for (let n = 0; n < NP; n++) {
        let u = muestra(campoAct.u, px[n], pz[n]), w = muestra(campoAct.w, px[n], pz[n]);
        px[n] += u * dt * 4; pz[n] += w * dt * 4; vida[n] -= dt;
        if (vida[n] < 0 || px[n] < x0 || px[n] > x1 || pz[n] < z0 || pz[n] > z1) { nace(n); u = muestra(campoAct.u, px[n], pz[n]); w = muestra(campoAct.w, px[n], pz[n]); }
        const sp = Math.hypot(u, w), f = Math.min(1, sp / 0.25);
        pon(capaAire, n, px[n], alto[n], pz[n], u + 1e-5, 0, w, 0.05 + 0.36 * f, 0.005 + 0.015 * f);
        const c = color((muestra(campoAct.T, px[n], pz[n]) - 8) / 14); capaAire.setColorAt(n, cT.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace));
      }
      capaAire.instanceMatrix.needsUpdate = true; capaAire.instanceColor.needsUpdate = true;
    }
    // esquema de lo que hacen los equipos: chorro de los ventiladores (azul) y aire caliente que sale por la cenital (naranja)
    const NCH = 420, capaChorro = trazos(NCH, 0.8), NS = 260, capaSale = trazos(NS, 0.8);
    const CH = Array.from({ length: NCH }, () => ({ e: 9 })), SA = Array.from({ length: NS }, () => ({ y: 99 }));
    for (let i = 0; i < NCH; i++) capaChorro.setColorAt(i, cT.set(0x1768b3));
    for (let i = 0; i < NS; i++) capaSale.setColorAt(i, cT.set(0xe0661c));
    const marco = (v) => { const a = new THREE.Vector3(0, 1, 0).cross(v.eje).normalize(); return [a, new THREE.Vector3().crossVectors(v.eje, a)]; };
    VEN.forEach(v => v.marco = marco(v));
    function mueveEquipos(dt, ventilan, abierta) {
      capaChorro.visible = ventilan && VEN.length > 0; capaSale.visible = abierta;
      if (capaChorro.visible) {
        CH.forEach((c, i) => {
          c.e += dt;
          if (c.e > 1.8) { const v = VEN[i % VEN.length], a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * v.r; c.e = Math.random() * (c.e > 5 ? 1.8 : 0.2); c.v = v; c.a = Math.cos(a) * q; c.b = Math.sin(a) * q; }
          const v = c.v, [m1, m2] = v.marco, d = 2.6 * c.e - 0.45 * c.e * c.e, ab = 1 + d * 0.8, k = 1 - c.e / 1.8;
          pon(capaChorro, i, v.c[0] + v.eje.x * d + (m1.x * c.a + m2.x * c.b) * ab, v.c[1] - 0.09 * d * d + (m1.y * c.a + m2.y * c.b) * ab, v.c[2] + v.eje.z * d + (m1.z * c.a + m2.z * c.b) * ab, v.eje.x, -0.18 * d, v.eje.z, 0.15 + 0.45 * k, 0.005 + 0.02 * k);
        });
        capaChorro.instanceMatrix.needsUpdate = true;
      }
      if (abierta) {
        SA.forEach((c, i) => {
          if (c.y > 8.4) { c.y = 3 + Math.random() * (c.y > 90 ? 5.4 : 0.8); c.x = -2.4 + Math.random() * 4.8; c.z = -4 + Math.random() * 8; c.v = 0.8 + Math.random() * 0.6; }
          c.y += c.v * dt; pon(capaSale, i, c.x + 0.12 * Math.sin(c.y * 2 + i), c.y, c.z, 0.24 * Math.cos(c.y * 2 + i), 1, 0, 0.4, 0.022);
        });
        capaSale.instanceMatrix.needsUpdate = true;
      }
    }

    // ---------- riego: suelo mojado, charcos bajo las filas y gotas durante los pulsos
    const FILAS_X = [-0.53, 2.02, -2.15, -0.29, 2.19, -1.93];
    const charcos = new THREE.Group(); escena.add(charcos);
    const matCharco = new THREE.MeshStandardMaterial({ color: 0x4f7f9c, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.8, depthWrite: false });
    let semilla = 7; const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    const CHARCOS = [];
    for (const x of FILAS_X) for (let z = -4.0; z < 4.0; z += 0.32) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), matCharco);
      m.rotation.x = -Math.PI / 2; m.position.set(x + (azar() - 0.5) * 0.18, 0.026, z + azar() * 0.2);
      const r = 0.08 + azar() * 0.14; m.scale.set(r * (1 + azar() * 0.8), r, 1); m.userData = { u: azar(), s: m.scale.clone() }; m.visible = false;
      charcos.add(m); CHARCOS.push(m);
    }
    const tierraBase = tierra ? { c: tierra.material.color.clone(), r: tierra.material.roughness } : null;
    if (tierra) tierra.material = tierra.material.clone();
    if (tierra && tierra.geometry.attributes.uv) {      // el suelo sigue más allá del tramo y se pierde en la bruma
      const b = tierra.geometry.boundingBox, w = tierra.geometry.attributes.uv, lim = (k) => { let a = 1e9, z = -1e9; for (let n = 0; n < w.count; n++) { const x = k ? w.getY(n) : w.getX(n); a = Math.min(a, x); z = Math.max(z, x); } return z - a; }, t = { x: lim(0), y: lim(1) }, q = b.getSize(new THREE.Vector3());
      const g = new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), u = g.attributes.uv; for (let n = 0; n < 4; n++) u.setXY(n, u.getX(n) * 90 * t.x / q.x, u.getY(n) * 90 * t.y / q.z);
      const m = new THREE.Mesh(g, tierra.material); m.position.y = b.min.y - 0.015; m.receiveShadow = true; escena.add(m);
    }
    const ALTO_FILA = [1.25, 1.45, 1.25, 0.44, 0.65, 0.44];
    // un gotero por piqueta del modelo (los vértices de cada una van juntos en z)
    const GOTEROS = [];
    PIQ.forEach((m) => {
      const a = m.geometry.attributes.position, v = []; for (let i = 0; i < a.count; i++) v.push([a.getX(i), a.getY(i), a.getZ(i)]);
      v.sort((p, q) => p[2] - q[2]); let g = [];
      const cierra = () => { if (g.length) { const n = g.length; GOTEROS.push([g.reduce((t, p) => t + p[0], 0) / n, Math.max(...g.map(p => p[1])), g.reduce((t, p) => t + p[2], 0) / n]); } g = []; };
      v.forEach(p => { if (g.length && p[2] - g[g.length - 1][2] > 0.04) cierra(); g.push(p); }); cierra();
    });
    const TUBOS = GOT.map(m => { const b = m.geometry.boundingBox; return [b.max.x - 0.008, b.min.y + 0.009]; });
    const matAgua = new THREE.MeshStandardMaterial({ color: 0x3fa4ec, emissive: 0x1470c0, emissiveIntensity: 0.55, roughness: 0.1, transparent: true, opacity: 0.92 });
    const bola = new THREE.SphereGeometry(1, 8, 6);
    const agua = (n) => { const im = new THREE.InstancedMesh(bola, matAgua, n); im.frustumCulled = false; for (let i = 0; i < n; i++) im.setMatrixAt(i, mT.makeScale(0, 0, 0)); escena.add(im); return im; };
    const coloca = (im, i, x, y, z, a, b, c) => im.setMatrixAt(i, mT.compose(vP.set(x, y, z), qT.identity(), vS.set(a, b, c)));
    const NGO = GOTEROS.length * 2, imGotero = agua(NGO), faseG = Float32Array.from({ length: NGO }, () => Math.random());
    const NB = 22, imTubo = agua(TUBOS.length * NB), imRec = agua(FILAS_X.length * NB);
    const ND = 420, imDren = agua(ND), DR = Array.from({ length: ND }, (_, i) => ({ f: i % 6, y: -1, v: 0, z: 0, x: 0 }));
    const NO = 70, ondas = new THREE.InstancedMesh(new THREE.RingGeometry(0.8, 1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd5ecfb, transparent: true, opacity: 0.75, depthWrite: false }), NO);
    ondas.frustumCulled = false; escena.add(ondas); const ON = Array.from({ length: NO }, () => ({ e: 1, x: 0, z: 0 })); let sigOnda = 0;
    // colector que recoge el drenaje bajo cada canal (solo al recircular)
    const colector = new THREE.Group(); colector.visible = false; escena.add(colector);
    const matCol = new THREE.MeshStandardMaterial({ color: 0x9fd0ea, roughness: 0.2, transparent: true, opacity: 0.45, depthWrite: false });
    FILAS_X.forEach((x, k) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 8.2, 14, 1, true).rotateX(Math.PI / 2), matCol); m.position.set(x, ALTO_FILA[k] - 0.29, 0); colector.add(m); });
    const matGoteo = GOT.length ? GOT[0].material.clone() : null, matTaco = TAC.length ? TAC[0].material.clone() : null, colTaco = matTaco && matTaco.color.clone();
    if (matGoteo) { matGoteo.emissive = new THREE.Color(0x1b78c8); matGoteo.emissiveIntensity = 0; GOT.forEach(m => m.material = matGoteo); } if (matTaco) TAC.forEach(m => m.material = matTaco);

    // ---------- plagas: mosca blanca y polilla del tomate (tamaño exagerado), repartidas delante de la cámara
    function insecto(alas, cuerpo, largo, ancho, caida) {        // mira a +z, con el dorso hacia +y; longitud total 1
      const P = [], K = [], tri = (c, ...v) => { v.forEach(p => { P.push(...p); K.push(c.r, c.g, c.b); }); };
      const ca = new THREE.Color(alas), cs = ca.clone().multiplyScalar(0.8), cc = new THREE.Color(cuerpo);
      for (const l of [-1, 1]) {                                   // ala en gota, con la mitad de fuera algo más oscura
        const raiz = [l * 0.03, 0.12, 0.28], borde = [[0.16, 0.2], [0.26, -0.05], [0.3, -0.35], [0.22, -0.6], [0.06, -0.66], [0.02, -0.4]].map(([x, z]) => [l * x * ancho, 0.12 - x * caida, z * largo]);
        for (let n = 0; n + 1 < borde.length; n++) tri(n < 2 ? cs : ca, raiz, borde[n], borde[n + 1]);
      }
      const g = new THREE.OctahedronGeometry(1, 1), a = g.attributes.position;
      for (let n = 0; n < a.count; n += 3) tri(cc, ...[0, 1, 2].map(q => [a.getX(n + q) * 0.075, 0.04 + a.getY(n + q) * 0.07, a.getZ(n + q) * 0.36 + 0.08]));
      for (let n = 0; n < a.count; n += 3) tri(cc, ...[0, 1, 2].map(q => [a.getX(n + q) * 0.085, 0.05 + a.getY(n + q) * 0.08, a.getZ(n + q) * 0.08 + 0.42]));
      for (const l of [-1, 1]) tri(cc, [l * 0.03, 0.07, 0.46], [l * 0.05, 0.07, 0.46], [l * 0.17, 0.1, 0.78]);      // antenas
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); return o;
    }
    const matIns = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
    const PLAGA = [{ n0: 80, k: 'gen_mosca_dias', t: 0.026, g: insecto(0xffffff, 0xe8c840, 1, 1.15, 0.5) }, { n0: 25, k: 'gen_tuta_dias', t: 0.046, g: insecto(0xa8987f, 0x5a4a3a, 1, 0.75, 0.7) }];
    const moscas = new THREE.Group(); moscas.visible = false; escena.add(moscas);
    PLAGA.forEach(p => { p.im = new THREE.InstancedMesh(p.g, matIns, 220); p.im.frustumCulled = false; p.im.count = 0; p.L = []; moscas.add(p.im); });
    const cuantas = (p, e) => Math.min(220, Math.round(p.n0 * G.plagas[0][p.k] / G.plagas[e][p.k]));
    // profundidad de las plantas vista desde la cámara de la demostración: así se posan en las hojas y no flotan ni quedan detrás
    const matProf = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
      vertexShader: 'varying float vZ;\n#include <common>\nvoid main(){\n#include <begin_vertex>\n#include <project_vertex>\nvZ = -mvPosition.z; }',
      fragmentShader: 'varying float vZ; void main(){ float d = clamp(vZ / 8.0, 0.0, 0.999) * 255.0; gl_FragColor = vec4(floor(d) / 255.0, fract(d), 1.0, 1.0); }' });
    function reparte(v, aspecto, fov, libre) {
      const c = new THREE.PerspectiveCamera(fov, aspecto, 0.05, 30), W = 320, H = Math.max(2, Math.round(W / aspecto)), rt = new THREE.WebGLRenderTarget(W, H), px8 = new Uint8Array(W * H * 4);
      c.position.set(v[0], v[1], v[2]); c.lookAt(v[3], v[4], v[5]); c.updateMatrixWorld();
      const antes = escena.children.map(o => o.visible), antesG = grupo.children.map(o => o.visible), fondo = escena.background, col = render.getClearColor(new THREE.Color()), alf = render.getClearAlpha();
      escena.children.forEach(o => { o.visible = o === grupo; }); grupo.children.forEach(o => { o.visible = !!o.isInstancedMesh; });
      escena.background = null; escena.overrideMaterial = matProf; render.setClearColor(0x000000, 1); render.shadowMap.enabled = false;
      render.setRenderTarget(rt); render.clear(); render.render(escena, c); render.readRenderTargetPixels(rt, 0, 0, W, H, px8); render.setRenderTarget(null);
      render.shadowMap.enabled = true; render.setClearColor(col, alf); escena.overrideMaterial = null; escena.background = fondo;
      escena.children.forEach((o, n) => { o.visible = antes[n]; }); grupo.children.forEach((o, n) => { o.visible = antesG[n]; }); rt.dispose();
      const dir = new THREE.Vector3(), fr = c.getWorldDirection(new THREE.Vector3());
      PLAGA.forEach((p) => {
        p.L = [];
        for (let n = 0; n < 20000 && p.L.length < 220; n++) {
          const ix = Math.floor(Math.random() * W), iy = Math.floor(Math.random() * H), o = (iy * W + ix) * 4, x = (ix + 0.5) / W, y = 1 - (iy + 0.5) / H;
          if (!px8[o + 2] || !libre(x, y)) continue;
          const z = (px8[o] + px8[o + 1] / 255) / 255 * 8; if (z < 0.3 || z > 1.5) continue;
          const vuela = p.L.length % 4 === 3, zz = vuela ? Math.max(0.3, z * (0.6 + Math.random() * 0.3)) : z - 0.014;
          dir.set(x * 2 - 1, 1 - 2 * y, 0.5).unproject(c).sub(c.position).normalize();
          const pos = c.position.clone().addScaledVector(dir, zz / dir.dot(fr));
          if (p.L.some(q => q.pos.distanceToSquared(pos) < 0.0012)) continue;
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.8)).normalize());
          q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.283));
          p.L.push({ pos, q, vuela, f: Math.random() * 99 });
        }
      });
    }
    function mueveMoscas(t) {
      PLAGA.forEach((p) => {
        p.im.count = Math.min(p.L.length, cuantas(p, esc.plaga));
        for (let i = 0; i < p.im.count; i++) {
          const m = p.L[i], k = t * 1.3 + m.f, a = m.vuela ? 0.035 : 0, ala = m.vuela ? 0.45 + 0.75 * Math.abs(Math.sin(t * 24 + m.f)) : 1;
          p.im.setMatrixAt(i, mT.compose(vP.set(m.pos.x + a * Math.sin(k * 1.7), m.pos.y + a * Math.sin(k * 2.3), m.pos.z + a * Math.cos(k * 1.1)), m.q, vS.set(p.t * ala, p.t, p.t)));
        }
        p.im.instanceMatrix.needsUpdate = true;
      });
    }

    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- interfaz
    const hud = el('div', 'sg-g-hud');
    hud.innerHTML = `<div class="sg-g-reloj"><b>00:00</b><span>Día de diciembre simulado</span></div>
      <div class="sg-g-leyenda" hidden><span>Aire a 1,5 m</span><i></i><small><span>8 °C</span><span>15</span><span>22 °C</span></small></div>`;
    lienzo.appendChild(hud);
    const reloj = hud.querySelector('.sg-g-reloj b'), subreloj = hud.querySelector('.sg-g-reloj span'), leyenda = hud.querySelector('.sg-g-leyenda');
    const demos = el('div', 'sg-g-demos');
    demos.innerHTML = `<div class="sg-g-demo" hidden><button type="button" class="sg-g-cierra" aria-label="Cerrar la demostración">×</button><p aria-live="off"></p><div class="sg-g-seg" role="group" aria-label="Opciones"></div></div>
      <div class="sg-g-seg" role="group" aria-label="Ver un escenario en el 3D"><button type="button" data-demo="riego" aria-pressed="false">Riego</button><button type="button" data-demo="vent" aria-pressed="false">Ventilación</button><button type="button" data-demo="cosecha" aria-pressed="false">Cosecha</button><button type="button" data-demo="plagas" aria-pressed="false">Plagas</button></div>`;
    lienzo.appendChild(demos);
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
      <details><summary>Plagas</summary>
        <select data-plaga aria-label="Clima para las plagas"></select>
        <div class="sg-g-kpi" data-kpi="plagas"></div>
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
      <div class="sg-g-pista"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="287" step="0.1" value="138" aria-label="Hora del día"></div>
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
    const esc = { vent: -1, riego: 'fijo', clima: 0, sem: 0, plaga: 0 };
    const selV = panel.querySelector('[data-esc=vent]');
    G.campo.vent.forEach((v, i) => selV.add(new Option(v.nombre, i)));
    const selP = panel.querySelector('[data-plaga]'); G.plagas.forEach((v, i) => selP.add(new Option(v.escenario, i)));
    const marca = (q, v) => panel.querySelectorAll(`[data-${q}]`).forEach(x => x.setAttribute('aria-pressed', x.dataset[q] === String(v)));
    selV.addEventListener('change', () => elige('vent', +selV.value));
    selP.addEventListener('change', () => elige('plagas', +selP.value));
    panel.querySelectorAll('[data-riego]').forEach(b => b.addEventListener('click', () => elige('riego', b.dataset.riego)));
    panel.querySelectorAll('[data-clima]').forEach(b => b.addEventListener('click', () => elige('cosecha', +b.dataset.clima)));
    const sem = panel.querySelector('[data-sem]'), semOut = panel.querySelector('.sg-g-sem output');
    const ponSem = (v) => { esc.sem = v; sem.value = v; semOut.textContent = v; madura(); pintaKpi(); pintaDemo(); };
    sem.addEventListener('input', () => { pasoSem = 0; ponSem(+sem.value); });

    // ---------- demostraciones: cada escenario lleva la cámara a su sitio y se ve en marcha
    let demo = '', finDemo = -1, pasoSem = 0, lejos = true;
    const cajaD = demos.querySelector('.sg-g-demo'), txtD = cajaD.querySelector('p'), opD = cajaD.querySelector('.sg-g-seg');
    const OPC = {
      riego: [['fijo', 'Calendario'], ['demanda', 'A demanda'], ['recircula', 'Recirculando']],
      vent: [[0, 'Todo cerrado'], [1, 'Ventiladores'], [2, 'Ventana'], [3, 'Los dos']],
      cosecha: [[0, 'Clima actual'], [1, 'Con calefacción']],
      plagas: [[0, 'Clima actual'], [1, 'Ventilando'], [2, 'Con calefacción']],
    };
    const VISTA_D = { riego: [-0.02, 1.6, 0.85, -0.5, 1.3, 0.2], riego2: [-1.4, 1.2, 1.9, -0.45, 0.45, 0.3], vent: [5.6, 3.4, 7.4, 0, 3.3, 0], cosecha: [0.55, 2.2, 1.0, -0.5, 2.0, -0.2], plagas: [0.5, 2.25, 0.3, -0.6, 1.95, -0.05] };
    function cierraDemo() { demo = ''; finDemo = -1; pasoSem = 0; cajaD.hidden = true; moscas.visible = false; demos.querySelectorAll('[data-demo]').forEach(b => b.setAttribute('aria-pressed', 'false')); }
    function elige(d, v) {
      if (modo === 'vivo') panel.querySelector('[data-modo=sim]').click();
      const nueva = demo !== d; cierraDemo(); pausa();
      if (d === 'vent') { esc.vent = v; selV.value = v; if (v < 0) { pintaKpi(); actualiza(true); return; } }
      if (d === 'riego') { esc.riego = v; marca('riego', v); }
      if (d === 'cosecha') { esc.clima = v; marca('clima', v); }
      if (d === 'plagas') { esc.plaga = v; selP.value = v; }
      // cada demostración enseña solo lo suyo: al salir de la ventilación se quitan el escenario y el aire
      if (d !== 'vent' && esc.vent >= 0) { esc.vent = -1; selV.value = -1; const c = panel.querySelector('[data-capa=aire]'); if (c.checked) c.click(); }
      if (d === 'riego') DR.forEach((g, i) => { g.y = -1; coloca(imDren, i, 0, -1, 0, 0, 0, 0); }), ON.forEach(o => o.e = 1);
      demo = d; cajaD.hidden = false; ficha.hidden = true; fichaSi = -1;
      demos.querySelectorAll('[data-demo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.demo === d));
      opD.innerHTML = OPC[d].map(([k, t]) => `<button type="button" data-op="${k}" aria-pressed="${String(k) === String(v)}">${t}</button>`).join('');
      opD.querySelectorAll('button').forEach((b, i) => b.onclick = () => elige(d, OPC[d][i][0]));
      if (nueva || d === 'riego') vuela(VISTA_D[d === 'riego' && !nueva ? 'riego2' : d]);
      lejos = !(d === 'riego' && nueva);                    // el riego empieza de cerca, en los goteros, y luego enseña el suelo
      const r = lienzo.getBoundingClientRect(); if (r.top < -40 || r.bottom > innerHeight + r.height * 0.5) lienzo.scrollIntoView({ block: 'center', behavior: quieto ? 'auto' : 'smooth' });
      pintaKpi();
      if (d === 'riego') { const p = G.riego[v].pulsos; fija(p[0]); finDemo = p[p.length - 1] + 6.5; play.click(); }        // todos los riegos del día seguidos
      if (d === 'vent') { const c = panel.querySelector('[data-capa=aire]'); if (!c.checked) c.click(); fija(150); }          // los escenarios son de mediodía
      if (d === 'cosecha') { fija(144); ponSem(0); pasoSem = 1.6; }
      if (d === 'plagas') {
        fija(144); moscas.visible = true;
        if (nueva) {                          // todas a la vista: ni bajo el reloj ni bajo la ficha de la demostración
          const L = lienzo.getBoundingClientRect(), tapa = [hud.querySelector('.sg-g-reloj'), demos].map(e => e.getBoundingClientRect());
          reparte(VISTA_D.plagas, cam.aspect, cam.fov, (x, y) => { const X = L.left + x * L.width, Y = L.top + y * L.height; return x > 0.02 && x < 0.98 && y > 0.03 && y < 0.97 && !tapa.some(q => X > q.left - 10 && X < q.right + 10 && Y > q.top - 10 && Y < q.bottom + 10); });
        }
      }
      pintaDemo();
    }
    demos.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => { const d = b.dataset.demo; if (demo === d) cierraDemo(); else elige(d, { riego: esc.riego, vent: esc.vent < 0 ? 1 : esc.vent, cosecha: esc.clima, plagas: esc.plaga }[d]); }));
    cajaD.querySelector('.sg-g-cierra').onclick = cierraDemo;
    function avanceRiego() { const p = G.riego[esc.riego].pulsos; return p.reduce((a, x) => a + Math.min(1, Math.max(0, (T - x) / 6)), 0) / p.length; }
    function pintaDemo() {
      if (!demo) return; let h = '';
      if (demo === 'riego') {
        const R = G.riego[esc.riego], n = R.pulsos.filter(p => T >= p).length, a = avanceRiego();
        h = `<b>${riegoActivo ? 'Regando' : 'En espera'}: riego ${n} de ${R.pulsos.length}</b> ${fmt(R.nave_L_dia * a, 0)} L gastados en la nave. ${{ fijo: 'El drenaje cae al suelo y lo encharca.', demanda: 'Casi no sobra agua.', recircula: 'El tubo bajo el canal recoge el drenaje y lo devuelve.' }[esc.riego]}`;
      }
      if (demo === 'vent') { const k = G.campo.vent[esc.vent].kpi, d = k.T_cultivo - G.campo.vent[0].kpi.T_cultivo; h = `<b>${fmt(k.T_cultivo)} °C en el cultivo</b> ${esc.vent ? `(${d < 0 ? '−' : '+'}${fmt(Math.abs(d))} °C), ` : ''}aire a ${fmt(k.v_aire_ms, 2)} m/s. ${['Casi no se mueve.', 'Azul: chorro de los ventiladores.', 'Naranja: aire caliente que sale por la ventana cenital.', 'Azul: ventiladores. Naranja: aire caliente que sale.'][esc.vent]}`; }
      if (demo === 'cosecha') h = `<b>${esc.sem ? `Dentro de ${esc.sem} semana${esc.sem > 1 ? 's' : ''}` : 'Hoy'}</b> ${rojos(G.maduracion.escenarios[esc.clima], esc.sem).toLocaleString('es-ES')} tomates rojos en las 6 filas de la nave.`;
      if (demo === 'plagas') { const P = G.plagas[esc.plaga]; h = `<b>${cuantas(PLAGA[0], esc.plaga)} moscas blancas y ${cuantas(PLAGA[1], esc.plaga)} polillas dibujadas</b> Una generación cada ${fmt(P.gen_mosca_dias, 0)} y ${fmt(P.gen_tuta_dias, 0)} días. Cuanto más rápido crían, más se dibujan; no es un recuento real.`; }
      if (txtD.innerHTML !== h) txtD.innerHTML = h;
    }
    panel.querySelectorAll('[data-capa]').forEach(c => c.addEventListener('change', () => {
      const on = c.checked;
      if (c.dataset.capa === 'temp') { capaT.visible = on; leyenda.hidden = !on; actualiza(true); }
      if (c.dataset.capa === 'aire') capaAire.visible = on;
      if (c.dataset.capa === 'sensores') ETQ.forEach(e => e.b.hidden = !on);
    }));

    function suelo() {                        // el suelo se va mojando con cada riego del día
      const D = G.riego, f = Math.min(1, D[esc.riego].drenaje_L_m2 / D.fijo.drenaje_L_m2) * avanceRiego();
      if (tierra && tierraBase) { tierra.material.color.copy(tierraBase.c).multiplyScalar(1 - 0.45 * Math.sqrt(f)); tierra.material.roughness = tierraBase.r - (tierraBase.r - 0.35) * f; }
      CHARCOS.forEach(m => { const k = (f * 0.95 - 0.05 - m.userData.u) * 5; m.visible = k > 0; if (k > 0) m.scale.copy(m.userData.s).multiplyScalar(0.4 + 0.9 * Math.min(1, k)); });
      colector.visible = esc.riego === 'recircula';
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
        <p>${esc.riego === 'fijo' ? 'Cuatro riegos a hora fija: sobra agua y el drenaje moja el suelo.' : esc.riego === 'demanda' ? 'Riega cuando la radiación acumulada lo pide.' : 'Riega a demanda y reutiliza el drenaje: el suelo queda seco.'} El agua se dibuja más grande de lo real para que se vea.</p>`;
      const P = G.plagas[esc.plaga]; panel.querySelector('[data-kpi=plagas]').innerHTML = `<dl><div><dt>Mosca blanca</dt><dd>${fmt(P.gen_mosca_dias, 0)} días <small>por generación</small></dd></div><div><dt>Polilla del tomate</dt><dd>${fmt(P.gen_tuta_dias, 0)} días <small>por generación</small></dd></div><div><dt>Horas con riesgo de hongos</dt><dd>${fmt(P.horas_hongos)} h al día</dd></div></dl>`;
      const E = G.maduracion.escenarios, c = panel.querySelector('[data-kpi=cosecha]'), a1 = rojos(E[0], esc.sem), a2 = rojos(E[1], esc.sem);
      c.innerHTML = `<dl><div><dt>Tomates rojos en las 6 filas</dt><dd>${a1.toLocaleString('es-ES')} <small>clima actual</small></dd></div>
        <div><dt></dt><dd>${a2.toLocaleString('es-ES')} <small>con calefacción ${a2 > a1 ? '+' + (a2 - a1).toLocaleString('es-ES') : ''}</small></dd></div></dl>
        <p>Los frutos del modelo cambian de color con el tiempo térmico (${fmt(E[esc.clima].gd_dia, 2)} °C·día al día).</p>`;
    }

    // ---------- tiempo
    let T = 138, corre = false, vel = 1;       // T en pasos de 5 min
    const pausa = () => { corre = false; play.classList.remove('on'); play.setAttribute('aria-label', 'Reproducir el día'); };
    play.addEventListener('click', () => { if (!demo) finDemo = -1; corre = !corre; play.classList.toggle('on', corre); play.setAttribute('aria-label', corre ? 'Pausar' : 'Reproducir el día'); });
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
      const amb = Math.max(0.35 + 0.65 * Math.min(1, g * 1.6), demo === 'riego' ? 1.1 : 0); cielo.intensity = 0.45 * amb; mats.forEach(m => { m.envMapIntensity = 0.6 * amb; }); if (tierra) tierra.material.envMapIntensity = 0.4 * amb;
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
      riegoActivo = regando; suelo(); pintaDemo();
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
    let tAgua = 0, humTaco = 0, caudal = 0;
    function mueveAgua(dt) {
      caudal += ((riegoActivo ? 1 : 0) - caudal) * Math.min(1, dt * 4); humTaco += ((riegoActivo ? 1 : 0.25) - humTaco) * Math.min(1, dt * (riegoActivo ? 1.2 : 0.25)); tAgua += dt;
      if (matGoteo) matGoteo.emissiveIntensity = 0.7 * caudal; if (matTaco) matTaco.color.copy(colTaco).multiplyScalar(1 - 0.5 * humTaco);
      const hay = caudal > 0.03; imGotero.visible = imTubo.visible = hay; imRec.visible = hay && colector.visible;
      if (hay) {
        for (let i = 0; i < NGO; i++) {          // gota que se forma en la piqueta, engorda y cae al taco
          const g = GOTEROS[i >> 1], f = (faseG[i] = (faseG[i] + dt * 1.1) % 1), c = Math.max(0, f - 0.45) / 0.55, r = 0.0075 * Math.min(1, f / 0.4) * caudal;
          coloca(imGotero, i, g[0] + (i & 1 ? 0.013 : -0.013), g[1] - 0.004 - 0.05 * c * c, g[2], r, r * (1 + c), r);
        }
        TUBOS.forEach(([x, y], k) => { for (let i = 0; i < NB; i++) coloca(imTubo, k * NB + i, x, y, 4.15 - ((i / NB * 8.3 + tAgua * 0.9) % 8.3), 0.012 * caudal, 0.012 * caudal, 0.06); });
        if (imRec.visible) FILAS_X.forEach((x, k) => { for (let i = 0; i < NB; i++) coloca(imRec, k * NB + i, x, ALTO_FILA[k] - 0.297, -4.05 + ((i / NB * 8.1 + tAgua * 0.6) % 8.1), 0.026 * caudal, 0.022 * caudal, 0.1); });
        [imGotero, imTubo, imRec].forEach(m => m.instanceMatrix.needsUpdate = true);
      }
      // drenaje que sobra: cae del canal al suelo, en proporción a lo que tira cada estrategia
      const n = esc.riego === 'recircula' ? 0 : Math.round(ND * Math.min(1, G.riego[esc.riego].drenaje_L_m2 / G.riego.fijo.drenaje_L_m2));
      DR.forEach((d, i) => {
        if (d.y <= 0.03) {
          if (d.y > -1) { ON[sigOnda] = { e: 0, x: d.x, z: d.z }; sigOnda = (sigOnda + 1) % NO; d.y = -1; coloca(imDren, i, 0, -1, 0, 0, 0, 0); }
          if (i < n && riegoActivo && Math.random() < dt * 6) { d.x = FILAS_X[d.f] + (Math.random() - 0.5) * 0.05; d.z = -4 + 0.32 * Math.floor(Math.random() * 25) + Math.random() * 0.04; d.y = ALTO_FILA[d.f] - 0.25; d.v = 0.1; } else return;
        }
        d.v += 9.8 * dt * 0.22; d.y -= d.v * dt; coloca(imDren, i, d.x, d.y, d.z, 0.012, 0.026 + 0.03 * Math.min(1.5, d.v), 0.012);
      });
      imDren.instanceMatrix.needsUpdate = true;
      ON.forEach((o, i) => { o.e += dt * 1.6; const k = o.e < 1 ? 0.03 + 0.12 * o.e : 0; ondas.setMatrixAt(i, mT.compose(vP.set(o.x, 0.034, o.z), qT.identity(), vS.set(k, k, k))); });
      ondas.instanceMatrix.needsUpdate = true;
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
      if (!w || !h) return;
      render.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.max(1, Math.sqrt(5e6 / (w * h)))));      // en pantallas muy grandes, como mucho unos 5 megapíxeles
      render.setSize(w, h, false); cam.aspect = w / h; cam.fov = Math.min(72, 48 / Math.min(1, cam.aspect / 1.2)); cam.updateProjectionMatrix();
    }
    new ResizeObserver(tam).observe(lienzo); tam();

    // ---------- ampliar: el visor pasa a una ventana emergente que ocupa toda la pantalla (en iPhone, toda la página)
    const amplia = el('button', 'sg-g-amplia'); amplia.type = 'button'; lienzo.appendChild(amplia);
    const ventana = el('dialog', 'sg-g-ventana'); ventana.setAttribute('aria-label', 'Gemelo digital ampliado');
    const hueco = el('div'); let grande = false;
    const rotula = () => {
      amplia.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${grande ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'}"/></svg><span>${grande ? 'Reducir' : 'Ampliar'}</span>`;
    };
    function abreGrande() {
      hueco.style.height = caja.offsetHeight + 'px';
      caja.before(hueco); hueco.after(ventana); ventana.appendChild(caja); ventana.showModal();
      document.documentElement.classList.add('sg-sin-scroll'); grande = true; rotula(); amplia.focus({ preventScroll: true });
      if (caja.requestFullscreen) caja.requestFullscreen().catch(() => {});      // si el navegador no lo permite, queda la ventana
    }
    function cierraGrande() {
      if (!grande) return;
      grande = false; if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (ventana.open) ventana.close();
      hueco.replaceWith(caja); ventana.remove();
      document.documentElement.classList.remove('sg-sin-scroll'); rotula(); amplia.focus({ preventScroll: true }); lienzo.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    rotula();
    amplia.addEventListener('click', () => grande ? cierraGrande() : abreGrande());

    // ---------- vista Omniverse: panorámicas de 360° calculadas con trazado de rayos en Omniverse a partir de la misma escena
    // (6 caras de 90° por punto de vista, renderizadas con estas direcciones y el eje Y hacia arriba)
    const PUNTOS = ['pasillo', 'tomate', 'pimiento', 'lechuga', 'fresa'];
    const CARAS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, -0.0005], [0, -1, -0.0005]];
    const botones = el('div', 'sg-g-botones'); lienzo.appendChild(botones);
    const omni = el('button', 'sg-g-omni'); omni.type = 'button'; omni.setAttribute('aria-pressed', 'false');
    omni.title = 'Ver la imagen de 360° calculada con trazado de rayos en NVIDIA Omniverse';
    botones.append(omni, amplia);
    const pie = el('p', 'sg-g-omnipie'); pie.hidden = true; lienzo.appendChild(pie);
    const pano = new THREE.Scene(), camP = new THREE.PerspectiveCamera(75, 1, 0.1, 10), cubo = new THREE.Group(); pano.add(cubo);
    const resP = Math.min(screen.width, screen.height) < 700 ? 1024 : 2048, cargaTex = new THREE.TextureLoader(), cache = {};
    let enOmni = false, punto = 'pasillo', yaw = 0, pitch = 0;
    // posición de cada punto de vista en el visor: la escena web es la de Omniverse / 300, centrada en el tramo exportado
    const OJO = Object.fromEntries(Object.entries({ pasillo: [3545, 480, -2300], tomate: [3740, 630, -2130], pimiento: [2840, 560, -2100], lechuga: [4110, 400, -1950], fresa: [2925, 190, -1900] })
      .map(([k, p]) => [k, new THREE.Vector3((p[0] - 3325) / 300, p[1] / 300, (p[2] + 2115) / 300)]));
    const NOMBRE = { pasillo: 'Pasillo', tomate: 'Tomate', pimiento: 'Pimiento', lechuga: 'Lechuga', fresa: 'Fresa' };
    const saltos = el('div', 'sg-g-saltos'); saltos.hidden = true; lienzo.appendChild(saltos);
    const SALTO = PUNTOS.map(k => {
      const b = el('button', 'sg-g-salto'); b.type = 'button'; b.dataset.p = k;
      b.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg><span>${NOMBRE[k]}</span>`;
      b.setAttribute('aria-label', `Ir al punto de vista ${NOMBRE[k]}`); b.addEventListener('click', () => cargaPunto(k)); saltos.appendChild(b);
      return { k, b, p: OJO[k].clone().setY(Math.max(0.15, OJO[k].y - 0.9)) };
    });
    const tapados = {}, rayo = new THREE.Raycaster();
    function tapa(p) {         // qué sensores quedan detrás de plantas o estructura vistos desde el punto (se calcula una vez)
      if (tapados[p]) return tapados[p];
      const o = OJO[p], vis = (x) => { for (; x; x = x.parent) if (!x.visible) return false; return true; };
      return tapados[p] = ETQ.map(q => {
        const d = q.p.clone().sub(o), L = d.length(); rayo.set(o, d.normalize()); rayo.far = L - 0.12;
        return rayo.intersectObjects(escena.children, true).some(h => vis(h.object));
      });
    }
    CARAS.forEach(c => {
      const d = new THREE.Vector3(...c).normalize(), r = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, d);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.002, 2.002), new THREE.MeshBasicMaterial({ toneMapped: false, depthWrite: false }));
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, d.clone().negate())); m.position.copy(d); cubo.add(m);
    });
    const rotulaO = () => {
      omni.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${enOmni ? '<path d="M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10"/>' : '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.6" ry="8.5"/><path d="M3.5 12h17"/>'}</svg><span data-corto="${enOmni ? '3D' : '360°'}">${enOmni ? 'Volver al 3D' : 'Vista Omniverse'}</span>`;
      omni.setAttribute('aria-pressed', enOmni);
    };
    // luz: mediodía o última hora de la tarde (otra pasada de Omniverse con el sol bajo); se carga entera antes de cambiar, con fundido
    const HAY_TARDE = false;     // pasar a true al publicar img/360/tarde/
    const HORAS = { dia: { r: '', t: 'Mediodía' }, tarde: { r: 'tarde/', t: 'Tarde' } };
    let hora = 'dia', pide = 0;
    const velo = el('div', 'sg-g-velo'); lienzo.appendChild(velo);
    const horas = el('div', 'sg-g-horas'); horas.hidden = true; horas.setAttribute('role', 'group'); horas.setAttribute('aria-label', 'Luz de la imagen');
    Object.entries(HORAS).forEach(([k, h]) => { const b = el('button'); b.type = 'button'; b.textContent = h.t; b.dataset.h = k; b.setAttribute('aria-pressed', k === hora); b.addEventListener('click', () => { hora = k; horas.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.h === hora)); cargaPunto(punto, true); }); horas.appendChild(b); });
    lienzo.appendChild(horas); horas.querySelector('[data-h=tarde]').hidden = !HAY_TARDE;
    const texturas = (p, h) => cache[h + p] ||= Promise.all(CARAS.map((_, i) => cargaTex.loadAsync(`img/360/${HORAS[h].r}${p}-${i}-${resP}.webp`).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; pie.dataset.listas = (+pie.dataset.listas || 0) + 1; return t; })));
    function cargaPunto(p, mismaVista) {
      const nuevo = PUNTOS.includes(p) ? p : 'pasillo', n = ++pide, h = hora;
      if (cubo.children[0].material.map) velo.classList.add('activo');
      texturas(nuevo, h).then(tex => {
        if (n !== pide) return;                       // otro salto más reciente manda
        punto = nuevo;
        cubo.children.forEach((m, i) => { m.material.map = tex[i]; m.material.needsUpdate = true; });
        camP.position.copy(OJO[punto]); cubo.position.copy(OJO[punto]); camP.updateMatrixWorld();
        const t = tapa(punto); ETQ.forEach((q, i) => q.b.classList.toggle('tapado', t[i]));
        SALTO.forEach(x => { x.b.hidden = x.k === punto; });
        if (!mismaVista) { yaw = { pasillo: 0, tomate: Math.PI / 2, pimiento: Math.PI / 2, lechuga: -Math.PI / 2, fresa: Math.PI / 2 }[punto]; pitch = punto === 'fresa' ? -0.35 : -0.1; }
        pie.textContent = `${NOMBRE[punto]}, ${HORAS[h].t.toLowerCase()}. Imagen de trazado de rayos en NVIDIA Omniverse: arrastra para mirar, pulsa un sensor para ver su ficha o una flecha para moverte.`;
        requestAnimationFrame(() => velo.classList.remove('activo'));
        const resto = PUNTOS.filter(k => k !== punto);    // precarga los demás puntos con calma para que el salto sea inmediato
        (window.requestIdleCallback || setTimeout)(() => resto.reduce((pr, k) => pr.then(() => texturas(k, h)).catch(() => {}), Promise.resolve()));
      }).catch(() => { velo.classList.remove('activo'); pie.textContent = 'No se pudo cargar la imagen de 360°. Prueba de nuevo más tarde.'; });
    }
    function ponOmni(si) {
      enOmni = si; ctl.enabled = !si; pie.hidden = !si; saltos.hidden = !si; horas.hidden = !si; lienzo.classList.toggle('omni', si); rotulaO();
      if (si) { if (demo) cierraDemo(); cargaPunto(punto); } else ETQ.forEach(q => q.b.classList.remove('tapado'));
    }
    rotulaO();
    omni.addEventListener('click', () => ponOmni(!enOmni));
    caja.querySelectorAll('[data-vista]').forEach(b => b.addEventListener('click', () => { if (enOmni) cargaPunto(b.dataset.nombre); else punto = PUNTOS.includes(b.dataset.nombre) ? b.dataset.nombre : punto; }));
    let arrastre = null;
    render.domElement.addEventListener('pointerdown', e => { if (!enOmni) return; arrastre = { x: e.clientX, y: e.clientY, yaw, pitch }; render.domElement.setPointerCapture(e.pointerId); });
    render.domElement.addEventListener('pointermove', e => {
      if (!enOmni || !arrastre) return;
      const k = THREE.MathUtils.degToRad(camP.fov) / lienzo.clientHeight;
      yaw = arrastre.yaw + (e.clientX - arrastre.x) * k; pitch = THREE.MathUtils.clamp(arrastre.pitch + (e.clientY - arrastre.y) * k, -1.45, 1.45);
    });
    render.domElement.addEventListener('pointerup', () => { arrastre = null; });
    render.domElement.addEventListener('wheel', e => { if (!enOmni) return; e.preventDefault(); camP.fov = THREE.MathUtils.clamp(camP.fov + e.deltaY * 0.03, 35, 95); camP.updateProjectionMatrix(); }, { passive: false });
    function pintaOmni() {
      camP.aspect = cam.aspect; camP.updateProjectionMatrix();
      camP.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      render.render(pano, camP);
      etiquetas(camP);
      const w = lienzo.clientWidth, h = lienzo.clientHeight;
      const bordes = { izq: 0, der: 0 };
      SALTO.forEach(x => {          // en la vista: sobre el suelo del punto; fuera de ella: pegada al borde, señalando hacia dónde girar
        if (x.k === punto) return;
        pv.copy(x.p).project(camP); const fuera = pv.z > 1 || Math.abs(pv.x) > 0.92 || Math.abs(pv.y) > 0.85;
        x.b.style.visibility = '';
        x.b.classList.toggle('izq', false); x.b.classList.toggle('der', false);
        if (!fuera) { x.b.style.transform = `translate(${(pv.x + 1) / 2 * w}px, ${(1 - pv.y) / 2 * h}px) translate(-50%, -50%)`; return; }
        const c = x.p.clone().applyMatrix4(camP.matrixWorldInverse), lado = c.x < 0 ? 'izq' : 'der', y = h * 0.36 + bordes[lado]++ * 42;
        x.b.classList.add(lado);
        x.b.style.transform = lado === 'izq' ? `translate(8px, ${y}px)` : `translate(${w - 8}px, ${y}px) translate(-100%, 0)`;
      });
    }
    ventana.addEventListener('close', cierraGrande);
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) cierraGrande(); });

    const pv = new THREE.Vector3();
    function etiquetas(c = cam) {
      const w = lienzo.clientWidth, h = lienzo.clientHeight;
      const puestas = [];                     // las etiquetas que se pisan con otra más cercana se ocultan
      ETQ.map(q => { pv.copy(q.p).project(c); return { q, x: (pv.x + 1) / 2 * w, y: (1 - pv.y) / 2 * h, z: pv.z, fuera: pv.z > 1 || Math.abs(pv.x) > 1.05 || Math.abs(pv.y) > 1.05 || (c !== cam && q.p.distanceTo(c.position) > 9) }; })
        .sort((a, b) => a.z - b.z).forEach(e => {
          const bw = e.q.b.offsetWidth || 60, bh = e.q.b.offsetHeight || 20;
          const choca = puestas.some(p => Math.abs(p.x - e.x) < (bw + p.w) / 2 + 2 && Math.abs(p.y - e.y) < bh + 2);
          const oculta = e.fuera || choca || demo === 'vent' || demo === 'plagas' || (demo && e.x < 360 && e.y > h - 150) || (e.x < 170 && e.y < 75) || (e.x > w - 330 && e.y < 75);      // tampoco debajo del reloj ni del botón de ampliar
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
      if (vivo) { cierraDemo(); pausa(); if (esc.vent >= 0) { selV.value = '-1'; esc.vent = -1; pintaKpi(); } sondea(); cargaHist(); temporizador = setInterval(() => { sondea(); if (Date.now() - histT > 120000) cargaHist(); }, 5000); } else actualiza(true);
    }));

    if (location.search.includes('depura')) window.__gemelo = { PLAGA, GOTEROS, TUBOS, render, VEN, FRUTOS, ALERTAS, CHARCOS, fija };
    suelo(); madura(); pintaKpi(); actualiza(true);
    caja.classList.add('activo'); estado.textContent = '';
    let prev = performance.now();
    render.setAnimationLoop((ahora) => {
      const real = Math.min(0.3, (ahora - prev) / 1000), dt = Math.min(0.05, real); prev = ahora;      // el reloj no se frena en equipos lentos
      if (corre && modo !== 'vivo') { T += Math.min(real * (riegoActivo ? 1.3 : 8) * vel, 2); if (!lejos && T > G.riego[esc.riego].pulsos[0] + 4) { lejos = true; if (demo === 'riego') vuela(VISTA_D.riego2); } if (finDemo > 0 && T >= finDemo) { T = finDemo; finDemo = -1; pausa(); } if (T > 287) T = 0; barra.value = T; actualiza(false); }   // durante el riego va más despacio
      if (pasoSem > 0 && (pasoSem -= real) <= 0) { if (esc.sem < 4) { ponSem(esc.sem + 1); pasoSem = esc.sem < 4 ? 1.6 : 0; } }
      if (anim) anim(ahora);
      VEN.forEach(v => { v.vel += (v.obj - v.vel) * Math.min(1, dt * 0.8); v.ang += v.vel * dt; v.piv.quaternion.setFromAxisAngle(v.eje, v.ang); });
      if (capaAire.visible && !quieto) mueveAire(dt);
      const av = esc.vent >= 0 && modo !== 'vivo' ? G.campo.vent[esc.vent] : null;
      if (!quieto) { viento.t.value += dt; const a = 0.0015 + (av ? Math.min(0.02, av.kpi.v_aire_ms * 0.09) : 0); viento.a.value += (a - viento.a.value) * Math.min(1, dt * 1.5); }
      mueveEquipos(quieto ? 0 : dt, !!av && av.vent && capaAire.visible, !!av && av.ventana > 0 && capaAire.visible);
      if (moscas.visible) mueveMoscas(quieto ? 0 : ahora / 1000);
      mueveAgua(dt);
      if (capaT.visible) { const d = Math.abs(cam.position.y - C.y); capaT.material.opacity = 0.62 * THREE.MathUtils.smoothstep(d, 0.15, 1.4); }
      if (enOmni) { pintaOmni(); return; }
      ctl.update(); render.render(escena, cam); etiquetas();
    });
  }
}
