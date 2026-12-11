/**
 * Modèle des calques.
 *
 * Géométrie : (x, y) est le coin supérieur gauche de la boîte du calque NON
 * tournée, dans le repère du document ; la rotation (degrés, sens horaire)
 * s'applique autour du centre de cette boîte.
 *
 * Ordre d'affichage : c'est l'index du calque dans `GraphicDocument.layers`
 * (0 = tout en bas, dernier = tout en haut). Un champ « ordre » séparé
 * pourrait se désynchroniser du tableau ; `layerOrder()` le donne à la demande.
 */

export type LayerType = 'shape' | 'text' | 'image' | 'pixel' | 'fill' | 'gradient' | 'adjustment' | 'group';

/**
 * Modes de fusion réellement rendus par le moteur (Skia), à l'écran comme à
 * l'export. `pass-through` (« Transfert ») n'existe que pour les groupes :
 * leurs calques se composent directement avec ce qui est dessous.
 */
export type BlendMode =
  | 'pass-through'
  | 'normal'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'plus'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** Verrous fins (le verrou global reste `locked`). */
export interface LayerLocks {
  /** Position : ni déplacement, ni transformation. */
  position: boolean;
  /** Pixels / contenu : ni retouche, ni changement de style, ni fusion vers ce calque. */
  pixels: boolean;
  /** Pixels transparents : on ne peint que là où il y a déjà de la matière. */
  transparency?: boolean;
}

export interface LayerBase {
  id: string;
  name: string;
  type: LayerType;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrés, sens horaire, autour du centre ; normalisée dans ]-180, 180]. */
  rotation: number;
  /** 0 (invisible) à 1 (opaque). */
  opacity: number;
  visible: boolean;
  /** Verrouillé : ni déplacement, ni transformation, ni suppression, ni changement de style. */
  locked: boolean;
  /** Symétrie horizontale / verticale du contenu (avant la rotation). Absent : non retourné. */
  flipX?: boolean;
  flipY?: boolean;
  /**
   * Déformation (inclinaison, perspective, torsion) : décalages des quatre
   * coins de la boîte (haut-gauche, haut-droit, bas-droit, bas-gauche ; x puis
   * y), dans le repère du calque. Absent : pas de déformation.
   */
  warp?: number[];
  /** Masque vectoriel : seul l'intérieur de ce contour (SVG, repère du document) est visible. */
  vectorMask?: string;
  /** Étiquette de couleur (repère dans le panneau Calques). */
  colorLabel?: ColorLabel;
  /** Calques liés : même identifiant de lien, ils se déplacent ensemble. */
  linkId?: string;
  /** Masque d'écrêtage : visible seulement là où le calque juste dessous (même niveau) a de la matière. */
  clipped?: boolean;
  /** Masque de fusion : tuiles PNG dans le repère du document (alpha = visible). */
  mask?: LayerMask;
  /** Styles de calque. */
  effects?: LayerEffects;
  /** Mode de fusion avec ce qui est dessous. */
  blendMode: BlendMode;
  /**
   * « Fond » : opacité du contenu seul, 0 à 1 (sans effet sur les styles de
   * calque, quand il y en aura) ; elle se multiplie à `opacity`.
   */
  fillOpacity: number;
  locks: LayerLocks;
  /** Groupe parent, ou null au premier niveau. */
  parentId: string | null;
}

/**
 * Formes vectorielles, inscrites dans la boîte du calque :
 * - rectangle : la boîte ;
 * - ellipse : l'ellipse inscrite (un cercle si la boîte est carrée) ;
 * - ligne : segment horizontal de longueur `width` et d'épaisseur `height`,
 *   extrémités arrondies ; la rotation donne son angle.
 */
export type ShapeKind = 'path' | 'rectangle' | 'rounded-rectangle' | 'ellipse' | 'line' | 'polygon' | 'star' | 'heart' | 'arrow';

