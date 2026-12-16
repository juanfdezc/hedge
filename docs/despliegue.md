# Desplegar Hedge en Google Cloud

La fase 7 de [`plataforma.md`](plataforma.md) (§13 y §14), paso a paso. Proyecto `hedge-517803`, región Fráncfort (`europe-west3`), junto a la base de Supabase (`eu-central-1`). Por ahora, local y producción; preproducción, después (D7).

**Quién hace qué.** Las claves las pones tú y el código nunca las lee ni las escribe. Cada paso en tu proyecto de Supabase lleva tu sí. Lo que cuesta dinero al estar en marcha (los servicios de Cloud Run) se crea con tu sí.

## 1. Lo que ya está (15/12)

| Pieza | Qué es |
|---|---|
| APIs | Cloud Run, Artifact Registry, Cloud Build, Secret Manager, IAM |
| `europe-west3-docker.pkg.dev/hedge-517803/hedge` | El registro de imágenes |
| `gs://hedge-517803-construir` | Lo que sube Cloud Build para construir; se borra a los 7 días |
| `hedge-web@…` | La cuenta de la web: leerá sus secretos |
| `hedge-trabajo@…` | La del trabajador: sus secretos y llamar a la ingesta |
| `hedge-ingesta@…` | La de la ingesta: **ningún permiso**, ni secretos |
| `hedge-construir@…` | La que construye: escribe en el registro, en su cubo y en los registros de Cloud Logging |

La imagen se construye en Cloud Build, en Fráncfort, para `linux/amd64` (este ordenador es ARM), con [`cloudbuild.yaml`](../cloudbuild.yaml); los registros van a Cloud Logging:

```bash
gcloud builds submit --region=europe-west3 --config=cloudbuild.yaml --substitutions=_ETIQUETA=$(git rev-parse --short HEAD) \
  --service-account=projects/hedge-517803/serviceAccounts/hedge-construir@hedge-517803.iam.gserviceaccount.com \
  --gcs-source-staging-dir=gs://hedge-517803-construir/fuente .
```

Lo aprendido: la cuenta que construye necesita el cubo entero (`storage.admin`, solo sobre ese cubo; con `objectAdmin` Cloud Build dice «invalid bucket»), y una sustitución que usa `${PROJECT_ID}` necesita `dynamicSubstitutions`.

## 2. Las claves (tú)

Cada una con `gcloud secrets create` y el valor por la entrada estándar, para que no quede en el historial de la terminal. Por ejemplo:

```bash
printf '%s' "$(openssl rand -base64 48)" | gcloud secrets create faro-sesion-secreto --data-file=- --replication-policy=user-managed --locations=europe-west3
```

| Secreto | Qué lleva | Quién lo lee |
|---|---|---|
| `faro-sesion-secreto` | 48 bytes al azar (la orden de arriba) | web |
| `anthropic-api-key` | Tu clave de la API de Anthropic | web y trabajador |
| `faro-base-url-app` | `postgres://faro_app.<ref>:<contraseña>@<repartidor>:6543/postgres` | web y trabajador |
| `faro-base-url` | La conexión de servicio (`postgres.<ref>`), para el trabajador: escribe lo que llega | trabajador |
| `supabase-service-role-key` | La clave de servicio, para Storage (los originales) | web y trabajador |
| `gemini-api-key` (no hace falta) | La voz va por Vertex con la cuenta de la web (16/12): `hedge-web` tiene `roles/aiplatform.user` y las variables `FARO_VOZ_PROYECTO=hedge-517803` y `FARO_VOZ_REGION=eu` | — |

Para pegar un valor que ya tienes: `gcloud secrets create <nombre> --data-file=- --replication-policy=user-managed --locations=europe-west3` y pégalo; termina con Ctrl-D.

**Hecho el 15/12:** `faro-sesion-secreto`, `faro-base-url`, `faro-base-url-app` y `supabase-service-role-key`, en `europe-west3`. La web lee los suyos (sesión, `faro-base-url-app` y Storage); el trabajador, los suyos (`faro-base-url`, `faro-base-url-app` y Storage); la ingesta, ninguno. Falta `anthropic-api-key`: se pone cuando haya crédito en la API (sin ella, la web avisa de que el asistente no está conectado y el enrutador va apagado), y entonces se da acceso a la web y al trabajador.

Una contraseña con símbolos (`@`, `#`, `/`, `%`…) se escribe codificada dentro de la dirección (`@` → `%40`): si no, la dirección no se lee.

