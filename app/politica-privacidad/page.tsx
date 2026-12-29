import { Preferences } from "@/components/measurement/MetaMeasurement";
import type { Metadata } from "next";

import { JsonLd } from "@/components/seo/JsonLd";

export const metadata: Metadata = {
  title: "Política de privacidad",
  description:
    "Conoce cómo SmartPro recopila, usa y protege la información personal de clientes y contactos.",
  alternates: {
    canonical: "/politica-privacidad",
  },
  robots: {
    index: true,
    follow: true,
  },
};

const breadcrumbSchema = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    {
      "@type": "ListItem",
      position: 1,
      name: "Inicio",
      item: "https://smartpro.cl/",
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Política de privacidad",
      item: "https://smartpro.cl/politica-privacidad",
    },
  ],
};

export default function PoliticaPrivacidadPage() {
  return (
    <>
      <JsonLd data={breadcrumbSchema} />
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="mb-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">SmartPro</p>
          <h1 className="mt-3 text-[clamp(1.75rem,1.1rem+2vw,2.5rem)] font-bold tracking-[-0.05em] text-foreground">Política de privacidad</h1>
        </div>

        <div className="space-y-6 text-base leading-7 text-muted">
          <p>
            En SmartPro, valoramos la confianza de nuestros clientes, prospectos y contactos. Esta política explica
            cómo recopilamos, usamos y protegemos la información personal que compartes con nosotros a través de
            nuestra web, formularios de contacto, WhatsApp y otros canales de comunicación.
          </p>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Información que recopilamos</h2>
            <p className="mt-3">
              Podemos recolectar información como nombre, empresa, correo electrónico, teléfono, mensaje y otras
              referencias que nos proporciones al contactarnos con SmartPro.
            </p>
          </section>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Uso de la información</h2>
            <p className="mt-3">
              Usamos la información para responder consultas, gestionar proyectos, coordinar cotizaciones, atender
              solicitudes de servicio, comunicarnos por correo o WhatsApp y ofrecer una mejor experiencia digital.
            </p>
          </section>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Protección del formulario</h2>
            <p className="mt-3">
              Usamos Cloudflare Turnstile para detectar envíos automatizados. Cloudflare puede procesar la
              dirección IP y señales del navegador durante la verificación. Nuestro servidor valida el
              comprobante sin enviar los campos del formulario a Cloudflare. Si la verificación falla o
              detectamos indicios de spam, guardamos la consulta para que un administrador la revise.
              Puedes consultar la <a className="font-semibold text-primary underline" href="https://www.cloudflare.com/privacypolicy/">política de privacidad de Cloudflare</a>.
            </p>
          </section>

          <section id="medicion">
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Medición opcional</h2>
            <p className="mt-3">
              Si lo autorizas, usamos el píxel de Meta y cookies para medir la navegación, el interés en servicios,
              los contactos, las reservas y las compras, y evaluar campañas. Meta puede recibir información del
              dispositivo, identificadores del navegador, la página visitada, las acciones y el importe de la compra.
              Excluimos de los eventos los campos del formulario y los datos de pago. Guardamos una referencia
              de verificación de compra por un máximo de 24 horas.
            </p>
            <p className="mt-3">
              Con tu autorización independiente, usamos Google Analytics 4 y sus cookies para analizar el origen
              de las visitas, la navegación, el interés en servicios y las conversiones. Enviamos eventos del
              sitio público y excluimos los campos de formularios, datos de contacto y datos de pago. Puedes
              consultar <a className="underline" href="https://policies.google.com/technologies/partner-sites">cómo utiliza Google la información de sitios web que utilizan sus servicios</a>.
            </p>
            <p className="mt-3">
              Con tu consentimiento independiente, SmartPro registra en su base de datos la navegación pública,
              el canal de llegada, los códigos de campaña y anuncio, la categoría de pantalla, el tiempo visible aproximado,
              las interacciones y el rendimiento técnico mediante identificadores aleatorios del navegador y la sesión.
              Para detectar problemas de uso registramos qué campo se editó, los intentos de envío y si hubo errores.
              Las consultas y compras confirmadas pueden asociarse a la sesión autorizada. Los eventos de navegación excluyen
              el contenido de los campos, los datos de pago, la URL privada y la dirección IP.
              Los identificadores se eliminan del navegador al retirar el consentimiento. Los registros históricos de medición
              pueden mantenerse para analizar resultados. Las verificaciones técnicas del sitio se realizan sin seguir a visitantes.
            </p>
            <p className="mt-3">
              Si aceptas la medición, recordaremos tu autorización en este navegador mientras se mantenga almacenada.
              Si rechazas, la medición correspondiente permanecerá desactivada y volveremos a consultarte en una nueva visita.
              Para solicitar la baja de tu consentimiento o ayuda para gestionar tus preferencias, puedes escribirnos a{" "}
              <a className="font-semibold text-primary underline" href="mailto:contacto@smartpro.cl">contacto@smartpro.cl</a>.
              También puedes retirar tu autorización en cualquier momento mediante los controles siguientes.
            </p>
            <Preferences />
          </section>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Protección de datos</h2>
            <p className="mt-3">
              Adoptamos medidas razonables para proteger la información contra accesos no autorizados, uso indebido,
              pérdida o divulgación. Sin embargo, ninguna transmisión digital es 100% infalible.
            </p>
          </section>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Compartir información</h2>
            <p className="mt-3">
              No vendemos ni alquilamos tu información personal. Además de la medición que autorices, compartiremos información solo cuando sea
              necesario para brindar el servicio solicitado o cuando exista un requerimiento legal.
            </p>
          </section>

          <section>
            <h2 className="mt-6 text-2xl font-bold tracking-[-0.04em] text-foreground">Contacto</h2>
            <p className="mt-3">
              Si tienes dudas sobre esta política o quieres gestionar tus datos, puedes escribirnos a
              contacto@smartpro.cl o comunicarte con nosotros por WhatsApp.
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
