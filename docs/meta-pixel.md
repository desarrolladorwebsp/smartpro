# Medición del sitio principal de SmartPro

El ID público del origen web de SmartPro se configura en `NEXT_PUBLIC_META_PIXEL_ID` antes de compilar. Sin ID o sin aceptación de marketing, no se inicia el píxel. Mantener desactivadas la captura automática de eventos y la coincidencia automática avanzada en Meta. Verificar en «Probar eventos» del conjunto correcto tras publicar. Revisar las URL, el referente y los parámetros en cada prueba.

El conjunto web creado para el sitio se llama **SmartPro | smartpro.cl**. La variable de compilación se configura exclusivamente en el entorno Production del proyecto existente de Vercel.

| Evento | Cuándo se envía | Qué permite comparar |
| --- | --- | --- |
| PageView | Inicio, tarifario, checkout y retorno web sin número de orden en la URL | Entradas por página |
| ScrollDepth, SectionView | Avance del 25, 50, 75 y 90 % del recorrido desplazable y entrada de una sección visible | Alcance de las secciones y llamadas a la acción |
| ViewContent, ServiceOutbound | Consulta de un servicio o plan y salida a un sitio externo, respectivamente | Interés y derivaciones a otros dominios |
| LeadFormStart | Primera edición del formulario | Formularios iniciados frente a resultados por ubicación |
| QuotePrepared | El tarifario genera el resumen | Solicitudes preparadas frente a clics de contacto |
| Contact | Clic a WhatsApp o correo | Intenciones por canal. Filtrar ayuda_pago para excluir soporte |
| Lead | El CRM confirma una consulta verificada de portada. Se excluyen duplicados, revisión y recuperación manual. El intento conserva su ID al reintentar | Consultas recibidas, incluidas reconsultas. Consultar el CRM para altas únicas |
| ScheduleClick, Schedule | Clic de agenda y confirmación del widget de Calendly | Reservas observables. La pestaña externa solo registra la salida |
| AddToCart, InitiateCheckout | Plan admitido en el carrito y checkout con artículos tras hidratar | Paso del carrito a la contratación |
| PaymentStarted | La pasarela entrega una sesión de pago | Intentos de pago frente a pagos confirmados |
| Purchase | Orden directa pagada y confirmada por la pasarela con un comprobante de navegador válido | Importes en CLP y contrataciones web |

El comprobante firmado con el secreto de sesión del sitio dura 24 horas y corresponde al último intento de este navegador. El navegador vuelve a consultar si el pago sigue pendiente. La medición depende de que el visitante vuelva al sitio en ese plazo, acepte la medición y pueda cargar el píxel. Contrastar con las órdenes del sistema. No se incluyen pagos de cotizaciones privadas, abonos ni ventas en otros dominios.

Probar en un entorno aislado con el SDK interceptado. Verificar que al rechazar o revocar el consentimiento cesen los envíos, que un fallo del CRM no genere un Lead y que ni alterar la URL ni recargar la confirmación sume compras. No enviar conversiones ficticias al conjunto de producción. Al reemplazar secciones, conservar el evento en la acción equivalente y comunicar cualquier cambio de cobertura. Es un aviso informativo, nunca un requisito de publicación.

## Google Analytics 4

Configurar `NEXT_PUBLIC_GA_MEASUREMENT_ID` en Production con el ID del flujo web de smartpro.cl. La etiqueta se inicia tras aceptar Google Analytics, con una preferencia independiente de Meta. Mantener desactivada la medición mejorada en el flujo: las visitas y eventos de negocio se registran desde el código. Las funciones publicitarias de Google están deshabilitadas.

| Evento de Meta | Evento de GA4 |
| --- | --- |
| PageView | `page_view` |
| ViewContent | `view_content` |
| Contact | `contact` |
| Lead | `generate_lead` |
| Schedule | `schedule` |
| AddToCart | `add_to_cart` |
| InitiateCheckout | `begin_checkout` |
| Purchase | `purchase` |
| ScrollDepth | `scroll_depth` |
| SectionView | `section_view` |
| LeadFormStart | `lead_form_start` |
| QuotePrepared | `quote_prepared` |
| PaymentStarted | `payment_started` |
| ScheduleClick | `schedule_click` |
| ServiceOutbound | `service_outbound` |

Los eventos de comercio electrónico incluyen artículos del catálogo, moneda CLP, valor neto de los artículos y, para compras, impuestos y un identificador opaco de transacción. La navegación usa URL y referentes acotados; se admiten parámetros UTM simples para atribución. El consentimiento de cada proveedor controla sus propios envíos. Verificar visitas y eventos en Tiempo real tras publicar y contrastar los eventos clave `generate_lead` y `purchase` con el CRM y las órdenes reales.
