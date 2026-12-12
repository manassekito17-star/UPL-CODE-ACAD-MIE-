/* eslint-disable */
// Moteur d'interaction (plan d'ingénierie) dans le navigateur, sur tablette :
//  A. gomme magique sur une image importée (fond blanc, deux carrés rouges séparés, un rouge foncé) :
//     effacement réel, tolérance, contigu, annuler, export PNG transparent relu pixel par pixel ;
//  B. gomme magique sur l'arrière-plan blanc d'un document (rangée « Arrière-plan » choisie) ;
//  C. sélecteur de couleur : carré de premier plan → HEX → Valider → le pinceau peint de cette couleur ;
//  D. texte : création, clavier, barre contextuelle, double-toucher pour modifier.
// Usage : node e2e/parcours-outils-moteur.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8802, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, acceptDownloads: true });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n').slice(0, 3).join(' | '); await page.screenshot({ path: path.join(out, `fail-${name}.png`) }); await page.keyboard.press('Escape').catch(() => {}); });
  const shot = (n) => page.screenshot({ path: path.join(out, n) });
  const screenColor = async (x, y) => {
    const buf = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
    return page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = 1; c.height = 1; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    }, buf.toString('base64'));
  };
  // Pixels RGBA d'un PNG enregistré, aux points demandés (relus dans le navigateur, sans prémultiplication).
  const pngPixels = async (file, pts) => page.evaluate(async ({ b64, pts }) => {
    const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    return { size: [bmp.width, bmp.height], px: pts.map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data)) };
  }, { b64: fs.readFileSync(file).toString('base64'), pts });
  const near = (a, b, t = 40) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= t);
  const drag = async (pts) => {
    await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down();
    for (const [x, y] of pts.slice(1)) { await page.mouse.move(x, y, { steps: 8 }); await page.waitForTimeout(10); }
    await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(700);
  };
  const chooseTool = async (family, tool) => {
    await page.getByTestId(`tool-${family}`).click({ delay: 900 }); await page.waitForTimeout(250);
    await page.getByTestId('tool-flyout').getByRole('menuitem', { name: tool, exact: true }).click(); await page.waitForTimeout(250);
  };
  const setField = async (testId, v) => { const f = page.getByTestId(testId); await f.fill(String(v)); await f.press('Enter'); await page.waitForTimeout(200); };
  const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(900); };
  const newDoc = async (name, w, h, background) => {
    await page.goto(remote || 'http://localhost:8802/'); await page.waitForTimeout(2000);
    await btn('Nouveau projet').click(); await page.waitForTimeout(600);
    await page.getByTestId('input-width').fill(String(w)); await page.getByTestId('input-height').fill(String(h));
    await page.getByTestId('input-name').fill(name);
    if (background) { await page.getByTestId('select-background').click(); await page.waitForTimeout(250); await page.getByTestId('select-dropdown').getByRole('menuitem', { name: background, exact: true }).click(); await page.waitForTimeout(250); }
    await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  };
  let exports = 0;
  const exportPng = async () => {
    exports += 1; const file = path.join(out, `export-${exports}.png`);
    await btn('Menu Fichier').click(); await item('Exporter sous…').click(); await page.waitForTimeout(900);
    await page.getByTestId('export-format-png').click(); await page.waitForTimeout(500);
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    await d.saveAs(file); await page.waitForTimeout(500);
    if (await page.getByTestId('export-share').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    if (await page.getByTestId('export-share').isVisible().catch(() => false)) { await btn('Annuler').click().catch(() => {}); await page.waitForTimeout(400); }
    return file;
  };
  // Document affiché à 100 % au centre de la toile : point (x, y) du document → point de la page.
  let origin = null;
  const at = (x, y) => [origin.x + x, origin.y + y];
  const locate = async (w, h) => {
    await page.keyboard.press('Control+1'); await page.waitForTimeout(600);
    const c = await page.getByTestId('document-canvas').boundingBox();
    origin = { x: Math.round(c.x + c.width / 2 - w / 2), y: Math.round(c.y + c.height / 2 - h / 2) };
  };
  const tap = async (x, y) => { const [px, py] = at(x, y); await page.mouse.click(px, py); await page.waitForTimeout(1200); };

  // A. Image importée.
  const POINTS = [[35, 25], [150, 100], [50, 100], [250, 100], [150, 30]]; // blanc (coin de l'image, placée à 80 %), blanc, rouge, rouge, rouge foncé
  const alphas = async () => { const p = await pngPixels(await exportPng(), POINTS); return p.px.map((v) => v[3]); };
  await newDoc('Gomme', 300, 200, 'Transparent');
  await step('A0-import', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), (async () => { await btn('Menu Fichier').click(); await item('Image comme nouveau calque…').click(); })()]);
    await chooser.setFiles(path.join(__dirname, 'cible-gomme.png')); await page.waitForTimeout(2500);
    await locate(300, 200);
    const seen = [await screenColor(...at(50, 100)), await screenColor(...at(150, 30)), await screenColor(...at(150, 100))];
    if (!near(seen[0], '#FF0000') || !near(seen[1], '#E00000', 25) || !near(seen[2], '#FFFFFF', 8)) throw new Error('image mal placée : ' + seen.join(' '));
    const a = await alphas(); if (a.some((v) => v !== 255)) throw new Error('image importée non opaque : ' + a);
    return `image placée, couleurs à l'écran ${seen.join(' ')}`;
  });
  await step('A1-fond-blanc-efface', async () => {
    await chooseTool('eraser', 'Gomme magique');
    await setField('opt-tolerance', 10);
    await tap(150, 100);
    const a = await alphas();
    if (a[0] !== 0 || a[1] !== 0) throw new Error('blanc non effacé : alpha ' + a);
    if (a[2] !== 255 || a[3] !== 255 || a[4] !== 255) throw new Error('objets touchés : alpha ' + a);
    await shot('A1-gomme-magique.png');
    return `alpha [coin, centre, rouge, rouge, rouge foncé] = ${a}`;
  });
  await step('A2-annuler', async () => {
    await undo();
    const a = await alphas(); if (a.some((v) => v !== 255)) throw new Error('annuler incomplet : ' + a);
    await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(900);
    const b = await alphas(); if (b[0] !== 0) throw new Error('rétablir inopérant : ' + b);
    await undo();
    return `annuler → ${a} ; rétablir → ${b}`;
  });
  await step('A3-contigu', async () => {
    await tap(50, 100); // carré rouge de gauche, contigu
    const a = await alphas(); await undo();
    if (a[2] !== 0 || a[3] !== 255 || a[4] !== 255) throw new Error('contigu : ' + a);
    await page.getByTestId('opt-contiguous').click(); await page.waitForTimeout(300);
    await tap(50, 100);
    const b = await alphas(); await undo();
    if (b[2] !== 0 || b[3] !== 0 || b[4] !== 255 || b[0] !== 255) throw new Error('non contigu : ' + b);
    return `contigu ${a} ; non contigu ${b}`;
  });
  await step('A4-tolerance', async () => {
    await setField('opt-tolerance', 40);
    await tap(50, 100);
    const a = await alphas(); await undo();
    if (a[2] !== 0 || a[3] !== 0 || a[4] !== 0 || a[0] !== 255) throw new Error('tolérance 40 : ' + a);
    await setField('opt-tolerance', 10); await page.getByTestId('opt-contiguous').click(); await page.waitForTimeout(300);
    return `tolérance 40, non contigu : rouge et rouge foncé effacés ${a}`;
  });
  await step('A5-calque-converti', async () => {
    const names = await page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    return names;
  });

  // B. Arrière-plan blanc d'un document.
  await newDoc('Fond', 300, 200, 'Blanc');
  await step('B1-arriere-plan', async () => {
    await locate(300, 200);
    await page.getByTestId('color-hex').fill('#2040C0'); await page.getByTestId('color-hex').press('Enter'); await page.waitForTimeout(200);
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await drag([at(40, 100), at(260, 100)]);
    await page.getByTestId('layer-background').click(); await page.waitForTimeout(300);
    await chooseTool('eraser', 'Gomme magique');
    await tap(10, 10);
    const p = await pngPixels(await exportPng(), [[10, 10], [150, 100]]);
    if (p.px[0][3] !== 0) throw new Error('fond blanc non effacé : ' + p.px[0]);
    if (p.px[1][3] !== 255 || !near('#' + p.px[1].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join(''), '#2040C0')) throw new Error('trait abîmé : ' + p.px[1]);
    const names = await page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    await shot('B1-arriere-plan.png');
    return { pixels: p.px, calques: names };
  });

  // C. Sélecteur de couleur.
  await step('C1-selecteur', async () => {
    await page.getByTestId('foreground-swatch').click(); await page.waitForTimeout(400);
    if (!(await page.getByTestId('color-picker').isVisible())) throw new Error('sélecteur non ouvert');
    await page.getByTestId('picker-hex').fill('#12AB34'); await page.getByTestId('picker-hex').press('Enter'); await page.waitForTimeout(300);
    const rgb = [await page.getByTestId('picker-r').inputValue(), await page.getByTestId('picker-g').inputValue(), await page.getByTestId('picker-b').inputValue()];
    await shot('C1-selecteur.png');
    await page.getByTestId('picker-ok').click(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^Calque / }).first().click(); await page.waitForTimeout(300);
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await drag([at(40, 160), at(260, 160)]);
    const seen = await screenColor(...at(150, 160));
    if (!near(seen, '#12AB34', 20)) throw new Error('le pinceau peint ' + seen);
    return { rvb: rgb, peint: seen };
  });

  // D. Texte : création, barre, double-toucher.
  await step('D1-texte', async () => {
    await page.keyboard.press('t'); await page.waitForTimeout(200);
    await tap(60, 40);
    const input = page.getByTestId('text-edit-input');
    await input.fill('Zenora'); await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(800);
    const bar = await page.getByTestId('opt-edit-text').isVisible();
    await page.keyboard.press('v'); await page.waitForTimeout(200);
    const [x, y] = at(70, 45); await page.mouse.dblclick(x, y); await page.waitForTimeout(800);
    const reopened = await input.isVisible().catch(() => false);
    const value = reopened ? await input.inputValue() : null;
    if (reopened) { await input.fill('Zenora 2'); await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(600); }
    await shot('D1-texte.png');
    if (!bar || !reopened || value !== 'Zenora') throw new Error(`barre ${bar}, double-toucher ${reopened}, texte ${value}`);
    return 'créé, barre de texte affichée, double-toucher rouvre « Zenora », modifié';
  });

  // E. Dégradés : cinq types, mesurés à l'écran (départ au centre, fin à 80 px à droite).
  await step('E1-degrades', async () => {
    await newDoc('Degrades', 300, 200, 'Blanc');
    await locate(300, 200);
    await page.getByTestId('color-hex').fill('#000000'); await page.getByTestId('color-hex').press('Enter'); await page.waitForTimeout(200);
    const lum = (h) => parseInt(h.slice(1, 3), 16);
    const res = {};
    for (const kind of ['linear', 'radial', 'angle', 'reflected', 'diamond']) {
      await chooseTool('fill', 'Dégradé');
      await page.getByTestId(`opt-gradient-${kind}`).click(); await page.waitForTimeout(200);
      await drag([at(150, 100), at(230, 100)]);
      const v = { centre: lum(await screenColor(...at(152, 100))), droite: lum(await screenColor(...at(228, 100))), gauche: lum(await screenColor(...at(72, 100))), haut: lum(await screenColor(...at(150, 30))), basHaut: lum(await screenColor(...at(150, 60))), droite40: lum(await screenColor(...at(190, 100))) };
      res[kind] = v;
      await undo();
    }
    const bad = [];
    if (!(res.linear.centre < 30 && res.linear.droite > 220 && res.linear.gauche < 30)) bad.push('linéaire');
    if (!(res.radial.centre < 30 && res.radial.haut > 220)) bad.push('radial');
    if (!(res.reflected.centre < 30 && res.reflected.gauche > 220 && res.reflected.droite > 220)) bad.push('réfléchi');
    if (!(Math.abs(res.diamond.basHaut - res.diamond.droite40) <= 12 && res.diamond.centre < 30)) bad.push('losange');
    if (!(Math.abs(res.angle.droite - res.angle.gauche) > 60)) bad.push('angulaire');
    await shot('E1-degrades.png');
    if (bad.length) throw new Error('incorrects : ' + bad.join(', ') + ' ' + JSON.stringify(res));
    return res;
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
