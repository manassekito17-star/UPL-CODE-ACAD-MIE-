/**
 * Arbitrage des gestes entre la vue (zoom, déplacement de la zone de travail)
 * et les éléments du document (sélection, déplacement de calques).
 *
 * Règles :
 * 1. Deux doigts ou plus agissent TOUJOURS sur la vue (pincer pour zoomer,
 *    glisser à deux doigts pour déplacer). Un calque ne peut donc jamais être
 *    bougé par erreur en zoomant.
 * 2. Un doigt agit sur la vue avec l'outil « Vue ».
 * 3. Un doigt agit sur les calques avec l'outil « Sélection » (phase 4) :
 *    seulement s'il touche un calque déverrouillé ; sinon il ne fait rien
 *    (pas de déplacement de vue surprise pendant une retouche).
 * 4. Le double tap ajuste la vue avec tous les outils.
 */

export type ToolId =
  | 'select'
  | 'pan'
  | 'text'
  | 'shape'
  | 'image'
  | 'marquee-rect'
  | 'marquee-ellipse'
  | 'marquee-row'
  | 'marquee-column'
  | 'lasso'
  | 'lasso-polygon'
  | 'shape-draw'
  | 'crop'
  | 'zoom'
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'magic-eraser'
  | 'paint-bucket'
  | 'gradient'
  | 'eyedropper'
  | 'magic-wand'
  | 'quick-select'
  | 'lasso-magnetic'
  | 'pen'
  | 'freeform-pen'
  | 'curvature-pen'
  | 'direct-select'
  | 'type-horizontal'
  | 'type-vertical'
  | 'type-mask'
  | 'blur'
  | 'sharpen'
  | 'smudge'
  | 'dodge'
  | 'burn'
  | 'sponge'
  | 'spot-healing'
  | 'healing'
  | 'clone-stamp'
  | 'pattern-stamp'
  | 'color-replace'
  | 'mixer-brush'
  | 'background-eraser'
  | 'slice'
  | 'color-sampler'
  | 'history-brush';

/**
 * Geste à un doigt des outils de tracé :
 * - `box` : glisser trace une boîte (sélection rectangulaire ou elliptique,
 *   forme, recadrage) ; toucher sans glisser = un toucher ;
 * - `path` : glisser trace un chemin (lasso) ;
 * - `tap` : seuls les touchers comptent (lasso polygonal, ligne ou colonne, zoom).
 */
export type DrawGesture = 'none' | 'box' | 'path' | 'tap';

export function drawGestureOf(tool: ToolId): DrawGesture {
  'worklet';
  switch (tool) {
    case 'marquee-rect':
    case 'marquee-ellipse':
    case 'shape-draw':
    case 'crop':
    case 'slice':
    case 'gradient':
    case 'pen':
    case 'direct-select':
      return 'box';
    case 'lasso':
    case 'lasso-magnetic':
    case 'brush':
    case 'pencil':
    case 'eraser':
    case 'quick-select':
    case 'freeform-pen':
    case 'blur':
    case 'sharpen':
    case 'smudge':
    case 'dodge':
    case 'burn':
    case 'sponge':
    case 'spot-healing':
    case 'healing':
    case 'clone-stamp':
    case 'pattern-stamp':
    case 'color-replace':
    case 'mixer-brush':
    case 'background-eraser':
    case 'history-brush':
      return 'path';
    case 'color-sampler':
    case 'curvature-pen':
    case 'type-horizontal':
    case 'type-vertical':
    case 'type-mask':
    case 'magic-eraser':
    case 'paint-bucket':
    case 'eyedropper':
    case 'magic-wand':
    case 'marquee-row':
    case 'marquee-column':
    case 'lasso-polygon':
    case 'zoom':
      return 'tap';
    default:
      return 'none';
  }
}

/** Ce que l'outil de tracé a produit sur la toile, en coordonnées du document. */
export type ToolStroke =
  | { type: 'box'; x0: number; y0: number; x1: number; y1: number }
  | { type: 'path'; points: { x: number; y: number; p?: number }[] }
  | { type: 'tap'; x: number; y: number };

export type GestureTarget = 'view' | 'layer' | 'none';

export interface PointerContext {
  pointers: number;
  tool: ToolId;
  /** Calque sous le doigt et modifiable (déverrouillé), s'il y en a un. */
  hitEditableLayer: boolean;
}

export function resolveGestureTarget({ pointers, tool, hitEditableLayer }: PointerContext): GestureTarget {
  'worklet';
  if (pointers >= 2) return 'view';
  if (tool === 'pan') return 'view';
  if (tool === 'select') return hitEditableLayer ? 'layer' : 'none';
  return 'none';
}

/** Le déplacement à un doigt est-il réservé à la vue pour cet outil ? */
export function oneFingerMovesView(tool: ToolId): boolean {
  'worklet';
  return resolveGestureTarget({ pointers: 1, tool, hitEditableLayer: false }) === 'view';
}

export interface DragPick {
  /** Option « Sélection auto » de l'outil Déplacement. */
  autoSelect: boolean;
  /** Calque visible le plus haut sous le doigt, s'il y en a un. */
  hit: { id: string; locked: boolean } | null;
  /** Calque sélectionné, s'il y en a un. */
  selected: { id: string; editable: boolean } | null;
}

/**
 * Calque déplacé par un glisser à un doigt avec l'outil Déplacement :
 * - sélection auto : le calque modifiable touché (sinon rien) ;
 * - sans sélection auto : le calque sélectionné, où que l'on touche, comme
 *   dans les logiciels de retouche (sinon rien).
 */
export function pickDragLayer({ autoSelect, hit, selected }: DragPick): string | null {
  'worklet';
  if (autoSelect) return hit && !hit.locked ? hit.id : null;
  return selected && selected.editable ? selected.id : null;
}
