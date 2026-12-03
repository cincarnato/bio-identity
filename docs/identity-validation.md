# Integración de validación de identidad

La API de integración y la página `/validar-identidad` usan el mismo servicio. El backend valida la configuración del tenant, cifra los datos personales y la fotografía, persiste la transacción y comienza el procesamiento. La aplicación utiliza Drax Identity para autenticar y autorizar organizaciones y operadores. Las transacciones y sus intentos viven en MongoDB.

## Configuración por organización

En **Tenants**, dentro de la administración, abrí el formulario de alta o edición y buscá **Configuración de validación de identidad**. Los campos se guardan en `Tenant.custom.identityValidation`. La URL y la referencia del webhook se configuran después del alta, cuando la organización ya tiene un ID. Para editar esa configuración, el backend exige `tenant:update` y limita los cambios al tenant activo. La edición sin tenant activo requiere además `tenant:manage`.

| Campo | Significado | Valor predeterminado |
| --- | --- | --- |
| `enabled` | Habilita altas y nuevos intentos | `false` |
| `publicValidationEnabled` | Habilita el enlace público reutilizable de la organización | `false` |
| `retryIntervalSeconds` | Intervalo mínimo entre intentos RENAPER | 300 s |
| `retryTimeoutSeconds` | Plazo total desde la recepción de los datos | 86 400 s |
| `webhookUrl` | Destino HTTPS de la notificación | vacío |
| `webhookRetryIntervalSeconds` | Intervalo entre intentos de entrega | 300 s |
| `webhookRetryTimeoutSeconds` | Plazo de entrega desde el estado terminal | 86 400 s |

Para enviar webhooks, editá el tenant, guardá la URL HTTPS y abrí **Clave de firma del webhook** desde la barra de edición. Generá la clave y copiala al receptor. Se muestra una sola vez. El backend la genera con 32 bytes aleatorios, la presenta como 64 caracteres hexadecimales y la guarda cifrada en MongoDB con una subclave derivada de `BIO_DATA_KEY`. Cada despliegue necesita su `BIO_DATA_KEY` habitual y el alta de tenants no requiere agregar variables.

Si el tenant ya usa `webhookSecretRef` como referencia a una variable de entorno, seguirá firmando con esa clave hasta que generes una desde el ABM. Al rotar, la clave nueva se usa en los próximos intentos de envío. Coordiná el cambio con el receptor para seguir verificando las firmas.

Los workers consultan la configuración vigente al procesar y entregar. Deshabilitar una organización deja sus transacciones pendientes en espera hasta su reactivación o expiración. Los plazos ya persistidos conservan su valor.

## API

Usá un JWT de Drax o una clave de API de Drax asignada a un usuario con tenant activo. La creación exige `identityvalidation:submit`. La consulta y la verificación exigen `identityvalidation:view`. La organización se obtiene de la sesión autenticada. La documentación interactiva está en `/api/docs`.

| Método y ruta | Operación |
| --- | --- |
| `POST /api/identity-validations` | Iniciar una operación enviando los datos de validación |
| `POST /api/identity-validations/invitations` | Crear una transacción y obtener un enlace individual |
| `GET /api/identity-validations/by-transaction/{transactionId}` | Consultar por UUID público |
| `POST /api/identity-validations/{transactionId}/verify` | Verificar correspondencia con el DNI de un trámite |

Ejemplo de body para iniciar una operación. Reemplazá `JPEG_EN_BASE64` por el contenido Base64 de un JPEG, sin el prefijo `data:`.

```json
{
  "documentNumber": "00123456",
  "idTramite": "00012345678",
  "gender": "F",
  "birthDate": "1985-06-15",
  "name": "Ana",
  "lastName": "Pérez",
  "foto": "JPEG_EN_BASE64"
}
```

Una respuesta `200` indica un estado terminal. `result` solo se incluye si RENAPER devolvió un resultado definitivo. El score se incluye cuando el proveedor lo informa.

```json
{
  "transactionId": "8f32a91c-5a4b-4c31-8a20-348f80f6e9b1",
  "status": "COMPLETED",
  "result": {"valid": false},
  "createdAt": "2026-12-01T13:00:00.000Z",
  "completedAt": "2026-12-01T13:00:01.000Z",
  "expiresAt": "2026-12-02T13:00:00.000Z"
}
```

