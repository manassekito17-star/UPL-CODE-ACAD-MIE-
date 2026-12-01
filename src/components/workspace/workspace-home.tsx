"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- liens simples voulus : ouverture complète, servie par la copie de l'appareil si le réseau traîne, sans préchargement (économie de forfait). */

import { useEffect, useMemo, useState } from "react";
import { EDITORS, editorById, type EditorId } from "@/lib/workspace/catalog";
import { cloudWorks, filterWorks, languageName, localWorks, type CloudRows, type RecentWork, type SortOrder } from "@/lib/workspace/recent";

const FAVORITES_KEY = "zentech:espace:favoris";
const EDITOR_KEY = "zentech:espace:editeur";

function readFavorites(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

const date = (iso: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "—";
  }
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { credentials: "same-origin" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Centre de travail : 1) l'éditeur, 2) les langages compatibles avec cet éditeur,
 * 3) les travaux récents (appareil + compte) à reprendre.
 */
export function WorkspaceHome({ account: signedIn = null }: { account?: { name: string; avatarUrl: string | null } | null }) {
  const [editor, setEditor] = useState<EditorId>("ide");
  const [works, setWorks] = useState<RecentWork[] | null>(null);
  const [account, setAccount] = useState<"inconnu" | "connecte" | "invite">("inconnu");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<EditorId | "tous">("tous");
  const [onlyFav, setOnlyFav] = useState(false);
  const [sort, setSort] = useState<SortOrder>("recent");
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // Préférences et brouillons : stockage de l'appareil (lu après le montage).
    /* eslint-disable react-hooks/set-state-in-effect */
    try {
      const saved = localStorage.getItem(EDITOR_KEY);
      if (saved && editorById(saved)) setEditor(saved as EditorId);
    } catch {
      /* stockage indisponible */
    }
    setFavorites(readFavorites());
    let local: RecentWork[] = [];
    try {
      local = localWorks(localStorage);
    } catch {
      /* stockage indisponible */
    }
    setWorks(local);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Compte : trois petites listes (noms et dates seulement, sans le contenu des fichiers).
    void (async () => {
      const projects = await getJson<{ projects: CloudRows["projects"] }>("/api/projects");
      if (!projects) {
        setAccount("invite");
        return;
      }
      const [larp, programs] = await Promise.all([getJson<{ projects: CloudRows["larp"] }>("/api/projects?type=larp"), getJson<{ programs: CloudRows["programs"] }>("/api/programs")]);
      setAccount("connecte");
      // Ajout aux brouillons tels qu'ils sont maintenant (un brouillon supprimé entre-temps ne revient pas).
      const cloud = cloudWorks({ projects: projects.projects, larp: larp?.projects, programs: programs?.programs });
      setWorks((now) => [...(now ?? local).filter((w) => w.where === "appareil"), ...cloud]);
    })();
  }, []);

  const chooseEditor = (id: EditorId) => {
    setEditor(id);
    // Téléphone : les langages de cet éditeur s'affichent juste en dessous des cartes ; on y va.
    if (window.matchMedia("(max-width: 639px)").matches) {
      requestAnimationFrame(() => document.getElementById("langages")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
    try {
      localStorage.setItem(EDITOR_KEY, id);
    } catch {
      /* ignoré */
    }
  };

  const toggleFavorite = (key: string) => {
    setFavorites((f) => {
      const next = new Set(f);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next]));
      } catch {
        /* ignoré */
      }
      return next;
    });
  };

  const remove = async (w: RecentWork) => {
    const where = w.where === "compte" ? "de votre compte (et de tous vos appareils)" : "de cet appareil";
    if (!window.confirm(`Supprimer définitivement « ${w.name} » ${where} ?`)) return;
    if ("local" in w.remove) {
      try {
        localStorage.removeItem(w.remove.local);
      } catch {
        /* ignoré */
      }
    } else {
      const r = await fetch(w.remove.api, { method: "DELETE", credentials: "same-origin" }).catch(() => null);
      if (!r?.ok) {
        setMessage("Suppression impossible (connexion ?). Rien n'a été supprimé.");
        return;
      }
    }
    setWorks((l) => l?.filter((x) => x.key !== w.key) ?? null);
    setMessage(`« ${w.name} » supprimé.`);
  };

  const current = editorById(editor) ?? EDITORS[0];
  const list = useMemo(() => filterWorks(works ?? [], { query, editor: filter, favorites, onlyFavorites: onlyFav, sort }), [works, query, filter, favorites, onlyFav, sort]);
  const shown = showAll ? list : list.slice(0, 6);

  return (
    <div className="fixed inset-0 z-[500] overflow-auto bg-[#05070f] text-white" data-testid="portail">
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_12%_15%,rgba(37,99,235,0.30),transparent_45%),radial-gradient(circle_at_90%_85%,rgba(20,184,166,0.25),transparent_45%)]" />
      <div aria-hidden className="pointer-events-none fixed inset-0 opacity-[0.06] [background-image:linear-gradient(rgba(255,255,255,0.7)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.7)_1px,transparent_1px)] [background-size:32px_32px]" />
      <main className="relative mx-auto max-w-3xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <p className="font-extrabold tracking-[0.14em] text-[#22d3ee]">ZENTECH WORKSPACE</p>
          <a href="/" className="text-sm text-white/70 no-underline hover:text-white">🏠 Accueil</a>
        </div>

        {signedIn ? (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#14b8a6]/50 bg-[#14b8a6]/10 p-3" data-testid="compte-connecte">
            {signedIn.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={signedIn.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-11 w-11 shrink-0 rounded-full object-cover" />
            ) : (
              <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#2563eb] font-bold">{(signedIn.name[0] ?? "?").toUpperCase()}</span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">👋 Bonjour {signedIn.name.split(" ")[0] || ""}</p>
              <p className="text-xs text-white/70">Vous êtes connecté : vos travaux sont enregistrés dans votre compte.</p>
            </div>
            <a href="/tableau-de-bord" className="shrink-0 rounded-lg bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white no-underline">Mon espace</a>
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-white/75" data-testid="compte-invite">
            Déjà inscrit ? <a href="/connexion" className="font-semibold text-[#22d3ee]">Se connecter</a> pour retrouver votre compte, plutôt que d&apos;en créer un nouveau.
          </div>
        )}

        {/* 1. Éditeur */}
        <h1 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">Quel éditeur souhaitez-vous utiliser ?</h1>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="portail-editeurs">
          {EDITORS.map((e) => {
            const active = e.id === editor;
            return (
              <li key={e.id}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  onClick={() => chooseEditor(e.id)}
                  onKeyDown={(k) => (k.key === "Enter" || k.key === " ") && chooseEditor(e.id)}
                  className={`flex h-full cursor-pointer flex-col rounded-2xl border p-3 backdrop-blur transition ${active ? "border-[#3b82f6] bg-[#1d4ed8]/20 shadow-[0_0_0_1px_#3b82f6]" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
                  data-testid={`editeur-${e.id}`}
                >
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-xl">{e.icon}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{e.name}</span>
                      <span className="line-clamp-2 block text-sm text-white/65">{e.description}</span>
                    </span>
                  </div>
                  <ul className="mt-2 hidden flex-wrap gap-1.5 text-[11px] text-[#99f6e4] sm:flex">
                    {e.features.map((f) => (
                      <li key={f} className="rounded-full border border-[#14b8a6]/40 px-2 py-0.5">{f}</li>
                    ))}
                  </ul>
                  <a href={e.href} onClick={(ev) => ev.stopPropagation()} className="mt-2 self-start rounded-lg bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white no-underline hover:bg-[#1d4ed8]">
                    Ouvrir {e.name}
                  </a>
                </div>
              </li>
            );
          })}
        </ul>

        {/* 2. Langage (seulement ceux de l'éditeur choisi) */}
        <h2 id="langages" className="mt-8 scroll-mt-4 text-xl font-bold">Quel langage souhaitez-vous utiliser ?</h2>
        <p className="mt-1 text-sm text-white/60">
          Langages disponibles dans <b className="text-white">{current.name}</b>
        </p>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="portail-langages">
          {current.languages.map((l) => (
            <li key={`${current.id}-${l.id}-${l.name}`}>
              <a href={l.href} className="flex h-full items-center gap-2 rounded-2xl border border-white/10 bg-white/5 p-2.5 text-sm font-semibold text-white no-underline backdrop-blur transition hover:bg-white/10 active:scale-[0.99]">
                <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-lg font-mono text-[11px] font-bold text-white" style={{ background: l.color }}>{l.badge}</span>
                <span className="min-w-0">{l.name}</span>
              </a>
            </li>
          ))}
        </ul>

        {/* 3. Travaux récents */}
        <h2 className="mt-8 text-xl font-bold">Vos travaux récents</h2>
        <p className="mt-1 text-sm text-white/60">
          {account === "connecte"
            ? "Projets de votre compte (sur tous vos appareils) et brouillons de cet appareil."
            : account === "invite"
              ? "Brouillons de cet appareil. Connectez-vous pour retrouver vos projets sur tous vos appareils."
              : "Chargement…"}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher…" aria-label="Rechercher un travail" className="min-w-0 flex-1 basis-full rounded-lg sm:basis-auto border border-white/15 bg-white/5 px-3 py-1.5 text-white placeholder:text-white/40" />
          <select value={filter} onChange={(e) => setFilter(e.target.value as EditorId | "tous")} aria-label="Filtrer par éditeur" className="rounded-lg border border-white/15 bg-[#0b1020] px-2 py-1.5">
            <option value="tous">Tous les éditeurs</option>
            {EDITORS.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortOrder)} aria-label="Trier" className="rounded-lg border border-white/15 bg-[#0b1020] px-2 py-1.5">
            <option value="recent">Plus récents</option>
            <option value="ancien">Plus anciens</option>
            <option value="nom">Nom (A → Z)</option>
          </select>
          <button type="button" onClick={() => setOnlyFav((v) => !v)} aria-pressed={onlyFav} className={`rounded-lg border px-2 py-1.5 ${onlyFav ? "border-[#facc15] text-[#facc15]" : "border-white/15 text-white/70"}`}>
            ★ Favoris
          </button>
        </div>
        {message && <p className="mt-2 text-sm text-[#99f6e4]" role="status">{message}</p>}
        <ul className="mt-3 space-y-2" data-testid="travaux-recents">
          {works && !list.length && <li className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white/60">Aucun travail pour l&apos;instant : choisissez un éditeur pour commencer.</li>}
          {shown.map((w) => (
            <li key={w.key} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3" data-testid="travail">
              <button type="button" onClick={() => toggleFavorite(w.key)} aria-label={favorites.has(w.key) ? `Retirer « ${w.name} » des favoris` : `Ajouter « ${w.name} » aux favoris`} className={`text-lg ${favorites.has(w.key) ? "text-[#facc15]" : "text-white/30"}`}>
                ★
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{w.name}</p>
                <p className="truncate text-xs text-white/60">
                  {editorById(w.editor)?.name ?? w.editor} · {languageName(w.language)} · {date(w.at)} ·{" "}
                  <span className={w.where === "compte" ? "text-[#99f6e4]" : "text-[#fde68a]"}>{w.where === "compte" ? "☁ Enregistré dans le compte" : "📱 Sur cet appareil"}</span>
                </p>
              </div>
              <a href={w.href} className="shrink-0 rounded-lg bg-[#2563eb] px-3 py-1.5 text-sm font-semibold text-white no-underline">Reprendre</a>
              <button type="button" onClick={() => void remove(w)} aria-label={`Supprimer « ${w.name} »`} className="shrink-0 text-white/40 hover:text-red-400">🗑</button>
            </li>
          ))}
        </ul>
        {list.length > 6 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm text-[#22d3ee] underline">
            {showAll ? "Afficher moins" : `Voir les ${list.length} travaux (anciens projets compris)`}
          </button>
        )}

        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-white/50">Le site</h2>
        <p className="mt-2 flex flex-wrap gap-3 text-sm">
          <a href="/" className="text-white/80 no-underline hover:text-white">🏠 Page d&apos;accueil</a>
          <a href="/formations" className="text-white/80 no-underline hover:text-white">📚 Cours</a>
          <a href="/tableau-de-bord" className="text-white/80 no-underline hover:text-white">👤 Mon espace</a>
        </p>
      </main>
    </div>
  );
}
