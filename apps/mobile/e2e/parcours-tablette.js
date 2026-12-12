/* eslint-disable */
// Parcours de validation TEST 1 à 6 (tablette, 1180 × 820), dans l'aperçu web.
// Usage : node e2e/parcours-tablette.js <export web> <dossier de sortie> <image à importer>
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
}).listen(8790, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, acceptDownloads: true });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const shot = (n) => page.screenshot({ path: path.join(out, n) });
  const layerNames = async () => (await page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))));
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n')[0]; await shot(`fail-${name}.png`); });
  await page.goto('http://localhost:8790/'); await page.waitForTimeout(1500);

  await step('TEST1', async () => {
    await btn('Nouveau projet').click(); await page.waitForTimeout(600);
    const w = await page.getByTestId('input-width').inputValue(); const h = await page.getByTestId('input-height').inputValue();
    await page.getByTestId('input-name').fill('Parcours');
    const mode = await page.getByRole('button', { name: /^Mode colorimétrique/ }).getAttribute('aria-label');
    await page.getByRole('button', { name: /^Contenu de l’arrière-plan/ }).click(); await item('Transparent').click(); await page.waitForTimeout(200);
    await shot('t1-new-document.png');
    await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
    const props = await page.getByTestId('dock').innerText();
    if (!/1920 × 1080 px/.test(props) || !/Transparent/.test(props)) throw new Error('propriétés inattendues : ' + props.slice(0, 200));
    const tab = await page.getByTestId('doc-tabs').innerText();
    return { saisie: `${w} × ${h}`, mode, onglet: tab.replace(/\s+/g, ' ').trim() };
  });

  await step('TEST2', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), (async () => { await btn('Menu Fichier').click(); await item('Image comme nouveau calque…').click(); })()]);
    await chooser.setFiles(fixture); await page.waitForTimeout(2500);
    await btn('Menu Calque').click(); await item('Texte').click(); await page.waitForTimeout(500);
    await btn('Menu Calque').click(); await item('Rectangle').click(); await page.waitForTimeout(400);
    const before = { x: await page.getByTestId('prop-x').inputValue(), y: await page.getByTestId('prop-y').inputValue() };
    // Déplacer le rectangle (outil Déplacement) puis l'envoyer à l'arrière-plan de la pile.
    await page.keyboard.press('v'); await page.waitForTimeout(200);
    const c = await page.getByTestId('document-canvas').boundingBox();
    const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let i = 1; i <= 25; i++) { await page.mouse.move(cx - i * 6, cy - i * 3); await page.waitForTimeout(16); }
    await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(500);
    const after = { x: await page.getByTestId('prop-x').inputValue(), y: await page.getByTestId('prop-y').inputValue() };
    if (before.x === after.x && before.y === after.y) throw new Error('le rectangle n’a pas bougé');
    if (!(await layerNames()).some((n) => /^Calque Image/.test(n))) throw new Error('calque image absent : ' + (await layerNames()));
    const orderBefore = await layerNames();
    await btn('Menu Calque').click(); await page.waitForTimeout(300);
    const arrange = page.getByRole('menuitem', { name: /Arrière-plan|Envoyer à l’arrière/ }).first();
    const arrangeLabel = await arrange.getAttribute('aria-label'); await arrange.click(); await page.waitForTimeout(400);
    const orderAfter = await layerNames();
    await shot('t2-layers.png');
    // Enregistrer : le premier enregistrement ouvre « Enregistrer sous ».
    await page.keyboard.press('Control+s'); await page.waitForTimeout(500);
    const dialog = await page.getByTestId('save-as-dialog').count();
    if (!dialog) throw new Error('pas de fenêtre Enregistrer sous');
    await shot('t2-save-as.png');
    await page.getByTestId('save-as-confirm').click(); await page.waitForTimeout(1200);
    const status = await page.getByTestId('status-bar').innerText();
    return { calques: orderAfter, déplacé: `${before.x},${before.y} → ${after.x},${after.y}`, ordre: { commande: arrangeLabel, avant: orderBefore, après: orderAfter }, enregistrerSous: 'ouverte', état: status.replace(/\s+/g, ' ') };
  });

  await step('TEST3', async () => {
    const expected = await layerNames();
    await btn('Menu Fichier').click(); await item('Fermer').click(); await page.waitForTimeout(800);
    if (await page.getByTestId('close-dialog').count()) throw new Error('avertissement inattendu après enregistrement');
    const home = await page.getByRole('button', { name: 'Ouvrir Parcours', exact: true }).count();
    // Redémarrage complet de l'application.
    await page.reload(); await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Ouvrir Parcours', exact: true }).first().click(); await page.waitForTimeout(2500);
    const got = await layerNames();
    await shot('t3-reopened.png');
    if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`calques différents : ${got} / ${expected}`);
    return { accueilAprèsFermeture: home === 1, calquesRetrouvés: got };
  });

  await step('TEST3_fichier', async () => {
    await btn('Menu Fichier').click(); await item('Enregistrer une copie…').click(); await page.waitForTimeout(500);
    await page.getByRole('radio', { name: 'Dans un dossier…' }).click(); await page.waitForTimeout(200);
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-as-confirm').click()]);
    await d.saveAs(path.join(out, 'Parcours.zdesign')); await page.waitForTimeout(800);
    const expected = await layerNames();
    await page.goto('http://localhost:8790/'); await page.waitForTimeout(1800);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), btn('Ouvrir').click()]);
    await chooser.setFiles(path.join(out, 'Parcours.zdesign')); await page.waitForTimeout(2500);
    const got = await layerNames();
    await shot('t3-zdesign.png');
    if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`calques différents : ${got} / ${expected}`);
    // Revenir au projet d'origine pour la suite.
    await page.goto('http://localhost:8790/'); await page.waitForTimeout(1800);
    await page.getByRole('button', { name: 'Ouvrir Parcours', exact: true }).first().click(); await page.waitForTimeout(2500);
    return { fichier: d.suggestedFilename(), octets: fs.statSync(path.join(out, 'Parcours.zdesign')).size, calquesRelus: got };
  });

  const exportAs = async (fmt, width, file) => {
    if (!(await page.getByTestId('export-share').count())) { await btn('Menu Fichier').click(); await item('Exporter sous…').click(); await page.waitForTimeout(900); }
    await page.getByTestId(`export-format-${fmt}`).click(); await page.waitForTimeout(500);
    const wInput = page.getByTestId('export-width'); await wInput.fill(String(width)); await wInput.press('Enter'); await page.waitForTimeout(1200);
    const size = await page.getByTestId('export-size').innerText(); const fileSize = await page.getByTestId('export-file-size').innerText();
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    await d.saveAs(path.join(out, file)); await page.waitForTimeout(600);
    return { fichier: d.suggestedFilename(), dimensions: size.replace(/\s+/g, ' '), tailleEstimée: fileSize.replace(/\s+/g, ' '), octets: fs.statSync(path.join(out, file)).size };
  };
  await step('TEST4', async () => { const v = await exportAs('png', 960, 'parcours.png'); await shot('t4-export.png'); return v; });
  await step('TEST5', async () => ({ jpeg: await exportAs('jpeg', 1280, 'parcours.jpg'), webp: await exportAs('webp', 640, 'parcours.webp') }));

  await step('TEST6', async () => {
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    if (await page.getByTestId('export-share').count()) { await btn('Fermer').click().catch(() => {}); await page.waitForTimeout(300); }
    await btn('Menu Calque').click(); await item('Ellipse').click(); await page.waitForTimeout(400);
    await btn('Menu Fichier').click(); await item('Fermer').click(); await page.waitForTimeout(500);
    const text = await page.getByTestId('close-dialog').innerText();
    await shot('t6-warning.png');
    await btn('Annuler').click(); await page.waitForTimeout(300);
    const stillOpen = await page.getByTestId('desktop-workspace').count();
    await btn('Menu Fichier').click(); await item('Fermer').click(); await page.waitForTimeout(400);
    await btn('Ne pas enregistrer').click(); await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Ouvrir Parcours', exact: true }).first().click(); await page.waitForTimeout(2000);
    const layers = await layerNames();
    return { avertissement: text.replace(/\s+/g, ' '), annulerResteOuvert: stillOpen === 1, aprèsNePasEnregistrer: layers };
  });

  console.log(JSON.stringify(r, null, 1)); console.log('ERREURS', JSON.stringify(errors));
  const failed = Object.values(r).some((v) => typeof v === 'string' && v.startsWith('ÉCHEC')) || errors.length > 0;
  console.log(failed ? 'RÉSULTAT : ÉCHEC' : 'RÉSULTAT : 6 parcours réussis');
  process.exitCode = failed ? 1 : 0;
  await browser.close(); server.close();
});