Una respuesta `202` confirma que la operación está guardada. Usá el encabezado `Location` para consultar el estado y, si está disponible, `nextAttemptAt` para decidir cuándo volver a consultar. `PROCESSING` indica que el intento continúa.

```json
{
  "transactionId": "8f32a91c-5a4b-4c31-8a20-348f80f6e9b1",
  "status": "PENDING",
  "createdAt": "2026-12-01T13:00:00.000Z",
  "nextAttemptAt": "2026-12-01T13:05:00.000Z",
  "expiresAt": "2026-12-02T13:00:00.000Z"
}
```

`verify` acepta `{"documentNumber":"00123456"}`. Responde `200` si la operación del tenant está COMPLETED, conserva sus datos de entrada y el documento coincide. Un UUID, una coincidencia de DNI y un resultado biométrico son comprobaciones distintas. La organización vincula el resultado con su usuario y su trámite. Una operación ajena, inexistente o que no cumple las condiciones de verificación devuelve `404`.

Cada POST aceptado crea una transacción. Esta versión no implementa `Idempotency-Key`. Después de obtener un UUID, consultá la operación existente. Si se pierde la respuesta antes de obtenerlo, repetir el POST puede generar otra transacción.

### Enlace individual

Creá la invitación con `POST /api/identity-validations/invitations`. Podés enviar `{}` o incluir `includeQr` y `webhookUrl` como en este ejemplo.

```json
{
  "includeQr": true,
  "webhookUrl": "https://integracion.empresa.com/resultado"
}
```

La respuesta `201` incluye `transactionId`, `status: "WAITING_SUBMISSION"`, `expiresAt` y `validationUrl`. Si pediste el QR, `qrCodeDataUrl` contiene un PNG como URL de datos. Compartí el enlace completo o el QR con la persona que debe validar su identidad. La firma que habilita el envío forma parte del fragmento del enlace.

El enlace individual funciona cuando el servicio está habilitado para el tenant, incluso si el enlace reutilizable está deshabilitado. La persona completa el formulario en el navegador. El primer envío aceptado inicia el procesamiento en la misma transacción y reemplaza el vencimiento de la invitación por el plazo de validación de la organización.

Consultá el progreso con la ruta del encabezado `Location`. Un resultado definitivo de RENAPER se identifica por `status: "COMPLETED"` y `result.valid` indica si la identidad fue validada. Mientras la invitación espera datos y sigue vigente, la consulta incluye el enlace si la sesión también tiene `identityvalidation:submit`. Podés sumar `?includeQr=true` para obtener el QR nuevamente.

## Estados y procesamiento

| Estado | Significado |
| --- | --- |
| WAITING_SUBMISSION | Invitación creada, en espera de los datos de la persona |
| PENDING | Esperando el primer intento o un reintento |
| PROCESSING | Un proceso adquirió la operación |
| COMPLETED | RENAPER devolvió un resultado definitivo, positivo o negativo |
| FAILED | Fallo definitivo de la operación |
| EXPIRED | Venció el plazo sin resultado confirmado |

Cada intento incluye autenticación y validación facial. Los errores del proveedor tienen etapa, código, estado HTTP y clasificación. Los reintentos respetan el mayor valor entre el intervalo configurado y `Retry-After`. Tras un error de red posterior al envío, RENAPER podría haber procesado la solicitud. El contrato disponible no establece una clave de idempotencia del proveedor.

El flujo real requiere `RENAPER_MIN_SCORE` y `RENAPER_PAD_PASS` configurados según el convenio de RENAPER. La validación es positiva cuando el score alcanza el umbral y el resultado PAD coincide con el valor configurado (`POSITIVO` o `NEGATIVO`). Los HTTP `401` y `412` terminan el intento como errores permanentes.

Para probar el flujo, configurá `RENAPER_SIMULATED=true` en el entorno del backend. Las solicitudes válidas se completan con `{"valid":true,"score":98}`. Este modo funciona sin credenciales de RENAPER ni configuración de score y PAD, y registra el evento `renaper_simulated` en los logs. El valor predeterminado es `false`.

