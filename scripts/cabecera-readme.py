#!/usr/bin/env python3
"""La cabecera del README: el inicio de la portada (las cintas de fondos y empresas, el titular, la barra que escribe y Hedge
en su cohete hacia la luna), en un SVG animado que GitHub pinta como una imagen.

Lee el HTML de la portada (apps/web/components/landing/contenido.ts, generado desde el lienzo) y sus estilos
(landing.css y lo de la mascota en globals.css), los pasa a XHTML dentro de un <foreignObject> e incrusta las tipografías
de la web (datos/fuentes). Solo CSS: en una imagen no corre JavaScript, y el inicio no lo necesita.

    python3 scripts/cabecera-readme.py            # escribe docs/imagenes/cabecera.svg
"""
import base64
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ANCHO, ALTO = 1440, 820
VACIOS = {'br', 'img', 'input', 'hr', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'param', 'track'}
SVG_HOJAS = {'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'stop', 'use', 'feGaussianBlur', 'animate'}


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


class AXhtml(HTMLParser):
    """HTML suelto → XHTML bien formado, con las mayúsculas de los atributos de SVG (viewBox…) como venían."""

    def __init__(self, mayusculas: dict[str, str]):
        super().__init__(convert_charrefs=True)
        self.salida: list[str] = []
        self.pila: list[str] = []
        self.mayus = mayusculas

    def _attrs(self, attrs):
        partes = []
        for k, v in attrs:
            k = self.mayus.get(k, k)
            v = '' if v is None else v
            partes.append(f' {k}="{html.escape(v, quote=True)}"')
        return ''.join(partes)

    def handle_starttag(self, tag, attrs):
        tag = self.mayus.get(tag, tag)
        extra = ' xmlns="http://www.w3.org/2000/svg"' if tag == 'svg' else ''
        if tag in VACIOS:
            self.salida.append(f'<{tag}{self._attrs(attrs)}/>')
        else:
            self.salida.append(f'<{tag}{extra}{self._attrs(attrs)}>')
            self.pila.append(tag)

    def handle_startendtag(self, tag, attrs):
        tag = self.mayus.get(tag, tag)
        self.salida.append(f'<{tag}{self._attrs(attrs)}/>')

    def handle_endtag(self, tag):
        tag = self.mayus.get(tag, tag)
        if tag in VACIOS:
            return
        if tag in self.pila:
            while self.pila:
                t = self.pila.pop()
                self.salida.append(f'</{t}>')
                if t == tag:
                    break

    def handle_data(self, data):
        self.salida.append(html.escape(data, quote=False))


def xhtml(fuente: str) -> str:
    mayus = {n.lower(): n for n in re.findall(r'\b([a-zA-Z]*[A-Z][a-zA-Z]*)(?==|\s|>|/)', fuente) if not n.isupper()}
    p = AXhtml(mayus)
    p.feed(fuente)
    p.close()
    while p.pila:
        p.salida.append(f'</{p.pila.pop()}>')
    return ''.join(p.salida)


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


def estilos() -> str:
    landing = (RAIZ / 'apps/web/components/landing/landing.css').read_text(encoding='utf-8')
    globales = (RAIZ / 'apps/web/app/globals.css').read_text(encoding='utf-8')
    mascota = '\n'.join(l for l in globales.splitlines() if re.match(r'\s*(\.hz\b|@keyframes hz|\.mono\b)', l))
    fuente = lambda f, peso: (
        f"@font-face{{font-family:'{f[0]}';font-weight:{peso};src:url(data:font/ttf;base64,"
        f"{base64.b64encode((RAIZ / 'datos/fuentes' / f[1]).read_bytes()).decode()}) format('truetype')}}"
    )
    fuentes = '\n'.join([
        fuente(('Hind Madurai', 'HindMadurai-Regular.ttf'), 400),
        fuente(('Hind Madurai', 'HindMadurai-SemiBold.ttf'), '600 800'),
        fuente(('Geist Mono', 'GeistMono-Regular.ttf'), 400),
    ])
    raiz = (
        ".landing{--fuente-texto:'Hind Madurai';--fuente-mono:'Geist Mono';--hz-relleno:url(#hz-verde);--hz-color:#19a974;"
        "width:%dpx;height:%dpx;overflow:hidden;margin:0}" % (ANCHO, ALTO)
    )
    return f'{fuentes}\n{raiz}\n{sin_media(landing)}\n{mascota}'


DEGRADADOS = ''.join(
    f'<linearGradient id="{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/>'
    f'<stop offset=".55" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></linearGradient>'
    for i, a, b, c in [('hz-verde', '#3fd39a', '#19a974', '#0a8fbe'), ('hz-gris', '#c9cbd8', '#a3a6ba', '#8a8da6')]
)


def main() -> None:
    cuerpo = xhtml(html_portada())
    css = estilos().replace(']]>', ']]]]><![CDATA[>')
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{ANCHO}" height="{ALTO}" viewBox="0 0 {ANCHO} {ALTO}" role="img" '
        f'aria-label="Hedge: ¿qué quieres saber de tu dinero?">\n'
        f'<defs>{DEGRADADOS}</defs>\n'
        f'<foreignObject x="0" y="0" width="{ANCHO}" height="{ALTO}">\n'
        f'<div xmlns="http://www.w3.org/1999/xhtml" class="landing"><style><![CDATA[\n{css}\n]]></style>'
        f'<div class="landing-raiz">{cuerpo}</div></div>\n'
        f'</foreignObject>\n</svg>\n'
    )
    destino = RAIZ / 'docs/imagenes/cabecera.svg'
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(svg, encoding='utf-8')
    print(f'{destino.relative_to(RAIZ)}: {len(svg.encode()) // 1024} KB')


if __name__ == '__main__':
    main()
