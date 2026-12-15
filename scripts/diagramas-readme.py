#!/usr/bin/env python3
"""Las láminas de arquitectura del README, de docs/diseno/diagramas.html a docs/imagenes/arquitectura-<lámina>.svg.

Las flechas las calcula el navegador sobre la maqueta: el guion abre la página en Chrome sin ventana, espera a que las
dibuje, recoge `exportar()` y escribe cada lámina como SVG, con los estilos de la página y las tipografías de la web
recortadas (scripts/svg_comun.py).

    python3 scripts/diagramas-readme.py                 # todas las láminas
    python3 scripts/diagramas-readme.py --ver carpeta   # y, además, una foto PNG de cada una, para revisarla
    python3 scripts/diagramas-readme.py laminas.json    # sin Chrome: desde lo que devolvió exportar() en la consola

Chrome se busca en la ruta de macOS o en la variable CHROME.
"""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from svg_comun import RAIZ, fuentes_css, svg_con_html, texto_de, xhtml

ETIQUETAS = {
    'mapa': 'Hedge: la arquitectura entera, de quién pregunta a dónde vive cada dato',
    'pregunta': 'Hedge: una pregunta de principio a fin; el modelo cita las cifras y el código las pone',
    'seguridad': 'Hedge: cuatro capas antes de una cifra, y quién ve qué',
    'plataforma': 'Hedge: de un commit a producción, con GitHub, Google Cloud y Supabase',
    'base': 'Hedge: la base de datos, capa a capa, con sus tablas y quién ve cada una',
}
CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
PAGINA = RAIZ / 'docs/diseno/diagramas.html'


def chrome(pagina: Path, extra: list[str], ancho: int = 1500, alto: int = 1200) -> str:
    perfil = tempfile.mkdtemp(prefix='hedge-chrome-')
    r = subprocess.run(
        [CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', f'--user-data-dir={perfil}',
         '--virtual-time-budget=6000', f'--window-size={ancho},{alto}', *extra, pagina.as_uri()],
        capture_output=True, text=True, check=True,
    )
    return r.stdout


def desde_chrome(dir_tmp: Path) -> dict:
    """La página, con las tipografías por su ruta en disco y un guion que deja exportar() en el DOM."""
    pagina = PAGINA.read_text(encoding='utf-8').replace('url(/datos/fuentes/', f'url({(RAIZ / "datos/fuentes").as_uri()}/')
    pagina = pagina.replace('</body>', '<script>document.fonts.ready.then(() => { const t = document.createElement("textarea");'
                            ' t.id = "salida"; t.textContent = JSON.stringify(exportar()); document.body.appendChild(t); });</script></body>')
    copia = dir_tmp / 'diagramas.html'
    copia.write_text(pagina, encoding='utf-8')
    dom = chrome(copia, ['--dump-dom'])
    m = re.search(r'<textarea id="salida">(.*?)</textarea>', dom, re.S)
    if not m:
        sys.exit(f'Chrome no ha devuelto las láminas: ¿está en {CHROME}?')
    return json.loads(html.unescape(m.group(1)))


def main(args: list[str]) -> None:
    ver = None
    if '--ver' in args:
        i = args.index('--ver')
        ver = Path(args[i + 1]).resolve()
        args = args[:i] + args[i + 2:]
    dir_tmp = Path(tempfile.mkdtemp(prefix='hedge-laminas-'))
    laminas = json.loads(Path(args[0]).read_text(encoding='utf-8')) if args else desde_chrome(dir_tmp)
    pagina = PAGINA.read_text(encoding='utf-8')
    css = re.search(r'<style id="estilo">(.*?)</style>', pagina, re.S).group(1)
    css = re.sub(r'/\*FUENTES\*/.*?/\*FIN-FUENTES\*/', '', css, flags=re.S)
    for nombre, l in laminas.items():
        cuerpo = l['html']
        svg = svg_con_html(
            int(l['ancho']), int(l['alto']), fuentes_css(texto_de(cuerpo)) + '\n' + css, xhtml(cuerpo),
            ETIQUETAS.get(nombre, f'Hedge: {nombre}'),
        )
        destino = RAIZ / f'docs/imagenes/arquitectura-{nombre}.svg'
        destino.write_text(svg, encoding='utf-8')
        print(f'{destino.relative_to(RAIZ)}: {int(l["ancho"])} × {int(l["alto"])}, {len(svg.encode()) // 1024} KB')
        if ver:
            ver.mkdir(parents=True, exist_ok=True)
            chrome(destino, [f'--screenshot={ver / (nombre + ".png")}'], int(l['ancho']), int(l['alto']))


if __name__ == '__main__':
    main(sys.argv[1:])
