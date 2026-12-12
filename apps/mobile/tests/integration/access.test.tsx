import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { useAccessStore } from '@/features/access/accessStore';

// Le serveur (/api/inscription) est simulé : on vérifie ce que l'application lui envoie.
const mockFetch = jest.fn();
const realFetch = global.fetch;
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

const storage = jest.requireMock('@/services/access/storage') as {
  accessStorage: { get: (k: string) => string | null };
  __clear: () => void;
  __reseed: () => void;
};

const appDir = 'src/app';

beforeEach(() => {
  storage.__clear();
  useAccessStore.setState({ profile: null, screen: 'accueil' });
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = realFetch;
  storage.__reseed();
});

async function fillForm() {
  await fireEvent.press(screen.getByTestId('welcome-start'));
  expect(screen.getByTestId('signup-screen')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('signup-nom'), 'Mukendi');
  await fireEvent.changeText(screen.getByTestId('signup-prenom'), 'Grâce');
  await fireEvent.changeText(screen.getByTestId('signup-poste'), 'Graphiste');
  await fireEvent.press(screen.getByTestId('signup-province'));
  await fireEvent.press(screen.getByRole('button', { name: 'Lualaba' }));
  await fireEvent.changeText(screen.getByTestId('signup-telephone'), '081 234 5678');
  await fireEvent.press(screen.getByTestId('signup-consent'));
}

describe('accès : page d’accueil et inscription', () => {
  it('montre la page d’accueil à la place de l’éditeur, même sur un lien profond', async () => {
    await renderRouter(appDir, { initialUrl: '/new-document' });
    expect(screen.getByTestId('welcome-screen')).toBeTruthy();
    expect(screen.queryByTestId('home-screen')).toBeNull();
    expect(screen.getByText(/Le lien que vous avez reçu ouvre ZENORA DESIGN/)).toBeTruthy();
  });

  it('refuse un formulaire incomplet sans rien envoyer', async () => {
    await renderRouter(appDir, { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await fireEvent.press(screen.getByTestId('signup-submit'));
    expect(screen.getByText('Indiquez votre nom (60 caractères au plus).')).toBeTruthy();
    expect(screen.getByText('Choisissez votre province.')).toBeTruthy();
    expect(screen.getByText('Vous devez accepter l’enregistrement de ces informations.')).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('inscrit la personne, envoie le profil au serveur puis ouvre l’application', async () => {
    mockFetch.mockResolvedValue(reply(201, { id: 'x', creeLe: '2026-12-12T10:00:00Z', telephone: '+243812345678' }));
    await renderRouter(appDir, { initialUrl: '/' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('signup-submit'));

    expect(await screen.findByTestId('home-screen')).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, { method: string; body: string }];
    expect(url).toMatch(/\/api\/inscription$/);
    expect(init.method).toBe('POST');
    const sent = JSON.parse(init.body) as Record<string, unknown>;
    expect(sent).toMatchObject({ nom: 'Mukendi', prenom: 'Grâce', poste: 'Graphiste', province: 'Lualaba', consentement: true });
    expect(sent.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const cached = JSON.parse(storage.accessStorage.get('zenora.acces.profil') ?? '{}') as Record<string, unknown>;
    expect(cached).toMatchObject({ id: sent.id, province: 'Lualaba', telephone: '+243812345678' });
  });

  it('affiche une erreur claire si le serveur est injoignable, et reste sur le formulaire', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await renderRouter(appDir, { initialUrl: '/' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('signup-submit'));
    await waitFor(() => expect(screen.getByTestId('signup-failure')).toBeTruthy());
    expect(screen.getByText(/Vérifiez votre connexion Internet/)).toBeTruthy();
    expect(storage.accessStorage.get('zenora.acces.profil')).toBeNull();
    expect(screen.queryByTestId('home-screen')).toBeNull();
  });

  it('affiche le message du serveur quand il refuse l’inscription', async () => {
    mockFetch.mockResolvedValue(reply(429, { erreur: 'Trop d’inscriptions depuis ce réseau. Réessayez dans quelques minutes.' }));
    await renderRouter(appDir, { initialUrl: '/' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('signup-submit'));
    expect(await screen.findByText(/Trop d’inscriptions depuis ce réseau/)).toBeTruthy();
    expect(storage.accessStorage.get('zenora.acces.profil')).toBeNull();
  });

  it('se déconnecte depuis les paramètres et revient à la page d’accueil', async () => {
    storage.__reseed();
    useAccessStore.setState({ profile: JSON.parse(storage.accessStorage.get('zenora.acces.profil') ?? 'null') });
    await renderRouter(appDir, { initialUrl: '/settings' });
    expect(screen.getByText('Jest Test')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-sign-out'));
    expect(await screen.findByTestId('welcome-screen')).toBeTruthy();
    expect(storage.accessStorage.get('zenora.acces.profil')).toBeNull();
  });
});
