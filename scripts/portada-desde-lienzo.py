"""Pasa la portada del lienzo (docs/diseno/portada.dc.html) a la web: un HTML estático con las variantes marcadas
(data-on / data-off / data-pon) y su CSS con ámbito .landing. El tema sale de variables CSS."""
import json, re, sys
from pathlib import Path

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / 'docs/diseno/portada.dc.html'
OUT = Path(__file__).resolve().parent.parent / 'apps/web/components/landing'
s = SRC.read_text()

# ---------- datos del Component (los mismos que en el lienzo) ----------
logic = s[s.find('class Component'):]
def js_array(name):
    i = logic.index('const %s = [' % name) + len('const %s = ' % name)
    n = 0; j = i; cad = None
    while True:
        ch = logic[j]
        if cad:
            if ch == '\\': j += 1
            elif ch == cad: cad = None
        elif ch in "'\"": cad = ch
        elif ch == '[': n += 1
        elif ch == ']':
            n -= 1
            if n == 0: break
        j += 1
    txt = logic[i:j + 1]
    txt = re.sub(r"([{,]\s*)(\w+):", r'\1"\2":', txt)            # claves
    txt = re.sub(r"'((?:[^'\\]|\\.)*)'", lambda k: json.dumps(k.group(1)), txt)
    txt = re.sub(r",\s*([}\]])", r"\1", txt)
    return json.loads(txt)
T = js_array('T'); FONDOS = js_array('FONDOS'); INDICES = js_array('INDICES'); EMPRESAS = js_array('EMPRESAS'); TIPOS = js_array('TIPOS'); S = js_array('S'); F = js_array('F'); FILAS = js_array('filas')

# el fondo del inicio: empresas con su código, fondos e índices (como en el lienzo)
def pieza(r, k):
    tipo, n = TIPOS[(k + r) % len(TIPOS)], r * 5 + k * 3
    nombre, tk = EMPRESAS[n % len(EMPRESAS)]
    txt = nombre if tipo == 'e' else INDICES[n % len(INDICES)] if tipo == 'i' else FONDOS[n % len(FONDOS)]
    return {'e': tipo == 'e', 'i': tipo == 'i', 'f': tipo == 'f', 'txt': txt, 'tk': tk if tipo == 'e' else ''}
datos = []
for r in range(14):
    fila = [pieza(r, k) for k in range(20)]
    t = [{**x, 'cls': 'brilla' if (k * 7 + r * 3) % 9 == 0 else '', 'd': f'-{(k * 13 + r * 7) % 11}s'} for k, x in enumerate(fila + fila)]
    datos.append({'t': t, 'ida': r % 2 == 0, 'vuelta': r % 2 == 1, 'v': f'{70 + (r * 13) % 60}s'})

class Marca:
    def __init__(self, grupo, i, on): self.grupo, self.i, self.on = grupo, i, on
class Pon:
    def __init__(self, grupo, i): self.grupo, self.i = grupo, i

def celda(x):
    no = bool(re.match(r'^(No|—)', x)); return {'txt': x, 'si': not no, 'no': no}

ctx = {
    'temas': [{'nombre': x['nombre'], 'color': x['color'], 'on': Marca('tema', i, True), 'off': Marca('tema', i, False), 'pick': Pon('tema', i)} for i, x in enumerate(T)],
    'segmentos': [{**g, 'on': Marca('seg', i, True), 'off': Marca('seg', i, False), 'pick': Pon('seg', i)} for i, g in enumerate(S)],
    'st0': Marca('seg', 0, True), 'st1': Marca('seg', 1, True), 'st2': Marca('seg', 2, True),
    'fuentes': [{'cifra': x['cifra'], 'on': Marca('fu', i, True), 'off': Marca('fu', i, False), 'pick': Pon('fu', i)} for i, x in enumerate(F)],
    'fuall': [{**x, 'on': Marca('fu', i, True)} for i, x in enumerate(F)],
    'filas': [{'que': f['que'], 'a': celda(f['a']), 'b': celda(f['b']), 'c': celda(f['c'])} for f in FILAS],
    'datos': datos,
    'true': True, 'false': False,
}

def kebab(k): return re.sub(r'([A-Z])', lambda m: '-' + m.group(1).lower(), k)

