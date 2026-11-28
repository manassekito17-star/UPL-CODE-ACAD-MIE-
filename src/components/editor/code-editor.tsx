"use client";

import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import { useEffect, useRef, useState } from "react";
import type { LanguageId } from "@/content/types";
import { LANGUAGES } from "@/lib/execution/languages";
import { checkPseudocode } from "@/lib/pseudocode";
import { emmetCSS, emmetHTML } from "emmet-monaco-es";
import { letPageScrollOverEditor } from "./page-scroll";
import { attachTouchEditMenu } from "./touch-edit-menu";
import { attachTouchSuggest } from "./touch-suggest";
import { registerKPlus } from "./kplus-language";
import { registerPseudocode } from "./pseudocode-language";

export type MonacoEditor = Parameters<OnMount>[0];

/** Langages pseudocode et K+, et thèmes de la plateforme (partagés par l'éditeur, le laboratoire et ZENTECH IDE). */
interface TsDefaults {
  setEagerModelSync(v: boolean): void;
  getCompilerOptions(): Record<string, unknown>;
  setCompilerOptions(o: Record<string, unknown>): void;
}

export function configureMonaco(monaco: Monaco) {
  registerPseudocode(monaco);
  registerKPlus(monaco);
  // Abréviations Emmet (comme Sublime Text) : « div » puis Tab ou toucher la suggestion → <div></div>,
  // « ul>li*3 », « .carte », « a[href] »… ; propriétés CSS abrégées (« m10 » → margin: 10px;).
  const flags = monaco as unknown as { __uplEmmet?: boolean };
  if (!flags.__uplEmmet) {
    flags.__uplEmmet = true;
    emmetHTML(monaco, ["html"], { tokenizer: "standard" });
    emmetCSS(monaco, ["css"], { tokenizer: "standard" });
  }
  // JavaScript / TypeScript : les fichiers d'un même projet se connaissent (suggestions, aller à la
  // définition, renommer et références d'un fichier à l'autre), comme dans VS Code.
  const tsFlags = monaco as unknown as { __uplTs?: boolean };
  const ts = (monaco.languages as unknown as { typescript?: { javascriptDefaults: TsDefaults; typescriptDefaults: TsDefaults; ScriptTarget: { ES2020: number } } }).typescript;
  if (ts && !tsFlags.__uplTs) {
    tsFlags.__uplTs = true;
    for (const d of [ts.javascriptDefaults, ts.typescriptDefaults]) {
      d.setEagerModelSync(true);
      d.setCompilerOptions({ ...d.getCompilerOptions(), allowJs: true, allowNonTsExtensions: true, target: ts.ScriptTarget.ES2020, lib: ["es2020", "dom"] });
    }
  }
  const rules = [
    { token: "keyword", foreground: "5B93FF", fontStyle: "bold" },
    { token: "type", foreground: "22D3EE" },
    { token: "predefined", foreground: "C4B5FD" },
    { token: "string", foreground: "FBBF24" },
    { token: "number", foreground: "86EFAC" },
    { token: "comment", foreground: "6B778C", fontStyle: "italic" },
  ];
  monaco.editor.defineTheme("upl-nuit", {
    base: "vs-dark",
    inherit: true,
    rules,
    colors: { "editor.background": "#050D1F", "editorLineNumber.foreground": "#3A4559", "editor.lineHighlightBackground": "#0A1A3A" },
  });
  // Thème « studio » de ZENTECH IDE : fond gris neutre, couleurs syntaxiques sobres.
  monaco.editor.defineTheme("upl-studio", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword.pseudocode", foreground: "569CD6", fontStyle: "bold" },
      { token: "type.pseudocode", foreground: "4EC9B0" },
      { token: "predefined.pseudocode", foreground: "DCDCAA" },
    ],
    colors: {
      "editor.background": "#1F1F1F",
      "editor.lineHighlightBackground": "#2A2A2A80",
      "editor.lineHighlightBorder": "#282828",
      "editorLineNumber.foreground": "#6E7681",
      "editorLineNumber.activeForeground": "#CCCCCC",
      "editorGutter.background": "#1F1F1F",
      "minimap.background": "#1F1F1F",
      "editorWidget.background": "#202020",
      "editorIndentGuide.background1": "#404040",
    },
  });
  // Thème « algo » de la page Éditeur : gris anthracite, mots-clés orange, types turquoise (style application mobile).
  monaco.editor.defineTheme("upl-algo", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "F28C28" },
      { token: "type", foreground: "2EC4B6" },
      { token: "predefined", foreground: "C5D86D" },
      { token: "string", foreground: "8BC34A" },
      { token: "number", foreground: "6897BB" },
      { token: "comment", foreground: "808080", fontStyle: "italic" },
      { token: "identifier", foreground: "E8E8E8" },
    ],
    colors: {
      "editor.background": "#2B2B2B",
      "editor.foreground": "#E8E8E8",
      "editor.lineHighlightBackground": "#323232",
      "editorLineNumber.foreground": "#8A8A8A",
      "editorLineNumber.activeForeground": "#D0D0D0",
      "editorGutter.background": "#313335",
      "editorCursor.foreground": "#F28C28",
      "editorIndentGuide.background1": "#3C3C3C",
      "editorWidget.background": "#3C3F41",
    },
  });
  monaco.editor.defineTheme("upl-clair", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "1D5FE0", fontStyle: "bold" },
      { token: "type", foreground: "0E7490" },
      { token: "predefined", foreground: "6D28D9" },
      { token: "string", foreground: "B45309" },
      { token: "number", foreground: "15803D" },
      { token: "comment", foreground: "6B778C", fontStyle: "italic" },
    ],
    colors: { "editor.background": "#FFFFFF", "editor.lineHighlightBackground": "#F1F5FB" },
  });
}

