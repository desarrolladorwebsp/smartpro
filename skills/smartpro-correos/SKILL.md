---
name: smartpro-correos
description: Crear, modificar o revisar correos que envía el sistema SmartPro para SmartPro o SmartStudio, como autorizaciones, códigos, cotizaciones, reuniones, cobros y otras notificaciones. Usar para mantener la marca, accesibilidad y funcionamiento de cada correo.
---

# Correos corporativos de SmartPro

1. Ubica el correo en el repositorio SmartPro. Revisa cómo se envía, quién lo recibe y qué necesita hacer. Usa `lib/authorizations/email.ts` como ejemplo para una invitación, un código o un comprobante.
2. Genera HTML y texto plano con `renderCorporateEmail` de `lib/email/template.ts`. Usa `corporateEmailAgencyBrand` de `lib/email/brand.ts` cuando el sistema conoce la agencia emisora. Usa la identidad configurada para ese envío, el logo y los perfiles oficiales de esa agencia. Mantén los nombres de las redes legibles si el cliente bloquea imágenes.
3. Escribe un asunto claro y una vista previa breve. Saluda por nombre cuando esté disponible. Explica qué ocurrió y, si el usuario debe actuar, incluye un botón con un verbo y el enlace legible de respaldo. Indica el plazo real del enlace o código y menciona los adjuntos por su tipo.
4. Conserva la plantilla de tablas con estilos en línea, tipografía legible, contraste, texto alternativo para el logo y diseño que se adapte a móvil. Usa imágenes livianas en URLs públicas HTTPS en producción. Pasa los datos dinámicos al renderizador para que escape el HTML.
5. Mantén destinatarios, remitente configurado, adjuntos y reglas de reenvío del flujo. Usa el transporte compartido `lib/email/resend.ts`. En los correos de firma, muestra el código como texto seleccionable en el cuerpo. Excluye códigos y tokens del asunto, la vista previa y los registros. Conserva el enlace de firma directo y completo, incluido su fragmento.
6. Prueba con datos ficticios y captura local cuando el flujo lo permita. Comprueba el logo, las redes, el texto sin imágenes, la acción principal y cualquier adjunto. Revisa escritorio y móvil en un cliente de correo cuando esté disponible. Si se autoriza una prueba real, confirma la recepción en el buzón o en el proveedor y registra el resultado sin datos de acceso.
