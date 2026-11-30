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

  test("« Où voulez-vous travailler ? » : éditeurs en haut, puis langages, puis le site — à chaque ouverture du lien", async ({ page }) => {
    await page.goto("/");
    const portail = page.getByTestId("portail");
    await expect(portail).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    // Ordre : éditeurs, langages, site.
    const titres = await portail.getByRole("heading", { level: 2 }).allTextContents();
    expect(titres).toEqual(["Dans quel éditeur ?", "Dans quel langage voulez-vous coder ?", "Le site"]);
    for (const name of ["ZENTECH IDE", "ZENTECH Algo", "Interface LARP"]) await expect(page.getByTestId("portail-editeurs").getByRole("link", { name: new RegExp(name) })).toBeVisible();
    for (const name of ["Python", "Java", "Algorithmique"]) await expect(page.getByTestId("portail-langages").getByRole("link", { name, exact: true })).toBeVisible();
    await portail.getByRole("link", { name: /Page d'accueil/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Apprendre à programmer");
    // Nouvelle ouverture du lien : la question revient (pas d'accès direct à l'accueil).
    await page.goto("/");
    await expect(page.getByTestId("portail")).toBeVisible();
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
