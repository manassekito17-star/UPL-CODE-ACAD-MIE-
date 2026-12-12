/**
 * Web : localStorage. Il peut être absent ou refuser l'écriture (navigation
 * privée, données du site bloquées) : chaque accès est protégé.
 */
export const accessStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Écriture refusée : la connexion sera redemandée à la prochaine visite.
    }
  },
  remove(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Rien à supprimer.
    }
  },
};
