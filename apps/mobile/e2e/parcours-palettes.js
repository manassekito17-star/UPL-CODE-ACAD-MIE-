/* eslint-disable */
// Parcours des palettes de couleurs (tablette) : palettes fournies, palette depuis
// l'image, palette personnelle (créer, ajouter), conservée au rechargement.
// Usage : node e2e/parcours-palettes.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8801, async () => {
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
  await page.goto(remote || 'http://localhost:8801/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('600'); await page.getByTestId('input-height').fill('400');
  await page.getByTestId('input-name').fill('Palettes');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  const pick = async (label) => { await page.getByTestId('palette-select').click(); await page.waitForTimeout(250); await page.getByTestId('select-dropdown').getByRole('menuitem', { name: label, exact: true }).click(); await page.waitForTimeout(400); };

  await step('palette-fournie', async () => {
    await showTab('Nuancier', 'swatches-panel');
    await pick('Néon');
    await page.getByTestId('palette-#39FF14').click(); await page.waitForTimeout(300);
    await showTab('Couleur', 'color-hex');
    const hex = await page.getByTestId('color-hex').inputValue(); if (hex !== '#39FF14') throw new Error('couleur ' + hex);
    return `Néon → ${hex}`;
  });

  await step('palette-depuis-image', async () => {
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1200);
    await showTab('Nuancier', 'swatches-panel');
    await pick('Palette depuis l’image'); await page.waitForTimeout(800);
    const value = await page.getByTestId('palette-select').getAttribute('aria-label');
    const first = await page.getByTestId('palette-#39FF14').count();
    if (!first) throw new Error('vert néon absent de la palette relevée');
    return value;
  });

  await step('palette-perso-conservee', async () => {
    await pick('Nouvelle palette…');
    await page.getByTestId('new-palette-dialog-value').fill('Charte');
    await page.getByTestId('new-palette-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(400);
    await page.getByTestId('palette-add').click(); await page.waitForTimeout(1000);
    await page.reload(); await page.waitForTimeout(3000);
    await page.getByRole('button', { name: /Palettes/ }).first().click(); await page.waitForTimeout(2500);
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true });
    if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await page.waitForTimeout(300); }
    await showTab('Nuancier', 'swatches-panel');
    const value = await page.getByTestId('palette-select').getAttribute('aria-label');
    const kept = await page.getByTestId('palette-#39FF14').count();
    if (!/Charte/.test(value ?? '') || !kept) throw new Error(`après rechargement : ${value}, couleur ${kept}`);
    await page.screenshot({ path: path.join(out, 'palettes.png') });
    return `${value}, couleur gardée`;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
