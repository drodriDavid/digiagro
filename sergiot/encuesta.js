// Encuesta anónima del gemelo (KPI 3.3): manda las respuestas al servicio del gemelo en directo.
(function () {
  var f = document.getElementById('encuesta'), e = f.querySelector('.sg-enc-estado'), b = f.querySelector('button');
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var d = {}; new FormData(f).forEach(function (v, k) { d[k] = /^[sp]\d+$/.test(k) ? +v : v; });
    b.disabled = true; e.textContent = 'Enviando…';
    fetch('directo/encuesta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      f.innerHTML = '<p class="sg-enc-gracias" role="status" tabindex="-1"><b>Respuestas guardadas. Gracias.</b> <a href="./">Volver a SERGIoT</a></p>';
      f.firstChild.focus(); f.scrollIntoView({ block: 'center' });
    }).catch(function () { b.disabled = false; e.textContent = 'No se han podido guardar las respuestas. Siguen en el formulario: prueba otra vez en unos minutos.'; });
  });
})();
