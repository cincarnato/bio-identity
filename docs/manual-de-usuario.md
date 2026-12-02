# Manual de usuario de la plataforma de validación de identidad

Usá la **web** cuando una persona deba completar sus datos y tomar una foto con la cámara. Usá la **API** cuando tu organización quiera enviar solicitudes y consultar resultados desde su propio sistema. Ambas modalidades generan un identificador de transacción que permite seguir la validación.

## Validar tu identidad desde la web

Tené tu DNI a mano y usá un dispositivo con cámara. El enlace de tu organización abre directamente el formulario de **Validación de identidad**. Podés usarlo sin iniciar sesión.

Si recibiste un enlace individual, abrilo o escaneá su QR. Tus datos se registran en la transacción que la organización ya creó. Si el enlace venció o necesitás repetir la validación, pedile a la organización que genere uno nuevo.

Si entrás por `/validar-identidad`, seleccioná la organización que te pidió la validación y presioná **Continuar**. Si no aparece, revisá **Más organizaciones** cuando esté disponible o consultá si habilitó la validación web.

1. Ingresá el número de DNI, el número de trámite, el género según el DNI, la fecha de nacimiento, el nombre y el apellido. Escribí los números tal como figuran en el documento, con sus ceros iniciales y sin puntos ni espacios. Presioná **Continuar**.
2. Presioná **Abrir cámara** y permití el acceso cuando el navegador lo solicite. Centrá el rostro, buscá buena luz y ubicá la cámara a la altura de los ojos. Presioná **Tomar foto**. Si querés corregirla, usá **Volver a tomar**.
3. Abrí **Cómo se usan tus datos**. Si estás de acuerdo, marcá **Autorizo el uso de mis datos y mi foto para esta validación** y presioná **Confirmar y validar**.
4. Usá **Copiar identificador** y compartilo con la organización que te solicitó la validación. Si el botón falla, seleccioná el identificador y copialo manualmente.

Si la solicitud queda pendiente o en procesamiento, mantené la pestaña abierta para ver las actualizaciones. Si la cerrás, la organización puede consultar el resultado con el identificador que guardaste. Si usaste el enlace reutilizable y la operación falla, expira o finaliza con un resultado negativo, podés usar **Iniciar otra solicitud**.

## Integrar la API desde tu organización

Pedile al administrador de la plataforma la URL base y una credencial de Drax asociada a un usuario activo de tu organización. El servicio debe estar habilitado para esa organización. El permiso `identityvalidation:submit` permite iniciar solicitudes y `identityvalidation:view` permite consultarlas y verificar el DNI.

Si tu rol permite generar una clave, iniciá sesión con el usuario de integración, entrá en **APIKeys**, creá una clave con un nombre de referencia y guardá el secreto al confirmar el alta. La interfaz muestra el secreto una sola vez. Para usar la clave, enviá el encabezado `X-API-Key`. Si tu integración usa un JWT de Drax, enviá `Authorization: Bearer <JWT>` como alternativa.

### Generar un enlace individual

Enviá `POST /api/identity-validations/invitations` con `{}` para recibir el identificador y la URL de una transacción nueva. Podés enviar `{"includeQr":true}` para obtener también el QR. Compartí la URL completa con la persona y usá el encabezado `Location` para consultar el estado. Si necesitás un destino de notificación específico, enviá `webhookUrl` en el mismo pedido con el secreto de firma ya configurado para tu organización.

### Enviar una validación

`POST /api/identity-validations` recibe los datos de una persona y una foto JPEG codificada en Base64. Enviá `documentNumber` e `idTramite` como cadenas de dígitos, conservando los ceros iniciales. Usá `M` o `F` en `gender` y el formato `AAAA-MM-DD` en `birthDate`. En `foto`, enviá solo el Base64, sin el prefijo `data:image/jpeg;base64,`. La plataforma identifica la organización a partir de la credencial.

El ejemplo usa datos ficticios y requiere `curl`, `jq`, `base64` y un archivo `foto-prueba.jpg`. Definí `BIO_API_KEY` en tu entorno con la clave asignada y reemplazá la URL del ejemplo por la de tu instalación.

```bash
BIO_BASE_URL='https://identidad.example.com'

base64 < foto-prueba.jpg |
  jq -Rs '{
    documentNumber: "00123456",
    idTramite: "00012345678",
    gender: "F",
    birthDate: "1990-01-31",
    name: "Ana",
    lastName: "Pérez",
    foto: gsub("[\\r\\n]"; "")
  }' |
  curl --silent --show-error --include "$BIO_BASE_URL/api/identity-validations" \
    --header "X-API-Key: $BIO_API_KEY" \
    --header 'Content-Type: application/json' \
    --data-binary @-
```

Guardá el `transactionId` de la respuesta. El encabezado `Location` indica la ruta para consultar la operación.

| Código al enviar | Qué significa | Qué hacer |
| --- | --- | --- |
| `200 OK` | La operación ya está en un estado final. | Leé `status` y, si aparece `result`, consultá `result.valid`. |
| `202 Accepted` | La plataforma guardó la solicitud y el procesamiento sigue pendiente o en curso. | Consultá el mismo identificador. Si recibís `nextAttemptAt`, usalo como referencia para la próxima consulta. |

Cada envío aceptado crea una transacción. Para seguir una operación que ya tiene identificador, usá la consulta. Repetir el envío puede crear otro registro si perdiste la respuesta inicial.

### Consultar el estado y verificar el DNI

Reemplazá el UUID de ejemplo por el `transactionId` devuelto por la API o compartido por la persona desde la web. La consulta funciona para ambos orígenes dentro de la misma organización.

