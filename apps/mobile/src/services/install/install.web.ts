/**
 * Installation de l'application web (écran d'accueil, menu Démarrer).
 *
 * public/index.html capte l'événement « beforeinstallprompt » dès le
 * chargement (avant React) et le range dans window.__zenoraInstall, puis
 * signale chaque changement par l'événement « zenora-install-change ».
 *  - installed : ouverte depuis l'application installée, ou installation faite ;
 *  - ready     : le navigateur (Chrome, Edge, Samsung Internet…) propose sa fenêtre d'installation ;
 *  - ios       : iPhone / iPad, installation par Partager › Sur l'écran d'accueil ;
 *  - manual    : autre navigateur, consignes sur la page /installer/.
 */
export type InstallState = 'installed' | 'ready' | 'ios' | 'manual' | 'native';

interface InstallPromptEvent {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallWindow {
  __zenoraInstall?: InstallPromptEvent | null;
  __zenoraInstalled?: boolean;
}

const w = (): (Window & InstallWindow) | null => (typeof window === 'undefined' ? null : (window as Window & InstallWindow));

const standalone = (): boolean => {
  const win = w();
  if (!win) return false;
  const media = typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
  return media || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
};

const isIos = (): boolean => {
  const nav = w()?.navigator;
  if (!nav) return false;
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
};

export function installState(): InstallState {
  const win = w();
  if (!win) return 'manual';
  if (standalone() || win.__zenoraInstalled) return 'installed';
  if (win.__zenoraInstall) return 'ready';
  return isIos() ? 'ios' : 'manual';
}

export function subscribeInstall(listener: () => void): () => void {
  const win = w();
  if (!win) return () => undefined;
  win.addEventListener('zenora-install-change', listener);
  return () => win.removeEventListener('zenora-install-change', listener);
}

const notify = () => w()?.dispatchEvent(new Event('zenora-install-change'));

/** Ouvre la fenêtre d'installation du navigateur, quand il en propose une. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const win = w();
  const event = win?.__zenoraInstall;
  if (!win || !event) return 'unavailable';
  win.__zenoraInstall = null; // un événement ne sert qu'une fois
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') win.__zenoraInstalled = true;
    return outcome;
  } catch {
    return 'unavailable';
  } finally {
    notify();
  }
}

/** Page de consignes (iPhone, navigateurs sans fenêtre d'installation). */
export function openInstallGuide(): void {
  w()?.location.assign('/installer/');
}