## 3. Supabase (con tu sí en cada paso)

**Hecho el 15/12**, con su sí a las cuatro: las dos migraciones, vaciar lo del 12/12, la contraseña de `faro_app` (la puso él) y sembrar. Se siembra y se comprueba con el trabajo de Cloud Run `hedge-base` (la imagen con el arranque `base`, como `hedge-trabajo`, con sus claves de Secret Manager):

```bash
gcloud run jobs execute hedge-base --region=europe-west3 --args=base,sembrar,--en-esa-base --wait
gcloud run jobs execute hedge-base --region=europe-west3 --args=base,comprobar --wait
```

`base comprobar` solo lee: entra como `faro_app`, mira las barreras y que la cartera de Lucía valga 28.910,04 € y lee un original de Storage.


1. Aplicar las dos migraciones nuevas, `espacios_de_visitante` y `accesos_por_persona`. No borran nada.
2. Vaciar lo cargado el 12/12. **Es un borrado.**
3. Darle contraseña a `faro_app` (la pones tú, en el editor SQL de Supabase): `alter role faro_app login password '…';`
4. Sembrar la demo, con los originales en Storage (en el cubo privado `originales`).

## 4. Los servicios (con tu sí, porque cuestan)

| Servicio | Arranque | Acceso | Instancias |
|---|---|---|---|
| `hedge-web` | `web` | Público (es la web) | De 0 a 4; con 1 siempre viva no hay que esperar al primer arranque |
| `hedge-ingesta` | `ingesta` | Solo `hedge-trabajo` (sin acceso público) | De 0 a 2 |
| `hedge-trabajo` | `trabajo` | Nadie: no recibe peticiones | Una, siempre viva y con CPU siempre (la cola y la caducidad) |

Las variables de la web: `FARO_DATOS=postgres`, `FARO_ORIGINALES=storage`, `SUPABASE_URL`, `FARO_URL_PUBLICA` (su dirección) y los secretos de arriba. Las del trabajador, además, `FARO_INGESTA_URL` (la de `hedge-ingesta`). La ingesta, ninguna.

**Hecho el 15/12**, con la imagen `9d416c8`. La web: https://hedge-web-967414239596.europe-west3.run.app (una instancia siempre viva, de 1 a 4, 2 GiB, `--cpu-boost`). El trabajador, con `--no-cpu-throttling` y `FARO_INGESTA_URL=https://hedge-ingesta-967414239596.europe-west3.run.app`. La ingesta, con `roles/run.invoker` solo para `hedge-trabajo`. Sin clave de Anthropic, la web va con `FARO_ENRUTADOR=no`: cuando haya clave, se crea `anthropic-api-key`, se da acceso a las dos cuentas, se añade como `ANTHROPIC_API_KEY` y se quita `FARO_ENRUTADOR`.

Para cambiar de imagen: construirla (arriba) y `gcloud run services update <servicio> --region=europe-west3 --image=europe-west3-docker.pkg.dev/hedge-517803/hedge/hedge:<etiqueta>` en los tres.

**La prueba de humo** (`pnpm humo --url <web>`, `evals/humo.ts`): la salud de la web y la conformidad entera de su MCP con tokens que nadie ve. Abre un espacio de visitante de una hora, crea un token de un día para Lucía, el Cliente B, Diego y Pablo (a este lo pausa su gestora, para probar la pausa), y al acabar los retira. Desplegada, es el trabajo `hedge-humo` (cuenta `hedge-trabajo`, solo con `faro-base-url-app`):

```bash
gcloud run jobs execute hedge-humo --region=europe-west3 --wait
```

El 15/12 contra la web pública: 42 pasan, 0 fallan y el aviso de siempre (más de 20 herramientas para ChatGPT). Al cambiar de imagen, también `gcloud run jobs update hedge-humo --image=…`.

Antes de abrirla: `/api/listo` en verde, `pnpm conformidad --url <web>/api/mcp` con un token de `/conectar`, y una vuelta por la web.

## 4b. Conectar un asistente con OAuth (D4, decisión 92)

Para que ChatGPT, Claude o cualquier asistente entre en Hedge pegando la dirección del MCP, sin copiar un token. El código está desplegado desde la imagen `c5295d0`; mientras no hagas esto, `/oauth/consentir` dice que use un token de «Tu asistente».

