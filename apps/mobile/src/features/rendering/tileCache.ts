import type { SkImage } from '@shopify/react-native-skia';

import { NO_RESOURCES, type RenderResources } from '@/engine/renderer';

/**
 * Images que l'application vient de produire (tuiles peintes, calques
 * fusionnés) : elles sont déjà décodées, l'affichage les utilise tout de
 * suite au lieu de relire le fichier (pas de clignotement après un coup de
 * pinceau). Les entrées qui ne servent plus sont retirées par le fournisseur
 * de ressources de rendu.
 */
export const producedImages = new Map<string, SkImage>();

/** Images à garder même si aucun calque ne les utilise (masque du mode Masque). */
export const pinnedImages = new Set<string>();

/** Ressources de rendu de l'éditeur affiché (pour les commandes hors rendu : pipette, fusion…). */
let current: RenderResources = NO_RESOURCES;
export const currentResources = (): RenderResources => current;
export function setCurrentResources(resources: RenderResources): void {
  current = resources;
}
