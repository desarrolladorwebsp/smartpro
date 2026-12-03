export const AGENCY_SIGNER_NAME = "Andrea Vidal";
export const DEFAULT_AUTHORIZATION_COPY_EMAIL = "cgallo@smartpro.cl";
export const AUTHORIZATION_TEMPLATES = [
  {
    id: "uso-audiovisual",
    version: 1,
    title: "Uso de material audiovisual",
    documentTitle: "Autorización de uso de material audiovisual",
    material: "Todo el material audiovisual del proyecto que se capte durante la grabación o sesión en curso al momento de firmar esta autorización.",
    terms: describeAudiovisualUse,
  },
] as const;

export type AuthorizationDocument = {
  templateId: string;
  version: number;
  title: string;
  clientName: string;
  clientRut: string;
  project: string;
  material: string;
  agency: {
    id: string;
    brandName: string;
    legalName: string;
    rut: string;
    address: string;
    phone: string;
    email: string;
    website: string;
    logoUrl: string;
  };
  clientSigner: string;
  agencySigner: string;
  terms: string[];
};

function describeAudiovisualUse(agencyName: string, agencyEmail: string) {
  return [
    "La grabación, la fotografía y el registro de audio se realizan para producir y entregar el servicio contratado. La publicación del material en los canales de la agencia requiere la aceptación expresa de esta autorización mediante firma.",
    `Al firmar, autorizo a ${agencyName} a reproducir y publicar el material audiovisual identificado en este documento, incluida mi imagen y mi voz cuando aparezcan en él, únicamente para mostrar el trabajo de la agencia en su portafolio, sitio web y redes sociales propias. Si el material incluye a otras personas identificables, antes de publicarlo se deberá contar con la autorización de cada una o de quien tenga facultades para representarla.`,
    "Esta autorización es voluntaria e independiente de la contratación. Puedo decidir si autorizo la publicación y seguir contratando y recibiendo los servicios acordados en las mismas condiciones. La agencia conservará una copia firmada como respaldo del permiso otorgado.",
    `Cuando corresponda, el titular puede revocar su consentimiento para usos futuros escribiendo a ${agencyEmail}. Esta solicitud no tiene efectos retroactivos.`,
    "La persona que firma por el cliente declara que actúa en nombre propio o cuenta con facultades para representar al cliente en esta autorización.",
  ];
}

export const authorizationStatusLabels = {
  draft: "Borrador",
  client: "Pendiente del cliente",
  agency: "Pendiente de Andrea",
  manual: "Pendiente de firma manual",
  signed: "Firmada",
  canceled: "Anulada",
} as const;

export type AuthorizationStatus = keyof typeof authorizationStatusLabels;
export type AuthorizationListItem = {
  id: string;
  clientKey: string;
  clientName: string;
  project: string;
  agency: string;
  status: AuthorizationStatus;
  manual: boolean;
  hasClientEmail: boolean;
  deliveryPending: boolean;
  copyPending: boolean;
};
