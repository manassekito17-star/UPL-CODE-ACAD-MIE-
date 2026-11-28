"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PROJECT_TEMPLATES, templateById } from "@/lib/ide/templates";
import { IdeShell } from "./ide-shell";

/** Langage choisi pour le projet local de ZENTECH IDE (gardé sur l'appareil). */
export const IDE_LANGUAGE_KEY = "zentech:ide:langage";

/** Ordre et présentation des langages proposés à l'ouverture de l'IDE. */
const CHOICES: { id: string; badge: string; color: string; hint: string }[] = [
  { id: "python", badge: "Py", color: "#3776ab", hint: "Programmes en console : print, input, calculs." },
  { id: "web", badge: "</>", color: "#e44d26", hint: "Pages web : HTML, CSS et JavaScript, avec aperçu." },
  { id: "javascript", badge: "JS", color: "#c9a800", hint: "Programmes JavaScript en console." },
  { id: "c", badge: "C", color: "#5c6bc0", hint: "Programmes en langage C." },
  { id: "java", badge: "J", color: "#b07219", hint: "Programmes Java (classe Main)." },
  { id: "php", badge: "php", color: "#777bb4", hint: "Sites PHP avec base SQLite." },
  { id: "sql", badge: "SQL", color: "#00758f", hint: "Tables et requêtes SQL." },
  { id: "algorithmique", badge: "Algo", color: "#2e7d32", hint: "Pseudocode en français." },
  { id: "kplus", badge: "K+", color: "#8e24aa", hint: "Programmation en français." },
  { id: "vierge", badge: "+", color: "#546e7a", hint: "Projet vide." },
];

function readChoice(): string | null {
  try {
    const id = localStorage.getItem(IDE_LANGUAGE_KEY);
    return id && templateById(id) ? id : null;
  } catch {
    return null;
  }
}
function writeChoice(id: string) {
  try {
    localStorage.setItem(IDE_LANGUAGE_KEY, id);
  } catch {
    /* stockage indisponible */
  }
}

/**
 * Projet local de ZENTECH IDE : la personne choisit d'abord son langage
 * (Python, site web, C…). Chaque langage a son propre brouillon : changer
 * de langage ne supprime rien, et l'IDE rouvre le dernier langage utilisé.
 */
export function LocalIde({ loggedIn, userName }: { loggedIn: boolean; userName: string | null }) {
  const [choice, setChoice] = useState<string | null | undefined>(undefined);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    // Lien direct « /ide?langage=python » : choix enregistré, adresse simplifiée (disponible hors ligne).
    const url = new URL(location.href);
    const asked = url.searchParams.get("langage");
    if (asked && templateById(asked)) {
      writeChoice(asked);
      url.searchParams.delete("langage");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    }
    // Lien « Installer ZENTECH IDE » (?installer=1) : l'IDE s'ouvre directement avec sa fenêtre
    // d'installation ; le langage se choisira ensuite (bouton « Langage »), rien n'est enregistré.
    const installing = url.searchParams.has("installer");
    // Le stockage local n'existe qu'après le montage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChoice(readChoice() ?? (installing ? "web" : null));
  }, []);

  const pick = (id: string) => {
    writeChoice(id);
    setChoice(id);
    setChoosing(false);
  };

  if (choice === undefined) return <div className="fixed inset-0 z-50 bg-[#181818]" aria-busy="true" />;
  if (!choice || choosing) return <LanguageChooser current={choice} onPick={pick} onClose={choice ? () => setChoosing(false) : undefined} />;

  const tpl = templateById(choice)!;
  return (
    <IdeShell
      key={`local-${choice}`}
      initial={{ id: null, localKey: choice, name: choice === "web" ? "Projet local" : `Projet ${tpl.label}`, revision: 0, files: tpl.files, folders: tpl.folders ?? [] }}
      openFirst={tpl.open}
      loggedIn={loggedIn}
      userName={userName}
      onChangeLanguage={() => setChoosing(true)}
    />
  );
}

/** Écran « Que voulez-vous coder ? » : arrière-plan stylé et cartes des langages. */
export function LanguageChooser({ current, onPick, onClose }: { current: string | null; onPick: (id: string) => void; onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-[#0b1020] text-white" data-testid="ide-choix-langage">
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(56,189,248,0.25),transparent_45%),radial-gradient(circle_at_85%_80%,rgba(168,85,247,0.25),transparent_45%)]" />
      <div aria-hidden className="pointer-events-none fixed inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.6)_1px,transparent_1px)] [background-size:32px_32px]" />
      <div className="relative mx-auto flex min-h-full max-w-3xl flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="text-sm text-sky-300 hover:underline">← Accueil</Link>
          {onClose && (
            <button type="button" onClick={onClose} className="rounded-full border border-white/20 px-3 py-1 text-sm hover:bg-white/10">
              Retour à mon projet
            </button>
          )}
        </div>
        <h1 className="mt-6 text-3xl font-bold tracking-tight">ZENTECH IDE</h1>
        <p className="mt-1 text-lg text-sky-100/90">Que voulez-vous coder ?</p>
        <p className="mt-1 text-sm text-white/60">Chaque langage garde son propre projet sur cet appareil : vous pouvez changer quand vous voulez, rien n&apos;est supprimé.</p>
        <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CHOICES.map((c) => {
            const t = PROJECT_TEMPLATES.find((x) => x.id === c.id);
            if (!t) return null;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onPick(c.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl border bg-white/5 p-3 text-left backdrop-blur transition hover:bg-white/10 ${current === c.id ? "border-sky-400" : "border-white/10"}`}
                  data-testid={`langage-${c.id}`}
                >
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl font-mono text-sm font-bold text-white shadow" style={{ background: c.color }}>{c.badge}</span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{t.label}{current === c.id && <span className="ml-2 text-xs font-normal text-sky-300">(en cours)</span>}</span>
                    <span className="block text-sm text-white/65">{c.hint}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
