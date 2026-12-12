/* eslint-disable */
// Scénario obligatoire de l'audit des menus (15 étapes), dans le navigateur, sur tablette :
//  1 créer un document, 2 importer une image, 3 plusieurs calques, 4 texte (barré, justifié),
//  5 sélectionner une zone, 6 remplir la sélection, 7 filtre avec aperçu (Annuler retire l'aperçu),
//  8 transformer (rotation 180° du calque), 9 changer la couleur, 10 masquer/afficher un calque,
//  11 annuler/rétablir, 12 enregistrer, 13 fermer et rouvrir (après redémarrage), 14 données
//  conservées, 15 exporter (PNG relu pixel par pixel).
// Cas d'erreur : commande indisponible, import d'un fichier illisible, document trop grand,
// enregistrement interrompu par un rechargement.
// Usage : node e2e/parcours-menus.js <export web> <dossier de sortie> [url]
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const root = process.argv[2]; const out = process.argv[3]; const remote = process.argv[4];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(8803, async () => {
  const browser = await chromium.launch(); const errors = []; const r = {};
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, acceptDownloads: true });
  await require('./acces-test').inscrire(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const base = remote || 'http://localhost:8803/';
  const btn = (n) => page.getByRole('button', { name: n, exact: true }).first();
  const item = (n) => page.getByRole('menuitem', { name: n, exact: true }).first();
  const menu = async (title, label) => { await btn(`Menu ${title}`).click(); await page.waitForTimeout(250); await item(label).click(); await page.waitForTimeout(500); };
  const closeMenu = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(250); };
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
  const pngPixels = async (file, pts) => page.evaluate(async ({ b64, pts }) => {
    const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    return { size: [bmp.width, bmp.height], px: pts.map(([x, y]) => '#' + Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()) };
  }, { b64: fs.readFileSync(file).toString('base64'), pts });
  const near = (a, b, t = 40) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= t);
  const drag = async (pts) => {
    await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down();
    for (const [x, y] of pts.slice(1)) { await page.mouse.move(x, y, { steps: 8 }); await page.waitForTimeout(10); }
    await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(700);
  };
  let origin = null;
  const at = (x, y) => [origin.x + x, origin.y + y];
  const locate = async (w, h) => {
    await page.keyboard.press('Control+1'); await page.waitForTimeout(600);
    const c = await page.getByTestId('document-canvas').boundingBox();
    origin = { x: Math.round(c.x + c.width / 2 - w / 2), y: Math.round(c.y + c.height / 2 - h / 2) };
  };
  const tap = async (x, y) => { const [px, py] = at(x, y); await page.mouse.click(px, py); await page.waitForTimeout(1000); };
  const colorAt = (x, y) => screenColor(...at(x, y));
  const layerNames = () => page.getByRole('button', { name: /^Calque / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const selectLayer = async (name) => { await btn(`Calque ${name}`).click(); await page.waitForTimeout(300); };
  const newDoc = async (name, w, h, background) => {
    await page.goto(base); await page.waitForTimeout(2000);
    await btn('Nouveau projet').click(); await page.waitForTimeout(600);
    await page.getByTestId('input-width').fill(String(w)); await page.getByTestId('input-height').fill(String(h));
    await page.getByTestId('input-name').fill(name);
    if (background) { await page.getByTestId('select-background').click(); await page.waitForTimeout(250); await page.getByTestId('select-dropdown').getByRole('menuitem', { name: background, exact: true }).click(); await page.waitForTimeout(250); }
    await page.getByTestId('create-document').click(); await page.waitForTimeout(2000);
  };
  const importFile = async (file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), menu('Fichier', 'Image comme nouveau calque…')]);
    await chooser.setFiles(file); await page.waitForTimeout(2500);
  };
  const exportPng = async (n) => {
    const file = path.join(out, `menus-export-${n}.png`);
    await menu('Fichier', 'Exporter sous…'); await page.waitForTimeout(500);
    await page.getByTestId('export-format-png').click(); await page.waitForTimeout(400);
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    await d.saveAs(file); await page.waitForTimeout(500);
    if (await page.getByTestId('export-share').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    return file;
  };

  // Points du document (300 × 200, image cible placée à 80 % au centre) :
  const RED = [50, 100]; const DARK = [150, 30]; const DARK_MIRROR = [150, 170]; const BOX = [[200, 50], [250, 90]]; const IN_BOX = [225, 70]; const OUT_BOX = [180, 70]; const STROKE = [[40, 192], [140, 192]]; const ON_STROKE = [90, 192];
  const snapshot = {};

  await step('01-creer-document', async () => {
    await newDoc('Scenario', 300, 200, 'Blanc'); await locate(300, 200);
    const c = await colorAt(150, 100); if (!near(c, '#FFFFFF', 4)) throw new Error('fond ' + c);
    return 'document 300 × 200, fond blanc';
  });
  await step('02-importer-image', async () => {
    await importFile(path.join(__dirname, 'cible-gomme.png'));
    const red = await colorAt(...RED); if (!near(red, '#FF0000')) throw new Error('image absente : ' + red);
    return { calques: await layerNames(), rouge: red };
  });
  await step('03-plusieurs-calques', async () => {
    await menu('Calque', 'Calque');
    const names = await layerNames(); if (names.length < 2) throw new Error('calques : ' + names);
    return names;
  });
  await step('04-texte-barre-justifie', async () => {
    await page.keyboard.press('t'); await page.waitForTimeout(200);
    await tap(40, 12);
    await page.getByTestId('text-edit-input').fill('Menus'); await page.getByTestId('text-edit-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(800);
    await menu('Texte', 'Barré'); await menu('Texte', 'Justifier');
    await btn('Menu Texte').click(); await page.waitForTimeout(250);
    // Coche du menu : icône « check » (glyphe de police d'icônes) devant le libellé.
    const ticked = (n) => item(n).evaluate((el) => /[\u{F0000}-\u{FFFFD}\uE000-\uF8FF]/u.test(el.textContent));
    const state = { barré: await ticked('Barré'), justifié: await ticked('Justifier'), italiqueNonCoché: !(await ticked('Italique')) };
    await closeMenu(); await page.keyboard.press('v'); await page.waitForTimeout(200);
    await shot('menus-04-texte.png');
    if (!state.barré || !state.justifié || !state.italiqueNonCoché) throw new Error(JSON.stringify(state));
    return { ...state, calques: await layerNames() };
  });
  await step('05-selectionner-zone', async () => {
    await selectLayer('Calque 1');
    await page.keyboard.press('m'); await page.waitForTimeout(200);
    await drag([at(...BOX[0]), at(...BOX[1])]);
    await btn('Menu Sélection').click(); await page.waitForTimeout(250);
    const enabled = { désélectionner: await item('Désélectionner').isEnabled(), lisser: await item('Lisser…').isEnabled(), bordure: await item('Bordure…').isEnabled() };
    await closeMenu();
    if (!enabled.désélectionner || !enabled.lisser) throw new Error('pas de sélection : ' + JSON.stringify(enabled));
    return enabled;
  });
  await step('06-remplir-selection', async () => {
    await menu('Édition', 'Remplir…');
    await page.getByTestId('fill-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(900);
    const inside = await colorAt(...IN_BOX); const outside = await colorAt(...OUT_BOX);
    if (!near(inside, '#000000', 30) || !near(outside, '#FFFFFF', 8)) throw new Error(`dedans ${inside}, dehors ${outside}`);
    await menu('Sélection', 'Désélectionner');
    return { dedans: inside, dehors: outside };
  });
  await step('07-filtre-apercu', async () => {
    await selectLayer('Image 1').catch(async () => { const n = (await layerNames()).find((x) => /Image|cible/.test(x)); await btn(n).click(); });
    const before = await colorAt(...RED);
    const histBefore = await page.getByTestId('canvas-undo').isEnabled();
    await menu('Filtre', 'Sépia…');
    const underDialog = await colorAt(...RED); // même point, assombri par le fond de la boîte
    await page.getByTestId('filter-dialog-preview').click(); await page.waitForTimeout(1500);
    const preview = await colorAt(...RED);
    await page.getByTestId('filter-dialog').getByRole('button', { name: 'Annuler', exact: true }).click(); await page.waitForTimeout(800);
    const cancelled = await colorAt(...RED);
    await menu('Filtre', 'Sépia…');
    await page.getByTestId('filter-dialog').getByRole('button', { name: 'OK', exact: true }).click(); await page.waitForTimeout(1500);
    const applied = await colorAt(...RED);
    await shot('menus-07-sepia.png');
    if (near(preview, underDialog, 10)) throw new Error('aperçu sans effet : ' + preview);
    if (!near(cancelled, before, 4)) throw new Error('Annuler n’a pas retiré l’aperçu : ' + cancelled);
    if (near(applied, before, 10)) throw new Error('OK sans effet : ' + applied);
    snapshot.sepiaRed = applied;
    snapshot.sepiaDark = await colorAt(...DARK);
    snapshot.sepiaWhite = await colorAt(...DARK_MIRROR);
    return { avant: before, sousLaBoîte: underDialog, aperçuSousLaBoîte: preview, aprèsAnnuler: cancelled, aprèsOK: applied, historiqueAvant: histBefore };
  });
  await step('08-rotation-180', async () => {
    await menu('Édition', 'Rotation 180°');
    // Carré rouge foncé en haut (150, 30) : après 180° autour du centre, il est en bas (150, 170).
    const mirrored = await colorAt(...DARK_MIRROR); const old = await colorAt(...DARK);
    if (!near(mirrored, snapshot.sepiaDark, 12) || !near(old, snapshot.sepiaWhite, 12) || near(old, snapshot.sepiaDark, 12)) throw new Error(`bas ${mirrored}, haut ${old} (attendu ${snapshot.sepiaDark} / ${snapshot.sepiaWhite})`);
    return { carréFoncéEnBas: mirrored, ancienEmplacement: old };
  });
  await step('10-masquer-afficher', async () => {
    await btn('Masquer Calque 1').click(); await page.waitForTimeout(600);
    const hidden = await colorAt(...IN_BOX);
    await btn('Afficher Calque 1').click(); await page.waitForTimeout(600);
    const shown = await colorAt(...IN_BOX);
    if (near(hidden, '#000000', 30) || !near(shown, '#000000', 30)) throw new Error(`masqué ${hidden}, affiché ${shown}`);
    return { masqué: hidden, affiché: shown };
  });
  await step('09-changer-couleur', async () => {
    await page.getByTestId('foreground-swatch').click(); await page.waitForTimeout(400);
    await page.getByTestId('picker-hex').fill('#12AB34'); await page.getByTestId('picker-hex').press('Enter'); await page.waitForTimeout(300);
    await page.getByTestId('picker-ok').click(); await page.waitForTimeout(400);
    await selectLayer('Calque 1');
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    await drag(STROKE.map((p) => at(...p)));
    const seen = await colorAt(...ON_STROKE);
    if (!near(seen, '#12AB34', 20)) throw new Error('le pinceau peint ' + seen);
    return seen;
  });
  await step('11-annuler-retablir', async () => {
    await page.getByTestId('canvas-undo').click(); await page.waitForTimeout(800);
    const undone = await colorAt(...ON_STROKE);
    await page.getByTestId('canvas-redo').click(); await page.waitForTimeout(800);
    const redone = await colorAt(...ON_STROKE);
    if (near(undone, '#12AB34', 20) || !near(redone, '#12AB34', 20)) throw new Error(`annulé ${undone}, rétabli ${redone}`);
    return { annulé: undone, rétabli: redone };
  });
  await step('12-enregistrer', async () => {
    snapshot.layers = await layerNames();
    snapshot.colors = { box: await colorAt(...IN_BOX), stroke: await colorAt(...ON_STROKE), mirror: await colorAt(...DARK_MIRROR) };
    await page.keyboard.press('Control+s'); await page.waitForTimeout(500);
    if (!(await page.getByTestId('save-as-dialog').count())) throw new Error('pas de fenêtre Enregistrer sous');
    await page.getByTestId('save-as-confirm').click(); await page.waitForTimeout(1500);
    return (await page.getByTestId('status-bar').innerText()).replace(/\s+/g, ' ');
  });
  await step('13-fermer-rouvrir', async () => {
    await menu('Fichier', 'Fermer'); await page.waitForTimeout(600);
    if (await page.getByTestId('close-dialog').count()) throw new Error('avertissement inattendu après enregistrement');
    await page.reload(); await page.waitForTimeout(2500);
    await btn('Ouvrir Scenario').click(); await page.waitForTimeout(3000);
    await locate(300, 200);
    return 'fermé, application rechargée, projet rouvert depuis l’accueil';
  });
  await step('14-donnees-conservees', async () => {
    const names = await layerNames();
    const colors = { box: await colorAt(...IN_BOX), stroke: await colorAt(...ON_STROKE), mirror: await colorAt(...DARK_MIRROR) };
    await shot('menus-14-rouvert.png');
    if (JSON.stringify(names) !== JSON.stringify(snapshot.layers)) throw new Error(`calques ${names} / ${snapshot.layers}`);
    for (const k of Object.keys(colors)) if (!near(colors[k], snapshot.colors[k], 6)) throw new Error(`${k} : ${colors[k]} / ${snapshot.colors[k]}`);
    return { calques: names, couleurs: colors };
  });
  await step('15-exporter', async () => {
    const p = await pngPixels(await exportPng(1), [IN_BOX, ON_STROKE, DARK_MIRROR, OUT_BOX]);
    if (p.size.join('x') !== '300x200') throw new Error('taille ' + p.size);
    const [box, stroke, mirror, outside] = p.px;
    if (!near(box, '#000000', 30) || !near(stroke, '#12AB34', 20) || !near(mirror, snapshot.sepiaDark, 12) || !near(outside, snapshot.sepiaWhite, 8)) throw new Error(JSON.stringify(p));
    return p;
  });

  // Cas d'erreur.
  await step('E1-commande-indisponible', async () => {
    await btn('Menu Sélection').click(); await page.waitForTimeout(250);
    const subject = page.getByRole('menuitem', { name: /^Sujet/ }).first();
    const label = await subject.getAttribute('aria-label'); const disabled = await subject.isDisabled();
    await closeMenu();
    if (!disabled) throw new Error('« Sujet » actif');
    return { libellé: label, désactivé: disabled };
  });
  await step('E2-import-illisible', async () => {
    const bad = path.join(out, 'illisible.png'); fs.writeFileSync(bad, Buffer.from('ceci n’est pas une image'));
    const before = (await layerNames()).length;
    await importFile(bad);
    const text = await page.locator('body').innerText();
    const after = (await layerNames()).length;
    await shot('menus-E2-import.png');
    if (after !== before) throw new Error('un calque a été ajouté');
    const msg = (text.match(/[^\n]*(import impossible|importée|illisible|non pris en charge)[^\n]*/) || [null])[0];
    if (!msg) throw new Error('aucun message d’erreur visible');
    return { message: msg, calques: after };
  });
  await step('E3-save-interrompu', async () => {
    await menu('Calque', 'Calque');
    const expected = (await layerNames()).length;
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(30); await page.reload(); await page.waitForTimeout(2500);
    // Le rechargement garde l'adresse de l'éditeur ; on repasse par l'accueil pour rouvrir le projet enregistré.
    await page.goto(base); await page.waitForTimeout(2500);
    await btn('Ouvrir Scenario').click(); await page.waitForTimeout(3000);
    const got = (await layerNames()).length;
    const problem = await page.locator('body').innerText().then((t) => /invalide|endommagé|corrompu/i.test(t));
    if (problem || (got !== expected && got !== expected - 1)) throw new Error(`calques ${got}, attendu ${expected - 1} ou ${expected}, message d’erreur ${problem}`);
    return { calquesAprèsRechargement: got, avantEnregistrement: expected - 1, aprèsEnregistrement: expected, projetLisible: true };
  });
  await step('E4-document-trop-grand', async () => {
    await page.goto(base); await page.waitForTimeout(2000);
    await btn('Nouveau projet').click(); await page.waitForTimeout(600);
    await page.getByTestId('input-width').fill('9000'); await page.getByTestId('input-height').fill('9000');
    await page.waitForTimeout(300);
    const disabled = await page.getByTestId('create-document').isDisabled();
    const text = await page.locator('body').innerText();
    const msg = (text.match(/[^\n]*(comprise entre|maximum|trop grand)[^\n]*/i) || [null])[0];
    await shot('menus-E4-trop-grand.png');
    if (!disabled && !msg) throw new Error('aucun refus visible');
    return { boutonDésactivé: disabled, message: msg };
  });

  fs.writeFileSync(path.join(out, 'menus-resultats.json'), JSON.stringify({ r, errors }, null, 2));
  const failed = Object.entries(r).filter(([, v]) => typeof v === 'string' && v.startsWith('ÉCHEC'));
  console.log(JSON.stringify(r, null, 1));
  console.log('erreurs de page :', errors.length ? errors : 'aucune');
  console.log(failed.length ? `${failed.length} échec(s)` : '0 échec');
  await browser.close(); server.close();
});
