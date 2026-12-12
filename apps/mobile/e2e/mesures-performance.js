/* eslint-disable */
// Mesures de performance (phase 9) : document de 4000 × 3000 px, temps entre la fin
// du geste et l'étape d'historique (pinceau, remplir, flou gaussien).
// Usage : node e2e/mesures-performance.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8798, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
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


  const waitUndo = async (label, timeout = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      await btn('Menu Édition').click();
      const l = await page.getByRole('menuitem', { name: /^Annuler/ }).first().getAttribute('aria-label');
      await page.keyboard.press('Escape');
      if (l === `Annuler : ${label}`) return Date.now() - t0;
      await page.waitForTimeout(50);
    }
    throw new Error('délai dépassé pour ' + label);
  };
  await page.goto(remote || 'http://localhost:8798/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('4000'); await page.getByTestId('input-height').fill('3000');
  await page.getByTestId('input-name').fill('Perf');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2500);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  await step('remplir-4000x3000', async () => {
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    const t0 = Date.now();
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click();
    await waitUndo('Remplir');
    return `${Date.now() - t0} ms`;
  });
  await step('pinceau-4000x3000', async () => {
    await setColor('#FFFFFF');
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await page.getByTestId('opt-brush-size').fill('120'); await page.getByTestId('opt-brush-size').press('Enter');
    await page.mouse.move(cx - 200, cy); await page.mouse.down();
    for (let i = 1; i <= 20; i += 1) { await page.mouse.move(cx - 200 + i * 20, cy + Math.sin(i / 3) * 60); await page.waitForTimeout(10); }
    const t0 = Date.now();
    await page.mouse.up();
    await waitUndo('Pinceau');
    return `${Date.now() - t0} ms`;
  });
  await step('flou-gaussien-4000x3000', async () => {
    await btn('Menu Filtre').click(); await item('Flou gaussien…').click(); await page.waitForTimeout(400);
    const t0 = Date.now();
    await page.getByTestId('filter-dialog').getByRole('button', { name: 'OK', exact: true }).click();
    await waitUndo('Flou gaussien', 120000);
    return `${Date.now() - t0} ms`;
  });
  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
