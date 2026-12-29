# Analítica web de SmartPro

Vista administrativa: `/dashboard/analitica`, exclusiva para usuarios con rol ADMIN. Permite elegir un sitio y consultar los últimos 7, 30 o 90 días. El periodo usa las sesiones iniciadas en ese intervalo; las aprobaciones de órdenes posteriores pueden actualizar sus resultados.

## Indicadores (12)

| Indicador | Definición |
| --- | --- |
| Visitantes únicos | Identificadores aleatorios de navegador que iniciaron sesiones autorizadas. |
| Páginas vistas | Vistas explícitas del sitio público permitido; una recarga es una nueva vista. |
| Origen de tráfico | Sesiones clasificadas por búsqueda orgánica, pago, redes, correo, referencia o directo. |
| Abandono | Proporción de sesiones inactivas 30 minutos, con una sola vista y sin interacción, formulario, carrito o conversión. |
| Core Web Vitals | LCP, INP y CLS al percentil 75 de los documentos públicos con muestras autorizadas. |
| Errores 404 | Accesos observados a rutas inexistentes públicas, con rutas privadas o identificadores acotados. |
| Enlaces rotos | Enlaces internos del sitio comprobados mediante el diagnóstico técnico; errores HTTP separados de solicitudes sin respuesta. |
| Indexabilidad técnica | Sitemap, robots.txt, directivas noindex y URL canónica de las páginas del sitio. La indexación real requiere Search Console. |
| Formularios | Sesiones con vista, inicio, intento y envío. Se muestran las consultas confirmadas por el servidor por separado. |
| Carritos abandonados | Sesiones inactivas 30 minutos con carrito o checkout, sin orden atribuida pagada y confirmada. |
| Contrataciones | Órdenes directas atribuidas, pagadas y verificadas por la pasarela; importe CLP desde la orden, sin pagos simulados. |
| Conversión por página | Sesiones medidas con lead o compra confirmada sobre sesiones con vistas, por página de entrada. |

## Modelo de datos

Las tablas `AnalyticsSite`, `AnalyticsSession`, `AnalyticsEvent`, `AnalyticsOrderAttribution` y `AnalyticsSeoAudit` viven en la MariaDB existente. La migración registra inicialmente SmartPro (`smartpro.cl`); cada sesión y evento queda asociado a un sitio. Los datos de terceros requerirán una integración autenticada futura, con su propio `siteId`. La vista filtra por ese identificador. No se incorporan sitios de clientes automáticamente.

La recepción pública `/api/measurement/internal` solo acepta eventos permitidos del sitio SmartPro, orígenes válidos, IDs aleatorios y rutas sanitizadas. La limitación por minuto usa solo identificadores temporales derivados mediante HMAC. El consentimiento es independiente de Meta y GA4, y al retirarlo se eliminan los identificadores locales. Los leads se atribuyen tras el registro confirmado del servidor y las órdenes se vinculan al iniciar el pago; el informe consulta el estado real de la orden. Se deduplican los reintentos por ID de evento y por orden. No se mandan campos del formulario, datos de contacto, tokens de pago ni URLs privadas a la medición interna.

Los diagnósticos SEO se guardan en MariaDB y pueden ejecutarse desde la vista administrativa. El cron protegido `/api/cron/analitica-seo` ejecuta una revisión diaria a las 08:10 UTC para SmartPro. Limita la inspección a páginas y enlaces internos públicos y evita redirecciones a otros dominios. Los resultados históricos se conservan para comparar cambios.

Meta y GA4 continúan utilizando sus eventos existentes y sus preferencias independientes. La analítica nueva reutiliza las acciones equivalentes y evita crear conversiones a partir de un simple clic o de una URL de confirmación.

## Embudo e informe de medición propia

La migración adicional `20261229013000_analytics_funnel` agrega columnas opcionales para conservar las sesiones anteriores. Las sesiones nuevas guardan la categoría de ancho de pantalla inicial y códigos públicos de campaña y anuncio (`utm_campaign` y `utm_content`). Los códigos admiten de 1 a 64 caracteres ASCII, comienzan por una letra y aceptan letras, números, guiones y guiones bajos. No se aceptan siete dígitos consecutivos. Usar solo códigos de campaña, nunca información personal. Los datos anteriores sin códigos o detalles no se reconstruyen.

El formulario de portada se mide al entrar en pantalla, al editar y al intentar enviar. Los pasos se cuentan una vez por sesión aunque haya reintentos. Una etapa posterior implica haber alcanzado las anteriores. Los errores de validación y los fallos de envío pueden coincidir con una finalización posterior. Una respuesta satisfactoria, incluida la recepción para revisión, se cuenta como envío observado. Solo el servidor puede registrar una consulta confirmada. Los informes no leen fichas, notas ni tareas del CRM.

El abandono del formulario requiere un inicio sin envío y 30 minutos de inactividad. Se muestra el nombre del último campo editado, nunca su contenido. El tiempo visible se estima en intervalos de hasta 30 segundos con la pestaña visible y hasta un minuto desde la última interacción. Las secciones, la profundidad de desplazamiento y los clics se muestran como eventos. Ni un clic en agendar ni un inicio de pago representan una compra.

La descarga `/dashboard/analitica/descargar?site=smartpro&days=30` requiere rol ADMIN. El CSV usa UTF-8 con BOM y punto y coma. Incluye datos agregados del sitio y periodo aplicados, sin identificadores de sesión o visitante. Utiliza el mismo cálculo que la vista. La importación de informes desde plataformas publicitarias queda fuera de esta etapa.