def look(path, c):
    path = path.strip()
    if path.startswith('t.'):
        k = path[2:]
        return f'var(--l-{kebab(k)})'
    if path == 'seg_url':
        return ''.join(f'<span data-on="seg:{i}">{g["url"]}</span>' for i, g in enumerate(S))
    v = c
    for p in path.split('.'):
        v = v[p] if isinstance(v, dict) else c[p] if v is c else None
        if v is None: raise KeyError(path)
    return v

# ---------- plantilla: <sc-for> y <sc-if> ----------
body = s[s.find('</helmet>') + len('</helmet>'): s.find('</x-dc>')]
body = body.replace('url(#{{ t.hid }})', '__RELLENO__')
# la tarjeta de la fuente se repite una vez por cifra
i0 = body.find('<div style="position:relative;background:#fff;border-radius:30px;box-shadow:0 30px 60px rgba(14,16,32,.12);overflow:hidden">')
assert i0 > 0
# fin del div: contar aperturas
def fin_div(txt, i):
    n = 0
    for m in re.finditer(r'<div\b|</div>', txt[i:]):
        n += 1 if m.group(0) == '<div' else -1
        if n == 0: return i + m.end()
    raise ValueError
i1 = fin_div(body, i0)
body = body[:i0] + '<sc-for list="{{ fuall }}" as="fu"><sc-if value="{{ fu.on }}">' + body[i0:i1] + '</sc-if></sc-for>' + body[i1:]

TOK = re.compile(r'<sc-(for|if)\b([^>]*)>|</sc-(for|if)>')

def parse(txt, i=0, cierre=None):
    nodos = []; j = i
    while True:
        m = TOK.search(txt, j)
        if not m:
            nodos.append(txt[j:]); return nodos, len(txt)
        nodos.append(txt[j:m.start()])
        if m.group(3):
            assert m.group(3) == cierre, (m.group(3), cierre)
            return nodos, m.end()
        tipo, attrs = m.group(1), m.group(2)
        hijos, j = parse(txt, m.end(), tipo)
        nodos.append((tipo, dict(re.findall(r'([\w-]+)="([^"]*)"', attrs)), hijos))

arbol, _ = parse(body)

def poner_atributo(html, attr):
    m = re.match(r'(\s*)<([a-zA-Z][\w-]*)', html)
    if not m:
        return f'<span {attr} style="display:contents">{html}</span>'
    return html[:m.end()] + ' ' + attr + html[m.end():]

def subst(txt, c):
    def r(m):
        v = look(m.group(1), c)
        if isinstance(v, Pon): return f'__PON__{v.grupo}:{v.i}__'
        if isinstance(v, bool): return 'true' if v else 'false'
        return str(v)
    return re.sub(r'\{\{\s*([^}]+?)\s*\}\}', r, txt)

def render(nodos, c):
    out = []
    for n in nodos:
        if isinstance(n, str): out.append(subst(n, c)); continue
        tipo, attrs, hijos = n
        if tipo == 'for':
            lista = look(re.sub(r'[{}\s]', '', attrs['list']), c)
            for it in lista:
                out.append(render(hijos, {**c, attrs['as']: it}))
        else:
            v = look(re.sub(r'[{}\s]', '', attrs['value']), c)
            if isinstance(v, Marca):
                out.append(poner_atributo(render(hijos, c), f'data-{"on" if v.on else "off"}="{v.grupo}:{v.i}"'))
            elif v:
                out.append(render(hijos, c))
    return ''.join(out)

html = render(arbol, ctx)

# ---------- ajustes para la web ----------
html = re.sub(r'<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="hg-verde".*?</defs></svg>', '', html, count=1, flags=re.S)
html = html.replace('fill="__RELLENO__"', 'style="fill:var(--hz-relleno)"')
assert '__RELLENO__' not in html
html = re.sub(r'onClick="__PON__(\w+):(\d)__"', r'data-pon="\1:\2"', html)
assert '__PON__' not in html and '{{' not in html
html = html.replace("'Hind Madurai'", 'var(--fuente-texto)').replace("'Geist Mono'", 'var(--fuente-mono)')

