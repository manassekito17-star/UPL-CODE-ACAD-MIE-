import type { ReactNode } from 'react';

import { useAccessStore } from './accessStore';
import { SignUpScreen } from './SignUpScreen';
import { WelcomeScreen } from './WelcomeScreen';

/**
 * Porte d'entrée : tant que la personne ne s'est pas inscrite sur cet
 * appareil, quel que soit le lien ouvert, elle voit la page d'accueil puis le
 * formulaire. Une fois inscrite, l'application s'ouvre à l'adresse demandée.
 * La page d'accueil ne charge pas le moteur graphique : elle s'affiche vite.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const profile = useAccessStore((s) => s.profile);
  const screen = useAccessStore((s) => s.screen);
  if (profile) return children;
  return screen === 'inscription' ? <SignUpScreen /> : <WelcomeScreen />;
}
