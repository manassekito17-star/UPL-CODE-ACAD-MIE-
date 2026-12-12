/* eslint-disable */
// Parcours de la phase 6 (tablette, 1180 × 820) : réglages et filtres sur les pixels,
// calque de réglage, style de calque, masque de fusion, écrêtage, tampon, éponge.
// Usage : node e2e/parcours-phase6.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8795, async () => {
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

  const ok = async (id) => { await page.getByTestId(id).getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1200); };
  await page.goto(remote || 'http://localhost:8795/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('800'); await page.getByTestId('input-height').fill('500');
  await page.getByTestId('input-name').fill('Phase 6');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  const L = c.x + c.width * 0.25, R = c.x + c.width * 0.75;

  await step('remplir-puis-negatif', async () => {
    await setColor('#C83232');
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    await ok('fill-dialog');
    await btn('Menu Image').click(); await item('Négatif').click(); await page.waitForTimeout(1200);
    const u = await undoLabel(); if (u !== 'Annuler : Négatif') throw new Error('historique : ' + u);
    const col = await screenColor(cx, cy); if (!near(col, '#37CDCD', 6)) throw new Error('négatif : ' + col);
    return `${u}, ${col}`;
  });

  await step('niveaux-et-flou-dans-la-selection', async () => {
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([[c.x + 5, c.y + 5], [cx, c.y + c.height - 5]]);
    await btn('Menu Image').click(); await item('Seuil…').click(); await page.waitForTimeout(400);
    await ok('adjust-dialog');
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    const left = await screenColor(L, cy); const right = await screenColor(R, cy);
    if (!near(right, '#37CDCD', 6) || !(near(left, '#FFFFFF', 6) || near(left, '#000000', 6))) throw new Error(`seuil : ${left} / ${right}`);
    await btn('Menu Filtre').click(); await item('Flou gaussien…').click(); await page.waitForTimeout(400);
    await page.getByTestId('filter-dialog-radius').fill('20');
    await ok('filter-dialog');
    const mid = await screenColor(cx, cy); 
    await page.screenshot({ path: path.join(out, 'p6-adjust-filter.png') });
    return `seuil à gauche ${left}, inchangé à droite ${right}, jonction floutée ${mid}`;
  });

  await step('calque-de-reglage-melangeur', async () => {
    await btn('Menu Calque').click(); await item('Mélangeur de couches…').click(); await page.waitForTimeout(800);
    for (const [k, v] of [['rr', '0'], ['rb', '100'], ['bb', '0'], ['br', '100']]) { const f = page.getByTestId(`prop-adjust-${k}`); await f.fill(v); await f.press('Enter'); await page.waitForTimeout(250); }
    const col = await screenColor(R, cy); if (!near(col, '#CDCD37', 8)) throw new Error('mélangeur : ' + col);
    await page.getByRole('button', { name: /^Masquer Mélangeur/ }).first().click(); await page.waitForTimeout(500);
    const back = await screenColor(R, cy); if (!near(back, '#37CDCD', 6)) throw new Error('masqué : ' + back);
    return `${col}, masqué → ${back}`;
  });

  await step('style-de-calque-contour', async () => {
    await setColor('#2050E0');
    await btn('Menu Calque').click(); await item('Rectangle').click(); await page.waitForTimeout(800);
    await btn('Menu Calque').click(); await item('Style de calque…').click(); await page.waitForTimeout(500);
    await page.getByTestId('layer-style-dialog').getByRole('checkbox', { name: 'Contour' }).click(); await page.waitForTimeout(200);
    await page.getByTestId('fx-strokeColor').fill('#FFD000'); await page.getByTestId('fx-strokeSize').fill('12');
    await ok('layer-style-dialog');
    const u = await undoLabel(); if (u !== 'Annuler : Style de calque') throw new Error('historique : ' + u);
    await page.screenshot({ path: path.join(out, 'p6-style.png') });
    return u;
  });

  await step('ecretage-et-masque', async () => {
    await page.keyboard.press('Control+Alt+g'); await page.waitForTimeout(800);
    const u = await undoLabel(); if (!/écrêtage/.test(u)) throw new Error('écrêtage : ' + u);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([[c.x + 5, c.y + 5], [cx, c.y + c.height - 5]]);
    await page.getByTestId('layers-mask').click(); await page.waitForTimeout(1200);
    const u2 = await undoLabel(); if (u2 !== 'Annuler : Ajouter un masque de fusion') throw new Error('masque : ' + u2);
    await page.screenshot({ path: path.join(out, 'p6-mask.png') });
    await page.keyboard.press('Control+d');
    return `${u} ; ${u2}`;
  });

  await step('tampon-de-duplication', async () => {
    await page.getByRole('button', { name: /^Calque Calque 1/ }).first().click(); await page.waitForTimeout(300);
    await chooseTool('stamp', 'Tampon de duplication');
    await page.getByTestId('opt-clone-source').click(); await page.waitForTimeout(200);
    await page.mouse.click(R, cy - 120); await page.waitForTimeout(500);
    await drag([[L, cy - 120], [L + 40, cy - 120]]);
    const u = await undoLabel(); if (u !== 'Annuler : Tampon de duplication') throw new Error('historique : ' + u);
    const col = await screenColor(L + 20, cy - 120); if (!near(col, '#37CDCD', 12)) throw new Error('clone : ' + col);
    return `${u}, ${col}`;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
