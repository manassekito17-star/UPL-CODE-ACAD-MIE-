import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { useAccessStore } from '@/features/access/accessStore';

// Supabase simulé : connexion, contrôle des droits et liste des inscrits.
const mockSignIn = jest.fn();
const mockGetSession = jest.fn();
const mockRpc = jest.fn();
const mockRange = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { signInWithPassword: mockSignIn, getSession: mockGetSession, signOut: jest.fn(async () => ({ error: null })) },
    rpc: (name: string) => mockRpc(name),
    from: () => ({ select: () => ({ order: () => ({ range: (a: number, b: number) => mockRange(a, b) }) }) }),
  }),
}));

const storage = jest.requireMock('@/services/access/storage') as { __clear: () => void; __reseed: () => void };
const appDir = 'src/app';
const row = (id: string, prenom: string, province: string) => ({
  id, nom: 'Test', prenom, poste: 'Graphiste', province, telephone: '+243812345678', cree_le: new Date().toISOString(),
});

beforeEach(() => {
  storage.__clear();
  useAccessStore.setState({ profile: null, screen: 'accueil' });
  mockGetSession.mockReset().mockResolvedValue({ data: { session: null } });
  mockSignIn.mockReset();
  mockRpc.mockReset();
  mockRange.mockReset();
});
afterAll(() => storage.__reseed());

describe('page d’administration', () => {
  it('est accessible sans inscription et demande e-mail et mot de passe', async () => {
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('welcome-screen')).toBeNull();
  });

  it('affiche une erreur claire si le mot de passe est faux', async () => {
    mockSignIn.mockResolvedValue({ data: { user: null }, error: { message: 'Invalid login credentials', status: 400 } });
    await renderRouter(appDir, { initialUrl: '/admin' });
    await fireEvent.changeText(await screen.findByTestId('admin-email'), 'admin@exemple.com');
    await fireEvent.changeText(screen.getByTestId('admin-password'), 'mauvais');
    await fireEvent.press(screen.getByTestId('admin-submit'));
    expect(await screen.findByText('E-mail ou mot de passe incorrect.')).toBeTruthy();
  });

  it('refuse un compte qui n’est pas administrateur (décision du serveur)', async () => {
    mockSignIn.mockResolvedValue({ data: { user: { email: 'autre@exemple.com' } }, error: null });
    mockRpc.mockResolvedValue({ data: false, error: null });
    await renderRouter(appDir, { initialUrl: '/admin' });
    await fireEvent.changeText(await screen.findByTestId('admin-email'), 'autre@exemple.com');
    await fireEvent.changeText(screen.getByTestId('admin-password'), 'secret');
    await fireEvent.press(screen.getByTestId('admin-submit'));
    expect(await screen.findByTestId('admin-refused')).toBeTruthy();
    expect(mockRange).not.toHaveBeenCalled();
  });

  it('montre les inscrits, les statistiques, la recherche et le filtre de province', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { user: { email: 'admin@exemple.com' } } } });
    mockRpc.mockResolvedValue({ data: true, error: null });
    mockRange.mockResolvedValue({ data: [row('1', 'Grâce', 'Kinshasa'), row('2', 'Jean', 'Lualaba'), row('3', 'Aline', 'Kinshasa')], error: null });
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-dashboard')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('zenora_est_admin');
    expect(screen.getByLabelText('Inscrits au total : 3')).toBeTruthy();
    expect(screen.getByLabelText('Aujourd’hui : 3')).toBeTruthy();
    expect(screen.getAllByTestId('admin-row')).toHaveLength(3);

    await fireEvent.changeText(screen.getByTestId('admin-search'), 'grace');
    expect(screen.getAllByTestId('admin-row')).toHaveLength(1);
    await fireEvent.changeText(screen.getByTestId('admin-search'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Lualaba' }));
    expect(screen.getAllByTestId('admin-row')).toHaveLength(1);
    expect(screen.getByText('1 inscrit affiché')).toBeTruthy();
  });
});
