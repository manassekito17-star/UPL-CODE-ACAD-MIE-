/**
 * Doublure de @shopify/react-native-skia pour les tests d'INTERFACE
 * (environnement React Native simulé, sans GPU ni CanvasKit).
 *
 * - Canvas est une simple vue ; les nœuds de dessin ne rendent rien.
 * - L'API impérative (Skia.Paint(), PictureRecorder…) est un objet neutre qui
 *   accepte n'importe quel appel.
 *
 * Le rendu réel est vérifié ailleurs, pixel par pixel, avec le vrai Skia
 * (tests/integration/renderer.test.ts et skia-headless.test.ts).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

type Neutral = ((...args: unknown[]) => Neutral) & { [key: string]: Neutral };

// Propriétés qu'inspectent Jest (affichage des objets) et les promesses : sans
// elles, afficher un objet neutre dans un message d'échec bouclerait sans fin.
const INSPECTED = new Set<PropertyKey>(['then', 'toJSON', 'asymmetricMatch', '$$typeof', 'nodeType', 'tagName', 'constructor', '@@__IMMUTABLE_ITERABLE__@@', '@@__IMMUTABLE_RECORD__@@', 'length']);

const neutral: Neutral = new Proxy(function neutralFn() {} as unknown as Neutral, {
  get: (_target, prop) => (typeof prop === 'symbol' || INSPECTED.has(prop) ? undefined : neutral),
  apply: () => neutral,
});

const Nothing = () => null;

export const Canvas = ({ children: _children, ...rest }: { children?: ReactNode }) => (
  <View testID="skia-canvas" {...rest} />
);
export const Group = Nothing;
export const Picture = Nothing;
export const Image = Nothing;
export const Rect = Nothing;
export const Fill = Nothing;
export const Path = Nothing;
export const Text = Nothing;
export const Circle = Nothing;
export const Line = Nothing;
export const LinearGradient = Nothing;
export const DashPathEffect = Nothing;
export const vec = (x: number, y: number) => ({ x, y });
export const Skia = neutral;
export const ImageFormat = { JPEG: 3, PNG: 4, WEBP: 6 };
export const TileMode = { Clamp: 0, Repeat: 1, Mirror: 2, Decal: 3 };
export const BlendMode = { Clear: 0, Src: 1, Dst: 2, SrcOver: 3, Plus: 12, Screen: 14, Overlay: 15, Darken: 16, Lighten: 17, ColorDodge: 18, ColorBurn: 19, HardLight: 20, SoftLight: 21, Difference: 22, Exclusion: 23, Multiply: 24, Hue: 25, Saturation: 26, Color: 27, Luminosity: 28 };
export const FilterMode = { Nearest: 0, Linear: 1 };
export const PathOp = { Difference: 0, Intersect: 1, Union: 2, XOR: 3, ReverseDifference: 4 };
export const PaintStyle = { Fill: 0, Stroke: 1 };
export const StrokeJoin = { Bevel: 0, Miter: 1, Round: 2 };
export const FillType = { Winding: 0, EvenOdd: 1, InverseWinding: 2, InverseEvenOdd: 3 };
export const MipmapMode = { None: 0, Nearest: 1, Linear: 2 };
export const TextAlign = { Left: 0, Right: 1, Center: 2, Justify: 3, Start: 4, End: 5 };
export const FontSlant = { Upright: 0, Italic: 1, Oblique: 2 };
export const TextDecoration = { NoDecoration: 0, Underline: 1, Overline: 2, LineThrough: 4 };
/** Pas de police ni d'image dans les tests d'interface : textes et images non dessinés. */
export const useFonts = () => null;
/** Polices : pas de fichiers lus sous Jest (comme useFonts : pas de police). */
export const loadData = () => Promise.resolve(null);
export const useImage = () => null;
export const useFont = () => null;
