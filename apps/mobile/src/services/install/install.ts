/**
 * Installation de l'application web (écran d'accueil, menu Démarrer).
 * Version native : l'application est déjà installée, rien à proposer.
 */
export type InstallState = 'installed' | 'ready' | 'ios' | 'manual' | 'native';

export const installState = (): InstallState => 'native';
export const subscribeInstall = (_listener: () => void): (() => void) => () => undefined;
export const promptInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => 'unavailable';
export const openInstallGuide = (): void => undefined;