El worker usa actualizaciones atómicas de MongoDB con tokens de bloqueo. La duración máxima de una llamada se limita por el plazo restante. En el despliegue standalone, si una caída interrumpe la escritura de un intento reservado, el siguiente worker conserva el número y reconcilia el historial. Una transición ya confirmada deja un marcador para finalizar la auditoría sin repetir la llamada externa. El resultado terminal y la notificación se guardan en la transición de la transacción. La ejecución externa puede repetirse si el proceso cae antes de esa escritura.

## Webhooks

Cuando el tenant tiene un webhook configurado al alcanzar un estado terminal, se encola una notificación para operaciones API y WEB, incluidas las resueltas inmediatamente. Los eventos son `identity.validation.completed`, `identity.validation.failed` e `identity.validation.expired`.

En una invitación, `webhookUrl` reemplaza el destino general para esa transacción. El destino personalizado usa el secreto de firma, los intervalos y el plazo de entrega del tenant. Si todas las transacciones usan destinos personalizados, podés generar la clave y dejar vacía la URL general. Si omitís `webhookUrl` al crear la invitación, se usa el destino general vigente. Las invitaciones que vencen sin recibir datos también emiten un evento `expired` cuando tienen destino configurado.

```json
{
  "event": "identity.validation.completed",
  "eventId": "8f32a91c-5a4b-4c31-8a20-348f80f6e9b1:completed",
  "transactionId": "8f32a91c-5a4b-4c31-8a20-348f80f6e9b1",
  "source": "API",
  "status": "COMPLETED",
  "result": {"valid": true, "score": 98},
  "completedAt": "2026-12-01T13:00:01.000Z"
}
```

El receptor debe conservar los bytes originales del body para verificar la firma.

1. Leé `X-Bio-Timestamp` como segundos Unix y verificá su antigüedad. Una tolerancia de cinco minutos es un punto de partida.
2. Concatená el timestamp ASCII, un punto ASCII y los bytes UTF-8 exactos del body recibido.
3. Calculá HMAC-SHA256 con el secreto UTF-8 de la organización. Usá los caracteres de la clave tal como se copiaron del ABM. Convertí el resultado a hexadecimal y comparalo en tiempo constante con `X-Bio-Signature`, cuyo formato es `sha256=<hex>`.
4. Guardá `eventId` como clave de deduplicación después de verificar la firma. El encabezado `X-Bio-Event-Id` repite el identificador del body. Cada entrega tiene su propio timestamp y firma. El identificador permanece estable.

Una respuesta `2xx` confirma la entrega. Los fallos de red, `408`, `425`, `429` y errores `5xx` permiten reintentos hasta el vencimiento. Las demás respuestas se consideran definitivas. El receptor debe admitir entregas duplicadas cuando una confirmación se pierde. La entrega se coordina aparte de RENAPER.

El envío usa HTTPS a un nombre DNS público en el puerto 443 y fija la conexión a una dirección IPv4 pública verificada. Conserva la validación TLS por nombre. Rechaza redes privadas y reservadas, destinos DNS internos, credenciales en URL y redirecciones. Un receptor exclusivamente IPv6 requiere adaptar esta política.

## Web pública y administración

La página pública lista únicamente organizaciones habilitadas. Ofrece captura JPEG, vista previa y autorización antes de enviar. El polling usa un token de consulta firmado, asociado al tenant y a la transacción. Su vigencia termina 24 horas después del plazo de validación. El navegador guarda el token en memoria y lo envía en `X-Validation-Token`. La pantalla puede consultar estado y resultado binario. Aplicá también un límite de tráfico en el proxy cuando haya varias réplicas. El límite de la aplicación opera por IP y por instancia.

En **Validaciones de identidad**, seleccioná **Generar enlace de validación** con un tenant activo y el permiso `identityvalidation:submit`. Podés copiar el enlace, descargar el QR y buscar la transacción por su identificador para ver el estado. El detalle permite recuperar el enlace y el QR mientras espera datos y sigue vigente.

El backoffice permite filtrar y ver resultados e intentos. `identityvalidation:viewSensitive` habilita DNI completo, datos personales y búsqueda por DNI. `identityvalidation:viewAllTenants` habilita la vista entre organizaciones para una sesión sin tenant activo. `validationattempt:view` habilita el historial. El backoffice omite las fotos y los controles de edición.