# atributos SVG con variables: a style
def mover(tag):
    t = tag.group(0)
    movidos = re.findall(r'\s(fill|stroke|stop-color)="(var\([^"]*\))"', t)
    if not movidos: return t
    t = re.sub(r'\s(fill|stroke|stop-color)="var\([^"]*\)"', '', t)
    extra = ';'.join(f'{k}:{v}' for k, v in movidos)
    if ' style="' in t: return t.replace(' style="', f' style="{extra};', 1)
    return re.sub(r'(/?>)$', f' style="{extra}"\\1', t)
html = re.sub(r'<[a-zA-Z][^<>]*>', mover, html)

# raíz
html = html.replace('<div style="width:1440px;box-sizing:border-box;background:var(--l-fondo);font-family:var(--fuente-texto),system-ui,sans-serif;color:#0e1020;overflow:hidden">',
                    '<div class="landing-raiz">', 1)
assert 'landing-raiz' in html

# el seto del inicio llega hasta el borde en pantallas anchas (si el lienzo lo tiene; el cohete ya lleva los setos reflejados)
m = re.search(r'(<svg class="seto hz"[^>]*?)style="([^"]*)">(.*?)</svg>', html, re.S)
if m:
    dentro = m.group(3)
    html = html[:m.start()] + f'{m.group(1)}style="{m.group(2)};overflow:visible"><g transform="translate(-1440 0)">{dentro}</g>{dentro}<g transform="translate(1440 0)">{dentro}</g></svg>' + html[m.end():]
html = html.replace('<section style="position:relative;padding:0 64px;overflow:hidden;background:var(--l-hero);color:#fff">',
                    '<section style="position:relative;padding:0 64px;background:var(--l-hero);color:#fff">', 1)

# secciones con id
ids = ['inicio', 'para-ti', 'como-funciona', 'permisos', 'seguridad', 'fondos', 'movil', 'informe', 'funciones', 'asistentes', 'noche', 'entidades', 'demo']
k = iter(ids)
html = re.sub(r'<section\b', lambda m: f'<section id="{next(k)}"', html)

# botones y enlaces
BOTON = re.compile(r'<button([^>]*)>(Pruébalo con tus datos|Ver cómo funciona)</button>')
html = BOTON.sub(lambda m: f'<a href="{"/empezar" if m.group(2) == "Pruébalo con tus datos" else "#como-funciona"}"{m.group(1)}>{m.group(2)}</a>'.replace('cursor:pointer', 'cursor:pointer;text-decoration:none;display:inline-block'), html)
html = html.replace('<span style="font-size:15px;font-weight:600">Entrar</span>', '<a href="/empezar" data-entrar style="font-size:15px;font-weight:600;text-decoration:none">Entrar</a>', 1)
for txt, href in [('Subir mis datos', '/empezar'), ('Ver un ejemplo', '/entrar'), ('Conectarlo a tu asistente', '#asistentes')]:
    html, n = re.subn(r'<span style="([^"]*)">%s</span>' % txt, lambda m: f'<a href="{href}" style="{m.group(1)};text-decoration:none;color:inherit">{txt}</a>', html)
    assert n == 1, txt
NAV = {'Para ti': ('#para-ti', 'seg:0'), 'Para gestoras': ('#para-ti', 'seg:2'), 'Para entidades': ('#entidades', None), 'Cómo funciona': ('#como-funciona', None), 'Seguridad': ('#seguridad', None)}
for txt, (href, pon) in NAV.items():
    html, n = re.subn(r'<span>%s</span>' % txt, f'<a href="{href}"{f" data-pon={chr(34)}{pon}{chr(34)}" if pon else ""} style="text-decoration:none">{txt}</a>', html, count=1)
    assert n == 1, txt

# ---------- CSS ----------
helmet = s[s.find('<helmet>'):s.find('</helmet>')]
css = '\n'.join(re.findall(r'<style>(.*?)</style>', helmet, re.S))
css = css.replace("'Hind Madurai'", 'var(--fuente-texto)').replace("'Geist Mono'", 'var(--fuente-mono)')
anims = sorted(set(re.findall(r'@keyframes\s+([\w-]+)', css)), key=len, reverse=True)

def renombrar_anim(txt):
    def r(m):
        v = m.group(2)
        for a in anims:
            v = re.sub(r'(?<![\w-])%s(?![\w-])' % re.escape(a), 'l-' + a, v)
        return m.group(1) + v
    return re.sub(r'(animation(?:-name)?\s*:\s*)([^;"}]+)', r, txt)
