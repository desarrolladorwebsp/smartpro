# Alta de clientes desde el primer mensaje de WhatsApp

En SendPulse, abre **Chatbots → Smart Pro → Configuración del bot → Webhooks** y selecciona **Mensaje entrante**. Configura la URL HTTPS `/api/webhooks/sendpulse/incoming?key=<token privado>` de SmartPro con `SENDPULSE_INCOMING_TOKEN` y el ID del bot conectado en `SENDPULSE_WHATSAPP_BOT_ID`. Mantén privada la URL completa.

SmartPro crea la ficha con el primer mensaje que recibe de un contacto sin ficha, aunque el mensaje active palabras clave o el cliente ya haya conversado por WhatsApp antes de configurar la integración. Los siguientes mensajes reutilizan la ficha. SmartPro extrae la referencia del anuncio si está presente y reconoce solicitudes explícitas de servicios en respuestas del bot y textos breves. El CRM guarda el servicio identificado sin copiar el texto del mensaje ni archivos adjuntos.

## Reglas por anuncio

Un administrador puede abrir **Clientes → Anuncios de SendPulse**, editar una regla, pausarla o registrar un anuncio por su ID. El ID permite distinguir anuncios con el mismo título. Los anuncios nuevos aparecen como **Pendiente**. Solo las reglas activas sugieren servicios. La asignación de las altas nuevas es única para todo el CRM, incluso con anuncios pendientes, pausados o configurados anteriormente para otra persona. Si la cuenta responsable está inactiva o eliminada, la ficha se guarda sin responsable para que administración pueda asignarla manualmente.

Las reglas de anuncio se aplican al dar de alta un cliente. Las fichas existentes conservan su responsable. Una solicitud explícita de servicio reemplaza los íconos sugeridos por el anuncio y mantiene la asignación. La fecha de la solicitud permite descartar reintentos más antiguos.

## Solicitud API desde un flujo

Para acciones explícitas en flujos de SendPulse, también está disponible el formato de **Solicitud API**.

- Método `POST` y ruta `/api/webhooks/sendpulse` en un servidor de SmartPro accesible por HTTPS.
- Encabezado `Authorization: Bearer <token de SmartPro>` o `bearer: <token de SmartPro>`.
- Cuerpo JSON, con las variables del bot seleccionadas en el editor de SendPulse.

```json
{
  "id": "{{contact_id}}",
  "nombre": "{{name}}",
  "telefono": "{{phone}}",
  "disparador": "nuevo_contacto"
}
```

En SmartPro, define el mismo token en `SENDPULSE_WEBHOOK_TOKEN`. `SENDPULSE_API_KEY` es la clave de la cuenta de SendPulse que permite consultar el contacto por ID. Si falta esa clave o la consulta falla, SmartPro puede usar el nombre y el teléfono recibidos en la solicitud.

Aplica las migraciones del CRM en la base local antes de probar. La respuesta `true` indica que el contacto se guardó o que ya tiene una ficha. SmartPro busca coincidencias por ID de SendPulse, teléfono o correo y conserva la etapa y la clasificación de las fichas existentes. Si los datos coinciden con distintas fichas, responde `409` para que se pueda revisar la coincidencia. Una ficha nueva queda en la columna **SendPulse** como **Activo**, con origen **SendPulse +56 9 2250 7731**. Las fichas con un contacto vinculado a SendPulse pueden mostrar la pestaña **SendPulse** aunque tengan otro origen registrado.


Si un flujo es el primero en registrar un contacto de un anuncio, incluye los campos opcionales `anuncio_id` y `anuncio_nombre` para atribuir el alta. Selecciona en SendPulse los códigos de la referencia del anuncio que correspondan. El webhook de mensajes también puede leer `referral.source_id` y `referral.headline` cuando vienen en el mensaje.

Para enviar un servicio seleccionado desde un flujo, agrega `servicio` con la clave del servicio, por ejemplo `WEB_DEVELOPMENT`, y `solicitado_en` con la fecha y hora de la solicitud. Envía un timestamp Unix o una fecha ISO con zona horaria. Si llega una referencia de anuncio después de crear la ficha, queda registrada y la asignación original se conserva.

## Indicadores del resumen

Al crear una ficha automática, la misma transacción guarda su identificador y fecha de alta en `SendpulseLead`. El registro mantiene el mes original aunque se archive u oculte la ficha. Vincular una ficha previa o recibir otro mensaje no genera un lead. La fecha corresponde al alta en SmartPro y puede diferir de la primera conversación en WhatsApp.

Aplicar `prisma/migrations/20261221160000_sendpulse_leads/migration.sql` antes de activar el nuevo código. El prebuild de producción ya la ejecuta. Se puede repetir para incorporar altas recibidas durante la transición. Recupera fichas fechadas con registro SendPulse y, si falta la fuente, exige origen SendPulse, contacto vinculado y coincidencia del identificador y fecha originales. Los meses sin registros verificables pueden tener cobertura parcial.

El selector usa America/Santiago. El gráfico termina en el mes elegido. El mes en curso se compara hasta el mismo día del mes anterior, limitado al último día disponible en ambos. Sin base previa no se calcula variación.

Los resultados de cada grupo se actualizan hasta hoy. Una ficha cuenta como cotizada si tiene una cotización enviada, aceptada o rechazada, y como convertida con al menos una venta posterior al alta, sin anular ni ocultar. Cada ficha cuenta una vez por indicador. Quedan pendientes las fichas visibles en SendPulse o Nuevo, sin archivo, contacto inicial registrado, cotización enviada ni venta vigente. Este indicador depende del registro de gestión en el CRM.
