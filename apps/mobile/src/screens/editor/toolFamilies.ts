import type { IconName } from '@/components/ui';
import type { ToolId } from '@/engine/canvas';
import type { ShapeKind } from '@/engine/layers';

/**
 * Les 51 outils de l'espace de travail, en 20 familles (une icône par famille
 * dans la barre d'outils, la famille s'ouvre par un appui long ou un second
 * appui). Chaque outil déclare honnêtement son état :
 * - `ok` : fonctionnel ;
 * - `partial` : fonctionnel avec une limite décrite dans `note` ;
 * - `todo` : non développé, désactivé, avec le module qui le livrera.
 */

export type ToolStatus = 'ok' | 'partial' | 'todo';

/** Ce que fait l'outil quand on le choisit. */
export type ToolBehavior =
  | { kind: 'mode'; mode: ToolId }
  | { kind: 'shape'; shape: ShapeKind }
  | { kind: 'insert'; insert: 'text' | 'rectangle' | 'ellipse' | 'line'; mode: ToolId }
  | { kind: 'none' };

export interface ToolItem {
  key: string;
  label: string;
  icon: IconName;
  status: ToolStatus;
  /** Module du plan qui livrera l'outil (état `todo`) ou limite actuelle (`partial`). */
  note?: string;
  behavior: ToolBehavior;
}

export interface ToolFamily {
  id: string;
  label: string;
  shortcut: string;
  items: readonly ToolItem[];
}

const ok = (key: string, label: string, icon: IconName, behavior: ToolBehavior, note?: string): ToolItem => ({
  key,
  label,
  icon,
  status: 'ok',
  behavior,
  ...(note ? { note } : {}),
});

const todo = (key: string, label: string, icon: IconName, module: string): ToolItem => ({
  key,
  label,
  icon,
  status: 'todo',
  note: module,
  behavior: { kind: 'none' },
});

