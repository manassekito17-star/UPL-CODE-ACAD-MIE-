import { create } from 'zustand';

import { readCachedProfile, signOutDevice, type Profile } from '@/services/access';

interface AccessState {
  /** Profil de la personne inscrite sur cet appareil ; null tant qu'elle ne l'est pas. */
  profile: Profile | null;
  /** Écran affiché à une personne non inscrite. */
  screen: 'accueil' | 'inscription';
  setProfile: (profile: Profile) => void;
  showScreen: (screen: 'accueil' | 'inscription') => void;
  signOut: () => Promise<void>;
}

/** État d'accès : lu une fois au démarrage depuis le stockage de l'appareil. */
export const useAccessStore = create<AccessState>((set) => ({
  profile: readCachedProfile(),
  screen: 'accueil',
  setProfile: (profile) => set({ profile }),
  showScreen: (screen) => set({ screen }),
  signOut: async () => {
    await signOutDevice();
    set({ profile: null, screen: 'accueil' });
  },
}));
