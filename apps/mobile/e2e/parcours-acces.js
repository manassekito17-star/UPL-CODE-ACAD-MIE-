/* eslint-disable */
// Accès : page d'accueil d'un lien, inscription obligatoire (fonction /api/inscription).
// En local, /api/inscription est simulé par ce script ; avec [url], c'est le vrai serveur Vercel.
// A1 lien profond (/new-document) → page d'accueil ; A2 « Commencer » → formulaire ;
// A3 formulaire vide refusé ; A4 inscription réelle → application ; A5 rechargement :
// reste connecté ; A6 Paramètres › Se déconnecter → page d'accueil ; A7 bureau ;
// A8 aperçu du lien (balises og) ; A9 hors ligne → message clair.
// Usage : node e2e/parcours-acces.js <export web> <dossier de sortie> [url] [moteur]
// Écrit l'identifiant créé dans <sortie>/acces-utilisateurs.txt (à supprimer ensuite).
const pw = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4]; const engine = process.argv[5] || 'chromium';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/inscription') && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const d = JSON.parse(body || '{}');
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: d.id, creeLe: new Date().toISOString(), telephone: '+243' + String(d.telephone).replace(/\D/g, '').slice(1) }));
    });
    return;
  }
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8806, async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await pw[engine].launch(); const errors = []; const r = {}; let fails = 0;
  const check = (name, ok, detail) => { r[name] = { ok, detail }; if (!ok) fails++; console.log((ok ? 'OK  ' : 'ÉCHEC ') + name + (detail ? ' — ' + detail : '')); };
  const base = remote || 'http://localhost:8806/';
  const phone = engine === 'webkit' ? pw.devices['iPhone 13'] : pw.devices['Pixel 7'];
  const ctx = await browser.newContext({ ...phone });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const tid = (id) => page.locator(`[data-testid="${id}"]`).first();
  try {
    const t0 = Date.now();
    await page.goto(base + 'new-document');
    await tid('welcome-screen').waitFor({ timeout: 60000 });
    check('A1 lien profond → page d’accueil', true, `${Date.now() - t0} ms`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, 'acces-1-accueil.png') });
    await page.screenshot({ path: path.join(out, 'acces-1-accueil-complet.png'), fullPage: true });
    const lead = await page.getByText(/Le lien que vous avez reçu ouvre ZENORA DESIGN/).count();
    const imgs = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth > 0).length);
    check('A1b explication et photos affichées', lead > 0 && imgs >= 3, `${imgs} images chargées`);

    await tid('welcome-start').click();
    await tid('signup-screen').waitFor();
    check('A2 Commencer → formulaire', true);

    await tid('signup-submit').click();
    await page.waitForTimeout(300);
    const errs = await page.getByText(/Indiquez votre nom|Choisissez votre province|Numéro invalide|Vous devez accepter/).count();
    check('A3 formulaire vide refusé', errs >= 4, `${errs} messages`);
    await page.screenshot({ path: path.join(out, 'acces-2-erreurs.png') });

    await page.getByLabel('Nom', { exact: true }).fill('Essai');
    await page.getByLabel('Prénom', { exact: true }).fill('Automatique');
    await page.getByLabel('Poste ou métier', { exact: true }).fill('Test e2e');
    await tid('signup-province').click();
    await page.getByRole('button', { name: 'Haut-Katanga', exact: true }).click();
    await page.getByLabel('Numéro de téléphone', { exact: true }).fill('0990000000');
    await tid('signup-consent').click();
    await page.screenshot({ path: path.join(out, 'acces-3-formulaire.png') });
    const t1 = Date.now();
    await tid('signup-submit').click();
    // L'application s'ouvre à l'adresse du lien reçu (/new-document).
    await page.getByText('Nouveau document').first().waitFor({ timeout: 90000 });
    const profil = await page.evaluate(() => localStorage.getItem('zenora.acces.profil'));
    const id = profil && JSON.parse(profil).id;
    if (id) fs.appendFileSync(path.join(out, 'acces-utilisateurs.txt'), id + '\n');
    check('A4 inscription réelle → application à l’adresse du lien', !!id && /\+243990000000/.test(profil) && page.url().endsWith('/new-document'), `${Date.now() - t1} ms, id ${id}`);
    await page.screenshot({ path: path.join(out, 'acces-4-application.png') });

    await page.goto(base);
    await tid('home-screen').waitFor({ timeout: 90000 });
    check('A5 rechargement : reste inscrit', (await tid('welcome-screen').count()) === 0);

    await page.goto(base + 'settings');
    await tid('settings-sign-out').waitFor({ timeout: 90000 });
    const shown = await page.getByText('Automatique Essai').count();
    await page.screenshot({ path: path.join(out, 'acces-5-parametres.png') });
    await tid('settings-sign-out').click();
    await tid('welcome-screen').waitFor({ timeout: 15000 });
    const after = await page.evaluate(() => localStorage.getItem('zenora.acces.profil'));
    check('A6 déconnexion → page d’accueil', shown > 0 && after === null);

    const desk = await browser.newContext({ viewport: { width: 1366, height: 820 } });
    const dp = await desk.newPage();
    dp.on('pageerror', (e) => errors.push('bureau: ' + e.message));
    await dp.goto(base);
    await dp.locator('[data-testid="welcome-screen"]').waitFor({ timeout: 60000 });
    await dp.waitForTimeout(1500);
    await dp.screenshot({ path: path.join(out, 'acces-6-bureau.png') });
    await dp.screenshot({ path: path.join(out, 'acces-6-bureau-complet.png'), fullPage: true });
    check('A7 page d’accueil sur ordinateur', true);
    const og = await dp.evaluate(() => [...document.querySelectorAll('meta[property^="og:"]')].map((m) => m.getAttribute('property') + '=' + m.content));
    const ogImg = og.find((x) => x.startsWith('og:image='));
    const imgRes = ogImg ? await dp.request.get(base + 'apercu-lien.jpg') : null;
    check('A8 aperçu du lien (og)', og.length >= 5 && imgRes && imgRes.ok() && /image/.test(imgRes.headers()['content-type'] || ''), og.join(' | '));
    await desk.close();

    {
    const off = await browser.newContext({ ...phone, serviceWorkers: 'block' });
    await off.route(/\/api\/inscription/, (route) => route.abort('failed'));
    const op = await off.newPage();
    await op.goto(base);
    await op.locator('[data-testid="welcome-start"]').click({ timeout: 60000 });
    await op.getByLabel('Nom', { exact: true }).fill('Hors');
    await op.getByLabel('Prénom', { exact: true }).fill('Ligne');
    await op.getByLabel('Poste ou métier', { exact: true }).fill('Test');
    await op.locator('[data-testid="signup-province"]').click();
    await op.getByRole('button', { name: 'Kinshasa', exact: true }).click();
    await op.getByLabel('Numéro de téléphone', { exact: true }).fill('0812345678');
    await op.locator('[data-testid="signup-consent"]').click();
    await op.locator('[data-testid="signup-submit"]').click();
    await op.locator('[data-testid="signup-failure"]').waitFor({ timeout: 20000 }).catch(async (e) => { await op.screenshot({ path: path.join(out, 'acces-7-echec.png') }); throw e; });
    const msg = await op.locator('[data-testid="signup-failure"]').innerText();
    await op.screenshot({ path: path.join(out, 'acces-7-hors-ligne.png') });
    check('A9 serveur injoignable → message clair', /connexion Internet/.test(msg), msg.replace(/\s+/g, ' '));
    await off.close();
    }
  } catch (e) {
    check('exception', false, String(e && e.message || e).slice(0, 300));
    await page.screenshot({ path: path.join(out, 'acces-exception.png') }).catch(() => {});
  }
  check('aucune erreur de page', errors.length === 0, errors.slice(0, 5).join(' || '));
  fs.writeFileSync(path.join(out, 'acces-resultats.json'), JSON.stringify({ engine, r, errors }, null, 2));
  console.log(`${fails} échec(s)`);
  await browser.close(); server.close();
  process.exit(fails ? 1 : 0);
});
