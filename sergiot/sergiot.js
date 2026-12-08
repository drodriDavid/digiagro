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


// Maduración: un deslizador cambia la etapa del racimo y el recuento por clase.
(function () {
  document.querySelectorAll('.sg-madurez').forEach(function (m) {
    var imgs = m.querySelectorAll('.sg-madurez-img img'), r = m.querySelector('input[type=range]');
    var et = m.querySelectorAll('.sg-madurez-etapas span'), datos = JSON.parse(m.dataset.cuentas || '[]');
    var cu = m.querySelectorAll('.sg-madurez-cuenta b');
    function pinta(k) {
      imgs.forEach(function (x, i) { x.classList.toggle('activa', i === k); });
      et.forEach(function (x, i) { x.classList.toggle('activa', i === k); });
      if (datos[k]) cu.forEach(function (x, i) { x.textContent = datos[k][i]; });
      r.value = k; r.setAttribute('aria-valuetext', et[k] ? et[k].textContent : '');
    }
    r.addEventListener('input', function () { pinta(+r.value); });
    et.forEach(function (x, i) { x.addEventListener('click', function () { pinta(i); }); });
    pinta(+r.value);
  });
})();

// Pestañas (sin JavaScript se ven todos los apartados seguidos). Un enlace a algo que está dentro abre su pestaña.
(function () {
  function abre(b) {
    b.parentNode.querySelectorAll('[role=tab]').forEach(function (x) {
      var on = x === b; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
      var p = document.getElementById(x.getAttribute('aria-controls')); p.hidden = !on;
      if (!on) p.querySelectorAll('video').forEach(function (v) { v.pause(); });
    });
  }
  document.querySelectorAll('.sg-pest').forEach(function (g) {
    var t = Array.prototype.slice.call(g.querySelectorAll('[role=tab]'));
    g.hidden = false; g.parentNode.classList.add('sg-con-pest'); abre(t[0]);
    t.forEach(function (b, i) {
      b.addEventListener('click', function () { abre(b); });
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (d) { e.preventDefault(); var n = t[(i + d + t.length) % t.length]; abre(n); n.focus(); }
      });
    });
  });
  function ancla() {
    var d = document.getElementById(location.hash.slice(1)), p = d && d.closest('.sg-panel');
    if (p) { var b = document.getElementById('p-' + p.id); abre(b); b.parentNode.scrollIntoView(); }
  }
  addEventListener('hashchange', ancla); ancla();
})();

// «Ver en 3D»: abre el gemelo si hace falta y pone en marcha ese escenario (o el modo en directo).
(function () {
  var caja = document.querySelector('.sg-3d'); if (!caja) return;
  var pedido = '';
  function lanza() {
    var b = caja.querySelector(pedido === 'vivo' ? '[data-modo=vivo]' : '[data-demo=' + pedido + ']');
    if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    pedido = '';
  }
  new MutationObserver(function () { if (pedido && caja.classList.contains('activo')) lanza(); }).observe(caja, { attributes: true, attributeFilter: ['class'] });
  document.querySelectorAll('[data-ver3d]').forEach(function (a) {
    a.addEventListener('click', function () {
      pedido = a.dataset.ver3d;
      if (caja.classList.contains('activo')) lanza();
      else { var c = caja.querySelector('.sg-3d-cargar'); if (!c.disabled) c.click(); }
    });
  });
})();
