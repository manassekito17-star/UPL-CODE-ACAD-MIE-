import { TOOL_FAMILIES } from '@/screens/editor/toolFamilies';

/**
 * Raccourcis clavier de l'application, sur le modèle des logiciels de
 * retouche. Chaque commande est réellement exécutée (voir useShortcuts) ;
 * un raccourci d'outil pas encore disponible l'annonce au lieu d'agir.
 */

export type CommandId =
  | 'file.new'
  | 'file.open'
  | 'file.save'
  | 'file.saveAs'
  | 'file.saveCopy'
  | 'file.close'
  | 'file.exportAs'
  | 'edit.undo'
  | 'edit.redo'
  | 'layer.duplicate'
  | 'layer.new'
  | 'layer.group'
  | 'layer.ungroup'
  | 'layer.delete'
  | 'view.fit'
  | 'view.actual'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.rulers'
  | 'view.panels'
  | 'view.grid'
  | 'view.guides'
  | 'view.snap'
  | 'view.lockGuides'
  | 'select.all'
  | 'select.feather'
  | 'select.quickMask'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.copyMerged'
  | 'edit.paste'
  | 'edit.fill'
  | 'layer.mergeDown'
  | 'layer.clip'
  | 'layer.mergeVisible'
  | 'select.none'
  | 'select.reselect'
  | 'select.invert'
  | 'image.size'
  | 'image.canvasSize'
  | 'tool.confirm'
  | 'tool.cancel'
  | 'color.default'
  | 'color.swap'
  | 'help.shortcuts'
  | 'help.search';

