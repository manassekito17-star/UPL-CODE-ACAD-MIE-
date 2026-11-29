import type { SkImage } from '@shopify/react-native-skia';

/** Web : la tuile est intégrée au document (URI `data:` PNG), comme les images importées. */
export function saveTileFile(image: SkImage): string {
  return `data:image/png;base64,${image.encodeToBase64()}`;
}
