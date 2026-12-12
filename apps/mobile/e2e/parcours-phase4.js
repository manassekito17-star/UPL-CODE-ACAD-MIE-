/* eslint-disable */
// Parcours de la phase 4 (tablette, 1180 × 820) : pinceau, gomme, pot de peinture,
// pipette, baguette magique, remplir, copier / coller, fusion, rechargement.
// Usage : node e2e/parcours-phase4.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8793, async () => {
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

  await page.goto(remote || 'http://localhost:8793/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('800'); await page.getByTestId('input-height').fill('500');
  await page.getByTestId('input-name').fill('Phase 4');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;

  await step('pinceau', async () => {
    await setColor('#E01010');
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await page.getByTestId('opt-brush-size').fill('40'); await page.getByTestId('opt-brush-size').press('Enter');
    await drag([[cx - 150, cy - 60], [cx + 150, cy - 60]]);
    const u = await undoLabel(); if (u !== 'Annuler : Pinceau') throw new Error('historique : ' + u);
    const names = await layerNames(); if (!names.some((n) => /Calque 1/.test(n))) throw new Error('calque créé ? ' + names);
    const col = await screenColor(cx, cy - 60); if (!near(col, '#E01010')) throw new Error('couleur à l’écran ' + col);
    const off = await screenColor(cx, cy + 100); if (!near(off, '#FFFFFF')) throw new Error('hors trait ' + off);
    await page.screenshot({ path: path.join(out, 'p4-brush.png') });
    return `${u}, trait ${col}`;
  });

  await step('gomme', async () => {
    await page.keyboard.press('e'); await page.waitForTimeout(200);
    await drag([[cx, cy - 120], [cx, cy]]);
    const col = await screenColor(cx, cy - 60); if (!near(col, '#FFFFFF')) throw new Error('pas effacé : ' + col);
    const kept = await screenColor(cx - 100, cy - 60); if (!near(kept, '#E01010')) throw new Error('trop effacé : ' + kept);
    return `effacé ${col}, gardé ${kept}`;
  });

  await step('pipette', async () => {
    await setColor('#000000');
    await page.keyboard.press('i'); await page.waitForTimeout(200);
    await page.mouse.click(cx - 100, cy - 60); await page.waitForTimeout(400);
    const hex = await page.getByTestId('color-hex').inputValue();
    if (!near(hex, '#E01010', 4)) throw new Error('couleur prise : ' + hex);
    return hex;
  });

  await step('pot-de-peinture', async () => {
    await setColor('#1060E0');
    await page.keyboard.press('g'); await page.waitForTimeout(200);
    // Famille G : dégradé ou pot ; choisir le pot dans la famille (appui long).
    await page.getByTestId('tool-fill').click({ delay: 900 });
    const flyout = page.getByTestId('tool-flyout');
    if (await flyout.isVisible().catch(() => false)) await flyout.getByRole('menuitem', { name: 'Pot de peinture', exact: true }).click();
    await page.waitForTimeout(200);
    await page.mouse.click(cx + 50, cy + 100); await page.waitForTimeout(900);
    const col = await screenColor(cx + 50, cy + 100); if (!near(col, '#1060E0')) throw new Error('rempli ? ' + col);
    const stroke = await screenColor(cx - 100, cy - 60); if (!near(stroke, '#E01010')) throw new Error('le trait a été recouvert : ' + stroke);
    await page.screenshot({ path: path.join(out, 'p4-bucket.png') });
    return `${col}, trait intact`;
  });

  await step('baguette-et-effacer', async () => {
    await page.keyboard.press('w'); await page.waitForTimeout(200);
    await page.mouse.click(cx + 50, cy + 100); await page.waitForTimeout(900);
    const u = await undoLabel(); if (!/Baguette magique|Sélection rapide/.test(u)) throw new Error('historique : ' + u);
    await page.keyboard.press('Delete'); await page.waitForTimeout(800);
    const col = await screenColor(cx + 50, cy + 100); if (!near(col, '#FFFFFF')) throw new Error('bleu non effacé : ' + col);
    const stroke = await screenColor(cx - 100, cy - 60); if (!near(stroke, '#E01010')) throw new Error('trait effacé : ' + stroke);
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    return `${u}, puis Suppr`;
  });

  await step('remplir-copier-coller-fusion', async () => {
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(900);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
    await page.keyboard.press('Control+a'); await page.waitForTimeout(300);
    await page.keyboard.press('Control+c'); await page.waitForTimeout(500);
    await page.keyboard.press('Control+v'); await page.waitForTimeout(900);
    const before = (await layerNames()).length;
    await page.keyboard.press('Control+e'); await page.waitForTimeout(900);
    const after = (await layerNames()).length;
    const u = await undoLabel();
    if (after !== before - 1 || u !== 'Annuler : Fusionner vers le bas') throw new Error(`calques ${before} → ${after}, ${u}`);
    return `${before} calques → ${after} (${u})`;
  });

  await step('rechargement', async () => {
    await page.keyboard.press('Control+d'); await page.waitForTimeout(1500);
    await page.reload(); await page.waitForTimeout(3000);
    const card = page.getByRole('button', { name: /Phase 4/ }).first();
    await card.click(); await page.waitForTimeout(3000);
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true });
    if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await page.waitForTimeout(400); }
    await page.keyboard.press('Control+0'); await page.waitForTimeout(600);
    const c2 = await canvas();
    const col = await screenColor(c2.x + c2.width / 2 - 100, c2.y + c2.height / 2 - 60);
    await page.screenshot({ path: path.join(out, 'p4-reload.png') });
    if (!near(col, '#E01010')) throw new Error('trait après rechargement : ' + col);
    return col;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