export interface ShortcutDef {
  chord: string;
  command: CommandId;
  label: string;
  group: 'Fichier' | 'Édition' | 'Image' | 'Calque' | 'Sélection' | 'Affichage' | 'Couleurs' | 'Aide';
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { chord: 'mod+n', command: 'file.new', label: 'Nouveau document', group: 'Fichier' },
  { chord: 'mod+o', command: 'file.open', label: 'Ouvrir un fichier', group: 'Fichier' },
  { chord: 'mod+s', command: 'file.save', label: 'Enregistrer', group: 'Fichier' },
  { chord: 'mod+shift+s', command: 'file.saveAs', label: 'Enregistrer sous', group: 'Fichier' },
  { chord: 'mod+alt+s', command: 'file.saveCopy', label: 'Enregistrer une copie', group: 'Fichier' },
  { chord: 'mod+w', command: 'file.close', label: 'Fermer', group: 'Fichier' },
  { chord: 'mod+alt+shift+w', command: 'file.exportAs', label: 'Exporter sous', group: 'Fichier' },
  { chord: 'mod+z', command: 'edit.undo', label: 'Annuler', group: 'Édition' },
  { chord: 'mod+shift+z', command: 'edit.redo', label: 'Rétablir', group: 'Édition' },
  { chord: 'mod+y', command: 'edit.redo', label: 'Rétablir', group: 'Édition' },
  { chord: 'enter', command: 'tool.confirm', label: 'Valider le recadrage ou fermer le lasso polygonal', group: 'Édition' },
  { chord: 'escape', command: 'tool.cancel', label: 'Annuler le recadrage ou le lasso polygonal', group: 'Édition' },
  { chord: 'mod+alt+i', command: 'image.size', label: 'Taille de l’image', group: 'Image' },
  { chord: 'mod+alt+c', command: 'image.canvasSize', label: 'Taille de la zone de travail', group: 'Image' },
  { chord: 'mod+x', command: 'edit.cut', label: 'Couper', group: 'Édition' },
  { chord: 'mod+c', command: 'edit.copy', label: 'Copier', group: 'Édition' },
  { chord: 'mod+shift+c', command: 'edit.copyMerged', label: 'Copier avec fusion', group: 'Édition' },
  { chord: 'mod+v', command: 'edit.paste', label: 'Coller', group: 'Édition' },
  { chord: 'shift+f5', command: 'edit.fill', label: 'Remplir', group: 'Édition' },
  { chord: 'mod+alt+g', command: 'layer.clip', label: 'Masque d’écrêtage', group: 'Calque' },
  { chord: 'mod+e', command: 'layer.mergeDown', label: 'Fusionner vers le bas', group: 'Calque' },
  { chord: 'mod+shift+e', command: 'layer.mergeVisible', label: 'Fusionner les calques visibles', group: 'Calque' },
  { chord: 'q', command: 'select.quickMask', label: 'Mode Masque', group: 'Sélection' },
  { chord: 'shift+f6', command: 'select.feather', label: 'Contour progressif', group: 'Sélection' },
  { chord: 'mod+a', command: 'select.all', label: 'Tout sélectionner', group: 'Sélection' },
  { chord: 'mod+d', command: 'select.none', label: 'Désélectionner', group: 'Sélection' },
  { chord: 'mod+shift+d', command: 'select.reselect', label: 'Resélectionner', group: 'Sélection' },
  { chord: 'mod+shift+i', command: 'select.invert', label: 'Intervertir la sélection', group: 'Sélection' },
  { chord: 'mod+j', command: 'layer.duplicate', label: 'Dupliquer le calque', group: 'Calque' },
  { chord: 'mod+shift+n', command: 'layer.new', label: 'Nouveau calque', group: 'Calque' },
  { chord: 'mod+g', command: 'layer.group', label: 'Grouper les calques', group: 'Calque' },
  { chord: 'mod+shift+g', command: 'layer.ungroup', label: 'Dissocier les calques', group: 'Calque' },
  { chord: 'delete', command: 'layer.delete', label: 'Supprimer le calque', group: 'Calque' },
  { chord: 'backspace', command: 'layer.delete', label: 'Supprimer le calque', group: 'Calque' },
  { chord: 'mod+0', command: 'view.fit', label: 'Ajuster à l’écran', group: 'Affichage' },
  { chord: 'mod+1', command: 'view.actual', label: '100 %', group: 'Affichage' },
  { chord: 'mod+=', command: 'view.zoomIn', label: 'Zoom avant', group: 'Affichage' },
  { chord: 'mod+-', command: 'view.zoomOut', label: 'Zoom arrière', group: 'Affichage' },
  { chord: 'mod+r', command: 'view.rulers', label: 'Règles', group: 'Affichage' },
  { chord: "mod+'", command: 'view.grid', label: 'Grille', group: 'Affichage' },
  { chord: 'mod+;', command: 'view.guides', label: 'Repères', group: 'Affichage' },
  { chord: 'mod+shift+;', command: 'view.snap', label: 'Magnétisme', group: 'Affichage' },
  { chord: 'mod+alt+;', command: 'view.lockGuides', label: 'Verrouiller les repères', group: 'Affichage' },
  { chord: 'tab', command: 'view.panels', label: 'Afficher / masquer les panneaux', group: 'Affichage' },
  { chord: 'f', command: 'view.panels', label: 'Mode plein écran', group: 'Affichage' },
  { chord: 'd', command: 'color.default', label: 'Couleurs par défaut', group: 'Couleurs' },
  { chord: 'x', command: 'color.swap', label: 'Permuter les couleurs', group: 'Couleurs' },
  { chord: 'mod+f', command: 'help.search', label: 'Rechercher une commande ou un outil', group: 'Aide' },
  { chord: 'mod+/', command: 'help.shortcuts', label: 'Raccourcis clavier', group: 'Aide' },
];

/** Raccourci affiché à côté d'une commande (premier défini). */
export function chordFor(command: CommandId): string | undefined {
  return SHORTCUTS.find((s) => s.command === command)?.chord;
}

/** Lettre (minuscule) de chaque famille d'outils : « v » → déplacement, « b » → pinceaux… */
export const TOOL_KEYS: ReadonlyMap<string, string> = new Map(TOOL_FAMILIES.map((f) => [f.shortcut.toLowerCase(), f.id]));

/** Combinaisons interceptées (le module natif Android ne retient que celles-ci). */
export function allChords(): string[] {
  const letters = [...TOOL_KEYS.keys()].flatMap((k) => [k, `shift+${k}`]);
  return [...new Set([...SHORTCUTS.map((s) => s.chord), ...letters])];
}
