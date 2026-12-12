/**
 * @jest-environment node
 */
import { GET as etat } from '../../api/admin/etat';
import { POST as configuration } from '../../api/admin/configuration';
import { POST as connexion } from '../../api/admin/connexion';
import { DELETE as supprimer, GET as inscrits } from '../../api/admin/inscrits';
import { POST as inscription } from '../../api/inscription';

// Stockage Vercel Blob simulé en mémoire (même comportement d'écrasement).
const mockStore = new Map<string, string>();
jest.mock('@vercel/blob', () => ({
  put: jest.fn(async (pathname: string, body: string, opts: { allowOverwrite?: boolean; access: string }) => {
    if (opts.access !== 'private') throw new Error('stockage public interdit');
    if (mockStore.has(pathname) && !opts.allowOverwrite) throw new Error('This blob already exists');
    mockStore.set(pathname, body);
    return { pathname };
  }),
  get: jest.fn(async (pathname: string) =>
    mockStore.has(pathname) ? { statusCode: 200, stream: new Response(mockStore.get(pathname)).body } : null,
  ),
  del: jest.fn(async (pathname: string) => {
    mockStore.delete(pathname);
  }),
  list: jest.fn(async ({ prefix }: { prefix: string }) => ({
    blobs: [...mockStore.keys()].filter((k) => k.startsWith(prefix)).map((pathname) => ({ pathname })),
    hasMore: false,
  })),
}));

const CODE = 'code-de-creation-test-123';
let ip = 0;
const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://exemple.test/api', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'x-forwarded-for': `10.0.0.${(ip += 1)}`, ...headers },
  });
const getReq = (headers: Record<string, string> = {}) => new Request('https://exemple.test/api', { headers });

const valide = {
  id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed',
  nom: ' Mukendi ',
  prenom: 'Grâce',
  poste: 'Graphiste',
  province: 'Lualaba',
  telephone: '081 234 5678',
  consentement: true,
  plateforme: 'web',
};

beforeEach(() => {
  mockStore.clear();
  process.env.ADMIN_SETUP_CODE = CODE;
  process.env.ADMIN_SESSION_SECRET = 'x'.repeat(48);
});

describe('POST /api/inscription', () => {
  it('valide, normalise et enregistre en privé ; une correction garde la date d’origine', async () => {
    const r = await inscription(req(valide));
    expect(r.status).toBe(201);
    const saved = JSON.parse(mockStore.get(`inscrits/${valide.id}.json`) ?? '{}') as Record<string, string>;
    expect(saved).toMatchObject({ nom: 'Mukendi', telephone: '+243812345678', province: 'Lualaba', plateforme: 'web' });
    const r2 = await inscription(req({ ...valide, poste: 'Photographe' }));
    expect(r2.status).toBe(201);
    const again = JSON.parse(mockStore.get(`inscrits/${valide.id}.json`) ?? '{}') as Record<string, string>;
    expect(again.poste).toBe('Photographe');
    expect(again.creeLe).toBe(saved.creeLe);
    expect(mockStore.size).toBe(1);
  });

  it('refuse un formulaire invalide, un identifiant douteux et un corps illisible', async () => {
    expect((await inscription(req({ ...valide, province: 'Paris' }))).status).toBe(422);
    expect((await inscription(req({ ...valide, consentement: 'oui' }))).status).toBe(422);
    expect((await inscription(req({ ...valide, id: '../admin/compte' }))).status).toBe(400);
    expect((await inscription(req('pas du json'))).status).toBe(400);
    expect((await inscription(req('x'.repeat(5000)))).status).toBe(400);
    expect(mockStore.size).toBe(0);
  });

  it('limite le nombre d’inscriptions par adresse', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 10; i += 1)
      statuses.push((await inscription(req(valide, { 'x-forwarded-for': '192.168.1.1' }))).status);
    expect(statuses.slice(0, 8).every((s) => s === 201)).toBe(true);
    expect(statuses[8]).toBe(429);
  });
});

