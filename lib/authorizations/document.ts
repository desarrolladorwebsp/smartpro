export const AGENCY_SIGNER_NAME = "Andrea Vidal";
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
    `El cliente autoriza a ${agencyName} a reproducir y publicar el material audiovisual indicado en este documento, para mostrar el trabajo de la agencia en su portafolio, sitio web y redes sociales propias.`,
    "La autorización es voluntaria y se limita a estos fines y canales. Cuando el material incluya imágenes o voces de otras personas identificables, deben obtenerse las autorizaciones que correspondan antes de su publicación.",
    `Cuando corresponda, el titular puede revocar su consentimiento para usos futuros escribiendo a ${agencyEmail}. Esta solicitud no tiene efectos retroactivos.`,
    "La persona que firma por el cliente declara que actúa en nombre propio o cuenta con facultades para representar al cliente en esta autorización.",
  ];
}

export const authorizationStatusLabels = {
  draft: "Borrador",
  client: "Pendiente del cliente",
  agency: "Pendiente de Andrea",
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
  deliveryPending: boolean;
};