## Workers, retención y despliegue

Las instancias Fastify ejecutan los workers de validación, expiración, auditoría, webhook y retención si se configura la clave de datos. Usan lotes acotados y alternan tenants dentro de cada lote. `BIO_WORKERS_ENABLED=false` desactiva el procesamiento periódico de esa instancia. Mantené al menos una instancia con los workers habilitados y sincronizá los relojes. Los logs operativos se correlacionan por `transactionId` y tipo de evento. `GET /api/bio/backoffice/validations/metrics` devuelve agregados de los últimos 30 días según el ámbito de acceso. La tasa técnica cuenta intentos SUCCESS, incluidos los resultados de identidad negativos.

| Variable | Uso | Valor predeterminado |
| --- | --- | --- |
| `BIO_DATA_KEY` | Clave hexadecimal de 32 bytes, compartida entre instancias | requerida |
| `BIO_PUBLIC_BASE_URL` | URL pública de la web usada para generar los enlaces individuales | `DRAX_BASE_URL` |
| `BIO_INVITATION_TTL_SECONDS` | Vigencia del enlace individual para recibir los datos | 86 400 |
| `DRAX_FILE_DIR` | Directorio de Drax Media en un volumen compartido entre réplicas | `files` |
| `BIO_HTTP_BUDGET_MS` | Espera del intento inmediato, después de persistir | 2500 |
| `BIO_WORKER_INTERVAL_MS` | Intervalo de scans | 2000 |
| `BIO_WORKER_CONCURRENCY` | Concurrencia por worker e instancia | 4 |
| `BIO_ATTEMPT_TIMEOUT_MS` | Plazo máximo total de una ejecución RENAPER | 25 000 |
| `BIO_WEBHOOK_TIMEOUT_MS` | Timeout de entrega | 10 000 |
| `BIO_PHOTO_MAX_BYTES` | Tamaño máximo del JPEG decodificado, con tope RENAPER de 2 MiB | 2 097 152 |
| `BIO_PHOTO_RETENTION_SECONDS` | Tiempo de conservación después de finalizar | 86 400 |
| `BIO_INPUT_RETENTION_SECONDS` | Tiempo de conservación de datos personales después de finalizar | requiere decisión |
| `BIO_PUBLIC_RATE_PER_MINUTE` | Peticiones públicas por IP e instancia | 30 |

Los datos personales nuevos y el JPEG se cifran con AES-256-GCM. Drax Media guarda las fotos en `identity-validation-photos` dentro de `DRAX_FILE_DIR` y las registra en File con su organización, nombre, extensión, tamaño almacenado y URL. Configurá `DRAX_MAX_UPLOAD_SIZE` para que admita `BIO_PHOTO_MAX_BYTES` más los 28 bytes del cifrado. La vista previa requiere `file:view`, `file:viewAll` e `identityvalidation:viewSensitive`. Una sesión sin tenant activo requiere además `identityvalidation:viewAllTenants`. Las fotos siguen disponibles en File mientras dure su retención.

MongoDB guarda la referencia, el cifrado de los datos personales y una clave de búsqueda por documento derivada del tenant. La limpieza elimina el archivo, su entrada en File y la referencia sin borrar transacciones o intentos. El plazo de conservación de datos debe permitir que la organización haga la verificación de DNI a tiempo. Los archivos huérfanos de más de 24 horas se comprueban contra MongoDB y se eliminan. Si quedan fotos del almacenamiento anterior, conservá `BIO_PRIVATE_PHOTO_DIR` hasta que se procesen y cumplan su plazo de retención. Conservá la clave con respaldo protegido y definí el procedimiento de rotación antes de habilitar el servicio. El volumen de MongoDB debe tener cifrado en reposo para los resultados y los datos históricos.

Antes de procesar datos reales, aprobá la política de tratamiento y retención y revisá si hay entradas históricas que migrar o eliminar. Confirmá con RENAPER los límites de imagen, los códigos funcionales y las opciones de idempotencia de tu convenio. Las pruebas automatizadas usan un proveedor simulado. La captura usa una fotografía y no ofrece prueba de vida. [Modalidades del servicio RENAPER](https://www.argentina.gob.ar/sid/modalidades-y-productos)