export const TOOL_FAMILIES: readonly ToolFamily[] = [
  {
    id: 'move',
    label: 'Déplacement',
    shortcut: 'V',
    items: [{ key: 'move', label: 'Déplacement', icon: 'cursor-move', status: 'ok', behavior: { kind: 'mode', mode: 'select' } }],
  },
  {
    id: 'marquee',
    label: 'Sélections de forme',
    shortcut: 'M',
    items: [
      ok('marquee-rect', 'Sélection rectangulaire', 'select', { kind: 'mode', mode: 'marquee-rect' }),
      ok('marquee-ellipse', 'Sélection elliptique', 'selection-ellipse', { kind: 'mode', mode: 'marquee-ellipse' }),
      ok('marquee-row', 'Sélection de ligne', 'dots-horizontal', { kind: 'mode', mode: 'marquee-row' }, 'toucher : sélectionne la ligne d’un pixel'),
      ok('marquee-column', 'Sélection de colonne', 'dots-vertical', { kind: 'mode', mode: 'marquee-column' }, 'toucher : sélectionne la colonne d’un pixel'),
    ],
  },
  {
    id: 'lasso',
    label: 'Lassos',
    shortcut: 'L',
    items: [
      ok('lasso', 'Lasso', 'lasso', { kind: 'mode', mode: 'lasso' }),
      ok('lasso-polygon', 'Lasso polygonal', 'vector-polygon', { kind: 'mode', mode: 'lasso-polygon' }, 'toucher pour poser les points ; toucher le premier point ou « Fermer » pour terminer'),
      ok('lasso-magnetic', 'Lasso magnétique', 'magnet', { kind: 'mode', mode: 'lasso-magnetic' }, 'le tracé s’accroche aux bords proches'),
    ],
  },
  {
    id: 'smart-select',
    label: 'Sélection intelligente',
    shortcut: 'W',
    items: [
      ok('quick-select', 'Sélection rapide', 'auto-fix', { kind: 'mode', mode: 'quick-select' }, 'peindre sur la zone : ajoute les couleurs proches'),
      ok('magic-wand', 'Baguette magique', 'magic-staff', { kind: 'mode', mode: 'magic-wand' }, 'toucher : sélectionne la couleur proche (tolérance)'),
      todo('select-subject', 'Sélection de sujet', 'account-box-outline', 'bloqué : modèle de segmentation'),
    ],
  },
  {
    id: 'crop',
    label: 'Recadrage',
    shortcut: 'C',
    items: [ok('crop', 'Recadrage', 'crop', { kind: 'mode', mode: 'crop' }, 'glisser pour tracer le cadre, puis « Valider »'), ok('slice', 'Tranche', 'knife', { kind: 'mode', mode: 'slice' }, 'glisser : zone exportée à part (Fichier › Exporter les tranches)')],
  },
  {
    id: 'eyedropper',
    label: 'Pipettes',
    shortcut: 'I',
    items: [ok('eyedropper', 'Pipette', 'eyedropper', { kind: 'mode', mode: 'eyedropper' }, 'toucher : prend la couleur de premier plan'), ok('color-sampler', 'Échantillonneur de couleurs', 'eyedropper-plus', { kind: 'mode', mode: 'color-sampler' }, 'toucher : jusqu’à 4 points dont la couleur s’affiche')],
  },
  {
    id: 'healing',
    label: 'Correcteurs',
    shortcut: 'J',
    items: [ok('spot-healing', 'Correcteur localisé', 'bandage', { kind: 'mode', mode: 'spot-healing' }, 'correction par diffusion des pixels voisins (approximation)'), ok('healing', 'Correcteur', 'medical-bag', { kind: 'mode', mode: 'healing' }, '« Source » puis peindre : détail de la source, couleur de la destination')],
  },
  {
    id: 'stamp',
    label: 'Tampons',
    shortcut: 'S',
    items: [ok('clone-stamp', 'Tampon de duplication', 'stamper', { kind: 'mode', mode: 'clone-stamp' }, '« Source » dans la barre d’options, puis peindre'), ok('pattern-stamp', 'Tampon de motif', 'texture-box', { kind: 'mode', mode: 'pattern-stamp' }, 'motif de rayures premier plan / arrière-plan')],
  },
  {
    id: 'brush',
    label: 'Pinceaux',
    shortcut: 'B',
    items: [
      ok('brush', 'Pinceau', 'brush', { kind: 'mode', mode: 'brush' }, 'taille, dureté, opacité dans la barre d’options'),
      ok('pencil', 'Crayon', 'pencil', { kind: 'mode', mode: 'pencil' }, 'trait net, sans lissage'),
      ok('color-replace', 'Remplacement de couleur', 'brush-variant', { kind: 'mode', mode: 'color-replace' }, 'remplace la couleur par celle du premier plan'),
      ok('mixer-brush', 'Pinceau mélangeur', 'water-outline', { kind: 'mode', mode: 'mixer-brush' }, 'mélange la couleur de premier plan avec l’image'),
    ],
  },
  { id: 'history-brush', label: 'Pinceau historique', shortcut: 'Y', items: [ok('history-brush', 'Pinceau historique', 'history', { kind: 'mode', mode: 'history-brush' }, 'repeint l’état d’ouverture du document')] },
  {
    id: 'eraser',
    label: 'Gommes',
    shortcut: 'E',
    items: [
      ok('eraser', 'Gomme', 'eraser', { kind: 'mode', mode: 'eraser' }),
      ok('magic-eraser', 'Gomme magique', 'eraser-variant', { kind: 'mode', mode: 'magic-eraser' }, 'toucher : efface la couleur proche'),
      ok('background-eraser', 'Gomme d’arrière-plan', 'image-filter-center-focus-weak', { kind: 'mode', mode: 'background-eraser' }, 'efface la couleur touchée au départ (tolérance)'),
    ],
  },
  {
    id: 'fill',
    label: 'Remplissages',
    shortcut: 'G',
    items: [ok('gradient', 'Dégradé', 'gradient-horizontal', { kind: 'mode', mode: 'gradient' }, 'glisser : premier plan → arrière-plan'), ok('paint-bucket', 'Pot de peinture', 'format-color-fill', { kind: 'mode', mode: 'paint-bucket' }, 'toucher : remplit la couleur proche')],
  },
  {
    id: 'blur',
    label: 'Flou, netteté, doigt',
    shortcut: 'R',
    items: [ok('blur', 'Flou', 'water', { kind: 'mode', mode: 'blur' }, 'adoucit sous le pinceau'), ok('sharpen', 'Netteté', 'triangle-outline', { kind: 'mode', mode: 'sharpen' }, 'accentue sous le pinceau'), ok('smudge', 'Doigt', 'gesture-tap', { kind: 'mode', mode: 'smudge' }, 'entraîne les pixels dans le sens du geste')],
  },
  {
    id: 'dodge',
    label: 'Densité',
    shortcut: 'O',
    items: [ok('dodge', 'Densité moins', 'circle-half-full', { kind: 'mode', mode: 'dodge' }, 'éclaircit'), ok('burn', 'Densité plus', 'fire', { kind: 'mode', mode: 'burn' }, 'assombrit'), ok('sponge', 'Éponge', 'water-opacity', { kind: 'mode', mode: 'sponge' }, 'désature')],
  },
  {
    id: 'pen',
    label: 'Plumes',
    shortcut: 'P',
    items: [
      ok('pen', 'Plume', 'fountain-pen-tip', { kind: 'mode', mode: 'pen' }, 'toucher : point ; glisser : courbe ; toucher le 1er point : fermer'),
      ok('freeform-pen', 'Plume libre', 'draw', { kind: 'mode', mode: 'freeform-pen' }, 'tracé à main levée, lissé'),
      ok('curvature-pen', 'Plume de courbure', 'vector-curve', { kind: 'mode', mode: 'curvature-pen' }, 'toucher : la courbe passe par chaque point'),
    ],
  },
  {
    id: 'type',
    label: 'Texte',
    shortcut: 'T',
    items: [
      ok('type-horizontal', 'Texte horizontal', 'format-text', { kind: 'mode', mode: 'type-horizontal' }, 'toucher : pose un texte à cet endroit'),
      ok('type-vertical', 'Texte vertical', 'format-text-rotation-vertical', { kind: 'mode', mode: 'type-vertical' }, 'toucher : pose un texte vertical'),
      ok('type-mask', 'Masque de texte', 'format-text-variant-outline', { kind: 'mode', mode: 'type-mask' }, 'toucher : sélection en forme de texte'),
    ],
  },
  {
    id: 'path-select',
    label: 'Sélection de tracé',
    shortcut: 'A',
    items: [ok('path-select', 'Sélection de tracé', 'cursor-default', { kind: 'mode', mode: 'select' }, 'déplace et transforme le tracé entier'), ok('direct-select', 'Sélection directe', 'cursor-default-outline', { kind: 'mode', mode: 'direct-select' }, 'glisser un point du tracé sélectionné')],
  },
  {
    id: 'shape',
    label: 'Formes',
    shortcut: 'U',
    items: [
      ok('shape-rectangle', 'Rectangle', 'square-outline', { kind: 'shape', shape: 'rectangle' }, 'glisser pour tracer ; toucher pour poser'),
      ok('shape-rounded', 'Rectangle arrondi', 'square-rounded-outline', { kind: 'shape', shape: 'rounded-rectangle' }, 'glisser pour tracer ; toucher pour poser'),
      ok('shape-ellipse', 'Ellipse', 'circle-outline', { kind: 'shape', shape: 'ellipse' }, 'glisser pour tracer ; toucher pour poser'),
      ok('shape-polygon', 'Polygone', 'hexagon-outline', { kind: 'shape', shape: 'polygon' }, 'glisser pour tracer ; côtés dans la barre d’options'),
      ok('shape-line', 'Ligne', 'minus', { kind: 'shape', shape: 'line' }, 'glisser du point de départ au point d’arrivée'),
      ok('shape-custom', 'Forme personnalisée', 'shape-outline', { kind: 'shape', shape: 'star' }, 'étoile, cœur ou flèche, au choix dans la barre d’options'),
    ],
  },
  {
    id: 'hand',
    label: 'Main',
    shortcut: 'H',
    items: [{ key: 'hand', label: 'Main', icon: 'hand-back-right-outline', status: 'ok', behavior: { kind: 'mode', mode: 'pan' } }],
  },
  {
    id: 'zoom',
    label: 'Zoom',
    shortcut: 'Z',
    items: [
      ok('zoom', 'Zoom', 'magnify', { kind: 'mode', mode: 'zoom' }, 'toucher pour zoomer sur ce point ; « Zoom arrière » dans la barre d’options'),
    ],
  },
];

export const ALL_TOOLS: readonly ToolItem[] = TOOL_FAMILIES.flatMap((f) => f.items);

export function findTool(key: string): ToolItem | undefined {
  return ALL_TOOLS.find((t) => t.key === key);
}

export function familyOf(key: string): ToolFamily | undefined {
  return TOOL_FAMILIES.find((f) => f.items.some((t) => t.key === key));
}

/** Mode de la toile qu'active l'outil (les formes partagent le mode « shape-draw »). */
export function toolMode(tool: ToolItem): ToolId | null {
  if (tool.behavior.kind === 'none') return null;
  return tool.behavior.kind === 'shape' ? 'shape-draw' : tool.behavior.mode;
}

export function isUsable(tool: ToolItem): boolean {
  return tool.status !== 'todo';
}