```bash
TRANSACTION_ID='8f32a91c-5a4b-4c31-8a20-348f80f6e9b1'

curl --silent --show-error --include \
  "$BIO_BASE_URL/api/identity-validations/by-transaction/$TRANSACTION_ID" \
  --header "X-API-Key: $BIO_API_KEY"
```

Una consulta exitosa devuelve `200` con el estado actual, incluso si todavía está pendiente. `COMPLETED` incluye `result.valid` y, cuando el proveedor lo informa, `result.score`. `result.valid: false` es un resultado definitivo de identidad negativa.

Este ejemplo muestra una validación que finalizó con un resultado positivo.

```json
{
  "transactionId": "8f32a91c-5a4b-4c31-8a20-348f80f6e9b1",
  "status": "COMPLETED",
  "result": {"valid": true},
  "createdAt": "2030-01-15T13:00:00.000Z",
  "completedAt": "2030-01-15T13:00:02.000Z",
  "expiresAt": "2030-01-16T13:00:00.000Z"
}
```

Si necesitás confirmar que una validación completada corresponde al DNI de un trámite, enviá ese número a la ruta de verificación.

```bash
curl --silent --show-error --include \
  "$BIO_BASE_URL/api/identity-validations/$TRANSACTION_ID/verify" \
  --header "X-API-Key: $BIO_API_KEY" \
  --header 'Content-Type: application/json' \
  --data-binary '{"documentNumber":"00123456"}'
```

Un `200` confirma que la transacción de tu organización está completada, el DNI coincide y la plataforma conserva los datos necesarios para verificarlo. Leé `result.valid` para saber el resultado de identidad. Un `404` indica que la operación no está disponible para esa verificación. Puede ocurrir si pertenece a otra organización, el DNI no coincide, el estado todavía no es `COMPLETED` o los datos se eliminaron por la política de retención.

Si necesitás recibir avisos automáticos cuando termina una operación, el administrador puede configurar un webhook para tu organización. La plataforma lo usa tanto para solicitudes de la web como de la API. Consultá los detalles de configuración, firma y entrega en la [guía técnica de integración](identity-validation.md#webhooks). El Swagger de tu instalación está en `/api/docs`.

## Interpretar los estados

| Estado de la API | En la web | Cómo seguir |
| --- | --- | --- |
| `WAITING_SUBMISSION` | En espera de los datos | Compartí el enlace o el QR. El procesamiento empieza cuando la persona envía el formulario. |
| `PENDING` | Pendiente | La plataforma espera el primer intento o un reintento. Conservá el identificador. |
| `PROCESSING` | En procesamiento | Hay un intento en curso. Consultá de nuevo la misma transacción. |
| `COMPLETED` | Completada | Revisá el mensaje de la web o el valor de `result.valid` en la API. |
| `FAILED` | Fallida | La plataforma finalizó la operación por un fallo definitivo. |
| `EXPIRED` | Expirada | Se agotó el plazo de validación. Si el trámite sigue pendiente, iniciá una solicitud nueva. |

## Consultar registros desde el panel de la organización

1. Iniciá sesión con tu cuenta de operador. Si tenés acceso a varias organizaciones, seleccioná la correspondiente.
2. Abrí **Registros de identidad → Validaciones de identidad**. Pegá el identificador en **Identificador de transacción** y presioná **Buscar**. También podés filtrar por fecha, origen o estado.
3. Presioná **Ver detalle** para consultar el resultado y el estado. Si tu rol tiene acceso a los intentos, el detalle muestra el historial de esa validación.
4. Abrí **Registros de identidad → Intentos de validación** para revisar el listado de intentos por separado. El listado muestra el identificador de transacción, la organización, el estado y la etapa.

Cada acceso se muestra según los permisos de tu cuenta. Con una organización activa, el listado queda limitado a sus registros. La vista global requiere el permiso multitenant y una sesión sin organización activa.

### Generar un enlace desde el panel

Con una organización activa, abrí **Validaciones de identidad** y presioná **Generar enlace de validación**. Copiá el enlace o descargá el QR para compartirlo. Seleccioná **Consultar estado** para localizar la transacción. Mientras espere datos y siga vigente, también podés recuperar el enlace desde **Ver detalle**.

### Habilitar una organización

Si administrás la plataforma, abrí **Tenants**, editá la organización y buscá **Configuración de validación de identidad**. Activá **Servicio habilitado** para permitir solicitudes. Activá también **Validaciones web públicas** para que esa organización aparezca en la pantalla pública. Guardá los cambios.

Para compartir el enlace, abrí `/validar-identidad`, elegí la organización y usá **Copiar enlace directo** junto al campo **Enlace directo de validación**.

## Resolver problemas frecuentes

| Si pasa esto | Revisá esto |
| --- | --- |
| El navegador no abre la cámara. | Verificá el permiso de cámara del sitio, cerrá otras aplicaciones que la estén usando y volvé a presionar **Abrir cámara**. |
| La web muestra **Hay demasiadas solicitudes**. | Esperá un minuto antes de volver a intentar. |
| La API devuelve `400` o `413`. | Revisá los datos y el formato de la foto. El límite predeterminado es de 2 MB para el JPEG antes de codificarlo en Base64. |
| La API devuelve `401`, `403` o `498`. | Verificá la credencial, los permisos y la organización activa. Si el JWT venció, obtené uno nuevo. Para un `403` al iniciar, comprobá también que el servicio esté habilitado. |
| No encontrás una validación en el panel. | Revisá la organización activa y limpiá filtros como la fecha o el estado antes de buscar por identificador. |
