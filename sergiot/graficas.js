// Gráficas de 24 h de la página: líneas en SVG dibujadas al ancho real, para que el texto se lea igual en el móvil.
(function () {
  var cajas = document.querySelectorAll('.sg-lin'); if (!cajas.length) return;
  var DEF = {
    clima: { un: ' °C', dec: 1, y: [6, 10, 14, 18, 22], s: [['T', 'Dentro de la nave', '#007336'], ['Text', 'Fuera', '#2f6db5']] },
    dpv: { un: ' kPa', dec: 2, y: [0, 0.4, 0.8, 1.2, 1.6], banda: ['dpvmin', 'dpvmax'], rango: [0.4, 1.2], limite: 1.3, s: [['dpv', 'Media de las 18 filas', '#007336']] }
  };
  var f = function (v, d) { return v.toFixed(d).replace('.', ','); };
  var hora = function (h) { var m = Math.round(h * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  function dibuja(c, G) {
    var D = DEF[c.dataset.g], W = c.clientWidth, H = Math.max(230, Math.min(320, W * 0.5)), L = 40, R = 12, A = 14, B = 28;
    if (!W) return;
    var x = function (h) { return L + h / 24 * (W - L - R); }, y = function (v) { return H - B - (v - D.y[0]) / (D.y[D.y.length - 1] - D.y[0]) * (H - A - B); };
    var tray = function (k) { return G[k].map(function (v, i) { return x(G.h[i]).toFixed(1) + ' ' + y(v).toFixed(1); }); };
    var s = '<svg width="' + W + '" height="' + H + '" aria-hidden="true">';
    if (D.rango) s += '<rect x="' + L + '" width="' + (W - L - R) + '" y="' + y(D.rango[1]) + '" height="' + (y(D.rango[0]) - y(D.rango[1])) + '" fill="#e6f1ea"/><text x="' + (L + 8) + '" y="' + (y(D.rango[1]) + 18) + '">Rango recomendado</text>';
    D.y.forEach(function (v) { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#dde4df"/><text x="' + (L - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + f(v, v % 1 ? 1 : 0) + '</text>'; });
    for (var h = 0; h <= 24; h += 6) s += '<text x="' + x(h) + '" y="' + (H - 8) + '" text-anchor="' + (h === 24 ? 'end' : 'middle') + '">' + h + ' h</text>';
    if (D.banda) s += '<path d="M' + tray(D.banda[0]).concat(tray(D.banda[1]).reverse()).join('L') + 'Z" fill="#007336" opacity=".22"/>';
    if (D.limite) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(D.limite) + '" y2="' + y(D.limite) + '" stroke="#b3261e" stroke-width="1.5" stroke-dasharray="5 4"/><text x="' + (L + 8) + '" y="' + (y(D.limite) - 7) + '">Aviso: ' + f(D.limite, 1) + ' kPa</text>';
    D.s.forEach(function (k) { s += '<path d="M' + tray(k[0]).join('L') + '" fill="none" stroke="' + k[2] + '" stroke-width="2.2" stroke-linejoin="round"/>'; });
    s += '<g class="cur" hidden><line y1="' + A + '" y2="' + (H - B) + '" stroke="#5f6b64"/>' + D.s.map(function (k) { return '<circle r="4.5" fill="' + k[2] + '" stroke="#fff" stroke-width="2"/>'; }).join('') + '</g></svg>';
    c.querySelector('.sg-lin-svg').innerHTML = s;
    var g = c.querySelector('.cur'), lee = c.querySelector('.sg-lin-lee'), pico = G[D.s[0][0]].indexOf(Math.max.apply(0, G[D.s[0][0]]));
    function marca(i, ver) {
      g.style.display = ver ? '' : 'none'; g.removeAttribute('hidden');
      g.firstChild.setAttribute('x1', x(G.h[i])); g.firstChild.setAttribute('x2', x(G.h[i]));
      D.s.forEach(function (k, n) { var p = g.children[n + 1]; p.setAttribute('cx', x(G.h[i])); p.setAttribute('cy', y(G[k[0]][i])); });
      lee.innerHTML = '<b>' + hora(G.h[i]) + '</b>' + D.s.map(function (k) { return '<span style="--c:' + k[2] + '">' + k[1] + ': <b>' + f(G[k[0]][i], D.dec) + D.un + '</b></span>'; }).join('');
    }
    marca(pico, true);
    var z = c.querySelector('.sg-lin-svg');
    z.onpointermove = z.onpointerdown = function (e) {
      var h = (e.clientX - z.getBoundingClientRect().left - L) / (W - L - R) * 24;
      marca(Math.max(0, Math.min(G.h.length - 1, Math.round(h / 24 * G.h.length))), true);
    };
    z.onpointerleave = function () { marca(pico, true); };
  }
  fetch('media/graficas.json?v=1').then(function (r) { return r.json(); }).then(function (G) {
    cajas.forEach(function (c) { dibuja(c, G); new ResizeObserver(function () { if (c.clientWidth !== c._w) { c._w = c.clientWidth; dibuja(c, G); } }).observe(c); });
  });
})();

// Vídeos: la portada se ve limpia, con un botón de reproducir; los controles aparecen al empezar.
(function () {
  document.querySelectorAll('main video[controls]').forEach(function (v) {
    var m = document.createElement('div'), b = document.createElement('button');
    m.className = 'sg-play'; b.type = 'button'; b.setAttribute('aria-label', 'Reproducir: ' + (v.getAttribute('aria-label') || 'vídeo'));
    v.parentNode.insertBefore(m, v); m.appendChild(v); m.appendChild(b); v.controls = false;
    b.addEventListener('click', function () { v.play(); });
    v.addEventListener('play', function () { v.controls = true; b.hidden = true; });
  });
})();
