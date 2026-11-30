import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Bienvenue — ${BRAND.name}`,
  description: BRAND.description,
};

/** Choix proposés en arrivant par un lien (liens simples : rien n'est préchargé, la page reste légère). */
const SITE = [
  { href: "/", icon: "🏠", name: "Page d'accueil", info: "Présentation, parcours et connexion" },
  { href: "/formations", icon: "📚", name: "Langages de programmation", info: "Python, HTML, CSS, C, Java, JavaScript, algorithmique…" },
  { href: "/tableau-de-bord", icon: "👤", name: "Mon espace", info: "Progression, programmes enregistrés, certificats" },
];
const EDITORS = [
  { href: "/ide", icon: "⌨️", name: "ZENTECH IDE", info: "Python, site web, C, Java, PHP, SQL…" },
  { href: "/editeur", icon: "🧮", name: "ZENTECH Algo", info: "Éditeur d'algorithmes (pseudo-code)" },
  { href: "/flow/classique", icon: "🌳", name: "Interface LARP", info: "Pseudo-code et organigrammes comme sur LARP" },
  { href: "/laboratoire", icon: "🧪", name: "Laboratoire d'algorithmique", info: "Exécution pas à pas" },
  { href: "/texte", icon: "📝", name: "ZENTECH Texte", info: "Éditeur de texte comme Sublime Text" },
];

function Card({ href, icon, name, info }: { href: string; icon: string; name: string; info: string }) {
  return (
    <li>
      <a href={href} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-white no-underline backdrop-blur transition hover:bg-white/10 active:scale-[0.99]">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-xl">{icon}</span>
        <span className="min-w-0">
          <span className="block font-semibold">{name}</span>
          <span className="block text-sm text-white/65">{info}</span>
        </span>
      </a>
    </li>
  );
}

/**
 * Arrivée par un lien (WhatsApp, recherche…) : la personne choisit où aller avant de charger
 * une page lourde. Affichée une fois par visite (voir src/proxy.ts).
 */
export default function Bienvenue() {
  return (
    <div className="fixed inset-0 z-[500] overflow-auto bg-[#0b1020] text-white" data-testid="portail">
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(56,189,248,0.28),transparent_45%),radial-gradient(circle_at_88%_82%,rgba(168,85,247,0.28),transparent_45%),radial-gradient(circle_at_70%_10%,rgba(34,197,94,0.12),transparent_35%)]" />
      <div aria-hidden className="pointer-events-none fixed inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.7)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.7)_1px,transparent_1px)] [background-size:32px_32px]" />
      <main className="relative mx-auto max-w-xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
        <p className="font-extrabold tracking-[0.12em] text-sky-300">{BRAND.name}</p>
        <h1 className="mt-5 text-3xl font-bold tracking-tight">Bienvenue 👋</h1>
        <p className="mt-1 text-lg text-sky-100/90">Où voulez-vous aller ?</p>
        <h2 className="mt-6 text-sm font-semibold uppercase tracking-wide text-white/60">Le site</h2>
        <ul className="mt-2 space-y-2">
          {SITE.map((c) => (
            <Card key={c.href} {...c} />
          ))}
        </ul>
        <h2 className="mt-6 text-sm font-semibold uppercase tracking-wide text-white/60">Les éditeurs</h2>
        <ul className="mt-2 space-y-2">
          {EDITORS.map((c) => (
            <Card key={c.href} {...c} />
          ))}
        </ul>
        <p className="mt-6 text-xs text-white/50">Les éditeurs gardés sur l&apos;appareil s&apos;ouvrent même sans Internet.</p>
      </main>
    </div>
  );
}
