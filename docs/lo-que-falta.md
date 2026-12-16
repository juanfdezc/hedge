# Lo que falta, por fases

Estado a 16/12/2026. Producción va con Claude real (Opus 5.5 + enrutador Haiku 5.5 + voz con Gemini Transcribe en la UE) y la base con sus 13 migraciones; la entrega es el 17/12 a las 23:59.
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

## Fase B · Probarlo como lo probará GPTadvisor · **hecha**

Probado en claude.ai y ChatGPT por OAuth, y en la web publicada (cliente y gestora). Lo que salió se cerró en producción:
`comprobar_cifras` para asistentes sin sesión persistente (`sesiones`), cabeceras de pantallas sin argumento `cliente`
cuando la voz es de cliente, y las herramientas sin `strict` (la API limita a 20 y Hedge tiene 46).

## Fase C · Claude de verdad en la web · **en producción**

En marcha en `hedge-web`: crédito en Anthropic, `anthropic-api-key` y `gemini-api-key` en Secret Manager, enrutador Haiku
encendido, voz real en la UE y tope de gasto diario (`FARO_TOPE_USD_DIA`).

- Pendiente opcional antes de entregar: lanzar `pnpm evals --agente --real`, `pnpm ataque --real` y `pnpm lunes --real` si
  se quiere guardar los informes con modelos de verdad en `evals/resultados/`.

## Fase D · Pulir lo que se nota · **hecha**

Código, sin gastar. Las capturas, el recordatorio de las cifras del MCP y los ataques, en producción (decisión 99). Las
pantallas de la reunión y el acta y la cesión que se renueva (decisión 101), también en producción. Si Haiku ya pone todas las referencias solo se sabe con `pnpm evals:claude-code --real` (tu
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
