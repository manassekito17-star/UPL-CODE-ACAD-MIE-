/**
 * @jest-environment node
 */
import { installState, promptInstall, subscribeInstall } from '@/services/install/install.web';

// Fenêtre simulée : événements, matchMedia, navigateur.
function fakeWindow(opts: { standalone?: boolean; ua?: string } = {}) {
  const target = new EventTarget();
  const win = Object.assign(target, {
    matchMedia: () => ({ matches: opts.standalone === true }),
    navigator: { userAgent: opts.ua ?? 'Mozilla/5.0 (Linux; Android 14) Chrome/130', platform: 'Linux armv8l', maxTouchPoints: 5 },
    location: { assign: jest.fn() },
  });
  (globalThis as unknown as { window: unknown }).window = win;
  return win as typeof win & { __zenoraInstall?: unknown; __zenoraInstalled?: boolean };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('installation de l’application web', () => {
  it('distingue installée, iPhone et navigateur sans fenêtre d’installation', () => {
    fakeWindow({ standalone: true });
    expect(installState()).toBe('installed');
    fakeWindow({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' });
    expect(installState()).toBe('ios');
    fakeWindow();
    expect(installState()).toBe('manual');
  });

  it('ouvre la fenêtre du navigateur, prévient les abonnés et retient l’installation acceptée', async () => {
    const win = fakeWindow();
    const prompt = jest.fn(async () => undefined);
    win.__zenoraInstall = { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) };
    expect(installState()).toBe('ready');
    const listener = jest.fn();
    const stop = subscribeInstall(listener);
    await expect(promptInstall()).resolves.toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();
    expect(installState()).toBe('installed');
    stop();
  });

  it('un refus laisse la possibilité de réessayer plus tard (consignes)', async () => {
    const win = fakeWindow();
    win.__zenoraInstall = { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: 'dismissed' }) };
    await expect(promptInstall()).resolves.toBe('dismissed');
    expect(installState()).toBe('manual');
    await expect(promptInstall()).resolves.toBe('unavailable');
  });
});