describe('administration', () => {
  it('crée le compte une seule fois avec le bon code, puis connexion et liste des inscrits', async () => {
    expect(await (await etat()).json()).toEqual({ configure: false });
    expect((await configuration(req({ code: 'faux', email: 'a@b.cd', motDePasse: 'motdepasse-long' }))).status).toBe(403);
    expect((await configuration(req({ code: CODE, email: 'a@b.cd', motDePasse: 'court' }))).status).toBe(422);

    const created = await configuration(req({ code: CODE, email: ' Admin@Exemple.com ', motDePasse: 'motdepasse-long' }));
    expect(created.status).toBe(201);
    const compte = mockStore.get('admin/compte.json') ?? '';
    expect(compte).not.toContain('motdepasse-long');
    expect(JSON.parse(compte)).toMatchObject({ email: 'admin@exemple.com' });
    expect(await (await etat()).json()).toEqual({ configure: true });

    // Le code ne sert plus : impossible de remplacer le compte.
    expect((await configuration(req({ code: CODE, email: 'pirate@x.io', motDePasse: 'motdepasse-pirate' }))).status).toBe(409);
    expect(JSON.parse(mockStore.get('admin/compte.json') ?? '{}')).toMatchObject({ email: 'admin@exemple.com' });

    expect((await connexion(req({ email: 'admin@exemple.com', motDePasse: 'mauvais-mdp' }))).status).toBe(401);
    expect((await connexion(req({ email: 'autre@exemple.com', motDePasse: 'motdepasse-long' }))).status).toBe(401);
    const ok = await connexion(req({ email: 'ADMIN@exemple.com', motDePasse: 'motdepasse-long' }));
    expect(ok.status).toBe(200);
    const { jeton } = (await ok.json()) as { jeton: string };

    await inscription(req(valide));
    expect((await inscrits(getReq())).status).toBe(401);
    expect((await inscrits(getReq({ authorization: `Bearer ${jeton}x` }))).status).toBe(401);
    const list = await inscrits(getReq({ authorization: `Bearer ${jeton}` }));
    expect(list.status).toBe(200);
    const body = (await list.json()) as { inscrits: { prenom: string }[] };
    expect(body.inscrits.map((i) => i.prenom)).toEqual(['Grâce']);

    const delReq = (b: unknown, auth?: string) =>
      new Request('https://exemple.test/api', { method: 'DELETE', body: JSON.stringify(b), headers: auth ? { authorization: auth } : {} });
    expect((await supprimer(delReq({ id: valide.id }))).status).toBe(401);
    expect((await supprimer(delReq({ id: '../admin/compte' }, `Bearer ${jeton}`))).status).toBe(400);
    expect((await supprimer(delReq({ id: valide.id }, `Bearer ${jeton}`))).status).toBe(200);
    expect(mockStore.has(`inscrits/${valide.id}.json`)).toBe(false);
    expect(mockStore.has('admin/compte.json')).toBe(true);
  });

  it('refuse un jeton signé avec un autre secret ou expiré', async () => {
    const created = await configuration(req({ code: CODE, email: 'a@b.cd', motDePasse: 'motdepasse-long' }));
    const { jeton } = (await created.json()) as { jeton: string };
    process.env.ADMIN_SESSION_SECRET = 'y'.repeat(48);
    expect((await inscrits(getReq({ authorization: `Bearer ${jeton}` }))).status).toBe(401);
    process.env.ADMIN_SESSION_SECRET = 'x'.repeat(48);
    jest.useFakeTimers({ now: Date.now() + 13 * 3600_000 });
    expect((await inscrits(getReq({ authorization: `Bearer ${jeton}` }))).status).toBe(401);
    jest.useRealTimers();
  });

  it('refuse la création si le code n’est pas configuré sur le serveur', async () => {
    delete process.env.ADMIN_SETUP_CODE;
    expect((await configuration(req({ code: '', email: 'a@b.cd', motDePasse: 'motdepasse-long' }))).status).toBe(403);
  });
});
