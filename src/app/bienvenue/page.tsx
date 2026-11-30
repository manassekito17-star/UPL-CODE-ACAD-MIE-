import type { Metadata } from "next";
import { WorkspaceHome } from "@/components/workspace/workspace-home";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Workspace — ${BRAND.name}`,
  description: BRAND.description,
};

/**
 * Arrivée par un lien (WhatsApp, recherche…) : le centre de travail. La personne choisit
 * l'éditeur, puis un langage compatible, ou reprend un travail récent. Affichée à chaque
 * ouverture du lien (voir src/proxy.ts) ; aussi accessible à l'adresse /bienvenue.
 */
export default function Bienvenue() {
  return <WorkspaceHome />;
}
