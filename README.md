# server-bus · backend

API en Node.js + Express para consultar el estado de entrega de los correos de facturación electrónica enviados por **SendGrid**, con conexión a **Azure SQL** autenticada por **Microsoft Entra ID**.

## Información general

- **Desarrollado por:** IndiGO Tech
- **Autores:**
  - Juan Diego Sánchez R. — [dsanchez@indigo.tech](mailto:dsanchez@indigo.tech)
- **Fecha:** 22 de octubre de 2026

## Funcionamiento

```
Cliente (Postman / frontend)
        │  POST /api/sendgrid/...
        ▼
  Backend Express ──────► SendGrid Email Logs API (POST https://api.sendgrid.com/v3/logs)
        │
        └── Pool de conexión ──► Azure SQL (Entra ID)
```

1. Al arrancar, el backend se conecta a **MongoDB**, que es obligatoria: guarda los usuarios, las rutas, la configuración de bases y los rechazos de la auditoría. Si Mongo falla, el proceso termina. Después abre una conexión a **cada base SQL activa** de la configuración (una base por cliente, cada una con su empresa en `dbo.INEMPRESU`); si alguna falla, lo informa y sigue.
2. Con al menos una conexión lista, levanta el servidor HTTP (Express + Socket.io) en el `PORT` configurado.
3. Las rutas `/facturas` y `/logs` consultan SendGrid en tiempo real y no guardan nada.
4. La **auditoría** guarda en MongoDB los correos no entregados de cada empresa. De SQL solo lee la empresa, con `dbo.spAuditResponseSendEmpresa`. Se dispara manualmente desde el frontend o con un endpoint, o cada `AUDIT_SYNC_MINUTOS`.

### Facturas en SendGrid

Los correos de factura usan el asunto estándar DIAN, separado por `;`:

```
801000713;ONCOLOGOS  DEL OCCIDENTE SAS;CS310692;01;ONCOLOGOS  DEL OCCIDENTE SAS
   NIT    │       Razón social        │ Factura │Tipo│     Nombre comercial
```

SendGrid solo permite `LIKE` con `%` **al final** del patrón: no acepta `%` al inicio, `%` en medio, `_` ni `CONTAINS`. Por eso, para buscar una factura, el endpoint `/facturas`:

1. Busca un correo del NIT (`subject LIKE 'NIT;%'`) para obtener la razón social exacta.
2. Filtra por el prefijo completo: `subject LIKE 'NIT;RAZON SOCIAL;FACTURA;%'`.

> La razón social se toma del correo más reciente del NIT. Si un cliente la cambió, las facturas que usaban el nombre anterior no aparecerán.

## Requisitos

- **Node.js 22+**: se usa el `fetch` nativo.
- **Azure CLI** (`az`), para autenticarse en Azure SQL en local.
- Un usuario de Microsoft Entra con acceso a la base de datos.
- Una API key de SendGrid con permiso de lectura de Email Activity.

## Instalación

```bash
cd backend
npm install
cp .env.example .env   # luego llena los valores
```

## Configuración (`.env`)

