/* eslint-disable */
// Parcours de la phase 5 (tablette, 1180 × 820) : plume, plume de courbure, sélection
// directe, texte au doigt, polices, texte → forme, masque de texte, masque vectoriel,
// perspective, rechargement.
// Usage : node e2e/parcours-phase5.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8794, async () => {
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


  const chooseTool = async (family, tool) => {
    await page.getByTestId(`tool-${family}`).click({ delay: 900 }); await page.waitForTimeout(250);
    await page.getByTestId('tool-flyout').getByRole('menuitem', { name: tool, exact: true }).click(); await page.waitForTimeout(250);
  };
  await page.goto(remote || 'http://localhost:8794/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('800'); await page.getByTestId('input-height').fill('500');
  await page.getByTestId('input-name').fill('Phase 5');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  await page.keyboard.press('Control+0'); await page.waitForTimeout(500);
  const c = await canvas();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;

  await step('plume-triangle', async () => {
    await setColor('#D02020');
    await page.keyboard.press('p'); await page.waitForTimeout(200);
    for (const [x, y] of [[cx - 200, cy - 100], [cx - 60, cy - 100], [cx - 130, cy + 40], [cx - 200, cy - 100]]) { await page.mouse.click(x, y); await page.waitForTimeout(450); }
    const u = await undoLabel(); if (u !== 'Annuler : Plume') throw new Error('historique : ' + u);
    const col = await screenColor(cx - 130, cy - 70); if (!near(col, '#D02020')) throw new Error('triangle non rempli : ' + col);
    const out = await screenColor(cx - 190, cy + 30); if (!near(out, '#FFFFFF')) throw new Error('hors triangle : ' + out);
    await page.screenshot({ path: path.join(out, 'p5-pen.png') });
    return `${u}, rempli ${col}`;
  });

  await step('selection-directe', async () => {
    await chooseTool('path-select', 'Sélection directe');
    await drag([[cx - 130, cy + 40], [cx - 130, cy + 120]]);
    const u = await undoLabel(); if (u !== 'Annuler : Déplacer un point') throw new Error('historique : ' + u);
    const col = await screenColor(cx - 130, cy + 90); if (!near(col, '#D02020')) throw new Error('pointe non déplacée : ' + col);
    return u;
  });

  await step('plume-de-courbure-ouverte', async () => {
    await chooseTool('pen', 'Plume de courbure');
    for (const [x, y] of [[cx + 40, cy + 100], [cx + 120, cy + 20], [cx + 200, cy + 100]]) { await page.mouse.click(x, y); await page.waitForTimeout(450); }
    await page.keyboard.press('Enter'); await page.waitForTimeout(600);
    const u = await undoLabel(); if (u !== 'Annuler : Plume de courbure') throw new Error('historique : ' + u);
    return u;
  });

  await step('texte-au-doigt-police-forme', async () => {
    await setColor('#2040C0');
    await page.keyboard.press('t'); await page.waitForTimeout(200);
    await page.mouse.click(cx + 20, cy - 180); await page.waitForTimeout(800);
    // La fenêtre de saisie s'ouvre (clavier) : on garde le texte proposé.
    await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(400);
    const u = await undoLabel(); if (u !== 'Annuler : Texte') throw new Error('historique : ' + u);
    await page.getByTestId('prop-font').click(); await page.waitForTimeout(300);
    await item('Pacifico').click(); await page.waitForTimeout(800);
    const u2 = await undoLabel();
    await btn('Menu Texte').click(); await item('Convertir en forme').click(); await page.waitForTimeout(1200);
    const u3 = await undoLabel(); if (u3 !== 'Annuler : Convertir en forme') throw new Error('conversion : ' + u3);
    const names = await layerNames();
    await page.screenshot({ path: path.join(out, 'p5-text.png') });
    return `${u}, ${u2}, ${u3}, calques : ${names.join(' | ')}`;
  });

  await step('masque-de-texte', async () => {
    await chooseTool('type', 'Masque de texte');
    await page.mouse.click(cx - 300, cy + 60); await page.waitForTimeout(500);
    await page.getByTestId('text-mask-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1500);
    const u = await undoLabel(); if (u !== 'Annuler : Masque de texte') throw new Error('historique : ' + u);
    await page.screenshot({ path: path.join(out, 'p5-textmask.png') });
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    return u;
  });

  await step('masque-vectoriel-et-perspective', async () => {
    // Calque du triangle : clic dans la liste des calques.
    await page.getByRole('button', { name: /^Calque Tracé 1/ }).first().click(); await page.waitForTimeout(300);
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([[cx - 220, cy - 120], [cx - 130, cy + 140]]);
    await btn('Menu Calque').click(); await item('Masque vectoriel : sélection actuelle').click(); await page.waitForTimeout(700);
    await page.keyboard.press('Control+d'); await page.waitForTimeout(300);
    const right = await screenColor(cx - 80, cy - 90); if (!near(right, '#FFFFFF')) throw new Error('masque sans effet : ' + right);
    const left = await screenColor(cx - 150, cy - 80); if (!near(left, '#D02020')) throw new Error('masque trop large : ' + left);
    await btn('Menu Édition').click(); await item('Perspective…').click(); await page.waitForTimeout(400);
    await page.getByTestId('perspective-dialog-a').fill('25');
    await page.getByTestId('perspective-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(800);
    const u = await undoLabel(); if (u !== 'Annuler : Perspective') throw new Error('perspective : ' + u);
    await page.screenshot({ path: path.join(out, 'p5-mask-perspective.png') });
    return `masque ok (${left} / ${right}), ${u}`;
  });

  await step('rechargement', async () => {
    await page.waitForTimeout(1500);
    await page.reload(); await page.waitForTimeout(3000);
    await page.getByRole('button', { name: /Phase 5/ }).first().click(); await page.waitForTimeout(3000);
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true });
    if (await cancel.isVisible().catch(() => false)) { await cancel.click(); await page.waitForTimeout(400); }
    await page.keyboard.press('Control+0'); await page.waitForTimeout(600);
    const names = await layerNames();
    if (!names.some((n) => /Tracé 1/.test(n))) throw new Error('tracé perdu : ' + names);
    await page.screenshot({ path: path.join(out, 'p5-reload.png') });
    return names.join(' | ');
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
