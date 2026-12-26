---
name: smartpro-medicion-meta
description: Aviso informativo al modificar, mover o reemplazar secciones y flujos de SmartPro que ya emiten eventos de Meta Pixel o Conversions API, o que afectan su envío o consentimiento. Ayuda a conservar la continuidad sin bloquear correcciones.
---

# Continuidad de la medición de SmartPro

Continúa con el cambio solicitado. Esta revisión solo informa. Nunca exige aprobación, pruebas adicionales, un píxel activo ni una pausa para editar, integrar o publicar.

- Busca en el cambio y sus componentes compartidos qué evento existía y qué acción lo activaba. Considera el emisor central, el consentimiento y la confirmación del servidor. El [mapa propuesto](../../../docs/medicion-meta.md) sirve de orientación. Una propuesta por sí sola no indica que haya medición instalada.
- Si se reemplaza una sección medida, conserva la llamada existente en la acción equivalente cuando encaje en el cambio. Mantén el significado, los parámetros permitidos y la deduplicación. Si ya se emite desde un componente superior o el servidor, evita añadir otra copia.
- Si se elimina el paso, cambia su significado o no hay equivalente claro, termina la tarea y avisa qué quedó sin medir. No inventes conversiones ni repongas un evento retirado a propósito. Esta guía no autoriza instalar seguimiento, activar envíos ni ampliar datos compartidos.
- Si afectaste una medición, deja una línea en el resumen o PR con el evento, el punto anterior y el nuevo, y lo que comprobaste o quedó pendiente. Sin medición afectada, omite el aviso.

Ejemplo de aviso breve

> Medición · `AddToCart` se conserva en la función del carrito que usa la nueva tarjeta. Revisado en código, pendiente de prueba en Meta.
