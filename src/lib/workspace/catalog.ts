/**
 * Centre de travail (page d'arrivée) : les éditeurs réellement présents dans la plateforme
 * et, pour chacun, les seuls langages qu'il sait exécuter. Le choix du langage ouvre
 * l'éditeur déjà réglé (modèle de projet ou langage de l'éditeur).
 */

export type EditorId = "ide" | "web" | "bdd" | "algo" | "larp" | "flow" | "labo" | "texte";

export interface WorkspaceLanguage {
  id: string;
  name: string;
  badge: string;
  color: string;
  href: string;
}

export interface WorkspaceEditor {
  id: EditorId;
  icon: string;
  name: string;
  description: string;
  features: string[];
  href: string;
  languages: WorkspaceLanguage[];
}

const L = {
  python: { name: "Python", badge: "Py", color: "#3776ab" },
  javascript: { name: "JavaScript", badge: "JS", color: "#b89b00" },
  java: { name: "Java", badge: "J", color: "#b07219" },
  c: { name: "Langage C", badge: "C", color: "#5c6bc0" },
  php: { name: "PHP", badge: "php", color: "#777bb4" },
  sql: { name: "SQL", badge: "SQL", color: "#00758f" },
  kplus: { name: "K+ (en français)", badge: "K+", color: "#8e24aa" },
  html: { name: "HTML", badge: "</>", color: "#e44d26" },
  css: { name: "CSS", badge: "#", color: "#2965f1" },
  pseudocode: { name: "Pseudocode", badge: "Algo", color: "#2e7d32" },
  markdown: { name: "Texte / Markdown", badge: "MD", color: "#546e7a" },
} as const;

const lang = (id: keyof typeof L, href: string, name?: string): WorkspaceLanguage => ({ id, ...L[id], ...(name ? { name } : {}), href });

export const EDITORS: WorkspaceEditor[] = [
  {
    id: "ide",
    icon: "⌨️",
    name: "ZENTECH IDE",
    description: "Développement et programmation : projets à dossiers, comme sur ordinateur.",
    features: ["Onglets et dossiers", "Exécution réelle et console", "Projets enregistrés dans le compte"],
    href: "/ide",
    languages: [
      lang("python", "/ide?langage=python"),
      lang("javascript", "/ide?langage=javascript"),
      lang("java", "/ide?langage=java"),
      lang("c", "/ide?langage=c"),
      lang("php", "/ide?langage=php"),
      lang("sql", "/ide?langage=sql"),
      lang("kplus", "/ide?langage=kplus"),
    ],
  },
  {
    id: "web",
    icon: "🌐",
    name: "Web Studio",
    description: "Développement web : pages HTML, styles CSS et scripts, avec aperçu en direct.",
    features: ["Aperçu isolé ordinateur / téléphone", "Console de la page", "Sites PHP avec base SQLite"],
    href: "/ide?langage=web",
    languages: [
      lang("html", "/ide?langage=web"),
      lang("css", "/ide?langage=web"),
      lang("javascript", "/ide?langage=web", "JavaScript (page web)"),
      lang("php", "/ide?langage=php", "PHP (site)"),
    ],
  },
  {
    id: "bdd",
    icon: "🗄️",
    name: "Database Studio",
    description: "Bases de données : tables, clés et requêtes SQL exécutées par un vrai SQLite.",
    features: ["Résultats en tableaux", "Schéma des tables", "PHP avec PDO SQLite"],
    href: "/ide?langage=sql",
    languages: [lang("sql", "/ide?langage=sql", "SQL (SQLite)"), lang("php", "/ide?langage=php", "PHP + SQLite")],
  },
  {
    id: "algo",
    icon: "🧮",
    name: "ZENTECH Algo",
    description: "Algorithmique : pseudocode en français, entrées, sorties et explications des erreurs.",
    features: ["Pseudocode exécuté", "Correction et historique", "Programmes enregistrés"],
    href: "/editeur?langage=pseudocode",
    languages: [
      lang("pseudocode", "/editeur?langage=pseudocode"),
      lang("python", "/editeur?langage=python"),
      lang("javascript", "/editeur?langage=javascript"),
      lang("c", "/editeur?langage=c"),
      lang("java", "/editeur?langage=java"),
    ],
  },
  {
    id: "larp",
    icon: "🌳",
    name: "Interface LARP",
    description: "Pseudo-code et organigrammes comme le logiciel LARP, sur téléphone.",
    features: ["Modules et tampons", "Exécution pas à pas", "Organigramme du programme"],
    href: "/flow/classique",
    languages: [lang("pseudocode", "/flow/classique", "Pseudo-code LARP")],
  },
  {
    id: "flow",
    icon: "🔀",
    name: "Flow Studio",
    description: "Organigrammes et diagrammes : blocs reliés, exécutés et traduits en pseudocode.",
    features: ["Canevas de blocs", "Exécution animée", "Import de pseudocode"],
    href: "/flow",
    languages: [lang("pseudocode", "/flow", "Organigramme (pseudocode)")],
  },
  {
    id: "labo",
    icon: "🧪",
    name: "Laboratoire",
    description: "Comprendre un algorithme : exécution pas à pas avec les variables.",
    features: ["Pas à pas", "Tableau des variables", "Exemples prêts"],
    href: "/laboratoire",
    languages: [lang("pseudocode", "/laboratoire", "Algorithmique pas à pas")],
  },
  {
    id: "texte",
    icon: "📝",
    name: "ZENTECH Texte",
    description: "Éditeur de texte rapide pour développeurs, comme Sublime Text.",
    features: ["Aller à n'importe quoi", "Curseurs multiples", "Exécution Python / JavaScript"],
    href: "/texte",
    languages: [lang("python", "/texte"), lang("javascript", "/texte"), lang("html", "/texte"), lang("markdown", "/texte")],
  },
];

export const editorById = (id: string) => EDITORS.find((e) => e.id === id);

/** Langages proposés pour l'éditeur choisi (jamais ceux d'un autre éditeur). */
export function languagesFor(editor: EditorId): WorkspaceLanguage[] {
  return editorById(editor)?.languages ?? [];
}
