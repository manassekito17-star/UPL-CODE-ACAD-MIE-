/* eslint-disable */
// Le lien envoyé à une autre personne : premier lancement (stockage vide) sur plusieurs téléphones,
// avec le moteur de leur navigateur (iPhone : WebKit/Safari ; Android : Chromium).
// Sur chaque appareil : nouveau projet, import d'une photo, puis Filtre › Flou gaussien, Image ›
// Luminosité/Contraste, Filtre › Sépia, pinceau, gomme ; chaque action doit changer l'image à l'écran.
// Usage : PLAYWRIGHT_BROWSERS_PATH=<dossier avec webkit> node e2e/parcours-appareils.js <dossier de sortie> <url> [appareil...]
const pw = require('playwright');
const fs = require('fs'); const path = require('path');
const out = process.argv[2]; const url = process.argv[3];
// [appareil, moteur, ralentissement du processeur (Chromium seulement : 6 ≈ Android d'entrée de gamme)]
const DEVICES = [['iPhone SE', 'webkit', 1], ['iPhone 13', 'webkit', 1], ['iPhone 15 Pro Max', 'webkit', 1], ['Pixel 7', 'chromium', 1], ['Galaxy S9+', 'chromium', 1], ['Galaxy A (lent)', 'chromium', 6]];
const only = process.argv.slice(4);
(async () => {
  const all = {};
  for (const [name, engine, slow] of DEVICES.filter(([n]) => !only.length || only.includes(n))) {
    const r = {}; const errors = [];
    const browser = await pw[engine].launch(engine === 'chromium' ? {} : {});
    const ctx = await browser.newContext({ ...(pw.devices[name] || pw.devices['Galaxy S9+']) });
    await require('./acces-test').inscrire(ctx);
    const page = await ctx.newPage();
    if (slow > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow }); }
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    const tag = name.replace(/\W+/g, '-');
    const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
    const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
    const menu = async (t, l) => { await btn(`Menu ${t}`).click(); await page.waitForTimeout(400); await item(l).click(); await page.waitForTimeout(700); };
    const step = (s, f) => f().then((v) => { r[s] = v ?? 'ok'; }).catch(async (e) => { r[s] = 'ÉCHEC : ' + e.message.split('\n').slice(0, 2).join(' | '); await page.screenshot({ path: path.join(out, `${tag}-fail-${s}.png`) }).catch(() => {}); await page.keyboard.press('Escape').catch(() => {}); });
    // Empreinte de la toile : 5 × 5 points relus dans une capture de la zone de dessin.
    let box = null;
    const print = async () => {
      const buf = await page.screenshot({ clip: box });
      return page.evaluate(async ({ b64, w, h }) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const pts = []; for (let j = 1; j <= 5; j++) for (let i = 1; i <= 5; i++) { const d = g.getImageData(Math.floor((i * img.width) / 6), Math.floor((j * img.height) / 6), 1, 1).data; pts.push([d[0], d[1], d[2]]); }
        return pts;
      }, { b64: buf.toString('base64'), w: box.width, h: box.height });
    };
    const diff = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / a.length;
    // Attend la fin du calcul (indicateur « Traitement »), mesure la durée, puis compare la toile.
    const changes = async (label, act) => {
      const before = await print(); const t = Date.now(); await act();
      await page.waitForTimeout(300); await page.getByTestId('busy-overlay').waitFor({ state: 'hidden', timeout: 120000 }).catch(() => {});
      await page.waitForTimeout(800); const after = await print(); const d = diff(before, after); const sec = ((Date.now() - t) / 1000).toFixed(1);
      if (d < 3) throw new Error(`${label} : aucun changement visible (écart ${d.toFixed(1)}, ${sec} s)`);
      return `écart ${d.toFixed(1)}, ${sec} s`;
    };
    const okDialog = async (id) => { await page.getByTestId(id).getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(500); };
    const t0 = Date.now();
    await step('0-ouverture', async () => {
      await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(3000);
      await btn('Nouveau projet').click(); await page.waitForTimeout(800);
      await page.getByTestId('input-width').fill('1080'); await page.getByTestId('input-height').fill('1350');
      await page.getByTestId('create-document').click(); await page.waitForTimeout(3500);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), menu('Fichier', 'Image comme nouveau calque…')]);
      await chooser.setFiles(path.join(__dirname, 'paysage.png')); await page.waitForTimeout(4000);
      const c = await page.getByTestId('document-canvas').boundingBox();
      box = { x: Math.round(c.x + c.width * 0.3), y: Math.round(c.y + c.height * 0.35), width: Math.round(c.width * 0.4), height: Math.round(c.height * 0.3) };
      const menus = await page.getByRole('button', { name: /^Menu / }).count();
      await page.screenshot({ path: path.join(out, `${tag}-0.png`) });
      return { menus, secondes: Math.round((Date.now() - t0) / 1000) };
    });
    await step('1a-accentuation', () => changes('netteté', async () => { await menu('Filtre', 'Accentuation…'); await page.getByTestId('filter-dialog-amount').fill('300'); await page.getByTestId('filter-dialog-radius').fill('4'); await okDialog('filter-dialog'); }));
    await step('1b-flou-gaussien', () => changes('flou', async () => { await menu('Filtre', 'Flou gaussien…'); await page.getByTestId('filter-dialog-radius').fill('8'); await okDialog('filter-dialog'); }));
    await step('2-luminosite-contraste', () => changes('luminosité', async () => { await menu('Image', 'Luminosité/Contraste…'); await page.getByTestId('adjust-dialog-brightness').fill('-60'); await okDialog('adjust-dialog'); }));
    await step('3-sepia-apercu', () => changes('sépia', async () => { await menu('Filtre', 'Sépia…'); await page.getByTestId('filter-dialog-preview').click(); await page.waitForTimeout(2500); await okDialog('filter-dialog'); }));
    await step('5-pinceau', () => changes('pinceau', async () => {
      await page.getByTestId('tool-brush').click(); await page.waitForTimeout(400);
      const y = box.y + box.height / 2; await page.mouse.move(box.x + 5, y); await page.mouse.down();
      for (let x = box.x + 5; x < box.x + box.width - 5; x += 12) { await page.mouse.move(x, y + ((x / 12) % 2) * 40, { steps: 3 }); }
      await page.mouse.up();
    }));
    await step('6-gomme', () => changes('gomme', async () => {
      await page.getByTestId('tool-eraser').click(); await page.waitForTimeout(400);
      for (const fy of [0.2, 0.4, 0.6, 0.8]) { const y = box.y + box.height * fy; await page.mouse.move(box.x + 2, y); await page.mouse.down(); await page.mouse.move(box.x + box.width - 2, y, { steps: 20 }); await page.mouse.up(); await page.waitForTimeout(500); }
    }));
    await page.screenshot({ path: path.join(out, `${tag}-fin.png`) });
    r.erreurs = errors.slice(0, 8);
    all[`${name} (${engine})`] = r;
    console.log(name, JSON.stringify(r));
    await browser.close();
  }
  fs.writeFileSync(path.join(out, 'appareils.json'), JSON.stringify(all, null, 2));
})();
