import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { useAccessStore } from '@/features/access/accessStore';

// Le serveur (/api/admin/*) est simulé selon l'adresse appelée.
type Route = (init: { body?: string; headers?: Record<string, string> }) => { status: number; body: unknown };
let routes: Record<string, Route> = {};
const calls: string[] = [];
const realFetch = global.fetch;

const storage = jest.requireMock('@/services/access/storage') as {
  accessStorage: { get: (k: string) => string | null; set: (k: string, v: string) => void };
  __clear: () => void;
  __reseed: () => void;
};
const appDir = 'src/app';
const inscrit = (id: string, prenom: string, province: string) => ({
  id, nom: 'Test', prenom, poste: 'Graphiste', province, telephone: '+243812345678', plateforme: 'web', creeLe: new Date().toISOString(),
});

beforeEach(() => {
  storage.__clear();
  useAccessStore.setState({ profile: null, screen: 'accueil' });
  calls.length = 0;
  routes = { 'admin/etat': () => ({ status: 200, body: { configure: true } }) };
  global.fetch = jest.fn(async (url: string, init: { body?: string; headers?: Record<string, string> } = {}) => {
    const path = url.replace(/^.*\/api\//, '');
    calls.push(path);
    const route = routes[path];
    const { status, body } = route ? route(init) : { status: 404, body: { erreur: 'introuvable' } };
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = realFetch;
  storage.__reseed();
});

const session = { email: 'admin@exemple.com', jeton: 'jeton-test', expire: Date.now() + 3600_000 };

describe('page d’administration', () => {
  it('est accessible sans inscription et demande e-mail et mot de passe', async () => {
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('welcome-screen')).toBeNull();
  });

  it('affiche le message du serveur si le mot de passe est faux', async () => {
    routes['admin/connexion'] = () => ({ status: 401, body: { erreur: 'E-mail ou mot de passe incorrect.' } });
    await renderRouter(appDir, { initialUrl: '/admin' });
    await fireEvent.changeText(await screen.findByTestId('admin-email'), 'admin@exemple.com');
    await fireEvent.changeText(screen.getByTestId('admin-password'), 'mauvais');
    await fireEvent.press(screen.getByTestId('admin-submit'));
    expect(await screen.findByText('E-mail ou mot de passe incorrect.')).toBeTruthy();
    expect(calls).not.toContain('admin/inscrits');
  });

  it('propose la création du compte à la première utilisation et ouvre ensuite la liste', async () => {
    routes['admin/etat'] = () => ({ status: 200, body: { configure: false } });
    let sent: Record<string, unknown> = {};
    routes['admin/configuration'] = (init) => {
      sent = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
      return { status: 201, body: session };
    };
    routes['admin/inscrits'] = (init) =>
      init.headers?.Authorization === 'Bearer jeton-test'
        ? { status: 200, body: { inscrits: [inscrit('1', 'Grâce', 'Kinshasa')] } }
        : { status: 401, body: { erreur: 'Session expirée. Reconnectez-vous.' } };
    await renderRouter(appDir, { initialUrl: '/admin' });
    await fireEvent.changeText(await screen.findByTestId('admin-setup-code'), 'code-123');
    await fireEvent.changeText(screen.getByTestId('admin-setup-email'), 'admin@exemple.com');
    await fireEvent.changeText(screen.getByTestId('admin-setup-password'), 'motdepasse-long');
    await fireEvent.changeText(screen.getByTestId('admin-setup-confirm'), 'autre-chose');
    await fireEvent.press(screen.getByTestId('admin-setup-submit'));
    expect(screen.getByText('Les deux mots de passe ne sont pas identiques.')).toBeTruthy();
    expect(calls).not.toContain('admin/configuration');

    await fireEvent.changeText(screen.getByTestId('admin-setup-confirm'), 'motdepasse-long');
    await fireEvent.press(screen.getByTestId('admin-setup-submit'));
    expect(await screen.findByTestId('admin-dashboard')).toBeTruthy();
    expect(sent).toEqual({ code: 'code-123', email: 'admin@exemple.com', motDePasse: 'motdepasse-long' });
    expect(screen.getAllByTestId('admin-row')).toHaveLength(1);
  });

  it('montre les inscrits, les statistiques, la recherche et le filtre de province', async () => {
    storage.accessStorage.set('zenora.admin.jeton', JSON.stringify(session));
    routes['admin/inscrits'] = () => ({
      status: 200,
      body: { inscrits: [inscrit('1', 'Grâce', 'Kinshasa'), inscrit('2', 'Jean', 'Lualaba'), inscrit('3', 'Aline', 'Kinshasa')] },
    });
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-dashboard')).toBeTruthy();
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

  it('supprime une inscription après confirmation puis recharge la liste', async () => {
    storage.accessStorage.set('zenora.admin.jeton', JSON.stringify(session));
    let list = [inscrit('1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', 'Grâce', 'Kinshasa'), inscrit('2', 'Jean', 'Lualaba')];
    let deleted: unknown = null;
    routes['admin/inscrits'] = (init) => {
      if (init.body) {
        deleted = JSON.parse(init.body);
        list = list.slice(1);
        return { status: 200, body: { supprime: 'ok' } };
      }
      return { status: 200, body: { inscrits: list } };
    };
    const alert = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation((...args: unknown[]) => {
      const buttons = args[2] as { text: string; onPress?: () => void }[];
      buttons.find((b) => b.text === 'Supprimer')?.onPress?.();
    });
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-dashboard')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Supprimer Grâce Test' }));
    expect(await screen.findByText('1 inscrit affiché')).toBeTruthy();
    expect(deleted).toEqual({ id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed' });
    alert.mockRestore();
  });

  it('revient à la connexion si la session a expiré côté serveur', async () => {
    storage.accessStorage.set('zenora.admin.jeton', JSON.stringify(session));
    routes['admin/inscrits'] = () => ({ status: 401, body: { erreur: 'Session expirée. Reconnectez-vous.' } });
    await renderRouter(appDir, { initialUrl: '/admin' });
    expect(await screen.findByTestId('admin-sign-in')).toBeTruthy();
    expect(screen.getByText('Session expirée. Reconnectez-vous.')).toBeTruthy();
  });
});