css = re.sub(r'@keyframes\s+([\w-]+)', lambda m: '@keyframes l-' + m.group(1), css)
css = renombrar_anim(css)
html = renombrar_anim(html)

def ambito(css):
    out = []; i = 0
    while i < len(css):
        m = re.compile(r'\s*([^{}]+)\{').match(css, i)
        if not m: break
        sel = m.group(1).strip()
        # bloque
        n = 1; j = m.end()
        while n:
            if css[j] == '{': n += 1
            elif css[j] == '}': n -= 1
            j += 1
        cuerpo = css[m.end():j - 1]
        if sel.startswith('@keyframes'):
            out.append(f'{sel}{{{cuerpo}}}')
        elif sel.startswith('@media'):
            out.append(f'{sel}{{{ambito(cuerpo)}}}')
        elif sel == 'body':
            pass
        else:
            sels = ', '.join('.landing ' + x.strip() for x in sel.split(','))
            out.append(f'{sels}{{{cuerpo}}}')
        i = j
    return '\n'.join(out)
css = ambito(css)

def vars_tema(t):
    return ';'.join(f'--l-{kebab(k)}:{v}' for k, v in t.items() if k not in ('nombre', 'hid'))
mostrar = []
for g in ('seg', 'fu'):
    for i in range(3):
        mostrar.append(f'.landing:not([data-{g}="{i}"]) [data-on="{g}:{i}"], .landing[data-{g}="{i}"] [data-off="{g}:{i}"]')
# el tema va en <html data-tema>: el primero (verde) es el de siempre, sin atributo; los demás, por su nombre
TEMAS_WEB = ['verde', 'naranja', 'gptadvisor']
assert len(T) == len(TEMAS_WEB)
otros = TEMAS_WEB[1:]
def es_tema(i):
    return 'html' + ''.join(f':not([data-tema="{x}"])' for x in otros) if i == 0 else f'html[data-tema="{TEMAS_WEB[i]}"]'
def no_es_tema(i):
    return [f'html[data-tema="{x}"]' for x in otros] if i == 0 else [f'html:not([data-tema="{TEMAS_WEB[i]}"])']
for i in range(len(TEMAS_WEB)):
    mostrar.append(', '.join(f'{h} .landing [data-on="tema:{i}"]' for h in no_es_tema(i)))
    mostrar.append(f'{es_tema(i)} .landing [data-off="tema:{i}"]')

cabecera = f"""/* Portada de Hedge (decisión 49). Generada desde el lienzo del diseño: cada regla va con ámbito .landing
   y las animaciones llevan el prefijo l- para no chocar con las de la app. */
.landing {{{vars_tema(T[0])};background:var(--l-fondo);font-family:var(--fuente-texto),system-ui,sans-serif;color:#0e1020;overflow-x:clip}}
{chr(10).join(f'html[data-tema="{TEMAS_WEB[i]}"] .landing {{{vars_tema(T[i])}}}' for i in range(1, len(T)))}
.landing-raiz {{width:100%;max-width:1440px;margin:0 auto;box-sizing:border-box;overflow:hidden;background:var(--l-fondo)}}
.landing a {{color:inherit}}
.landing [data-pon] {{cursor:pointer}}
{', '.join(mostrar)} {{display:none!important}}
"""
(OUT / 'landing.css').write_text(cabecera + css + '\n')

ts = '/* Generado desde el lienzo del diseño (Portada): no lo edites a mano: cambia docs/diseno/portada.dc.html y pasa python3 scripts/portada-desde-lienzo.py. */\n' \
     f'export const HTML_PORTADA = {json.dumps(html, ensure_ascii=False)};\n'
(OUT / 'contenido.ts').write_text(ts)
print('html', len(html), 'css', len(css), 'anims', anims)

# ---------- pantallas más pequeñas ----------
# Entre 900 y 1440 px la portada se ve igual que en el lienzo, a escala (zoom por tramos de 20 px).
pasos = []
for w in range(900, 1440, 20):
    k = (w - 16) / 1440
    pasos.append(f'@media (min-width:{w}px) and (max-width:{w + 19}px){{.landing-raiz{{zoom:{k:.4f}}}}}')
