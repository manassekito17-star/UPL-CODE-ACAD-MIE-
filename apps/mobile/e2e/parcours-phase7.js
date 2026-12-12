/* eslint-disable */
// Parcours de la phase 7 (tablette, 1180 × 820) : recherche, panneaux, mode Masque,
// pinceau historique, calques liés, tranches, échantillonneur, guide, barre d'outils.
// Usage : node e2e/parcours-phase7.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8796, async () => {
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


  const chooseTool = async (family, tool) => {
    await page.getByTestId(`tool-${family}`).click({ delay: 900 }); await page.waitForTimeout(250);
    await page.getByTestId('tool-flyout').getByRole('menuitem', { name: tool, exact: true }).click(); await page.waitForTimeout(250);
  };
  await page.goto(remote || 'http://localhost:8796/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('800'); await page.getByTestId('input-height').fill('500');
  await page.getByTestId('input-name').fill('Phase 7');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;

  await step('recherche', async () => {
    await page.keyboard.press('Control+f'); await page.waitForTimeout(400);
    await page.getByTestId('app-search-input').fill('remplir'); await page.waitForTimeout(300);
    await page.getByTestId('app-search-input').press('Enter'); await page.waitForTimeout(500);
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1000);
    const u = await undoLabel(); if (u !== 'Annuler : Remplir') throw new Error('recherche → ' + u);
    return u;
  });

  await step('pinceau-historique', async () => {
    // Source : l'état « Remplir » (noir) dans le panneau Historique ; puis on remplit en blanc.
    await page.getByTestId('strip-history').click(); await page.waitForTimeout(400);
    await page.getByTestId('history-source-1').click(); await page.waitForTimeout(200);
    await page.mouse.click(c.x + 10, c.y + c.height - 10); await page.waitForTimeout(400); // referme la fenêtre du panneau (toucher ailleurs)
    await btn('Menu Édition').click(); await item('Remplir…').click(); await page.waitForTimeout(400);
    await page.getByTestId('fill-dialog').getByText('Blanc', { exact: true }).click();
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1000);
    const before = await screenColor(cx, cy);
    await page.keyboard.press('y'); await page.waitForTimeout(200);
    await drag([[cx - 60, cy], [cx + 60, cy]]); await page.waitForTimeout(1200);
    const u = await undoLabel(); if (u !== 'Annuler : Pinceau historique') throw new Error('historique : ' + u);
    const after = await screenColor(cx, cy); if (!near(after, '#000000')) throw new Error(`pas restauré : ${before} → ${after}`);
    const kept = await screenColor(cx, cy + 120); if (!near(kept, '#FFFFFF')) throw new Error('trop restauré : ' + kept);
    return `${before} → ${after} sous le pinceau, ailleurs ${kept}`;
  });

  await step('mode-masque', async () => {
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([[cx - 200, cy - 100], [cx - 100, cy + 100]]);
    await page.getByTestId('quick-mask').click(); await page.waitForTimeout(800);
    const red = await screenColor(cx + 200, cy); 
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await setColor('#FFFFFF');
    await drag([[cx + 100, cy], [cx + 200, cy]]);
    await page.screenshot({ path: path.join(out, 'p7-quickmask.png') });
    await page.getByTestId('quick-mask').click(); await page.waitForTimeout(1200);
    const u = await undoLabel(); if (u !== 'Annuler : Mode Masque') throw new Error('sortie : ' + u);
    await page.screenshot({ path: path.join(out, 'p7-quickmask-selection.png') });
    return `voile ${red}, ${u}`;
  });

  await step('calques-lies', async () => {
    await page.keyboard.press('Control+d');
    await btn('Menu Calque').click(); await item('Rectangle').click(); await page.waitForTimeout(600);
    await btn('Menu Calque').click(); await item('Ellipse').click(); await page.waitForTimeout(600);
    await page.getByTestId('layers-link').click(); await page.waitForTimeout(400);
    const x0 = await page.getByTestId('prop-x').inputValue();
    await page.getByTestId('prop-x').fill(String(Number(x0) + 50)); await page.getByTestId('prop-x').press('Enter'); await page.waitForTimeout(500);
    await page.getByRole('button', { name: /^Calque Rectangle 1/ }).first().click(); await page.waitForTimeout(300);
    const rx = await page.getByTestId('prop-x').inputValue();
    return `ellipse ${x0} → ${Number(x0) + 50}, rectangle lié à ${rx}`;
  });

  await step('tranche-et-echantillonneur', async () => {
    await page.keyboard.press('c'); await page.waitForTimeout(200);
    await chooseTool('crop', 'Tranche');
    await drag([[c.x + 20, c.y + 20], [cx, cy]]);
    const u = await undoLabel(); if (u !== 'Annuler : Tranche') throw new Error('tranche : ' + u);
    await chooseTool('eyedropper', 'Échantillonneur de couleurs');
    await page.mouse.click(cx + 150, cy + 150); await page.waitForTimeout(400);
    const sample = await page.getByLabel(/^Point 1 :/).getAttribute('aria-label');
    return `${u}, ${sample}`;
  });

  await step('guide-barre-panneaux', async () => {
    await btn('Menu Aide').click(); await item('Guide des outils').click(); await page.waitForTimeout(400);
    const guide = await page.getByTestId('tool-guide').isVisible();
    await page.getByRole('button', { name: 'Fermer', exact: true }).last().click(); await page.waitForTimeout(300);
    await page.getByTestId('tool-rail-edit').click(); await page.waitForTimeout(300);
    await page.getByTestId('toolbar-customize').getByRole('checkbox', { name: /^Recadrage/ }).click(); await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Fermer', exact: true }).last().click(); await page.waitForTimeout(300);
    const hidden = (await page.getByTestId('tool-crop').count()) === 0;
    return `guide ${guide}, famille Recadrage masquée ${hidden}`;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
