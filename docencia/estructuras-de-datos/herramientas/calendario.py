"""Calendario de O(livo): todas las fechas del curso salen de curso.json.

Uso (desde cualquier carpeta):
    python herramientas/calendario.py            # comprueba y aplica
    python herramientas/calendario.py --probar   # solo dice qué cambiaría

Si curso.json lleva "estimado" (fechas que aún no son las oficiales), el guion no lo aplica:
hay que poner las fechas oficiales y quitar "estimado" y "aviso" de calendario.

Para un curso nuevo se editan SOLO estos campos de curso.json:
    "curso"        nombre del curso, p. ej. "2027-28"
    "fechas"       día de apertura de cada fase (A a H) y de la campaña final
    "calendario"   inicio (lunes de la semana 1), fin (viernes de la semana 15),
                   festivos lectivos, convocatoria del examen y fuente oficial
y después se ejecuta este guion. Reescribe:
    index.html y manual.html: CURSO_EMBEBIDO, APERTURA, fechas de las 15 semanas,
        texto del calendario (cuatrimestre, festivos, examen, fuente) y «curso 2026/27»
    docente.html: APERTURA y «curso 2026/27»
    F:\\digiagro-ed\\config.toml: «curso» y [fases] (solo se usan al crear la base de datos)

No toca la historia del juego: las escenas («jueves 15 de octubre»), el epílogo del
19 de febrero y los datos de la campaña 2026/27 son ficción fija con fuentes reales.
"""
import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent.parent
CONFIG = Path(r'F:\digiagro-ed\config.toml')
PARTES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'final']
SEMANAS = 15
MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
         'septiembre', 'octubre', 'noviembre', 'diciembre']
MES3 = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.']
DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']


def fecha(s, que):
    try:
        return dt.date.fromisoformat(s)
    except (TypeError, ValueError):
        sys.exit(f'curso.json: {que} no es una fecha AAAA-MM-DD: {s!r}')


def y(lista):
    lista = list(lista)
    return lista[0] if len(lista) == 1 else ', '.join(lista[:-1]) + ' y ' + lista[-1]


def rango(a, b, anio=False):
    """7–11 sep. · 28 sep.–2 oct. (con anio: 11–29 ene. 2027)"""
    fin = f'{b.day} {MES3[b.month - 1]}' + (f' {b.year}' if anio else '')
    if a == b:
        return fin
    if a.month == b.month:
        return f'{a.day}–{fin}'
    return f'{a.day} {MES3[a.month - 1]}–{fin}'


def rango_largo(a, b):
    """del 11 al 29 de enero de 2027"""
    if a.month == b.month and a.year == b.year:
        return f'del {a.day} al {b.day} de {MESES[b.month - 1]} de {b.year}'
    ia = f' de {a.year}' if a.year != b.year else ''
    return f'del {a.day} de {MESES[a.month - 1]}{ia} al {b.day} de {MESES[b.month - 1]} de {b.year}'


def leer():
    c = json.loads((AQUI / 'curso.json').read_text(encoding='utf-8'))
    cal = c.get('calendario') or sys.exit('curso.json: falta el bloque "calendario"')
    if cal.get('estimado'):
        sys.exit('curso.json: las fechas están marcadas como ESTIMADAS ("estimado" en calendario). '
                 'Cámbialas por las del calendario oficial de la UJA y quita "estimado" y "aviso" antes de aplicarlas.')
    if not re.fullmatch(r'\d{4}-\d{2}', c.get('curso', '')):
        sys.exit('curso.json: "curso" debe ser como 2027-28')
    a1, a2 = c['curso'].split('-')
    if int(a1) % 100 + 1 != int(a2) % 100:
        sys.exit(f'curso.json: "curso" {c["curso"]!r} no son dos años seguidos')
    ini, fin = fecha(cal.get('inicio'), 'calendario.inicio'), fecha(cal.get('fin'), 'calendario.fin')
    if ini.weekday() != 0:
        sys.exit(f'curso.json: calendario.inicio ({ini}) tiene que ser lunes')
    if fin.weekday() != 4 or (fin - ini).days != (SEMANAS - 1) * 7 + 4:
        sys.exit(f'curso.json: calendario.fin ({fin}) tiene que ser el viernes de la semana {SEMANAS} '
                 f'({ini + dt.timedelta(days=(SEMANAS - 1) * 7 + 4)}); el temario está repartido en {SEMANAS} semanas')
    fest = sorted(fecha(f, 'un festivo') for f in cal.get('festivos', []))
    for f in fest:
        if not ini <= f <= fin or f.weekday() > 4:
            sys.exit(f'curso.json: el festivo {f} no cae entre semana dentro de las clases')
    ex = cal.get('examen') or {}
    exd, exh = fecha(ex.get('desde'), 'calendario.examen.desde'), fecha(ex.get('hasta'), 'calendario.examen.hasta')
    if not fin < exd <= exh:
        sys.exit('curso.json: el examen tiene que ser después de las clases y «desde» antes que «hasta»')
    fe = {}
    for p in PARTES:
        fe[p] = fecha(c.get('fechas', {}).get(p), f'fechas.{p}')
        if not ini <= fe[p] <= fin:
            sys.exit(f'curso.json: la fase {p} ({fe[p]}) abre fuera de las clases ({ini} a {fin})')
    if [fe[p] for p in PARTES] != sorted(fe[p] for p in PARTES):
        sys.exit('curso.json: las fases tienen que abrir en orden (A, B, … H, final)')
    return c, cal, ini, fin, fest, ex, exd, exh, fe


