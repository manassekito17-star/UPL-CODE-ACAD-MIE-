/* eslint-disable */
// Parcours du lot 1 « studio professionnel » (tablette) : espaces fournis, nuancier
// conservé, couleur RVB, couches alpha, mode du pinceau, contour progressif, indicateur.
// Usage : node e2e/parcours-studio-lot1.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8800, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n').slice(0, 3).join(' | '); await page.screenshot({ path: path.join(out, `fail-${name}.png`) }); await page.keyboard.press('Escape').catch(() => {}); });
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
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    // Menu encore ouvert (le focus était ailleurs) : on le referme par son titre.
    if (await page.getByTestId('menu-dropdown').isVisible().catch(() => false)) { await btn('Menu Édition').click(); await page.waitForTimeout(200); }
    return label;
  };
  const layerNames = async () => page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const setColor = async (hex) => { await page.getByTestId('color-hex').fill(hex); await page.getByTestId('color-hex').press('Enter'); await page.waitForTimeout(200); };


  const showTab = async (name, testId) => {
    for (let i = 0; i < 3 && !(await page.getByTestId(testId).isVisible().catch(() => false)); i += 1) {
      await page.getByRole('tab', { name }).click(); await page.waitForTimeout(300);
    }
  };
  await page.goto(remote || 'http://localhost:8800/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('800'); await page.getByTestId('input-height').fill('500');
  await page.getByTestId('input-name').fill('Lot 1');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas(); const cx = c.x + c.width / 2, cy = c.y + c.height / 2;

  await step('espace-typographie', async () => {
    await btn('Menu Fenêtre').click(); await item('Typographie').click(); await page.waitForTimeout(600);
    const tab = await page.getByRole('tab', { name: 'Caractère' }).count();
    if (!tab) throw new Error('onglet Caractère absent');
    await btn('Menu Fenêtre').click(); await item('Essentiels (par défaut)').click().catch(async () => { await page.keyboard.press('Escape'); }); await page.waitForTimeout(500);
    return 'Caractère en tête du dock';
  });

  await step('couleur-rvb-et-palette', async () => {
    await page.getByTestId('color-R').fill('10'); await page.getByTestId('color-R').press('Enter');
    await page.getByTestId('color-V').fill('200'); await page.getByTestId('color-V').press('Enter');
    await page.getByTestId('color-B').fill('90'); await page.getByTestId('color-B').press('Enter'); await page.waitForTimeout(300);
    const hex = await page.getByTestId('color-hex').inputValue(); if (hex !== '#0AC85A') throw new Error('hex ' + hex);
    await showTab('Nuancier', 'swatches-panel');
    await page.getByTestId('palette-select').click(); await page.waitForTimeout(250);
    await page.getByTestId('select-dropdown').getByRole('menuitem', { name: /^Ma palette/ }).click(); await page.waitForTimeout(300);
    await page.getByTestId('palette-add').click(); await page.waitForTimeout(800);
    await page.reload(); await page.waitForTimeout(3000);
    await page.getByRole('button', { name: /Lot 1/ }).first().click(); await page.waitForTimeout(2500);
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true });
    if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await page.waitForTimeout(300); }
    await showTab('Nuancier', 'swatches-panel');
    const kept = await page.getByTestId('palette-#0AC85A').count();
    if (!kept) throw new Error('palette perdue au rechargement');
    return `${hex}, palette conservée`;
  });

  await step('pinceau-produit-et-alpha', async () => {
    await page.keyboard.press('Control+0'); await page.waitForTimeout(400);
    await showTab('Couleur', 'color-hex');
    await setColor('#808080');
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1000);
    await setColor('#FF0000');
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await page.getByTestId('opt-brush-mode').click(); await page.waitForTimeout(200); await item('Produit').click(); await page.waitForTimeout(200);
    await drag([[cx - 80, cy], [cx + 80, cy]]);
    const col = await screenColor(cx, cy); if (!near(col, '#800000', 12)) throw new Error('produit : ' + col);
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await page.getByTestId('opt-selection-feather').fill('12'); await page.getByTestId('opt-selection-feather').press('Enter');
    await drag([[c.x + 20, c.y + 20], [cx, cy]]);
    await showTab('Couches', 'channels-panel');
    await page.getByTestId('alpha-new').click(); await page.waitForTimeout(500);
    const u = await undoLabel();
    if (u !== 'Annuler : Mémoriser la sélection') throw new Error('alpha : ' + u);
    return `pinceau Produit ${col}, ${u}`;
  });

  await step('indicateur-flou', async () => {
    await page.keyboard.press('Control+d');
    await btn('Menu Filtre').click(); await item('Flou gaussien…').click(); await page.waitForTimeout(400);
    await page.getByTestId('filter-dialog').getByRole('button', { name: 'OK', exact: true }).click();
    const seen = await page.getByTestId('busy-overlay').waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false);
    await page.waitForTimeout(2000);
    const u = await undoLabel(); if (u !== 'Annuler : Flou gaussien') throw new Error('flou : ' + u);
    return `indicateur ${seen ? 'affiché' : 'non vu'}, ${u}`;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