RESPONSIVO = """
.landing-raiz{width:1440px;max-width:none;overflow:visible}
@media (max-width:1439px){.landing-raiz{margin:0}}
/* El margen de la cabecera se queda dentro del cielo: si no, se cuela hasta el body y deja una franja clara arriba. */
.landing #inicio{display:flow-root}
/* En pantallas anchas, los fondos de cada sección llegan hasta el borde. */
.landing section[style*="background:var(--l-hero)"]{box-shadow:0 0 0 100vmax var(--l-hero);clip-path:inset(0 -100vmax)}
.landing section[style*="background:#fff"]{box-shadow:0 0 0 100vmax #fff;clip-path:inset(0 -100vmax)}
.landing footer{box-shadow:0 0 0 100vmax #0e1020;clip-path:inset(0 -100vmax)}
""" + '\n'.join(pasos) + """
@media (max-width:899px){
  .landing-raiz{width:100%}
  .landing section,.landing footer{padding-left:20px!important;padding-right:20px!important}
  .landing section{padding-top:64px!important;padding-bottom:56px!important}
  .landing #inicio{padding-top:0!important;padding-bottom:0!important}
  .landing h1{font-size:46px!important;letter-spacing:-1.6px!important;line-height:1.02!important}
  .landing h2{font-size:36px!important;letter-spacing:-1.2px!important;line-height:1.05!important}
  .landing section p{font-size:17px!important}
  .landing [style*="grid-template-columns"]{grid-template-columns:minmax(0,1fr)!important}
  .landing [style*="width:1440px"],.landing [style*="max-width"]{max-width:100%!important}
  .landing section [style*="display:flex"]:not(.tel2 *,.tel3 *,nav,nav *){flex-wrap:wrap}
  .landing [style*="justify-content:space-between;align-items:flex-end"]{flex-direction:column;align-items:flex-start!important;gap:16px!important}
  /* cabecera */
  .landing nav{gap:10px!important;padding:0 8px 0 12px!important;margin-top:12px!important;height:58px!important}
  .landing nav > div:nth-child(2),.landing nav > a[data-entrar]{display:none!important}
  .landing nav > div:first-child span{font-size:24px!important}
  .landing nav > div:first-child svg{width:34px;height:33px}
  .landing nav > div:nth-child(4) button{font-size:0!important;padding:7px!important;gap:0!important}
  .landing nav > a:last-child{padding:9px 14px!important;font-size:14px!important;white-space:nowrap}
  /* inicio: el titular, la barra y debajo el horizonte con la luna; los nombres del fondo, la mitad de las filas */
  .landing #inicio a{white-space:nowrap}
  .landing #inicio .k-titular{height:auto!important;padding:44px 0 250px!important}
  .landing #inicio .k-titular > .mono{font-size:11px!important}
  .landing #inicio .k-titular > div:has(.k-barra){width:100%;margin-top:26px!important}
  .landing #inicio .k-barra{width:100%!important;height:60px!important;gap:10px!important;padding:0 6px 0 18px!important}
  .landing #inicio .k-barra > div{font-size:14px!important;height:20px!important;overflow:hidden}
  .landing #inicio .k-barra > span:first-of-type{height:18px!important;flex:none}
  .landing #inicio .k-barra > span:last-child{font-size:13px!important;padding:10px 14px!important}
  .landing #inicio .k-barra > svg{display:none}
  .landing #inicio .k-titular > p{font-size:15px!important;max-width:320px}
  .landing #inicio .k-cinta{font-size:12px!important}
  .landing #inicio .k-cinta:nth-child(even){display:none}
  .landing #inicio .k-cintas{-webkit-mask-image:linear-gradient(#000,rgba(0,0,0,.35) 30%,rgba(0,0,0,.35) 70%,#000);mask-image:linear-gradient(#000,rgba(0,0,0,.35) 30%,rgba(0,0,0,.35) 70%,#000)}
  .landing #inicio .k-horizonte{width:170%!important;height:auto!important;left:-66%!important}
  /* el escaparate de cada tipo de cliente */
  .landing #para-ti [style*="height:640px"]{height:auto!important;padding:14px!important}
  .landing #para-ti .tel{margin:0 auto}
  /* las maquetas de la demo: una columna, primero la conversación, y sin lo que no cabe */
  .landing .mk-dos{height:auto!important}
  .landing .mk-dos > .mk-chat{order:-1}
  .landing .mk-col{-webkit-mask-image:none;mask-image:none;overflow:visible}
  .landing .mk-chat-cab{padding:12px 14px;gap:10px}
  .landing .mk-chat-cab em,.landing .mk-chat-cab .mk-ico,.landing .mk-chat-cab .mk-bot{display:none}
  .landing .mk-cuerpo{padding:16px;font-size:15px}
  .landing .mk-cuerpo p,.landing .mk-gesto > span{font-size:15px!important}
  .landing .mk-pie{padding:10px 12px 12px}
  .landing .mk-num{font-size:34px!important}
  .landing .mk-mot{grid-template-columns:minmax(0,1fr);gap:4px}
  .landing .mk-toggle{display:none}
  .landing .mk-rep{margin-left:0!important}
  /* la tabla de permisos se desliza de lado */
  .landing #permisos [style*="border-radius:28px;box-shadow:0 0 0 1px #ececf4;overflow:hidden"]{overflow-x:auto!important;margin-left:-20px!important;margin-right:-20px!important;border-radius:0!important}
  .landing #permisos [style*="grid-template-columns:minmax(0,1.6fr)"]{grid-template-columns:200px repeat(3,170px)!important;width:max-content}
  .landing #permisos [style*="grid-template-columns:minmax(0,1.6fr)"] > div:first-child{position:sticky;left:0;z-index:1;background:#fff;box-shadow:1px 0 0 #ececf4}
  .landing #permisos [style*="grid-template-columns:minmax(0,1.6fr)"][style*="background:#f6f6fa"] > div:first-child{background:#f6f6fa}
  .landing #demo [style*="display:flex"]{justify-content:center}
  /* la ficha de un fondo: primero el texto, después la conversación */
  .landing #fondos > .fz-chat{order:2}
  .landing #fondos [style*="grid-template-columns:repeat(2"]{grid-template-columns:minmax(0,1fr)!important}
  /* la noche: el panel arriba, quieto, y los pasos pasan por debajo */
  .landing .noche-rejilla{display:flex!important;flex-direction:column;margin-top:40px!important}
  .landing .noche-panel{order:-1;top:76px;height:330px;z-index:2;margin-bottom:28px}
  .landing .noche-capa{padding:22px 22px;gap:6px}
  .landing .nc-grande{font-size:26px}
  .landing .nc-fila{padding:8px 0;font-size:15px}
  .landing .nc-txt,.landing .nc-lista{font-size:15px!important}
  .landing .noche-capa .nc-pie{font-size:13px!important}
  .landing .noche-paso{min-height:300px}
  .landing .noche-paso b{font-size:26px}
  .landing .noche-paso p{font-size:16px!important}
  /* las cifras que cuentan, de dos en dos */
  .landing .cuentas{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}
  .landing .cuentas > div{padding:18px}
  .landing .cuentas b{font-size:36px}
  /* el informe */
  .landing #informe > div:first-child{zoom:.6;height:560px}
  /* los móviles: un carrusel que se desliza */
  .landing .escena{height:auto!important;perspective:none!important;display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;margin:28px -20px 0!important;padding:8px 20px 28px;scrollbar-width:none}
  .landing .escena::-webkit-scrollbar{display:none}
  .landing .escena .m-pos{position:static!important;flex:none;width:auto!important;height:auto!important;transform:none!important;scroll-snap-align:center}
  .landing .escena .m-flota{animation:none!important;transform:none!important}
  .landing .escena .tel3{zoom:.72}
  .landing .escena .cristal{display:none!important}
}
@media (max-width:520px){
  .landing #inicio{padding-left:14px!important;padding-right:14px!important}
  .landing nav{gap:6px!important;padding:0 6px 0 10px!important;height:52px!important}
  .landing nav > div:first-child{gap:6px!important}
  .landing nav > div:first-child svg{width:28px;height:27px}
  .landing nav > div:first-child span{font-size:20px!important}
  .landing nav > div:nth-child(4){padding:3px!important;gap:2px!important}
  .landing nav > div:nth-child(4) button{padding:5px!important}
  .landing nav > a:last-child{padding:8px 11px!important;font-size:12px!important}
}
"""
with open(OUT / 'landing.css', 'a') as f:
    f.write(RESPONSIVO)
