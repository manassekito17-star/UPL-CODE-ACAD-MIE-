/* eslint-disable */
// Parcours téléphone des outils des phases 4 à 8 (390 × 844, tactile) : pinceau,
// réglage, style de calque, export PDF ; captures des boîtes de dialogue.
// Usage : node e2e/parcours-telephone-outils.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8799, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n')[0]; await page.screenshot({ path: path.join(out, `fail-${name}.png`) }); await page.keyboard.press('Escape').catch(() => {}); });
  const canvas = async () => page.getByTestId('document-canvas').boundingBox();
  // Couleur affichée à l'écran au point (x, y) de la page.
  const screenColor = async (x, y) => {
    const buf = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
    return page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = 1; c.height = 1; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    }, buf.toString('base64'));
  };
  const near = (a, b, t = 40) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= t);
  const drag = async (pts) => {
    await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down();
    for (const [x, y] of pts.slice(1)) { await page.mouse.move(x, y, { steps: 8 }); await page.waitForTimeout(10); }
    await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(700);
  };
  const undoLabel = async () => {
    await btn('Menu Édition').click(); await page.waitForTimeout(200);
    const label = await page.getByRole('menuitem', { name: /^Annuler/ }).first().getAttribute('aria-label');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200); return label;
  };
  const layerNames = async () => page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const setColor = async (hex) => { await page.getByTestId('color-hex').fill(hex); await page.getByTestId('color-hex').press('Enter'); await page.waitForTimeout(200); };


  const shot = (n) => page.screenshot({ path: path.join(out, n) });
  await page.goto(remote || 'http://localhost:8799/'); await page.waitForTimeout(2500);
  await btn('Nouveau projet').click(); await page.waitForTimeout(800);
  await page.getByTestId('input-width').fill('1080'); await page.getByTestId('input-height').fill('1080');
  await page.getByTestId('input-name').fill('Mobile outils');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  await step('pinceau', async () => {
    await page.getByTestId('tool-brush').click(); await page.waitForTimeout(300);
    await drag([[cx - 80, cy], [cx + 80, cy + 20]]);
    const u = await undoLabel(); if (u !== 'Annuler : Pinceau') throw new Error('historique : ' + u);
    await shot('m-brush.png');
    return u;
  });
  await step('reglage-negatif', async () => {
    await btn('Menu Image').click(); await page.waitForTimeout(300);
    await item('Négatif').click(); await page.waitForTimeout(1000);
    const u = await undoLabel(); if (u !== 'Annuler : Négatif') throw new Error('historique : ' + u);
    return u;
  });
  await step('dialogue-niveaux', async () => {
    await btn('Menu Image').click(); await page.waitForTimeout(300); await item('Niveaux…').click(); await page.waitForTimeout(600);
    await shot('m-levels.png');
    const box = await page.getByTestId('adjust-dialog').boundingBox();
    if (!box || box.x < 0 || box.x + box.width > 390) throw new Error('boîte hors écran : ' + JSON.stringify(box));
    await page.getByTestId('adjust-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1000);
    return `largeur ${Math.round(box.width)} px`;
  });
  await step('style-de-calque', async () => {
    await btn('Menu Calque').click(); await page.waitForTimeout(300); await item('Style de calque…').click(); await page.waitForTimeout(600);
    await shot('m-style.png');
    const box = await page.getByTestId('layer-style-dialog').boundingBox();
    if (!box || box.x + box.width > 390) throw new Error('boîte hors écran');
    await page.getByTestId('layer-style-dialog').getByRole('button', { name: 'Annuler', exact: true }).click(); await page.waitForTimeout(300);
    return `largeur ${Math.round(box.width)} px`;
  });
  await step('export-pdf', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), (async () => { await btn('Menu Fichier').click(); await page.waitForTimeout(300); await item('Exporter en PDF').click(); })()]);
    return dl.suggestedFilename();
  });
  await step('texte-au-clavier', async () => {
    await page.getByTestId('tool-type').click(); await page.waitForTimeout(300);
    await page.mouse.click(cx - 100, cy - 150); await page.waitForTimeout(900);
    // Le champ de saisie a le focus : le clavier du téléphone s'ouvre.
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
    if (focused !== 'text-edit-input') throw new Error('focus sur : ' + focused);
    await page.keyboard.press('Control+a'); await page.keyboard.type('Bonjour ZENORA');
    await shot('m-text-edit.png');
    await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(800);
    const names = await page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    await shot('m-text-done.png');
    const u = await undoLabel(); if (!/Modifier le calque de texte/.test(u)) throw new Error('historique : ' + u);
    // Toucher ce texte avec l'outil Texte le rouvre pour le modifier.
    await page.mouse.click(cx - 95, cy - 140); await page.waitForTimeout(900);
    const value = await page.getByTestId('text-edit-input').inputValue();
    await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'Annuler', exact: true }).click(); await page.waitForTimeout(300);
    if (value !== 'Bonjour ZENORA') throw new Error('réouverture : ' + value);
    return `focus clavier ok, ${u}, rouvert avec « ${value} »`;
  });
  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
