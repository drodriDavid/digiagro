// Visor 3D del gemelo: un tramo de la nave 1 exportado de la escena de Omniverse (escena.json + escena.bin).
// Las plantas van como instancias de sus prototipos. Se carga solo cuando se pulsa el botón.
import * as THREE from '../natureye/vendor/three.module.min.js';
import { OrbitControls } from '../natureye/vendor/OrbitControls.js';

const caja = document.querySelector('.sg-3d');
if (caja) {
  const base = caja.dataset.base;
  const ver = caja.dataset.v ? '?v=' + caja.dataset.v : '';   // evita la caché al cambiar la escena
  const boton = caja.querySelector('.sg-3d-cargar');
  const estado = caja.querySelector('.sg-3d-estado');
  boton.addEventListener('click', () => { boton.disabled = true; iniciar().catch(e => { estado.textContent = 'No se ha podido cargar el modelo 3D.'; console.error(e); }); });

  async function iniciar() {
    estado.textContent = 'Cargando el modelo…';
    const [meta, bin] = await Promise.all([
      fetch(base + 'escena.json' + ver).then(r => r.json()),
      fetch(base + 'escena.bin' + ver).then(r => r.arrayBuffer()),
    ]);
    const lienzo = caja.querySelector('.sg-3d-lienzo');
    const render = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    render.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    render.outputColorSpace = THREE.SRGBColorSpace;
    render.toneMapping = THREE.ACESFilmicToneMapping; render.toneMappingExposure = 1.05;
    render.shadowMap.enabled = true; render.shadowMap.type = THREE.PCFSoftShadowMap;
    lienzo.appendChild(render.domElement);

    const escena = new THREE.Scene();
    escena.background = new THREE.Color(0xeef2ef);
    escena.fog = new THREE.Fog(0xeef2ef, 18, 45);
    escena.add(new THREE.HemisphereLight(0xf4f8ff, 0x6b5a44, 1.25));
    const sol = new THREE.DirectionalLight(0xfff3df, 2.4);
    sol.position.set(-6, 14, 5); sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    const s = 7; Object.assign(sol.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 40 });
    sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.02;
    escena.add(sol);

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
    for (const k of meta.estaticas) {
      const d = meta.mallas[k]; const m = new THREE.Mesh(geometria(d), mats[d.m]);
      m.castShadow = false; m.receiveShadow = true; grupo.add(m);   // la estructura no tapa el sol: solo las plantas dan sombra
    }
    const M = new THREE.Matrix4();
    for (const pr of Object.values(meta.protos)) {
      for (const k of pr.mallas) {
        const d = meta.mallas[k];
        const im = new THREE.InstancedMesh(geometria(d), mats[d.m], pr.inst.length);
        pr.inst.forEach((a, j) => { M.fromArray(a); im.setMatrixAt(j, M); });
        im.castShadow = true; im.receiveShadow = true; grupo.add(im);
      }
    }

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
      render.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    }
    new ResizeObserver(tam).observe(lienzo); tam();
    caja.classList.add('activo'); estado.textContent = '';
    render.setAnimationLoop((ahora) => { if (anim) anim(ahora); ctl.update(); render.render(escena, cam); });
  }
}
