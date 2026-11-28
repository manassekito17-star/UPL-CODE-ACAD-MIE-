"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// L'éditeur (environ 1 Mo) n'est téléchargé que si la personne veut l'essayer : l'accueil reste léger.
const CodeWorkspace = dynamic(() => import("../editor/code-workspace").then((m) => m.CodeWorkspace), { ssr: false });

const DEMO = `ALGORITHME Moyenne
VARIABLES
  n, i : ENTIER
  note, somme : REEL
DEBUT
  LIRE(n)
  somme ← 0
  POUR i DE 1 A n FAIRE
    LIRE(note)
    somme ← somme + note
  FINPOUR
  ECRIRE("Moyenne : ", somme / n)
FIN
`;

export function EditorDemo() {
  const [open, setOpen] = useState(false);
  if (open) return <CodeWorkspace initialLanguage="pseudocode" initialFiles={[{ name: "algorithme.algo", content: DEMO }]} initialStdin={"3\n12\n15.5\n9"} height="420px" />;
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#1e1e1e] shadow-xl" data-testid="demo-apercu">
      <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-2 text-xs text-gray-400">
        <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-2">algorithme.algo</span>
      </div>
      <pre className="max-h-[300px] overflow-auto px-4 py-3 font-mono text-[13px] leading-relaxed text-[#d4d4d4]">{DEMO}</pre>
      <div className="border-t border-white/10 p-3">
        <button type="button" onClick={() => setOpen(true)} className="w-full rounded-lg bg-[#2563eb] px-4 py-2.5 font-semibold text-white hover:bg-[#1d4ed8]" data-testid="demo-essayer">
          ▶ Essayer l&apos;éditeur ici
        </button>
      </div>
    </div>
  );
}
