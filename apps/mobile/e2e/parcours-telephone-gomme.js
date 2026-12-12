/* eslint-disable */
// Gommes sur téléphone (iPhone 13, tactile, espace studio), d'après la vidéo
// d'un utilisateur : photo importée sur un document blanc, aucun calque
// sélectionné, geste de gomme commencé sur le fond blanc et passant sur la
// photo. Avant correction : la gomme effaçait l'arrière-plan sous la photo
// (traits sombres à côté), la photo restait intacte, aucun message visible.
// Ensuite : boutons Annuler et Rétablir de la toile (tactile).
// Usage : node e2e/parcours-telephone-gomme.js <export web> <dossier de sortie> [url]
const { chromium, devices } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8804, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const step = (name, f) => f().then((v) => { r[name] = v ?? 'ok'; }).catch(async (e) => { r[name] = 'ÉCHEC : ' + e.message.split('\n').slice(0, 3).join(' | '); await page.screenshot({ path: path.join(out, `fail-${name}.png`) }); });
  const title = async () => (await page.getByRole('tab').first().innerText()).replace(/^\W+/, '').replace(/\s+/g, ' ');
  const screenColor = async (x, y) => {
    const buf = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
    return page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = 1; c.height = 1; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    }, buf.toString('base64'));
  };
  const white = (h) => h === '#FFFFFF';
  const swipe = async (pts) => { await page.mouse.move(...pts[0]); await page.mouse.down(); for (const p of pts.slice(1)) { await page.mouse.move(...p, { steps: 10 }); await page.waitForTimeout(16); } await page.mouse.up(); await page.waitForTimeout(1500); };

  await page.goto(remote || 'http://localhost:8804/'); await page.waitForTimeout(2000);
  await btn('Nouveau projet').click(); await page.waitForTimeout(600);
  await page.getByTestId('input-width').fill('1080'); await page.getByTestId('input-height').fill('1920');
  await page.getByTestId('create-document').click(); await page.waitForTimeout(2500);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), (async () => { await btn('Menu Fichier').click(); await page.waitForTimeout(300); await item('Image comme nouveau calque…').click(); })()]);
  await chooser.setFiles(path.join(__dirname, 'paysage.png')); await page.waitForTimeout(3000);
  const c = await page.getByTestId('document-canvas').boundingBox();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  // Zone de la photo à l'écran (elle n'est pas blanche) : premier point coloré à droite du centre.
  const deselect = async () => { await page.keyboard.press('v'); await page.waitForTimeout(200); await page.mouse.click(c.x + 8, c.y + 8); await page.waitForTimeout(600); };

  await step('1-gomme-depuis-le-fond', async () => {
    await deselect();
    const t0 = await title();
    if (!/Arrière-plan/.test(t0)) throw new Error('état de départ inattendu : ' + t0);
    const target = [cx + 10, cy + 15];
    const before = await screenColor(...target);
    if (white(before)) throw new Error('point de contrôle hors de la photo');
    await page.getByTestId('tool-eraser').click(); await page.waitForTimeout(400);
    await swipe([[cx - 90, cy + 15], [cx + 40, cy + 15]]); // commence sur le fond blanc
    const after = await screenColor(...target);
    const t1 = await title();
    const notice = await page.getByTestId('tool-notice').innerText().catch(() => null);
    const outside = await screenColor(cx - 80, cy + 15);
    await page.screenshot({ path: path.join(out, 'telephone-gomme.png') });
    if (!white(after)) throw new Error(`photo non effacée : ${before} → ${after}`);
    if (!white(outside)) throw new Error('le fond a été gommé à côté de la photo : ' + outside);
    if (!/Image 1/.test(t1)) throw new Error('calque actif : ' + t1);
    if (!notice || !/visible sous le doigt/.test(notice)) throw new Error('message absent : ' + notice);
    return { avant: before, après: after, horsPhoto: outside, titre: t1, message: notice.trim() };
  });

  await step('2-bouton-annuler', async () => {
    const target = [cx + 10, cy + 15];
    const undo = page.getByTestId('canvas-undo'); const redo = page.getByTestId('canvas-redo');
    if (!(await undo.isVisible())) throw new Error('bouton Annuler absent');
    await undo.tap(); await page.waitForTimeout(1200);
    const undone = await screenColor(...target);
    await redo.tap(); await page.waitForTimeout(1200);
    const redone = await screenColor(...target);
    await undo.tap(); await page.waitForTimeout(1200);
    const box = await undo.boundingBox();
    await page.screenshot({ path: path.join(out, 'telephone-annuler.png') });
    if (white(undone)) throw new Error('Annuler n’a pas rendu la photo');
    if (!white(redone)) throw new Error('Rétablir n’a pas refait la gomme : ' + redone);
    return { annulé: undone, rétabli: redone, bouton: `${Math.round(box.width)} × ${Math.round(box.height)} px en (${Math.round(box.x)}, ${Math.round(box.y)})` };
  });

  await step('3-gomme-magique-sans-calque', async () => {
    await deselect();
    await page.getByTestId('tool-eraser').click({ delay: 900 }); await page.waitForTimeout(250);
    await page.getByTestId('tool-flyout').getByRole('menuitem', { name: 'Gomme magique', exact: true }).click(); await page.waitForTimeout(300);
    const target = [cx + 10, cy + 15];
    const before = await screenColor(...target);
    await page.mouse.click(...target); await page.waitForTimeout(1800);
    const after = await screenColor(...target);
    const t1 = await title();
    await page.screenshot({ path: path.join(out, 'telephone-gomme-magique.png') });
    if (after === before) throw new Error('gomme magique sans effet : ' + before);
    if (!/Image 1/.test(t1)) throw new Error('calque actif : ' + t1);
    return { avant: before, après: after, titre: t1 };
  });

  r.erreurs = errors;
  console.log(JSON.stringify(r, null, 2));
  await browser.close(); server.close();
});
