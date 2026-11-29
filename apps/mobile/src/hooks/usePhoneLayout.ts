import { useWindowDimensions } from 'react-native';

import { useBreakpoint } from './useBreakpoint';

/**
 * Hauteur minimale pour l'espace studio avec dock de panneaux : en dessous
 * (téléphone en paysage), les panneaux passent dans une colonne d'icônes.
 */
export const STUDIO_MIN_HEIGHT = 520;

/** Écran de téléphone (portrait ou paysage) : panneaux en fenêtres flottantes, pas de dock. */
export function usePhoneLayout(): boolean {
  const breakpoint = useBreakpoint();
  const { height } = useWindowDimensions();
  return breakpoint === 'compact' || height < STUDIO_MIN_HEIGHT;
}
