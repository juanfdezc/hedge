#!/usr/bin/env python3
"""La cabecera del README: el inicio de la portada (las cintas de fondos y empresas, el titular, la barra que escribe y Hedge
en su cohete hacia la luna), en un SVG animado que GitHub pinta como una imagen.

Lee el HTML de la portada (apps/web/components/landing/contenido.ts, generado desde el lienzo) y sus estilos
(landing.css y lo de la mascota en globals.css), los pasa a XHTML dentro de un <foreignObject> e incrusta las tipografías
de la web (datos/fuentes), recortadas a las letras que se usan si hay fontTools (scripts/svg_comun.py). Solo CSS: en una
imagen no corre JavaScript, y el inicio no lo necesita.

    python3 scripts/cabecera-readme.py            # escribe docs/imagenes/cabecera.svg
"""
import json
import re

from svg_comun import RAIZ, fuentes_css, svg_con_html, texto_de, xhtml

ANCHO, ALTO = 1440, 820


def html_portada() -> str:
    ts = (RAIZ / 'apps/web/components/landing/contenido.ts').read_text(encoding='utf-8')
    m = re.search(r'export const HTML_PORTADA = (".*?");\n', ts, re.S)
    todo = json.loads(m.group(1))
    i = todo.index('<section id="inicio"')
    j = todo.index('<section', i + 10)
    inicio = todo[i:j]
    # Sin la barra de navegación (enlaces, botones de color): en una imagen no se pueden pulsar.
    inicio = re.sub(r'<nav\b.*?</nav>', '<div style="height:82px"></div>', inicio, flags=re.S)
    return inicio


def sin_media(css: str) -> str:
    """Quita los @media: dentro de una imagen, el «ancho de pantalla» es el de la imagen en el README, y la portada se
    reordenaría como en el móvil."""
    salida, i = [], 0
    while True:
        k = css.find('@media', i)
        if k < 0:
            salida.append(css[i:])
            return ''.join(salida)
        salida.append(css[i:k])
        a = css.index('{', k)
        nivel, x = 1, a + 1
        while nivel:
            nivel += {'{': 1, '}': -1}.get(css[x], 0)
            x += 1
        i = x


def estilos(texto: str) -> str:
    landing = (RAIZ / 'apps/web/components/landing/landing.css').read_text(encoding='utf-8')
    globales = (RAIZ / 'apps/web/app/globals.css').read_text(encoding='utf-8')
    mascota = '\n'.join(l for l in globales.splitlines() if re.match(r'\s*(\.hz\b|@keyframes hz|\.mono\b)', l))
    raiz = (
        ".landing{--fuente-texto:'Hind Madurai';--fuente-mono:'Geist Mono';--hz-relleno:url(#hz-verde);--hz-color:#19a974;"
        "width:%dpx;height:%dpx;overflow:hidden;margin:0}" % (ANCHO, ALTO)
    )
    return f'{fuentes_css(texto)}\n{raiz}\n{sin_media(landing)}\n{mascota}'


DEGRADADOS = ''.join(
    f'<linearGradient id="{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/>'
    f'<stop offset=".55" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></linearGradient>'
    for i, a, b, c in [('hz-verde', '#3fd39a', '#19a974', '#0a8fbe'), ('hz-gris', '#c9cbd8', '#a3a6ba', '#8a8da6')]
)


def main() -> None:
    inicio = html_portada()
    svg = svg_con_html(
        ANCHO, ALTO, estilos(texto_de(inicio)),
        f'<div class="landing"><div class="landing-raiz">{xhtml(inicio)}</div></div>',
        'Hedge: ¿qué quieres saber de tu dinero?', DEGRADADOS,
    )
    destino = RAIZ / 'docs/imagenes/cabecera.svg'
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(svg, encoding='utf-8')
    print(f'{destino.relative_to(RAIZ)}: {len(svg.encode()) // 1024} KB')


if __name__ == '__main__':
    main()
