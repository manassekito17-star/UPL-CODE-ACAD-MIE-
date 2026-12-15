/* eslint-disable */
// Installation de l'application web (comme une vraie application).
// I1 manifeste valide (nom, icônes, captures téléphone et ordinateur, raccourci) ;
// I2 Chrome : aucune erreur d'installabilité (Page.getInstallabilityErrors) ;
// I3 bouton « Installer l'application » sur la page d'accueil ; sans fenêtre du navigateur → page /installer/ ;
// I4 avec la fenêtre du navigateur (événement simulé) → prompt() appelé, puis « installée » dans Paramètres ;
// I5 page /installer/ à jour (inscription, conseil WhatsApp) ; I6 iPhone (WebKit) → consignes Safari.
// Usage : node e2e/parcours-installation.js <export web> <dossier de sortie> [url]
const pw = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory() && fs.existsSync(path.join(p, 'index.html'))) p = path.join(p, 'index.html');
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8813, async () => {
  fs.mkdirSync(out, { recursive: true });
  const base = remote || 'http://localhost:8813/';
  let fails = 0; const errors = [];
  const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'OK  ' : 'ÉCHEC ') + name + (detail ? ' — ' + detail : '')); };
  const profil = JSON.stringify({ id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', nom: 'Test', prenom: 'Installation', poste: 'Test', province: 'Kinshasa', telephone: '+243812345678', consentementLe: '2026-12-15T00:00:00Z' });
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ ...pw.devices['Pixel 7'] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); await page.getByTestId('welcome-screen').waitFor({ timeout: 60000 });

    const m = await (await page.request.get(base + 'manifest.json')).json();
    const shots = m.screenshots || [];
    const shotOk = [];
    for (const s of shots) { const r = await page.request.get(base + s.src.slice(1)); shotOk.push(r.ok() && /image\/webp/.test(r.headers()['content-type'] || '')); }
    check('I1 manifeste', m.name === 'ZENORA DESIGN' && m.prefer_related_applications === false && shots.some((s) => s.form_factor === 'narrow') && shots.some((s) => s.form_factor === 'wide') && shotOk.every(Boolean) && (m.shortcuts || []).length > 0, `${shots.length} captures, ${m.icons.length} icônes`);

    const cdp = await ctx.newCDPSession(page);
    await page.waitForTimeout(2500);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    check('I2 installable (Chrome)', inst.installabilityErrors.length === 0, JSON.stringify(inst.installabilityErrors));

    const btn = page.getByTestId('welcome-install');
    await btn.waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(out, 'installation-1-accueil.png') });
    await btn.click();
    await page.waitForURL(/\/installer\/?$/, { timeout: 15000 });
    const other = await page.locator('#install-other').isVisible();
    const txt = await page.locator('main').innerText();
    await page.screenshot({ path: path.join(out, 'installation-2-consignes.png'), fullPage: true });
    check('I3 bouton sans fenêtre du navigateur → consignes', other, page.url());
    check('I5 page /installer/ à jour', /inscription rapide/.test(await page.locator('#install-ready').innerHTML()) && /WhatsApp/.test(txt) && !/Aucun compte/.test(txt));

    // Fenêtre d'installation simulée : un navigateur qui propose l'installation.
    const ctx2 = await browser.newContext({ ...pw.devices['Pixel 7'] });
    await ctx2.addInitScript((v) => localStorage.setItem('zenora.acces.profil', v), profil);
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(base + 'settings'); await p2.getByTestId('settings-install').waitFor({ timeout: 90000 });
    await p2.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => { window.__promptCalls = (window.__promptCalls || 0) + 1; return Promise.resolve(); };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await p2.getByTestId('settings-install').click();
    await p2.getByTestId('settings-install-done').waitFor({ timeout: 10000 });
    const calls = await p2.evaluate(() => window.__promptCalls);
    await p2.screenshot({ path: path.join(out, 'installation-3-parametres.png') });
    check('I4 fenêtre du navigateur → installée', calls === 1 && p2.url().endsWith('/settings'), `prompt() appelé ${calls} fois`);
    await ctx.close(); await ctx2.close();
  } catch (e) { check('exception', false, String(e && e.message || e).slice(0, 300)); }
  await browser.close();

  const wk = await pw.webkit.launch();
  try {
    const c = await wk.newContext({ ...pw.devices['iPhone 13'] }); const p = await c.newPage();
    p.on('pageerror', (e) => errors.push('webkit: ' + e.message));
    await p.goto(base); await p.getByTestId('welcome-install').waitFor({ timeout: 60000 });
    await p.getByTestId('welcome-install').click(); await p.waitForURL(/\/installer\/?$/, { timeout: 15000 });
    const ios = await p.locator('#install-ios').isVisible();
    await p.screenshot({ path: path.join(out, 'installation-4-iphone.png') });
    check('I6 iPhone → consignes Safari', ios);
  } catch (e) { check('exception webkit', false, String(e && e.message || e).slice(0, 300)); }
  await wk.close();
  check('aucune erreur de page', errors.length === 0, errors.slice(0, 3).join(' || '));
  console.log(`${fails} échec(s)`); server.close(); process.exit(fails ? 1 : 0);
});
