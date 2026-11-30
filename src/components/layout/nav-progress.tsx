"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Barre de chargement en haut de l'écran dès qu'on touche un lien du site :
 * la page réagit tout de suite, même quand le réseau est lent.
 */
/** Au-delà de ce délai, le panneau « La page met du temps à arriver » propose où aller. */
const SLOW_MS = 8_000;

export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [active, setActive] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // ancre ou même page
      setActive(true);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Nouvelle page affichée : la barre disparaît.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setActive(false);
    setSlow(false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [pathname, search]);

  // Chargement trop long (réseau faible, forfait épuisé) : on propose où aller.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [active]);

  if (!active) return null;
  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[400] h-1 overflow-hidden bg-blue-100/60" data-testid="barre-navigation">
        <div className="h-full w-1/3 animate-[chargement_1.1s_ease-in-out_infinite] bg-blue-600" />
      </div>
      {slow && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[450] mx-auto max-w-md rounded-2xl border border-white/10 bg-[#0b1020]/95 p-4 text-white shadow-2xl backdrop-blur" role="dialog" aria-label="Chargement lent" data-testid="chargement-lent">
          <p className="font-semibold">🐢 La page met du temps à arriver</p>
          <p className="mt-1 text-sm text-white/70">Connexion faible ou forfait épuisé ? Choisissez où aller : les éditeurs gardés sur l&apos;appareil s&apos;ouvrent tout de suite.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {/* Liens simples : ouverture complète, servie par la copie de l'appareil si le réseau traîne. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- ouverture complète voulue (copie de l'appareil) */}
            <a href="/" className="rounded-lg bg-white/10 px-3 py-2 text-center text-white no-underline">🏠 Accueil</a>
            <a href="/ide" className="rounded-lg bg-white/10 px-3 py-2 text-center text-white no-underline">⌨️ ZENTECH IDE</a>
            <a href="/editeur" className="rounded-lg bg-white/10 px-3 py-2 text-center text-white no-underline">🧮 ZENTECH Algo</a>
            <a href="/flow/classique" className="rounded-lg bg-white/10 px-3 py-2 text-center text-white no-underline">🌳 Interface LARP</a>
          </div>
          <button type="button" onClick={() => setSlow(false)} className="mt-3 w-full rounded-lg bg-[#2563eb] px-3 py-2 text-sm font-semibold">Continuer d&apos;attendre</button>
        </div>
      )}
    </>
  );
}