**En Supabase (tú), en el proyecto `faro`, Authentication:**
1. **OAuth Server:** enciéndelo. *Authorization path:* `https://hedge-web-967414239596.europe-west3.run.app/oauth/consentir`. Enciende *Dynamic client registration* (los asistentes se registran solos).
2. **Sign In / Providers → Allow anonymous sign-ins:** encendido. Hedge crea un usuario anónimo por permiso; no puede entrar en nada más (la web nunca habla con Supabase desde el navegador).
3. Si hace falta, **Rate Limits → anonymous sign-ins:** súbelo (30 a la hora por IP; todas las altas salen de Cloud Run).

**Después, en la web (lo hago yo con tu sí, o tú):**

```bash
gcloud run services update hedge-web --region=europe-west3 --update-env-vars=FARO_OAUTH_EMISOR=https://pswydxouhvhwcqmhcegt.supabase.co/auth/v1
```

**Comprobar:** `/.well-known/oauth-protected-resource/api/mcp` da el emisor; `/api/mcp` sin token da 401 con `resource_metadata`. En Claude (Ajustes → Conectores → añadir uno personalizado) o en ChatGPT (modo desarrollador), la dirección `https://hedge-web-967414239596.europe-west3.run.app/api/mcp`: te lleva a elegir quién eres, «Permitir», y vuelve al asistente. El permiso aparece en «Tu asistente» de esa persona y se retira allí.

## 5. GitHub: pruebas, desplegar, vigía y copias (15/12, decisión 96)

GitHub entra en Google Cloud sin claves guardadas (Workload Identity Federation): el grupo `github` y su proveedor `faro` solo aceptan tokens del repositorio `juanfdezc/hedge` (por su número, `1493859880`, que no cambia si se renombra), y la cuenta `hedge-desplegar` solo los de la rama `main`. Puede construir, actualizar los servicios, lanzar la prueba de humo y leer las copias; nada más.

- **Pruebas** (`.github/workflows/pruebas.yml`), en cada cambio de `main` y en cada PR (no en cada rama: subir la rama y `main` con el mismo commit las pasaba dos veces). En `main`, a la vez que los tests, construye la imagen de ese commit (trabajo «Imagen»), sin publicarla. Los tests van repartidos en dos máquinas a la vez, y las barreras con los tipos y el lint. Además: tipos (raíz y web), lint y todos los tests, también los de la base, con el mismo Postgres de Supabase al lado (`FARO_BASE_OBLIGATORIA=si`: sin base, fallan en lugar de saltarse). Las barreras y los ataques, en un paso aparte.
- **Desplegar** (`desplegar.yml`), solo a mano (Actions → Desplegar → Run workflow) y solo desde `main`: comprueba que las pruebas de ese commit pasaron, usa la imagen que ya construyó «Pruebas» (o la construye si falta), actualiza los tres servicios y `hedge-humo`, y pasa la prueba de humo. Si falla, vuelve a la imagen de antes.
- **Vigía** (`vigia.yml`): cada hora, que la web, la base (`/api/listo`), la portada y el MCP (401 sin token) contestan; cada día a las 5:40 UTC, la prueba de humo entera y que la copia de anoche existe (de menos de 30 horas) y se restauró igual. Si falla, GitHub te avisa por correo. Cada hora y no cada pocos minutos: en un repo privado gratuito, cada ejecución gasta al menos uno de los unos 2.000 minutos del mes.
- **Copias** (`infra/copia`): el trabajo de Cloud Run `hedge-copia` (cuenta `hedge-copia`, que solo lee `faro-base-url` y escribe en su cubo), lanzado cada noche a las 3:30 (Madrid) por Cloud Scheduler (`hedge-copia-noche`). Hace `pg_dump` de los esquemas de Hedge al cubo privado `gs://hedge-517803-copias` (Fráncfort; borra lo de más de 30 días), la restaura en un Postgres vacío dentro del mismo contenedor y compara tabla por tabla; deja `hedge-<fecha>.dump` y su informe `.json`. Supabase gratuito no guarda copias: esta es la única.

**Restaurar una copia** (en una base nueva o, con tu sí y sabiendo que borra, en la de siempre):

```bash
gcloud storage cp gs://hedge-517803-copias/hedge-<fecha>.dump .
pg_restore --no-owner --clean --if-exists -d "<dirección de la base>" hedge-<fecha>.dump
```

Las funciones `public.faro_*` salen de las migraciones (`pnpm base aplicar`) y los originales de Storage, de la siembra (`base sembrar`); lo que subió un visitante caduca con su espacio.

