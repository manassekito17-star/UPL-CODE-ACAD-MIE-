/* eslint-disable */
// Parcours de validation TEST 1 à 6 (téléphone, 390 × 844), dans l'aperçu web.
// Usage : node e2e/parcours-telephone.js <export web> <dossier de sortie> <image à importer>
// Prérequis : `npx expo export --platform web --output-dir <export web>`,
// Playwright et Chromium installés (voir docs/VALIDATION.md).
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const fixture = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8791, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const shot = (n) => page.screenshot({ path: path.join(out, n) });
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n')[0]; await shot(`fail-${name}.png`); });
  const sheet = async (panel) => { if (!(await page.getByTestId(`sheet-${panel}`).count())) await btn(panel === 'layers' ? 'Calques' : 'Propriétés').click(); await page.waitForTimeout(300); };
  const layerNames = async () => { await sheet('layers'); return page.getByTestId('layers-panel-content').getByRole('button', { name: /^Calque / }).evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('aria-label')))]); };
  const drawerItem = async (menu, entry) => {
    await btn('Menus').click(); await page.waitForTimeout(400);
    const section = page.getByRole('button', { name: `Menu ${menu}`, exact: true });
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click();
    await page.waitForTimeout(200);
    await page.getByTestId('menu-drawer').getByRole('menuitem', { name: entry, exact: true }).click(); await page.waitForTimeout(500);
  };
  await page.goto('http://localhost:8791/'); await page.waitForTimeout(1500);

  await step('TEST1', async () => {
    await btn('Nouveau projet').click(); await page.waitForTimeout(600);
    const w = await page.getByTestId('input-width').inputValue(); const h = await page.getByTestId('input-height').inputValue();
    await page.getByTestId('input-name').fill('Mobile');
    await page.getByRole('button', { name: /^Contenu de l’arrière-plan/ }).click(); await page.getByRole('menuitem', { name: 'Transparent', exact: true }).click();
    await shot('p1-new-document.png');
    await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
    // Ce parcours suit l'interface simplifiée (tiroir de menus, feuilles) ; l'espace studio est l'interface par défaut.
    await btn('Menu Affichage').click(); await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: 'Interface simplifiée (téléphone)', exact: true }).click(); await page.waitForTimeout(800);
    await sheet('properties');
    const props = await page.getByTestId('sheet-properties').innerText();
    if (!/1920 × 1080/.test(props) || !/Transparent/.test(props)) throw new Error('propriétés : ' + props.slice(0, 160));
    return { saisie: `${w} × ${h}`, propriétés: props.replace(/\s+/g, ' ').slice(0, 120) };
  });

  await step('TEST2', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), btn('Image').click()]);
    await chooser.setFiles(fixture); await page.waitForTimeout(2500);
    await btn('Texte').click(); await page.waitForTimeout(500);
    await btn('Formes').click(); await page.waitForTimeout(300);
    await page.getByTestId('choice-dialog').getByRole('button', { name: /^Rectangle/ }).click(); await page.waitForTimeout(500);
    await sheet('properties');
    const before = { x: await page.getByTestId('field-x').inputValue(), y: await page.getByTestId('field-y').inputValue() };
    await btn('Fermer le panneau Propriétés').click(); await page.waitForTimeout(300);
    await btn('Sélection').click(); await page.waitForTimeout(200);
    const c = await page.getByTestId('document-canvas').boundingBox();
    const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let i = 1; i <= 25; i++) { await page.mouse.move(cx - i * 2, cy + i * 3); await page.waitForTimeout(16); }
    await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(500);
    await sheet('properties');
    const after = { x: await page.getByTestId('field-x').inputValue(), y: await page.getByTestId('field-y').inputValue() };
    if (before.x === after.x && before.y === after.y) throw new Error('le rectangle n’a pas bougé');
    const orderBefore = await layerNames();
    await drawerItem('Calque', 'Arrière-plan');
    const orderAfter = await layerNames();
    await shot('p2-layers.png');
    if (!orderAfter.some((n) => /^Calque Image/.test(n))) throw new Error('calque image absent');
    await btn('Enregistrer').click(); await page.waitForTimeout(500);
    if (!(await page.getByTestId('save-as-dialog').count())) throw new Error('pas de fenêtre Enregistrer sous');
    await shot('p2-save-as.png');
    await page.getByTestId('save-as-confirm').click(); await page.waitForTimeout(1200);
    const bar = await page.getByTestId('editor-top-bar').innerText();
    return { déplacé: `${before.x},${before.y} → ${after.x},${after.y}`, ordre: { avant: orderBefore, après: orderAfter }, barre: bar.replace(/\s+/g, ' ') };
  });

  await step('TEST3', async () => {
    const expected = await layerNames();
    await btn('Fermer le document').click(); await page.waitForTimeout(800);
    if (await page.getByTestId('close-dialog').count()) throw new Error('avertissement inattendu après enregistrement');
    await page.reload(); await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Ouvrir Mobile', exact: true }).first().click(); await page.waitForTimeout(2500);
    const got = await layerNames();
    await shot('p3-reopened.png');
    if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`calques différents : ${got} / ${expected}`);
    await btn('Fermer le panneau Calques').click(); await page.waitForTimeout(300);
    return { calquesRetrouvés: got };
  });

  const exportAs = async (fmt, width, file) => {
    if (!(await page.getByTestId('export-share').count())) { await btn('Exporter').click(); await page.waitForTimeout(900); }
    await page.getByTestId(`export-format-${fmt}`).click(); await page.waitForTimeout(500);
    const wInput = page.getByTestId('export-width'); await wInput.fill(String(width)); await wInput.press('Enter'); await page.waitForTimeout(1200);
    const size = await page.getByTestId('export-size').innerText();
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    await d.saveAs(path.join(out, file)); await page.waitForTimeout(600);
    return { fichier: d.suggestedFilename(), dimensions: size.replace(/\s+/g, ' ') };
  };
  await step('TEST4', async () => { const v = await exportAs('png', 1080, 'mobile.png'); await shot('p4-export.png'); return v; });
  await step('TEST5', async () => ({ jpeg: await exportAs('jpeg', 720, 'mobile.jpg'), webp: await exportAs('webp', 480, 'mobile.webp') }));

  await step('TEST6', async () => {
    const closeExport = page.getByTestId('export-dialog').getByRole('button', { name: 'Terminé', exact: true });
    if (await closeExport.count()) await closeExport.click(); await page.waitForTimeout(600);
    await shot('p5-after-export.png');
    if (await page.getByTestId('export-share').count()) throw new Error('fenêtre d’export toujours ouverte');
    await btn('Texte').click(); await page.waitForTimeout(400);
    await btn('Fermer le document').click(); await page.waitForTimeout(500);
    const text = await page.getByTestId('close-dialog').innerText();
    await shot('p6-warning.png');
    await page.getByTestId('close-dialog').getByRole('button', { name: 'Annuler', exact: true }).click(); await page.waitForTimeout(300);
    const stillOpen = await page.getByTestId('editor-screen').count();
    // Retour du navigateur (équivalent du bouton retour d'Android).
    await page.goBack(); await page.waitForTimeout(600);
    const onBack = await page.getByTestId('close-dialog').count();
    return { avertissement: text.replace(/\s+/g, ' '), annulerResteOuvert: stillOpen === 1, retourNavigateurAvertit: onBack === 1 };
  });

  console.log(JSON.stringify(r, null, 1)); console.log('ERREURS', JSON.stringify(errors));
  const failed = Object.values(r).some((v) => typeof v === 'string' && v.startsWith('ÉCHEC')) || errors.length > 0;
  console.log(failed ? 'RÉSULTAT : ÉCHEC' : 'RÉSULTAT : 6 parcours réussis');
  process.exitCode = failed ? 1 : 0;
  await browser.close(); server.close();
});
