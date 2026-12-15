#!/usr/bin/env python3
"""Las láminas de arquitectura del README, de docs/diseno/diagramas.html a docs/imagenes/arquitectura-<lámina>.svg.

Las flechas las calcula el navegador sobre la maqueta, así que hay un paso en él:

    python3 -m http.server 3199                     # en la raíz del repo
    # abre http://localhost:3199/docs/diseno/diagramas.html y, en la consola, guarda JSON.stringify(exportar())
    python3 scripts/diagramas-readme.py laminas.json

Cada lámina va con los estilos de la página y las tipografías de la web recortadas (scripts/svg_comun.py).
"""
import json
import re
import sys

from svg_comun import RAIZ, fuentes_css, svg_con_html, texto_de, xhtml

ETIQUETAS = {
    'mapa': 'Hedge: la arquitectura entera, de quién pregunta a dónde vive cada dato',
    'pregunta': 'Hedge: una pregunta de principio a fin; el modelo cita las cifras y el código las pone',
    'seguridad': 'Hedge: cuatro capas antes de una cifra, y quién ve qué',
    'plataforma': 'Hedge: de un commit a producción, con GitHub, Google Cloud y Supabase',
}


def main(fichero: str) -> None:
    laminas = json.loads(open(fichero, encoding='utf-8').read())
    pagina = (RAIZ / 'docs/diseno/diagramas.html').read_text(encoding='utf-8')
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
        print(f'{destino.relative_to(RAIZ)}: {len(svg.encode()) // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1])
