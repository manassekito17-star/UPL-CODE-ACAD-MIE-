import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { useAccessStore } from '@/features/access/accessStore';

// Supabase est simulé : on vérifie ce que l'application lui envoie.
const mockSignIn = jest.fn();
const mockGetSession = jest.fn();
const mockUpsert = jest.fn();
const mockSignOut = jest.fn(async () => ({ error: null }));
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { signInAnonymously: mockSignIn, getSession: mockGetSession, signOut: mockSignOut },
    from: (table: string) => ({ upsert: (row: unknown, opts: unknown) => mockUpsert(table, row, opts) }),
  }),
}));

const storage = jest.requireMock('@/services/access/storage') as {
  accessStorage: { get: (k: string) => string | null };
  __clear: () => void;
  __reseed: () => void;
};

const appDir = 'src/app';

beforeEach(() => {
  storage.__clear();
  useAccessStore.setState({ profile: null, screen: 'accueil' });
  mockSignIn.mockReset();
  mockGetSession.mockReset().mockResolvedValue({ data: { session: null } });
  mockUpsert.mockReset().mockResolvedValue({ error: null });
});

afterAll(() => {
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
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('inscrit la personne, enregistre le profil puis ouvre l’application', async () => {
    mockSignIn.mockResolvedValue({ data: { user: { id: 'u-1' } }, error: null });
    await renderRouter(appDir, { initialUrl: '/' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('signup-submit'));

    expect(await screen.findByTestId('home-screen')).toBeTruthy();
    expect(mockSignIn).toHaveBeenCalledWith({ options: { data: expect.objectContaining({ app: 'zenora' }) } });
    expect(mockUpsert).toHaveBeenCalledWith(
      'zenora_profils',
      expect.objectContaining({
        id: 'u-1',
        nom: 'Mukendi',
        prenom: 'Grâce',
        poste: 'Graphiste',
        province: 'Lualaba',
        telephone: '+243812345678',
      }),
      { onConflict: 'id' },
    );
    expect(JSON.parse(storage.accessStorage.get('zenora.acces.profil') ?? '{}')).toMatchObject({ id: 'u-1', province: 'Lualaba' });
  });

  it('affiche une erreur claire si le serveur est injoignable, et reste sur le formulaire', async () => {
    mockSignIn.mockResolvedValue({ data: { user: null }, error: { message: 'Failed to fetch', status: 0 } });
    await renderRouter(appDir, { initialUrl: '/' });
    await fillForm();
    await fireEvent.press(screen.getByTestId('signup-submit'));
    await waitFor(() => expect(screen.getByTestId('signup-failure')).toBeTruthy());
    expect(screen.getByText(/Vérifiez votre connexion Internet/)).toBeTruthy();
    expect(storage.accessStorage.get('zenora.acces.profil')).toBeNull();
    expect(screen.queryByTestId('home-screen')).toBeNull();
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
