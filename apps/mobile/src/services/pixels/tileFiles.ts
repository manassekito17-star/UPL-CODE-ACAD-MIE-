import type { SkImage } from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';

import { ASSETS_FOLDER } from '../projects/assetPaths';

let counter = 0;

/**
 * Enregistre une tuile de calque de pixels (PNG) dans le dossier des images
 * de l'application (Android, iOS) et renvoie son URI. Les fichiers sont
 * immuables : une retouche crée un nouveau fichier, l'historique garde
 * l'ancien ; le nettoyage au démarrage retire ceux que plus rien n'utilise.
 */
export function saveTileFile(image: SkImage): string {
  const dir = new Directory(Paths.document, ASSETS_FOLDER);
  if (!dir.exists) dir.create({ intermediates: true });
  counter += 1;
  const file = new File(dir, `tile-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 8)}.png`);
  file.write(image.encodeToBytes());
  return file.uri;
}
