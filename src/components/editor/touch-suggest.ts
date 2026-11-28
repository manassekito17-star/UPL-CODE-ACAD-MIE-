import type { editor as MonacoEditorNS } from "monaco-editor";

type Ed = MonacoEditorNS.IStandaloneCodeEditor;

/**
 * Claviers de téléphone (Android, iPhone avec suggestions) : les lettres arrivent en « composition »
 * (mot en cours souligné) et Monaco n'ouvre alors pas la liste des suggestions. On l'ouvre nous-mêmes
 * pendant la composition : taper « d » propose aussitôt div, dl, details… comme sur ordinateur.
 */
export function attachTouchSuggest(editor: Ed, enabled: () => boolean = () => true) {
  if (typeof window === "undefined") return;
  let composing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!enabled() || !editor.hasTextFocus()) return;
      const model = editor.getModel();
      const pos = editor.getPosition();
      if (!model || !pos) return;
      const before = model.getLineContent(pos.lineNumber).slice(0, pos.column - 1);
      // Seulement au milieu d'un mot ou d'une balise (« d », « <di », « .titre »).
      if (!/[\p{L}\p{N}_<.#-]$/u.test(before)) return;
      editor.trigger("clavier-tactile", "editor.action.triggerSuggest", {});
    }, 60);
  };
  const subs = [
    editor.onDidCompositionStart(() => {
      composing = true;
    }),
    editor.onDidCompositionEnd(() => {
      composing = false;
    }),
    editor.onDidChangeModelContent((e) => {
      if (!composing || e.isUndoing || e.isRedoing || e.isFlush) return;
      open();
    }),
  ];
  editor.onDidDispose(() => {
    clearTimeout(timer);
    subs.forEach((s) => s.dispose());
  });
}