def etiquetas_semanas(ini, fest):
    """['7–11 sep.', …, '13–16 oct. (12, festivo)', …]"""
    out = []
    for s in range(SEMANAS):
        lun = ini + dt.timedelta(days=7 * s)
        dias = [lun + dt.timedelta(days=d) for d in range(5)]
        libres = [d for d in dias if d not in fest]
        if not libres:
            sys.exit(f'curso.json: la semana {s + 1} ({lun}) es toda festiva')
        t = rango(libres[0], libres[-1])
        fs = [d for d in dias if d in fest]
        if fs:
            t += f' ({y(str(d.day) for d in fs)}, festivo{"s" if len(fs) > 1 else ""})'
        out.append(t)
    return out


def texto_festivos(fest):
    """lunes 12 de octubre y lunes 7 y martes 8 de diciembre"""
    grupos = []
    for f in fest:
        if grupos and grupos[-1][0] == (f.year, f.month):
            grupos[-1][1].append(f)
        else:
            grupos.append(((f.year, f.month), [f]))
    return y(y(f'{DIAS[d.weekday()]} {d.day}' for d in ds) + f' de {MESES[m - 1]}' for (_, m), ds in grupos)


class Cambios:
    def __init__(self, probar):
        self.probar, self.n = probar, 0

    def fichero(self, ruta, fn):
        raw = ruta.read_bytes().decode('utf-8')
        nuevo = fn(raw)
        if nuevo != raw:
            self.n += 1
            print(('cambiaría ' if self.probar else 'actualizado ') + str(ruta))
            if not self.probar:
                ruta.write_bytes(nuevo.encode('utf-8'))
        return nuevo


