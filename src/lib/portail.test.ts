import { describe, expect, it } from "vitest";
import { shouldShowPortal, type EntryRequest } from "./portail";

const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
function req(over: Partial<EntryRequest> & { headers?: Record<string, string> } = {}): EntryRequest {
  const headers: Record<string, string> = { "sec-fetch-dest": "document", "user-agent": CHROME, ...over.headers };
  return { method: "GET", pathname: "/", search: "", host: "zentech.app", hasCookie: false, header: (n) => headers[n] ?? null, ...over };
}

describe("page « Où voulez-vous aller ? » à l'arrivée", () => {
  it("lien extérieur (WhatsApp, adresse tapée, recherche) vers l'accueil : proposée", () => {
    expect(shouldShowPortal(req())).toBe(true);
    expect(shouldShowPortal(req({ headers: { referer: "https://www.google.com/" } }))).toBe(true);
  });
  it("une seule fois par visite, et jamais depuis le site lui-même", () => {
    expect(shouldShowPortal(req({ hasCookie: true }))).toBe(false);
    expect(shouldShowPortal(req({ headers: { referer: "https://zentech.app/formations" } }))).toBe(false);
  });
  it("lien vers une page précise, navigation interne, préchargement : rien ne change", () => {
    expect(shouldShowPortal(req({ pathname: "/ide" }))).toBe(false);
    expect(shouldShowPortal(req({ search: "?accueil=1" }))).toBe(false);
    expect(shouldShowPortal(req({ headers: { rsc: "1" } }))).toBe(false);
    expect(shouldShowPortal(req({ headers: { "sec-fetch-dest": "empty" } }))).toBe(false);
    expect(shouldShowPortal(req({ headers: { "sec-purpose": "prefetch" } }))).toBe(false);
    expect(shouldShowPortal(req({ method: "POST" }))).toBe(false);
  });
  it("robots et aperçus de liens : vraie page d'accueil (titre, image, référencement)", () => {
    for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "WhatsApp/2.24.1 A", "facebookexternalhit/1.1"]) {
      expect(shouldShowPortal(req({ headers: { "user-agent": ua } })), ua).toBe(false);
    }
  });
});
