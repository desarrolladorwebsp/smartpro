import { getAppUrl } from "../app-url";

export const EMAIL_BRAND = {
  name: "SmartPro",
  signature: "Equipo SmartPro",
  logoPath: "/images/logo/logo-smartpro-01.png",
  logoWidth: 180,
  logoHeight: 54,
  colors: {
    navy: "#101024",
    violet: "#6D28D9",
    magenta: "#EC168C",
    white: "#FFFFFF",
    background: "#F8F7FC",
    surface: "#FFFFFF",
    ink: "#0B0B14",
    muted: "#6E6B7B",
    highlightBg: "#F3F0FA",
    border: "#E8E5EF",
  },
  fonts: 'Arial, Helvetica, sans-serif',
} as const;

export type CorporateEmailSocialLink = {
  icon: "instagram" | "facebook" | "linkedin" | "youtube" | "tiktok";
  label: string;
  href: string;
};

// Public profiles from smartpro.cl and smartstudio.cl. PNG icons adapted from
// Font Awesome Free (CC BY 4.0), https://fontawesome.com/license/free.
const agencySocialLinks: Record<string, readonly CorporateEmailSocialLink[] | undefined> = {
  smartpro: [
    { icon: "instagram", label: "Instagram", href: "https://www.instagram.com/smartpro.chile/" },
    { icon: "facebook", label: "Facebook", href: "https://www.facebook.com/profile.php?id=61578074040951" },
    { icon: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/company/smart-pro-chile/" },
    { icon: "youtube", label: "YouTube", href: "https://www.youtube.com/@SmartPro-l3l" },
  ],
  smartstudio: [
    { icon: "instagram", label: "Instagram", href: "https://www.instagram.com/smartstudiochile/" },
    { icon: "facebook", label: "Facebook", href: "https://www.facebook.com/profile.php?id=61594212536045&locale=es_LA" },
    { icon: "tiktok", label: "TikTok", href: "https://www.tiktok.com/@smartstudio.cl" },
    { icon: "youtube", label: "YouTube", href: "https://www.youtube.com/@SmartStudioAgencia" },
  ],
};

export function corporateEmailAgencyBrand(agency: { id: string; brandName: string; logoUrl: string }) {
  const logo = agency.logoUrl.trim();
  const defaultSmartProLogo = agency.id === "smartpro" && (!logo || logo === "/images/logo/logo-smartpro-full.png");
  return {
    brandName: agency.brandName,
    brandLogoUrl: defaultSmartProLogo ? EMAIL_BRAND.logoPath : logo || (agency.id === "smartstudio" ? "/images/email/logo-smartstudio.png" : ""),
    socialLinks: agencySocialLinks[agency.id],
  };
}

export function normalizeAppUrl(appUrl = getAppUrl()): string {
  const base = appUrl.trim().replace(/\/$/, "");

  if (!base) {
    throw new Error("APP_URL no está definido.");
  }

  let parsed: URL;

  try {
    parsed = new URL(base);
  } catch {
    throw new Error("APP_URL no es una URL válida.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("APP_URL debe usar HTTP o HTTPS.");
  }

  return base;
}

export function getEmailLogoUrl(appUrl = getAppUrl()): string {
  return `${normalizeAppUrl(appUrl)}${EMAIL_BRAND.logoPath}`;
}

export function assertHttpUrl(url: string, label = "La URL"): string {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${label} no es válida.`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} debe usar HTTP o HTTPS.`);
  }

  return url;
}
