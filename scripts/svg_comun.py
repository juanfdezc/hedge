"""Lo que comparten las imágenes del README (la cabecera y los diagramas): pasar HTML a XHTML para meterlo en un
<foreignObject> y las tipografías de la web, incrustadas y recortadas a las letras que se usan.

Recortar necesita fontTools (`pip install fonttools`). Sin él, se incrustan enteras y la imagen pesa unos 550 KB más.
"""
import base64
import html
import io
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = RAIZ / 'datos/fuentes'
VACIOS = {'br', 'img', 'input', 'hr', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'param', 'track'}
# Lo que se incrusta siempre, aunque no salga en el texto: el ASCII, el español y la puntuación de la web.
BASE = ''.join(chr(c) for c in range(0x20, 0x7F)) + 'áéíóúüñÁÉÍÓÚÜÑ¿¡«»·–—‘’“”…€%ºª×→←↑↓✓✗'


class _AXhtml(HTMLParser):
    """HTML suelto → XHTML bien formado, con las mayúsculas de los atributos de SVG (viewBox…) como venían."""

    def __init__(self, mayusculas: dict[str, str]):
        super().__init__(convert_charrefs=True)
        self.salida: list[str] = []
        self.pila: list[str] = []
        self.mayus = mayusculas

    def _attrs(self, attrs):
        return ''.join(f' {self.mayus.get(k, k)}="{html.escape("" if v is None else v, quote=True)}"' for k, v in attrs)

    def handle_starttag(self, tag, attrs):
        tag = self.mayus.get(tag, tag)
        if tag in VACIOS:
            self.salida.append(f'<{tag}{self._attrs(attrs)}/>')
            return
        espacio = ' xmlns="http://www.w3.org/2000/svg"' if tag == 'svg' and not any(k == 'xmlns' for k, _ in attrs) else ''
        self.salida.append(f'<{tag}{espacio}{self._attrs(attrs)}>')
        self.pila.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.salida.append(f'<{self.mayus.get(tag, tag)}{self._attrs(attrs)}/>')

    def handle_endtag(self, tag):
        tag = self.mayus.get(tag, tag)
        if tag in VACIOS or tag not in self.pila:
            return
        while self.pila:
            t = self.pila.pop()
            self.salida.append(f'</{t}>')
            if t == tag:
                break

    def handle_data(self, data):
        self.salida.append(html.escape(data, quote=False))


def xhtml(fuente: str) -> str:
    mayus = {n.lower(): n for n in re.findall(r'\b([a-zA-Z]*[A-Z][a-zA-Z]*)(?==|\s|>|/)', fuente) if not n.isupper()}
    p = _AXhtml(mayus)
    p.feed(fuente)
    p.close()
    while p.pila:
        p.salida.append(f'</{p.pila.pop()}>')
    return ''.join(p.salida)


def texto_de(fuente: str) -> str:
    """Las letras que se ven: el texto entre etiquetas, ya sin entidades."""
    return html.unescape(re.sub(r'<[^>]+>', ' ', fuente))


def _recortar(fichero: Path, letras: str) -> tuple[bytes, str]:
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
    except ImportError:
        return fichero.read_bytes(), 'truetype'
    opciones = subset.Options()
    opciones.flavor = 'woff'
    opciones.layout_features = ['*']
    fuente = TTFont(str(fichero))
    s = subset.Subsetter(opciones)
    s.populate(text=letras)
    s.subset(fuente)
    salida = io.BytesIO()
    subset.save_font(fuente, salida, opciones)
    return salida.getvalue(), 'woff'


def fuentes_css(texto: str) -> str:
    """Las tres tipografías de la web (Hind Madurai normal y seminegrita, Geist Mono) como @font-face incrustadas."""
    letras = ''.join(sorted(set(texto + BASE)))
    partes = []
    for familia, fichero, peso in [
        ('Hind Madurai', 'HindMadurai-Regular.ttf', '400'),
        ('Hind Madurai', 'HindMadurai-SemiBold.ttf', '600 800'),
        ('Geist Mono', 'GeistMono-Regular.ttf', '400'),
    ]:
        datos, formato = _recortar(FUENTES / fichero, letras)
        partes.append(
            f"@font-face{{font-family:'{familia}';font-weight:{peso};"
            f"src:url(data:font/{formato};base64,{base64.b64encode(datos).decode()}) format('{formato}')}}"
        )
    if formato == 'truetype':
        print('aviso: sin fontTools, las tipografías van enteras', file=sys.stderr)
    return '\n'.join(partes)


def svg_con_html(ancho: int, alto: int, css: str, cuerpo: str, etiqueta: str, defs: str = '') -> str:
    """Un SVG que lleva dentro una página: GitHub lo pinta como imagen y las animaciones de CSS siguen vivas."""
    css = css.replace(']]>', ']]]]><![CDATA[>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{ancho}" height="{alto}" viewBox="0 0 {ancho} {alto}" role="img" '
        f'aria-label="{html.escape(etiqueta, quote=True)}">\n'
        f'<defs>{defs}</defs>\n'
        f'<foreignObject x="0" y="0" width="{ancho}" height="{alto}">\n'
        f'<div xmlns="http://www.w3.org/1999/xhtml"><style><![CDATA[\n{css}\n]]></style>{cuerpo}</div>\n'
        f'</foreignObject>\n</svg>\n'
    )