def sub1(patron, rep, t, donde, veces=1, flags=0):
    t2, n = re.subn(patron, rep, t, flags=flags)
    if n != veces:
        sys.exit(f'{donde}: se esperaban {veces} coincidencia(s) de {patron!r} y hay {n}; ¿ha cambiado el HTML?')
    return t2


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--probar', action='store_true', help='no escribe nada, solo dice qué cambiaría')
    ap.add_argument('--config', default=str(CONFIG), help='config.toml del servidor (o «no» para no tocarlo)')
    a = ap.parse_args()
    c, cal, ini, fin, fest, ex, exd, exh, fe = leer()
    a1, a2 = c['curso'].split('-')
    corto, largo = f'{a1}/{a2}', f'{a1}/{int(a1) + 1}'
    semanas = etiquetas_semanas(ini, fest)
    apertura = '{ ' + ', '.join(f"{p}: '{fe[p].isoformat()}'" for p in PARTES) + ' }'
    embebido = json.dumps(c, separators=(',', ':'), ensure_ascii=False)
    ch = Cambios(a.probar)

    def comunes(t, f):
        t = sub1(r"var APERTURA = \{[^}]*\};", lambda m: f'var APERTURA = {apertura};', t, f)
        t = sub1(r"(Estructuras de Datos · curso )\d{4}/\d{2}(</span>)", lambda m: m.group(1) + corto + m.group(2), t, f)
        return t

    def juego(t, f):
        t = comunes(t, f)
        t = sub1(r'<script>window\.CURSO_EMBEBIDO = .*?;?</script>',
                 lambda m: f'<script>window.CURSO_EMBEBIDO = {embebido};</script>', t, f)
        t = sub1(r'(Universidad de Jaén, curso )\d{4}/\d{4}(, prácticas)', lambda m: m.group(1) + largo + m.group(2), t, f)
        t = sub1(r'(Estructuras de Datos · Curso )\d{4}/\d{4}( · )', lambda m: m.group(1) + largo + m.group(2), t, f)
        t = sub1(r"(L\.push\('O\(livo\), el juego de Estructuras de Datos )\d{4}/\d{2}('\))", lambda m: m.group(1) + corto + m.group(2), t, f)
        t = sub1(r'(<p class="pag-meta">)[^·<]*?\d{4}/\d{2} · clases del [^·]* · ',
                 lambda m: f'{m.group(1)}{cal.get("cuatrimestre", "Primer cuatrimestre")} {corto} · clases '
                           f'{rango_largo(ini, fin).rsplit(" de ", 1)[0]} · ', t, f)
        nota = (f'Festivos: {texto_festivos(fest)}. ' if fest else 'Sin festivos entre semana. ') + \
               f'{ex.get("nombre", "Convocatoria Ordinaria I")}: {rango_largo(exd, exh)}. ' \
               f'Fuente: Universidad de Jaén, <i>Calendario Académico Universitario {largo}</i>' + \
               (f' ({cal["fuente"]})' if cal.get('fuente') else '') + '.'
        t = sub1(r'(<p class="nota">)Festivos: .*?(</p>)', lambda m: m.group(1) + nota + m.group(2), t, f)
        t = sub1(r"(<td class=\"fe\">)[^<]*(</td><td>)Examen, [^<]*(</td>)",
                 lambda m: f'{m.group(1)}{rango(exd, exh, True)}{m.group(2)}Examen, {ex.get("nombre", "convocatoria Ordinaria I").replace("Convocatoria", "convocatoria")}{m.group(3)}', t, f)
        t = sub1(r'(<td class="fe">)feb\. \d{4}(</td>)', lambda m: f'{m.group(1)}feb. {exh.year}{m.group(2)}', t, f)
        # las 15 semanas: solo la primera cadena de cada fila
        m = re.search(r'var SEMANAS = \[\r?\n(.*?)\r?\n\];', t, re.S)
        if not m:
            sys.exit(f'{f}: no encuentro var SEMANAS')
        filas = m.group(1).split('\n')
        if len(filas) != SEMANAS:
            sys.exit(f'{f}: SEMANAS tiene {len(filas)} filas y se esperaban {SEMANAS}')
        nuevas = [re.sub(r"^(\s*\[')[^']*(')", lambda mm, e=e: mm.group(1) + e + mm.group(2), fila, count=1)
                  for fila, e in zip(filas, semanas)]
        # aviso: la semana en la que abre cada fase debería mostrarla en la columna «Capítulo»
        for p in PARTES[:-1]:
            s = (fe[p] - ini).days // 7
            cap = re.findall(r"'([^']*)'", filas[s])[1]
            if p not in cap.split(' → '):
                print(f'aviso: la fase {p} abre el {fe[p]} (semana {s + 1}) y esa fila del calendario dice «{cap or "—"}»; '
                      'revisa el reparto de capítulos en SEMANAS si no es lo que quieres')
        return t[:m.start(1)] + '\n'.join(nuevas) + t[m.end(1):]

    for nombre in ['index.html', 'manual.html']:
        ch.fichero(AQUI / nombre, lambda t, n=nombre: juego(t, n))
    ch.fichero(AQUI / 'docente.html', lambda t: comunes(t, 'docente.html'))

    if a.config != 'no' and Path(a.config).exists():
        def conf(t):
            t = sub1(r'(?m)^curso = "[^"]*"', f'curso = "{c["curso"]}"', t, a.config)
            for p in PARTES:
                t = sub1(rf'(?m)^{p} = "\d{{4}}-\d{{2}}-\d{{2}}"', f'{p} = "{fe[p].isoformat()}"', t, a.config)
            return t
        ch.fichero(Path(a.config), conf)
        if not a.probar and ch.n:
            print('config.toml solo se usa al crear la base de datos: con una base ya creada, '
                  'cambia las fechas en el panel (Fases) o empieza el curso nuevo con una base vacía.')
    elif a.config != 'no':
        print(f'aviso: no encuentro {a.config}; no se toca la configuración del servidor')
    print(('Sin cambios.' if not ch.n else f'{ch.n} fichero(s) {"por cambiar" if a.probar else "actualizados"}.') +
          ' Recuerda: si cambia "curso", los códigos de apertura (huellas) se generan de nuevo con la frase del curso.')


if __name__ == '__main__':
    main()
