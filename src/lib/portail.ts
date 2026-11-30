/**
 * Arrivée sur le site par un lien extérieur (WhatsApp, recherche, adresse tapée) : au lieu de charger
 * l'accueil, une page légère demande où aller (accueil, éditeurs, LARP…). Une fois par visite.
 */
export const PORTAIL_COOKIE = "zt_entree";

/** Robots, aperçus de liens et navigateurs automatisés : ils reçoivent la vraie page d'accueil. */
const ROBOTS = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse|headlesschrome/i;

export interface EntryRequest {
  method: string;
  pathname: string;
  search: string;
  host: string;
  header: (name: string) => string | null;
  hasCookie: boolean;
}

export function shouldShowPortal(r: EntryRequest): boolean {
  if (r.method !== "GET" || r.pathname !== "/" || r.search || r.hasCookie) return false;
  // Uniquement l'ouverture d'une page (pas les données de navigation interne ni les préchargements).
  if (r.header("rsc") || r.header("next-router-prefetch") || r.header("next-router-state-tree")) return false;
  if (/prefetch/i.test(r.header("purpose") ?? "") || /prefetch/i.test(r.header("sec-purpose") ?? "")) return false;
  const dest = r.header("sec-fetch-dest");
  if (dest ? dest !== "document" : !/text\/html/.test(r.header("accept") ?? "")) return false;
  if (ROBOTS.test(r.header("user-agent") ?? "")) return false;
  // Lien interne (logo, menu) : la personne est déjà sur le site.
  const referer = r.header("referer");
  if (referer) {
    try {
      if (new URL(referer).host === r.host) return false;
    } catch {
      /* adresse illisible : considérée comme extérieure */
    }
  }
  return true;
}
