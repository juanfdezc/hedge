# Lo que falta, por fases

Estado a 15/12/2026 por la noche. Producción va con la imagen `37a7326` y la base con sus 12 migraciones; la entrega es el 17/12 a las 23:59.
Cada fase dice qué hace falta para empezarla y cuándo está terminada.

## Fase A · Cerrar lo de hoy · **hecha**

Desplegada (decisiones 97 a 100). Solo queda una comprobación, que va con la fase B: que la pantalla de Lucía en claude.ai
no enseñe ninguna fuente.

- Las pantallas del MCP sin la fuente para el cliente (la gestora la sigue viendo).
- Las láminas de la arquitectura cuadradas y la lámina nueva de la base.
- El endurecimiento de las instrucciones del MCP (lo que salió al probarlo con Claude Code).

**Para empezar:** nada; está hecho en local.
**Para terminar:** tu sí para subir a `main` y desplegar (GitHub → «Desplegar»).
**Terminada cuando:** la prueba de humo pasa en producción y la pantalla de Lucía en claude.ai no enseña ninguna fuente.

## Fase B · Probarlo como lo probará GPTadvisor

Lo haces tú, con tu suscripción de Claude: no gasta API.

- claude.ai y Claude Desktop: conectar Hedge por OAuth (pegar la dirección del MCP), preguntar como Lucía y como Marta R.
  y mirar las seis pantallas (cartera, evolución, costes y el acta; de la gestora, «Tu semana» y la reunión).
- ChatGPT: la conexión por OAuth (solo admite OAuth).
- La web publicada, en ordenador y en el móvil: «Ver un ejemplo» y «Pruébalo con tus datos» con un extracto inventado.
- Opcional: `pnpm conformidad --acta` con el acta de una sesión de verdad, para calificar al asistente.

**Para empezar:** la fase A desplegada.
**Terminada cuando:** cada cosa que falle está apuntada (o arreglada) y las capturas del README salen de esas pruebas.

## Fase C · Claude de verdad en la web

Gasta. Lo lanzas tú.

- Crédito en la API de Anthropic y el secreto `anthropic-api-key` en Secret Manager (lo pones tú).
- Encender el enrutador (`FARO_ENRUTADOR`) en `hedge-web` y volver a desplegar.
- `pnpm evals --agente --real` con Opus y con Sonnet (de 4 $ a 8 $ cada uno), `pnpm ataque --real` (de 2 $ a 3 $),
  `pnpm evals --enrutador --real` y `pnpm lunes --real` (céntimos).
- Ajustar el prompt con lo que salga y subir `VERSION_PROMPT`.

**Para empezar:** el crédito en la API.
**Terminada cuando:** las preguntas libres de la web contestan con el modelo, sin bloqueos, y los informes de
`evals/resultados/` están al día con modelos de verdad.

## Fase D · Pulir lo que se nota · **hecha**

Código, sin gastar. Las capturas, el recordatorio de las cifras del MCP y los ataques, en producción (decisión 99). Las
pantallas de la reunión y el acta y la cesión que se renueva, en `feat/pantallas-reunion` (decisión 101): falta tu sí
para fusionar y desplegar. Si Haiku ya pone todas las referencias solo se sabe con `pnpm evals:claude-code --real` (tu
suscripción).

- Con Haiku, la gestora por MCP a veces deja una referencia sin poner: reforzar las instrucciones o rechazarlo en
  `comprobar_cifras`.
- Las capturas de la web del README: en la de la gestora el botón «Escribir» sale cortado, y en la del cliente, el chat.
- `pnpm ataque` aún no conoce el acta, el enlace compartido, las entidades ni «Compartir con tu cliente»: añadir ataques.
- Pantallas de la gestora para la reunión y el acta.
- Renovar la cesión de una conversación mientras se responde (hoy, una instancia caída la deja ocupada hasta 5 minutos).

**Para empezar:** nada.
**Terminada cuando:** cada punto tiene su test y está desplegado.

## Fase E · La entrega

- El README final, con las capturas de la fase B.
- El vídeo de unos 3 minutos: la web (cliente y gestora), Hedge desde Claude con las pantallas y el recibo de una cifra.
- Acceso al repo para GPTadvisor: invitarles como colaboradores (el repo sigue privado) o hacerlo público.
- El correo de entrega antes del 17/12 a las 23:59, con la web, el repo y cómo conectar el MCP.

**Para empezar:** las fases A y B; la C si hay crédito a tiempo (si no, se dice en el correo).
**Terminada cuando:** el correo está enviado (lo envías tú).

## Después de la entrega

- Preproducción (un segundo proyecto, o una rama de Supabase).
- PDF escaneados (sin texto) y las secciones que no son posiciones en los informes de otros bancos.
- El calendario de verdad de la gestora (Microsoft Graph o Google Calendar), con las credenciales de la entidad.
- Lo que llega por la carpeta de la entidad, también en los espacios ya abiertos.
- Botones con efecto en las pantallas del MCP (pedir cita), pasando por el guardián.
