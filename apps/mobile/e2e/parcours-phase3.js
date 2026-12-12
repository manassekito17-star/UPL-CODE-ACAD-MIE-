/* eslint-disable */
// Parcours de la phase 3 (tablette, 1180 × 820), dans l'aperçu web : vrais gestes
// de souris sur la toile pour les sélections, les formes, le recadrage et le zoom.
// Usage : node e2e/parcours-phase3.js <export web> <dossier de sortie>
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8792, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const shot = (n) => page.screenshot({ path: path.join(out, n) });
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n')[0]; await shot(`fail-${name}.png`); await page.keyboard.press('Escape').catch(() => {}); });
  const canvas = async () => page.getByTestId('document-canvas').boundingBox();
  const drag = async (x0, y0, x1, y1, steps = 20) => {
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (let i = 1; i <= steps; i++) { await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await page.waitForTimeout(16); }
    await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(400);
  };
  const undoLabel = async () => {
    await btn('Menu Édition').click(); await page.waitForTimeout(200);
    const label = await page.getByRole('menuitem', { name: /^Annuler/ }).first().getAttribute('aria-label');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    return label;
  };
  const docSize = async () => (await page.getByTestId('dock').innerText()).match(/(\d+) × (\d+) px/)?.[0];
  const chooseTool = async (family, tool) => {
    await page.getByTestId(`tool-${family}`).click({ button: 'left' }); await page.waitForTimeout(150);
    const flyout = page.getByTestId('tool-flyout');
    if (!(await flyout.isVisible().catch(() => false))) await page.getByTestId(`tool-${family}`).click(); // ouvre la famille
    await page.waitForTimeout(150);
    if (await flyout.isVisible().catch(() => false)) { await flyout.getByRole('menuitem', { name: tool, exact: true }).click(); await page.waitForTimeout(200); }
  };

  await page.goto('http://localhost:8792/'); await page.waitForTimeout(1500);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-name').fill('Phase 3');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);

  await step('rectangle-de-selection', async () => {
    await chooseTool('marquee', 'Sélection rectangulaire');
    const c = await canvas();
    await drag(c.x + c.width * 0.3, c.y + c.height * 0.3, c.x + c.width * 0.6, c.y + c.height * 0.6);
    await shot('p3-marquee.png');
    const u = await undoLabel();
    if (u !== 'Annuler : Sélection rectangulaire') throw new Error('historique : ' + u);
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    const u2 = await undoLabel();
    if (u2 !== 'Annuler : Désélectionner') throw new Error('Ctrl+D : ' + u2);
    return u + ' puis ' + u2;
  });

  await step('lasso', async () => {
    await chooseTool('lasso', 'Lasso');
    const c = await canvas(); const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
    await page.mouse.move(cx, cy - 100); await page.mouse.down();
    for (let i = 1; i <= 36; i++) { const a = (i / 36) * Math.PI * 2; await page.mouse.move(cx + Math.sin(a) * 120, cy - Math.cos(a) * 100); await page.waitForTimeout(12); }
    await page.mouse.up(); await page.waitForTimeout(400);
    await shot('p3-lasso.png');
    const u = await undoLabel(); if (u !== 'Annuler : Lasso') throw new Error('historique : ' + u);
    await page.keyboard.press('Control+Shift+i'); await page.waitForTimeout(300);
    const u2 = await undoLabel(); if (u2 !== 'Annuler : Intervertir la sélection') throw new Error('Intervertir : ' + u2);
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    return u2;
  });

  await step('lasso-polygonal', async () => {
    await chooseTool('lasso', 'Lasso polygonal');
    const c = await canvas(); const x = c.x + c.width * 0.4, y = c.y + c.height * 0.4;
    for (const [dx, dy] of [[0, 0], [150, 20], [80, 140]]) { await page.mouse.click(x + dx, y + dy); await page.waitForTimeout(250); }
    const zoomBefore = await page.getByTestId('status-zoom').inputValue();
    const pts = await page.getByText(/^3 points$/).count();
    if (pts !== 1) throw new Error('compteur de points absent');
    if ((await page.getByTestId('status-zoom').inputValue()) !== zoomBefore) throw new Error('les touchers ont zoomé la vue');
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    const u = await undoLabel(); if (u !== 'Annuler : Lasso polygonal') throw new Error('historique : ' + u);
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    return u;
  });

  await step('forme-tracee', async () => {
    await page.keyboard.press('u'); await page.waitForTimeout(200);
    await page.getByTestId('opt-stroke-width').fill('6'); await page.getByTestId('opt-stroke-width').press('Enter'); await page.waitForTimeout(200);
    const c = await canvas();
    await drag(c.x + c.width * 0.2, c.y + c.height * 0.2, c.x + c.width * 0.45, c.y + c.height * 0.5);
    await shot('p3-shape.png');
    const names = await page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    if (!names.some((n) => /Rectangle/.test(n))) throw new Error('calque absent : ' + names.join(', '));
    const w = await page.getByTestId('prop-width').inputValue();
    return `calque Rectangle, largeur ${w} px`;
  });

  await step('zoom-toucher', async () => {
    await page.keyboard.press('z'); await page.waitForTimeout(200);
    const before = await page.getByTestId('status-zoom').inputValue();
    const c = await canvas(); await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2); await page.waitForTimeout(500);
    const after = await page.getByTestId('status-zoom').inputValue();
    if (before === after) throw new Error('zoom inchangé : ' + before);
    await page.keyboard.press('Control+0'); await page.waitForTimeout(400);
    return `${before.trim()} → ${after.trim()}`;
  });

  await step('recadrage', async () => {
    const before = await docSize();
    await page.keyboard.press('c'); await page.waitForTimeout(200);
    const c = await canvas();
    await drag(c.x + c.width * 0.25, c.y + c.height * 0.25, c.x + c.width * 0.75, c.y + c.height * 0.75);
    await shot('p3-crop-frame.png');
    await page.getByTestId('opt-crop-apply').click(); await page.waitForTimeout(600);
    const after = await docSize();
    await shot('p3-crop-done.png');
    if (before === after) throw new Error('taille inchangée ' + before);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
    const undone = await docSize();
    if (undone !== before) throw new Error('annuler : ' + undone);
    return `${before} → ${after} → (annuler) ${undone}`;
  });

  await step('taille-image', async () => {
    await page.keyboard.press('Control+Alt+i'); await page.waitForTimeout(400);
    await page.getByTestId('image-size-width').fill('960'); await page.waitForTimeout(100);
    const h = await page.getByTestId('image-size-height').inputValue();
    await page.getByTestId('image-size-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(600);
    const size = await docSize();
    if (size !== '960 × 540 px') throw new Error('taille : ' + size + ' (hauteur proposée ' + h + ')');
    await btn('Menu Image').click(); await item('90° horaire').click(); await page.waitForTimeout(600);
    const rotated = await docSize();
    await shot('p3-rotated.png');
    if (rotated !== '540 × 960 px') throw new Error('rotation : ' + rotated);
    return `${size}, puis rotation ${rotated}`;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