/** Contour d'une forme (centré sur le bord, comme dans les logiciels de dessin vectoriel). */
export interface ShapeStroke {
  /** Couleur « #RRGGBB ». */
  color: string;
  /** Épaisseur en pixels du document. */
  width: number;
}

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  shape: ShapeKind;
  /** Couleur « #RRGGBB ». */
  fill: string;
  /** Remplissage dessiné ; faux : contour seul. Absent : rempli. */
  filled?: boolean;
  /** Contour, ou absent / null : pas de contour. */
  stroke?: ShapeStroke | null;
  /** Rectangle arrondi : rayon des coins, en pixels du document. */
  cornerRadius?: number;
  /** Polygone et étoile : nombre de côtés (ou de branches), 3 à 64. */
  sides?: number;
  /** Tracé (shape « path ») : nœuds, dans le repère naturel. */
  nodes?: VectorNode[];
  /** Tracé fermé (rempli) ou ouvert. */
  closed?: boolean;
  /** Tracé figé (texte converti) : contour SVG dans le repère naturel. */
  svg?: string;
  /** Boîte du tracé à sa création : le tracé est étiré si la boîte change. */
  natural?: { width: number; height: number };
}

/** Nœud d'un tracé, avec ses poignées de courbe (entrée, sortie) s'il en a. */
export interface VectorNode {
  x: number;
  y: number;
  inX?: number;
  inY?: number;
  outX?: number;
  outY?: number;
}

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

/**
 * Texte éditable (jamais aplati en image). Le texte revient à la ligne dans la
 * largeur du calque ; la hauteur suit le contenu quand le texte change.
 */
export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  /** Taille en pixels du document. */
  fontSize: number;
  /** Couleur « #RRGGBB ». */
  color: string;
  align: TextAlignment;
  bold: boolean;
  /** Police embarquée (rendu identique sur toutes les plateformes et à l'export). */
  fontFamily: TextFont;
  italic?: boolean;
  underline?: boolean;
  /** Barré. */
  strikethrough?: boolean;
  /** Interlignage : multiple de la taille (absent : celui de la police). */
  lineHeight?: number;
  /** Approche : espace ajouté entre les lettres, en pixels du document. */
  letterSpacing?: number;
  /** Texte vertical : une lettre par ligne. */
  vertical?: boolean;
  /** Crénage de la police (paires de lettres) ; faux : désactivé. Absent : activé. */
  kerning?: boolean;
  /** Espace ajouté entre les mots, en pixels du document. */
  wordSpacing?: number;
}

/** Polices embarquées (licence OFL) : Inter, Playfair Display, Roboto Mono, Pacifico. */
export const TEXT_FONTS = ['Inter', 'Playfair Display', 'Roboto Mono', 'Pacifico'] as const;
export type TextFont = (typeof TEXT_FONTS)[number];

/** Image importée : deux fichiers locaux, jamais l'image de la galerie elle-même. */
export interface ImageAsset {
  /** Copie de travail (JPEG ou PNG, taille bornée) affichée et exportée. */
  uri: string;
  /** Dimensions en pixels de la copie de travail. */
  width: number;
  height: number;
  /** Copie octet pour octet du fichier choisi, conservée intacte. */
  originalUri: string;
  originalWidth: number;
  originalHeight: number;
  /** Nom du fichier d'origine, s'il est connu. */
  fileName: string | null;
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  asset: ImageAsset;
}

/** Côté d'une tuile de pixels. */
export const PIXEL_TILE_SIZE = 256;

/**
 * Calque de pixels : une image de `pixelWidth` × `pixelHeight` découpée en
 * tuiles de PIXEL_TILE_SIZE. Chaque tuile est un fichier PNG immuable
 * (`tiles["col,row"]` = son URI) ; une tuile absente est transparente.
 * Modifier des pixels crée de nouvelles tuiles : l'historique partage les
 * anciennes sans les copier. La boîte du calque (x, y, width, height) place
 * et étire l'image dans le document.
 */
export interface PixelLayer extends LayerBase {
  type: 'pixel';
  pixelWidth: number;
  pixelHeight: number;
  tiles: Readonly<Record<string, string>>;
}

/** Calque de remplissage de couleur unie, sur tout le document. */
export interface FillLayer extends LayerBase {
  type: 'fill';
  /** Couleur « #RRGGBB ». */
  color: string;
}

