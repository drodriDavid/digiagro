// Visor de las cámaras de Isaac Sim: elige cámara y capa (color, segmentación, profundidad) sobre la misma imagen 4K.
(function () {
  document.querySelectorAll('.sg-visor').forEach(function (v) {
    var img = v.querySelector('.sg-visor-img img');
    var enlace = v.querySelector('.sg-visor-img a');
    var pie = v.querySelector('.sg-visor-pie');
    var estado = { cam: v.dataset.cam, capa: v.dataset.capa };
    function pinta() {
      var src = v.dataset.base + estado.cam + '_' + estado.capa + '.webp' + (v.dataset.v ? '?v=' + v.dataset.v : '');
      img.src = src; enlace.href = src; v.dataset.capa = estado.capa;
      var b = v.querySelector('[data-cam="' + estado.cam + '"]');
      var c = v.querySelector('[data-capa="' + estado.capa + '"]');
      img.alt = (b ? b.textContent : '') + ': ' + (c ? c.textContent.toLowerCase() : '');
      if (pie && b) pie.textContent = b.dataset.pie || '';
      v.querySelectorAll('button[data-cam]').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.cam === estado.cam); });
      v.querySelectorAll('button[data-capa]').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.capa === estado.capa); });
    }
    v.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.cam) estado.cam = b.dataset.cam;
      if (b.dataset.capa) estado.capa = b.dataset.capa;
      pinta();
    });
    pinta();
  });
})();

// Carrusel: tira horizontal con desplazamiento por pasos; flechas, teclado y arrastre táctil nativo (scroll-snap).
(function () {
  document.querySelectorAll('.sg-carrusel').forEach(function (c) {
    var pista = c.querySelector('.sg-carrusel-pista');
    var ant = c.querySelector('.sg-carrusel-ant'), sig = c.querySelector('.sg-carrusel-sig');
    var cuenta = c.querySelector('.sg-carrusel-cuenta');
    var items = pista.children;
    function paso() { return items.length ? items[0].getBoundingClientRect().width + parseFloat(getComputedStyle(pista).columnGap || 0) : pista.clientWidth; }
    function actual() { return Math.round(pista.scrollLeft / paso()); }
    function estado() {
      var i = actual();
      if (cuenta) cuenta.textContent = (i + 1) + ' / ' + items.length;
      if (ant) ant.disabled = pista.scrollLeft <= 2;
      if (sig) sig.disabled = pista.scrollLeft + pista.clientWidth >= pista.scrollWidth - 2;
    }
    function ir(d) { pista.scrollBy({ left: d * paso(), behavior: 'smooth' }); }
    if (ant) ant.addEventListener('click', function () { ir(-1); });
    if (sig) sig.addEventListener('click', function () { ir(1); });
    pista.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); ir(-1); }
    });
    pista.addEventListener('scroll', function () { window.requestAnimationFrame(estado); }, { passive: true });
    window.addEventListener('resize', estado);
    estado();
  });
})();
