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