| Variable | Descripción |
|---|---|
| `INICIALIZACION_DEL_BACKEND` | **Obligatoria.** Archivo de entrada con el que arranca el backend (ej. `index.js`) |
| `PUBLIC_BASE_URL` | URL base que se muestra en consola al arrancar (ej. `http://localhost:`) |
| `PORT` | Puerto HTTP (ej. `8080`) |
| `SENDGRID_API_KEY` | API key de SendGrid |
| `JWT_SECRET` | Clave para cifrar el token de sesión (JWE). Mínimo 32 caracteres; genérala con `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` |
| `VIGENCIA` | Vigencia del token y de la cookie de sesión, ej. `8h` o `30m` |
| `MONGOURI` | Cadena de conexión de MongoDB (usuarios / inicio de sesión) |
| `BDNAME` | Nombre de la base de MongoDB |
| `MONGO_DNS` | Opcional. Servidores DNS separados por comas (ej. `8.8.8.8,1.1.1.1`) para resolver `mongodb+srv://`. Úsalo si aparece `querySrv ECONNREFUSED` |
| `SQL_SERVER` | Servidor Azure SQL (`xxx.database.windows.net`). Las bases de clientes y su fecha inicial de auditoría ya no van en el `.env`: se configuran en el frontend (ver [Auditoría de rechazos](#auditoría-de-rechazos)) |
| `AUDIT_SYNC_MINUTOS` | Sincroniza la auditoría cada N minutos. `0` la desactiva |
| `SQL_AUTH_TYPE` | Opcional. `azure-active-directory-default` (por defecto) o `azure-active-directory-service-principal-secret` |
| `AZURE_CLIENT_ID` | Opcional. Managed Identity asignada por el usuario, o Service Principal |
| `AZURE_CLIENT_SECRET` | Solo con Service Principal |
| `AZURE_TENANT_ID` | Solo con Service Principal |
| `PRIMARYKEY` / `COLA` | Solo si se usan los ejemplos de Azure Service Bus |

> ⚠️ El `.env` contiene secretos y está en `.gitignore`. Nunca lo subas al repositorio; comparte solo el `.env.example`.

### Autenticación con Entra ID

Con `SQL_AUTH_TYPE=azure-active-directory-default` se usa `DefaultAzureCredential`:

- **En local:** usa la sesión de Azure CLI. Ejecuta antes `az login`.
- **En Azure** (App Service, VM, Container Apps): usa la **Managed Identity** del recurso. No hace falta guardar contraseñas.

Para que funcione, en Azure deben cumplirse estas condiciones:

1. El servidor SQL tiene un **administrador de Microsoft Entra** configurado.
2. El usuario o la identidad existe en la base de datos. Lo crea el admin de Entra:
   ```sql
   CREATE USER [usuario@dominio.com] FROM EXTERNAL PROVIDER;  -- o el nombre de la Managed Identity
   ALTER ROLE db_datareader ADD MEMBER [usuario@dominio.com];
   ALTER ROLE db_datawriter ADD MEMBER [usuario@dominio.com];
   ```
3. La IP desde la que te conectas está permitida en el **firewall** del servidor SQL.

## Arranque

```bash
az login          # solo en local, una vez
npm run dev       # desarrollo: node --watch, reinicia al cambiar código o .env
npm start         # producción: node
```

Salida esperada:

```
✅ Conectado a MongoDB: <BDNAME>
✅ Conectado a SQL Server: INDIGO545
🚀 Servidor en http://localhost:8080
```

Los dos comandos ejecutan `arranque.js`, que carga el archivo indicado en `INICIALIZACION_DEL_BACKEND`. Si la variable está vacía o el archivo no existe, se detiene con un mensaje claro.

El auto-reinicio de `npm run dev` lo hace Node.js (`node --watch`), sin dependencias extra. Vigila `arranque.js`, `index.js`, `src/` y `.env`. Para forzar un reinicio, detén el proceso con Ctrl+C y vuelve a ejecutar `npm run dev`. En PowerShell usa `npm.cmd run dev`.

## Endpoints

### Autenticación

La sesión viaja en la cookie **`sesion`**. Todas las rutas `/api/sendgrid/*` la exigen; sin cookie, o con un token inválido o vencido, responden **401**.

- **Token:** es un **JWT cifrado (JWE, `dir` + `A256GCM`)**, codificado en base64url. Su contenido no se puede leer sin `JWT_SECRET`, y cualquier alteración hace que se rechace.
- **Cookie:** es `HttpOnly`, así que JavaScript no la puede leer y un XSS no puede robarla. También es `SameSite=Strict`, por lo que no se envía desde otros sitios (protección CSRF), y tiene `Path=/api`. En producción (`NODE_ENV=production`) además es `Secure`, solo HTTPS. Vence al mismo tiempo que el token (`VIGENCIA`).
- **Postman:** guarda la cookie automáticamente después del login; no hace falta copiar ningún token.

Los usuarios están en la colección `usuarios` de MongoDB (`correo` y `contrasena`). La contraseña se guarda con hash bcrypt y nunca se devuelve en las respuestas.

Los usuarios se crean con el backend corriendo (`npm run dev`), de dos formas: desde la pantalla **Crear cuenta** del frontend o con [`POST /api/auth/registro`](#post-apiauthregistro).

> No insertes usuarios a mano en Compass: la contraseña quedaría en texto plano y el login no funcionaría.

#### `POST /api/auth/login`

```json
{ "correo": "correo@indigo.tech", "contrasena": "ClaveSegura123" }
```

Si las credenciales son correctas, guarda la cookie `sesion` y responde (el token **no** va en el body):

```json
{ "usuario": { "id": "...", "correo": "correo@indigo.tech" }, "expiraEn": "2026-10-22T22:00:00.000Z" }
```

Si el correo no existe o la contraseña no coincide, responde **401** `Correo o contraseña incorrectos`.

#### `POST /api/auth/registro`

Crea un usuario. Es independiente del login: **no** inicia sesión ni crea la cookie.

```json
{ "correo": "correo@indigo.tech", "contrasena": "ClaveSegura123" }
```

| Código | Causa |
|---|---|
| `201` | Usuario creado: `{ "usuario": { "id": "...", "correo": "..." } }` |
| `400` | Correo inválido, o contraseña de menos de 8 caracteres |
| `409` | Ya existe un usuario con ese correo |

> ⚠️ La ruta es pública: cualquiera que llegue al backend puede crearse una cuenta y consultar los envíos.

#### `GET /api/auth/sesion`

Devuelve `{ "usuario": { ... } }` si la cookie es válida, o **401** si no lo es. El frontend lo usa al cargar para saber si ya hay una sesión.

#### `POST /api/auth/logout`

Borra la cookie `sesion` y responde **204**.

### Rutas dinámicas del frontend

Las rutas del frontend se configuran en MongoDB, en dos colecciones. Al arrancar, el backend las crea con datos iniciales si no existen.

**`accesstype`**: catálogo de tipos de acceso.

| `codigo` | Quién entra |
|---|---|
| `PUBLICA` | Todos, con o sin sesión |
| `PRIVADA` | Solo con sesión; sin sesión redirige al login |
| `SOLO_INVITADO` | Solo sin sesión (login, registro); con sesión redirige al inicio |

**`rutasseguridad`**: una fila por ruta, con estos campos:

| Campo | Descripción |
|---|---|
| `path` | Ruta del frontend, ej. `/facturas`. **Único**; se guarda en minúsculas y sin `/` final, así `/Facturas/` cuenta igual que `/facturas` |
| `componente` | Nombre del componente registrado en `frontend/app-sendgrid/src/rutas/componentes.ts`. **Único**: un componente por ruta |
| `titulo` | Texto del menú. Las rutas privadas con título aparecen en la barra superior |
| `accessType` | Referencia al catálogo `accesstype` |
| `orden` | **Automático y consecutivo (1, 2, 3…)**. Una ruta nueva va al final; se reordena con `PATCH /api/rutas/:id/orden`; al eliminar se cierran los huecos |
| `activo` | Las rutas inactivas no se publican |

Rutas iniciales: `/login` (Login), `/registro` (Registro), `/facturas` (Facturas) y `/configuracion/rutas` (ConfiguracionRutas).

| Endpoint | Sesión | Descripción |
|---|---|---|
| `GET /api/rutas` | No | Rutas activas. El frontend las pide al cargar |
| `GET /api/rutas/todas` | Sí | Todas las rutas, incluidas las inactivas |
| `POST /api/rutas` | Sí | Crea una ruta al final del orden: `{ path, componente, titulo?, accessType, activo? }`. **409** si el path o el componente ya existen |
| `PUT /api/rutas/:id` | Sí | Edita una ruta; el orden no cambia |
| `PATCH /api/rutas/:id/orden` | Sí | `{ "direccion": "arriba" \| "abajo" }`: intercambia la ruta con la vecina |
| `DELETE /api/rutas/:id` | Sí | Elimina una ruta y renumera el orden |
| `GET /api/catalogos/accesstype` | Sí | Catálogo de tipos de acceso |

> El tipo de acceso controla solo la **navegación** del frontend. Los datos los protege el backend: aunque una ruta se configure como `PUBLICA`, `/api/sendgrid/*` sigue exigiendo sesión.

### Logo de la web

Se configura en el frontend, en la pantalla **Rutas**, y se guarda en MongoDB (colección `configuracionsitio`). Se muestra en la barra superior, en el inicio de sesión y como ícono de la pestaña del navegador.

| Endpoint | Sesión | Descripción |
|---|---|---|
| `GET /api/configuracion/sitio` | No | `{ logo: { tipo, actualizado } | null }` |
| `GET /api/configuracion/logo` | No | La imagen; con caché de 1 día (el frontend agrega `?v=<actualizado>` para refrescarla) |
| `PUT /api/configuracion/logo` | Sí | Body: la imagen en binario con `Content-Type` `image/png`, `image/jpeg` o `image/webp`. Máximo 512 KB. Se verifica la firma del archivo. No se acepta SVG porque puede llevar scripts |
| `DELETE /api/configuracion/logo` | Sí | Quita el logo |

### `POST /api/sendgrid/facturas`

Busca los envíos de facturas de uno o varios NIT y, opcionalmente, de una o varias facturas. Hace una consulta a SendGrid por cada combinación NIT/factura, en serie, y junta los resultados del más reciente al más antiguo.

| Campo | Obligatorio | Descripción |
|---|---|---|
| `nits` | Sí | Lista de NIT (máximo 20). También acepta `nit` con un solo valor |
| `facturas` | No | Lista de facturas (máximo 50; letras, números, `-`). También acepta `factura`. Sin ellas, devuelve todo lo de cada NIT |
| `limit` | No | 1–1000 por consulta a SendGrid, por defecto 100 |

```json
{ "nits": ["801000713"], "facturas": ["CS310692", "QC231168"] }
```

Respuesta:

```json
{
  "messages": [
    {
      "from_email": "facturacionelectronica@indigo.tech",
      "sg_message_id": "okFTBaykR9-OFz2mab3cZw.recvd-...",
      "subject": "801000713;ONCOLOGOS  DEL OCCIDENTE SAS;CS310692;01;ONCOLOGOS  DEL OCCIDENTE SAS",
      "to_email": "recepcionfecm@fe.keralty.com",
      "reason": "250 2.0.0 Ok: queued as 4j91Bd2x5qz7c4Vl",
      "status": "delivered",
      "sg_message_id_created_at": "2026-10-21T20:30:48Z"
    }
  ]
}
```

Si no hay resultados, devuelve `{ "messages": [] }`. `sg_message_id_created_at` está en UTC; para la hora de Colombia, resta 5 horas.

Antes de consultar SendGrid, el endpoint verifica que cada NIT sea de alguna base configurada en la auditoría (colección `basesauditoria`). Si alguno no lo es, responde **404** con los faltantes. La respuesta incluye las empresas:

```json
{ "empresas": [{ "nit": "801000713", "digitoVerificacion": "1", "nombre": "...", "baseDatos": "INDIGO545" }], "messages": [ ... ] }
```

### `POST /api/sendgrid/logs`

Consulta libre con la sintaxis de SendGrid.

| Campo | Obligatorio | Descripción |
|---|---|---|
| `query` | Sí | Filtro de SendGrid; distingue mayúsculas y minúsculas |
| `limit` | No | 1–1000, por defecto 10 |

```json
{ "query": "to_email = \"alguien@dominio.com\" AND status IN ('bounced', 'blocked')", "limit": 50 }
```

Otros ejemplos:

```text
subject LIKE '801000713;%'                         -- todo lo de un NIT
status IN ('bounced', 'blocked', 'dropped')        -- correos no entregados
from_email = "facturacionelectronica@indigo.tech"
```

> `status` solo acepta `IN (...)`; el operador `=` devuelve error.

### Códigos de respuesta

| Código | Causa |
|---|---|
| `200` | OK |
| `400` | Body inválido: falta `query` o `nit`, o `limit` está fuera de rango |
| `401` / `403` | SendGrid rechazó la API key o le falta permiso |
| `500` | `SENDGRID_API_KEY` no está configurada, o hubo un error inesperado |

## Estados de SendGrid

| Status | Significado | ¿Entregado? |
|---|---|---|
| `processed` | SendGrid lo recibió y lo está procesando | En curso |
| `delivered` | El servidor del destinatario lo aceptó | ✅ |
| `deferred` | Rechazo **temporal** del destinatario. SendGrid reintenta hasta 72 h | ⏳ |
| `bounced` | Rechazo **permanente**, por ejemplo una cuenta que no existe (`550 5.1.1`) | ❌ |
| `blocked` | Bloqueado por el destinatario: buzón lleno, políticas, spam | ❌ |
| `dropped` | SendGrid no lo envió porque la dirección está en su lista de supresión | ❌ |

## Auditoría de rechazos

Se reparte entre dos bases de datos:

- **Azure SQL:** solo aporta la empresa de cada base (NIT, DV y nombre de `dbo.INEMPRESU`), mediante el procedimiento `dbo.spAuditResponseSendEmpresa`.
- **MongoDB:** guarda la configuración de bases (`basesauditoria`) y los rechazos (`auditresponsesend`).

### Instalación

En **cada** base de cliente, ejecuta [`sql/spAuditResponseSend.sql`](sql/spAuditResponseSend.sql). Crea o actualiza (`CREATE OR ALTER`) `dbo.spAuditResponseSendEmpresa`, que devuelve solo `nit`, `digitoVerificacion` y `nombre`, porque `INEMPRESU` también guarda secretos y logos.

Después, agrega la base desde el frontend: **Eventos de rechazos > Bases**.

### Configuración de bases (`basesauditoria`)

Reemplaza a `SQL_DATABASES` y `FECHAINITIAL`. Hay un documento por base:

| Campo | Descripción |
|---|---|
| `baseDatos` | Nombre de la base en `SQL_SERVER` (único, en mayúsculas) |
| `nit`, `digitoVerificacion`, `nombre` | Empresa leída con `spAuditResponseSendEmpresa`. Se lee al guardar y se refresca en cada sincronización. El NIT es único |
| `fechaInicial` | Desde qué día se auditan los envíos (`YYYY-MM-DD`, hora Colombia). El frontend permite hasta 29 días atrás, porque SendGrid solo guarda 30; si una fecha guardada queda más antigua, la sincronización busca desde hace 30 días |
| `activo` | Las inactivas no entran cuando se sincronizan todas las bases |
| `ultimaSincronizacion`, `ultimoError` | Resultado de la última corrida |

Al guardar, el backend se conecta a la base y ejecuta el procedimiento. Si no puede, responde **400** y no guarda. Si quitas una base, los rechazos ya guardados se conservan.

| Endpoint | Descripción |
|---|---|
| `GET /api/sendgrid/auditoria/bases` | Lista las bases |
| `POST /api/sendgrid/auditoria/bases` | `{ baseDatos, fechaInicial, activo? }`. **409** si la base o el NIT ya están configurados |
| `PUT /api/sendgrid/auditoria/bases/:id` | Edita una base |
| `DELETE /api/sendgrid/auditoria/bases/:id` | Quita una base |

Al arrancar, el backend abre los pools de las bases activas. Si alguna falla, lo informa y sigue.

### `POST /api/sendgrid/auditoria`

Consulta los rechazos guardados en Mongo, paginados. Las listas vacías no filtran.

| Campo | Descripción |
|---|---|
| `nits` | Lista de NIT. Vacía = todas las empresas |
| `facturas` | Lista de facturas |
| `estados` | Lista con `deferred`, `bounced`, `blocked` y/o `dropped` |
| `pendientes` | `true`: incluye los `deferred` que aún no se sabe en qué terminaron (se suma a `estados` con OR) |
| `desde`, `hasta` | `YYYY-MM-DD`, hora Colombia, inclusive |
| `pagina` | Desde 1, por defecto 1 |
| `porPagina` | 1–100, por defecto 5 |

Responde `{ empresas, totales: { deferred: n, ... }, total, pagina, porPagina, registros: [...] }`. Los registros van del más reciente al más antiguo; `total` y `totales` cuentan todo lo filtrado.

### `POST /api/sendgrid/auditoria/exportar`

Mismos filtros, sin paginación. Devuelve `{ registros: [...] }` con **todos** los rechazos de la búsqueda (máximo 50 000; si hay más, responde **400** para que se acoten los filtros). El frontend arma con ellos el **Excel (.xlsx)** o el **PDF**.

### `POST /api/sendgrid/auditoria/sincronizar`

Trae de SendGrid los correos en estado `deferred`, `bounced`, `blocked` o `dropped` y los guarda en Mongo.

```json
{ "nits": ["801000713"] }
```

Sin `nits`, sincroniza todas las bases activas. Respuesta por base:

```json
{
  "resultados": [
    {
      "baseDatos": "INDIGO545", "nit": "801000713", "desde": "2026-10-21T05:00:00.000Z",
      "leidosSendGrid": 1500, "insertados": 1500, "actualizados": 0,
      "deferredResueltos": 0, "deferredPendientes": 0
    }
  ]
}
```

Si una base falla, su resultado trae `error` (también queda en `ultimoError`) y las demás bases continúan. Si ya hay una sincronización corriendo, responde **409**. También se ejecuta cada `AUDIT_SYNC_MINUTOS`.

### Qué guarda (`auditresponsesend`)

Hay un documento por **(mensaje, estado)**: el índice único es `sgMessageId + estado`. El asunto DIAN se separa en `nit`, `razonSocial`, `factura` y `tipoDocumento`. Además se guardan `baseDatos`, el `reason`, el `codigoSmtp` extraído de él (ej. `550 5.1.1`) y la `fechaEnvio`. Todas las fechas están en UTC.

### Reglas de SendGrid aplicadas

| Estado | `tipoFalla` | `esFinal` | Regla |
|---|---|---|---|
| `deferred` | `TEMPORAL` | `false` | SendGrid reintenta hasta 72 h. Puede terminar en `delivered`, `bounced` o `dropped` |
| `bounced` | `PERMANENTE` | `true` | No se reintenta. La dirección pasa a supresión, así que los siguientes envíos quedarán `dropped` |
| `blocked` | `BLOQUEO` | `true` | No se reintenta, pero la dirección **no** queda suprimida: los siguientes envíos se intentan |
| `dropped` | `SUPRIMIDO` | `true` | SendGrid no lo envió porque la dirección está en una lista de supresión |

### Cómo sincroniza cada base

1. Ejecuta `spAuditResponseSendEmpresa` en la base para obtener el NIT.
2. Calcula desde cuándo buscar: `fechaInicial` la primera vez, y después **72 h antes** del último envío guardado del NIT. Así recoge los mensajes que cambiaron de estado después de la última corrida.
3. Consulta SendGrid con `subject LIKE 'NIT;%' AND status IN (...)`. Como SendGrid devuelve máximo 1000 resultados por consulta, **pagina hacia atrás por fecha**.
4. Consulta en SendGrid el estado actual de los `deferred` pendientes, por `sg_message_id`.
5. Inserta las fallas nuevas y, si cambió el `reason`, lo actualiza.
6. Marca en `estadoResolucion` y `fechaResolucion` en qué terminó cada `deferred`, por ejemplo cuando pasó a `delivered`.

Límites de la API de SendGrid:

- Guarda **30 días** de historial.
- No tiene paginación; solo `limit`.

## Estructura

```
backend/
├── index.js                     # Express, Socket.io, middlewares y rutas
├── arranque.js                  # Arranca el archivo de INICIALIZACION_DEL_BACKEND (npm start / npm run dev)
├── .env.example                 # Plantilla de variables de entorno
├── sql/
│   └── spAuditResponseSend.sql  # spAuditResponseSendEmpresa: empresa de INEMPRESU (ejecutar en cada base)
└── src/
    ├── auditoria/
    │   ├── bases.js             # CRUD de basesauditoria (valida la base con el SP de empresa)
    │   ├── consultar.js         # Consulta de rechazos en Mongo (filtros y totales por estado)
    │   ├── estados.js           # Estados de SendGrid auditados y sus reglas
    │   └── sincronizar.js       # SendGrid -> Mongo, por cada base activa de basesauditoria
    ├── auth/
    │   ├── cookie.js            # Cookie de sesión (HttpOnly, SameSite=Strict)
    │   └── token.js             # JWT cifrado (JWE): generarToken(), verificarToken()
    ├── conexion/
    │   ├── bd.js                # Conecta a Mongo y a las bases SQL, luego levanta el servidor
    │   ├── mongo.js             # Conexión a MongoDB (mongoose); crea colecciones
    │   ├── semillas.js          # Datos iniciales: catálogo accesstype y rutas
    │   └── sql.js               # Un pool por base (Entra ID): getPool(baseDatos), sql
    ├── empresas/empresas.js     # leerEmpresaDeBase() (SP en SQL), buscarEmpresaPorNit() (Mongo)
    ├── env/env.js               # Lectura centralizada de variables de entorno
    ├── middlewares/autenticar.js # Exige la cookie de sesión en /api/sendgrid
    ├── models/
    │   ├── usuario.js           # Colección 'usuarios' (correo, contrasena con bcrypt)
    │   ├── accessType.js        # Colección 'accesstype' (catálogo de tipos de acceso)
    │   ├── rutaSeguridad.js     # Colección 'rutasseguridad' (rutas dinámicas del frontend)
    │   ├── baseAuditoria.js     # Colección 'basesauditoria' (bases SQL a auditar y fecha inicial)
    │   └── rechazoSendgrid.js   # Colección 'auditresponsesend' (rechazos de SendGrid)
    ├── routes/auth.js           # /api/auth: registro, login, sesion, logout
    ├── routes/rutas.js          # /api/rutas: CRUD de rutas dinámicas
    ├── rutas/orden.js           # Orden consecutivo de rutas: siguiente, mover, normalizar
    ├── routes/catalogos.js      # /api/catalogos/accesstype
    ├── routes/sendgrid.js       # /api/sendgrid: facturas y logs (validación con express-validator)
    ├── routes/auditoria.js      # /api/sendgrid/auditoria: consulta, sincronización y bases
    ├── sendgrid/logs.js         # Cliente de SendGrid: consultarLogs(), buscarFacturas()
    └── service-bus-send/        # Ejemplos de Azure Service Bus (no conectados al servidor)
```

### Usar la base de datos desde código

```js
import { getPool, sql } from './src/conexion/sql.js'

const pool = await getPool('INDIGO545')
const { recordset } = await pool.request()
    .input('id', sql.Int, 5)
    .query('SELECT * FROM Usuarios WHERE Id = @id')
```

Usa siempre `.input()` para los parámetros y nunca concatenes valores en el SQL.

## Problemas comunes

| Error | Solución |
|---|---|
| `getaddrinfo ENOTFOUND xxx.database.windows.net` | `SQL_SERVER` está mal o sigue con el valor de ejemplo |
| `Client with IP address ... is not allowed` | Agrega tu IP al firewall del servidor SQL |
| `Login failed for user '<token-identified principal>'` | Falta el `CREATE USER ... FROM EXTERNAL PROVIDER` en la base |
| `DefaultAzureCredential failed to retrieve a token` | Ejecuta `az login` |
| `querySrv ECONNREFUSED _mongodb._tcp...` | Node está usando un DNS que no responde, por ejemplo `127.0.0.1` por una VPN o un antivirus. Define `MONGO_DNS=8.8.8.8,1.1.1.1` |
| `listen EADDRINUSE :::8080` | Ya hay otro proceso usando el puerto; ciérralo o cambia `PORT` |
| `404` en `/api/sendgrid/...` | Las rutas son **POST**, no GET |
| `401` `No hay sesión iniciada` | Primero haz `POST /api/auth/login`; la cookie `sesion` se envía sola en las siguientes peticiones |
| El servidor tarda mucho en arrancar la primera vez | El proyecto está en OneDrive y descarga `node_modules` bajo demanda; muévelo fuera de OneDrive |
