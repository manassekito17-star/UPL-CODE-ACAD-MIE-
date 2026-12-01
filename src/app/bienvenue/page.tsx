import type { Metadata } from "next";
import { WorkspaceHome } from "@/components/workspace/workspace-home";
import { getCurrentUser } from "@/lib/auth";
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
export default async function Bienvenue() {
  // Compte déjà ouvert sur cet appareil : la personne voit tout de suite qu'elle est dans son compte.
  const user = await getCurrentUser();
  return <WorkspaceHome account={user ? { name: user.fullName, avatarUrl: user.avatarUrl } : null} />;
}