export type GradientKind = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

export interface GradientStop {
  /** Position, 0 (départ) à 1 (fin). */
  offset: number;
  /** Couleur « #RRGGBB ». */
  color: string;
  /** Opacité du point, 0 à 1. */
  opacity: number;
}

export interface GradientDef {
  kind: GradientKind;
  /** Au moins deux points, triés par position. */
  stops: readonly GradientStop[];
  /** Angle en degrés (0 = de gauche à droite, sens trigonométrique). */
  angle: number;
  /** Échelle en pourcentage de la demi-diagonale du document (10 à 1000). */
  scale: number;
  /** Inverser le sens. */
  reverse: boolean;
}

/** Calque de dégradé, sur tout le document. */
export interface GradientLayer extends LayerBase {
  type: 'gradient';
  gradient: GradientDef;
}

/** Réglages non destructifs : ils modifient l'aspect de ce qui est dessous, sans toucher aux pixels. */
export type Adjustment =
  | { kind: 'brightness-contrast'; /** −150 à 150 */ brightness: number; /** −50 à 100 */ contrast: number }
  | { kind: 'hue-saturation'; /** −180 à 180 */ hue: number; /** −100 à 100 */ saturation: number; /** −100 à 100 */ lightness: number }
  | { kind: 'exposure'; /** −5 à 5 IL */ exposure: number; /** −0,5 à 0,5 */ offset: number }
  | { kind: 'black-white' }
  | { kind: 'invert' }
  | { kind: 'levels'; /** 0 à 254 */ inBlack: number; /** 1 à 255 */ inWhite: number; outBlack: number; outWhite: number }
  | { kind: 'channel-mixer'; rr: number; rg: number; rb: number; gr: number; gg: number; gb: number; br: number; bg: number; bb: number }
  | { kind: 'photo-filter'; filterR: number; filterG: number; filterB: number; /** 0 à 100 % */ density: number }
  | { kind: 'color-balance'; cyanRed: number; magentaGreen: number; yellowBlue: number };

export type AdjustmentKind = Adjustment['kind'];

export interface AdjustmentLayer extends LayerBase {
  type: 'adjustment';
  adjustment: Adjustment;
}

/** Groupe de calques : ses calques portent `parentId` = son identifiant. */
export interface GroupLayer extends LayerBase {
  type: 'group';
  /** Replié dans le panneau Calques. */
  collapsed: boolean;
}

export type Layer = ShapeLayer | TextLayer | ImageLayer | PixelLayer | FillLayer | GradientLayer | AdjustmentLayer | GroupLayer;

/** Calques dont le contenu occupe tout le document (pas de transformation propre). */
export type DocumentWideLayer = FillLayer | GradientLayer | AdjustmentLayer | GroupLayer;

export function isDocumentWide(layer: Layer): layer is DocumentWideLayer {
  return layer.type === 'fill' || layer.type === 'gradient' || layer.type === 'adjustment' || layer.type === 'group';
}

export interface LayerMask {
  tiles: Readonly<Record<string, string>>;
  /** Faux : masque désactivé (conservé, sans effet). */
  enabled: boolean;
}

export interface DropShadowEffect {
  enabled: boolean;
  color: string;
  /** 0 à 1. */
  opacity: number;
  /** Direction de la lumière, en degrés (120 : lumière en haut à gauche). */
  angle: number;
  distance: number;
  /** Flou, en pixels. */
  size: number;
}

export const COLOR_LABELS = ['red', 'orange', 'yellow', 'green', 'blue', 'violet', 'gray'] as const;
export type ColorLabel = (typeof COLOR_LABELS)[number];

export interface LayerEffects {
  /** Filtre dynamique (non destructif) : flou gaussien appliqué au rendu du calque. */
  blur?: { enabled: boolean; radius: number };
  dropShadow?: DropShadowEffect;
  outerGlow?: { enabled: boolean; color: string; opacity: number; size: number };
  stroke?: { enabled: boolean; color: string; size: number };
  colorOverlay?: { enabled: boolean; color: string; opacity: number };
}
