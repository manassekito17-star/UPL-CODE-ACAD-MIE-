/* eslint-disable */
// Parcours de la phase 8 (tablette, 1180 × 820) : exports PDF, tranches (ZIP),
// calques en fichiers (ZIP), sélection (PNG) ; fichiers vérifiés par e2e/verifier-phase8.py.
// Usage : node e2e/parcours-phase8.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8797, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, acceptDownloads: true });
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


  const chooseTool = async (family, tool) => {
    await page.getByTestId(`tool-${family}`).click({ delay: 900 }); await page.waitForTimeout(250);
    await page.getByTestId('tool-flyout').getByRole('menuitem', { name: tool, exact: true }).click(); await page.waitForTimeout(250);
  };
  const download = async (label) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), (async () => { await btn('Menu Fichier').click(); await item(label).click(); })()]);
    const file = path.join(out, dl.suggestedFilename()); await dl.saveAs(file); return path.basename(file);
  };
  await page.goto(remote || 'http://localhost:8797/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('600'); await page.getByTestId('input-height').fill('400');
  await page.getByTestId('input-name').fill('Export8');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();

  await step('preparation', async () => {
    await setColor('#C02030');
    await btn('Menu Calque').click(); await item('Rectangle').click(); await page.waitForTimeout(600);
    await page.keyboard.press('c'); await page.waitForTimeout(200);
    await chooseTool('crop', 'Tranche');
    await drag([[c.x + 10, c.y + 10], [c.x + c.width / 2, c.y + c.height / 2]]);
    await drag([[c.x + c.width / 2 + 10, c.y + 10], [c.x + c.width - 10, c.y + c.height - 10]]);
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([[c.x + c.width * 0.3, c.y + c.height * 0.3], [c.x + c.width * 0.7, c.y + c.height * 0.7]]);
    return 'ok';
  });
  await step('pdf', async () => download('Exporter en PDF'));
  await step('tranches', async () => download('Exporter les tranches (ZIP)'));
  await step('calques', async () => download('Exporter les calques en fichiers (ZIP)'));
  await step('selection', async () => download('Exporter la sélection (PNG)'));

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
