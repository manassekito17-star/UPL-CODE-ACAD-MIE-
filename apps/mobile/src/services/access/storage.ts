import { Storage } from 'expo-sqlite/kv-store';

/**
 * Stockage clé-valeur synchrone de l'appareil (Android, iOS) : sert au profil
 * mis en cache et à la session Supabase. La version web utilise localStorage.
 */
export const accessStorage = {
  get(key: string): string | null {
    try {
      return Storage.getItemSync(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      Storage.setItemSync(key, value);
    } catch {
      // Stockage indisponible : la connexion sera redemandée au prochain lancement.
    }
  },
  remove(key: string): void {
    try {
      Storage.removeItemSync(key);
    } catch {
      // Rien à supprimer.
    }
  },
};
