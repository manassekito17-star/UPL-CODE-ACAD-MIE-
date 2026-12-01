import { expect, test } from "@playwright/test";

test("l'accueil présente l'académie et les huit parcours", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Apprendre à programmer");
  await page.goto("/formations");
  for (const title of ["Algorithmique et pseudocode", "HTML", "CSS", "Python", "Langage C", "JavaScript", "Java", "K+ — programmer en français"]) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
});

test("une leçon affiche objectifs, contenu, exemple exécutable et résumé", async ({ page }) => {
  await page.goto("/formations/algorithmique/boucles");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Boucles POUR, TANT QUE et RÉPÉTER");
  await expect(page.getByText("Objectifs pédagogiques")).toBeVisible();
  await expect(page.getByText("À retenir")).toBeVisible();
  await page.getByRole("button", { name: "▶ Exécuter" }).first().click();
  await expect(page.getByText("7 x 10 = 70")).toBeVisible();
});

test("une page inconnue renvoie 404", async ({ page }) => {
  const r = await page.goto("/formations/parcours-inexistant");
  expect(r?.status()).toBe(404);
});

test("guide des éditeurs : instructions et lien d'ouverture pour chaque éditeur", async ({ page }) => {
  await page.goto("/guide");
  await expect(page.getByRole("heading", { level: 1, name: "Guide des éditeurs" })).toBeVisible();
  for (const [id, href] of [
    ["zentech-algo", "/editeur"],
    ["zentech-algo-classique", "/flow/classique"],
    ["zentech-ide", "/ide"],
    ["flow-studio", "/flow"],
    ["laboratoire", "/laboratoire"],
  ]) {
    const card = page.getByTestId(`guide-${id}`);
    await expect(card.getByRole("listitem").first()).toBeVisible();
    await expect(card.locator("pre")).not.toBeEmpty();
    await expect(card.getByRole("link", { name: /^Ouvrir/ })).toHaveAttribute("href", href);
  }
  await expect(page.getByTestId("guide-sans-internet")).toContainText("Mes fichiers sauvegardés");
});

test.describe("arrivée par un lien (WhatsApp, recherche…)", () => {
  // Vrai navigateur de téléphone, sans page d'origine (lien ouvert depuis une autre application).
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36", extraHTTPHeaders: {} });

  test("Workspace : 1) éditeur, 2) langages de cet éditeur seulement, 3) travaux récents — à chaque ouverture du lien", async ({ page }) => {
    await page.goto("/");
    const portail = page.getByTestId("portail");
    await expect(portail).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quel éditeur souhaitez-vous utiliser ?");
    // Compte : « Bonjour … vous êtes connecté » (session sur l'appareil) ou invitation à se connecter.
    await expect(page.getByTestId("compte-connecte").or(page.getByTestId("compte-invite"))).toBeVisible();
    const titres = await portail.getByRole("heading", { level: 2 }).allTextContents();
    expect(titres.slice(0, 2)).toEqual(["Quel langage souhaitez-vous utiliser ?", "Vos travaux récents"]);
    // Cartes d'éditeurs : nom, description, fonctions, bouton « Ouvrir ».
    const ide = page.getByTestId("editeur-ide");
    await expect(ide).toContainText("ZENTECH IDE");
    await expect(ide.getByRole("link", { name: "Ouvrir ZENTECH IDE" })).toHaveAttribute("href", "/ide");
    // Langages filtrés selon l'éditeur choisi.
    const langages = page.getByTestId("portail-langages");
    await expect(langages.getByRole("link", { name: "Python", exact: true })).toBeVisible();
    await page.getByTestId("editeur-web").click();
    await expect(langages.getByRole("link", { name: "HTML", exact: true })).toBeVisible();
    await expect(langages.getByRole("link", { name: "CSS", exact: true })).toBeVisible();
    await expect(langages.getByRole("link", { name: "Python", exact: true })).toHaveCount(0);
    await page.getByTestId("editeur-bdd").click();
    await expect(langages.getByRole("link")).toHaveText([/SQL/, /PHP/]);
    await portail.getByRole("link", { name: /Page d'accueil/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Apprendre à programmer");
    // Nouvelle ouverture du lien : la question revient (pas d'accès direct à l'accueil).
    await page.goto("/");
    await expect(page.getByTestId("portail")).toBeVisible();
  });

  test("travaux récents : le brouillon Python apparaît, se reprend, se met en favori et se supprime avec confirmation", async ({ page }) => {
    await page.goto("/ide?langage=python");
    await page.locator(".monaco-editor").first().waitFor({ timeout: 60_000 });
    await page.evaluate(() => (window as unknown as { monaco: { editor: { getModels(): Array<{ uri: { toString(): string }; setValue(v: string): void }> } } }).monaco.editor.getModels().find((m) => m.uri.toString().endsWith("/main.py"))!.setValue('print("mon travail")'));
    await page.waitForTimeout(500);
    await page.goto("/bienvenue");
    const travail = page.getByTestId("travaux-recents").getByTestId("travail").filter({ hasText: "Projet Python" });
    await expect(travail).toContainText("ZENTECH IDE");
    await expect(travail).toContainText("Python");
    await expect(travail).toContainText("Sur cet appareil");
    await travail.getByRole("button", { name: /Ajouter « Projet Python » aux favoris/ }).click();
    await page.getByRole("button", { name: "★ Favoris" }).click();
    await expect(page.getByTestId("travail")).toHaveCount(1);
    await page.getByRole("button", { name: "★ Favoris" }).click();
    await page.getByLabel("Rechercher un travail").fill("introuvable");
    await expect(page.getByTestId("travail")).toHaveCount(0);
    await page.getByLabel("Rechercher un travail").fill("");
    await travail.getByRole("link", { name: "Reprendre" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { monaco?: { editor: { getModels(): Array<{ uri: { toString(): string }; getValue(): string }> } } }).monaco?.editor.getModels().find((m) => m.uri.toString().endsWith("/main.py"))?.getValue() ?? ""), { timeout: 60_000 }).toContain("mon travail");
    await page.goto("/bienvenue");
    page.once("dialog", (d) => d.accept());
    await travail.getByRole("button", { name: /Supprimer « Projet Python »/ }).click();
    await expect(travail).toHaveCount(0);
  });

  test("choisir un langage ouvre l'éditeur réglé sur ce langage", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("portail-langages").getByRole("link", { name: /Python/ }).click();
    await expect(page.getByRole("tab", { name: /main\.py/ })).toBeVisible({ timeout: 60_000 });
  });

  test("un lien vers un éditeur précis l'ouvre directement", async ({ page }) => {
    await page.goto("/flow/classique");
    await expect(page.getByTestId("portail")).toHaveCount(0);
    await expect(page.getByTestId("larp-fenetre")).toBeVisible({ timeout: 30_000 });
  });
});