export interface EditorMarker {
  line: number;
  message: string;
}

/** Éditeur Monaco : coloration, numéros de ligne, indentation, suggestions et erreurs soulignées. */
export function CodeEditor({
  language,
  value,
  onChange,
  markers = [],
  height = "100%",
  readOnly = false,
  path,
  highlightLine,
  theme = "upl-nuit",
  fontSize = 14,
  pageScroll = true,
  extendSelectionOnTap,
  touchMenu = true,
  onEditor,
}: {
  language: LanguageId;
  value: string;
  onChange?: (v: string) => void;
  markers?: EditorMarker[];
  height?: string;
  readOnly?: boolean;
  path?: string;
  /** Ligne mise en évidence (exécution pas à pas du laboratoire). */
  highlightLine?: number | null;
  theme?: string;
  fontSize?: number;
  /** Défilement de la page par-dessus l'éditeur (éditeur intégré dans une page). Inutile en plein écran. */
  pageScroll?: boolean;
  /** Toucher bref pendant une sélection : l'étendre jusque-là (barre de sélection ouverte). */
  extendSelectionOnTap?: () => boolean;
  /** Appui long : menu Coller / Copier / Couper / Tout. Désactivé quand la page a sa propre barre de sélection. */
  touchMenu?: boolean;
  /** Accès à l'instance Monaco (clavier de symboles, annuler, rechercher…). */
  onEditor?: (editor: MonacoEditor) => void;
}) {
  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationsRef = useRef<ReturnType<MonacoEditor["createDecorationsCollection"]> | null>(null);
  const [mounted, setMounted] = useState(false);

  // Ligne courante de l'exécution pas à pas
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!mounted || !editor || !monaco) return;
    decorationsRef.current ??= editor.createDecorationsCollection();
    const model = editor.getModel();
    if (!highlightLine || !model || highlightLine > model.getLineCount()) {
      decorationsRef.current.clear();
      return;
    }
    decorationsRef.current.set([
      {
        range: new monaco.Range(highlightLine, 1, highlightLine, 1),
        options: { isWholeLine: true, className: "upl-ligne-courante", glyphMarginClassName: "upl-ligne-courante-marge", linesDecorationsClassName: "upl-ligne-courante-marge" },
      },
    ]);
    editor.revealLineInCenterIfOutsideViewport(highlightLine);
  }, [highlightLine, mounted, value]);

  // Vérification de syntaxe du pseudocode en direct
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    const timer = setTimeout(() => {
      const list = [...markers];
      if (language === "pseudocode") {
        const err = checkPseudocode(value);
        if (err && err.line) list.push({ line: err.line, message: err.hint ? `${err.message}\n💡 ${err.hint}` : err.message });
      }
      monaco.editor.setModelMarkers(
        model,
        "upl",
        list
          .filter((m) => m.line >= 1 && m.line <= model.getLineCount())
          .map((m) => ({
            startLineNumber: m.line,
            endLineNumber: m.line,
            startColumn: model.getLineFirstNonWhitespaceColumn(m.line) || 1,
            endColumn: model.getLineMaxColumn(m.line),
            message: m.message,
            severity: monaco.MarkerSeverity.Error,
          })),
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [value, markers, language]);

  return (
    <Editor
      height={height}
      language={LANGUAGES[language].monaco}
      path={path}
      value={value}
      theme={theme}
      onChange={(v) => onChange?.(v ?? "")}
      beforeMount={configureMonaco}
      onMount={(editor, monaco) => {
        editorRef.current = editor;
        monacoRef.current = monaco;
        setMounted(true);
        onEditor?.(editor);
        // Appui long : menu Coller / Copier / Couper / Tout (comme dans les applications du téléphone).
        if (touchMenu) attachTouchEditMenu(editor);
        // Clavier du téléphone : liste des balises / mots dès la première lettre.
        attachTouchSuggest(editor);
        if (!pageScroll) return;
        // Balayage sur l'éditeur : le code défile, puis la page (sinon la page reste bloquée).
        const stop = letPageScrollOverEditor(editor, { extendOnTap: extendSelectionOnTap });
        editor.onDidDispose(stop);
      }}
      loading={<div className="grid h-full place-items-center bg-nuit-950 text-sm text-gray-400">Chargement de l&apos;éditeur…</div>}
      options={{
        readOnly,
        fontSize,
        fontFamily: "var(--font-jetbrains), monospace",
        // Saisie classique (zone de texte) : le « Coller » du menu du téléphone et les claviers mobiles
        // fonctionnent de façon fiable, contrairement au mode EditContext activé par défaut sur Chrome.
        editContext: false,
        minimap: { enabled: false },
        lineNumbers: "on",
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: language === "pseudocode" ? 2 : 4,
        wordWrap: "on",
        padding: { top: 12 },
        renderLineHighlight: "line",
        quickSuggestions: true,
        autoIndent: "full",
        formatOnType: true,
      }}
    />
  );
}
