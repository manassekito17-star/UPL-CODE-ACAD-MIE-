import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { createLocalId } from '@/utils/id';

import type { ImportDeps } from './imageImport';

// ---------------------------------------------------------------------------
// Implémentation native (expo-file-system, expo-image-manipulator)
// ---------------------------------------------------------------------------

/** Dossier des images importées (voir services/projects/assetPaths). */
function assetsDirectory(): Directory {
  const dir = new Directory(Paths.document, 'assets');
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export const nativeImportDeps: ImportDeps = {
  newId: () => createLocalId('img'),
  copyOriginal: async (sourceUri, baseName) => {
    const destination = new File(assetsDirectory(), baseName);
    await new File(sourceUri).copy(destination);
    return destination.uri;
  },
  makeWorkingCopy: async (sourceUri, plan, baseName) => {
    const context = ImageManipulator.manipulate(sourceUri);
    if (plan.resized) context.resize({ width: plan.width, height: plan.height });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: plan.format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG,
      compress: plan.format === 'png' ? 1 : 0.92,
    });
    // Le résultat est écrit dans le cache : on le déplace dans le dossier de l'application.
    const destination = new File(assetsDirectory(), `${baseName}.${plan.format === 'png' ? 'png' : 'jpg'}`);
    await new File(saved.uri).move(destination);
    return { uri: destination.uri, width: saved.width, height: saved.height };
  },
  remove: (uri) => {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Nettoyage au mieux : un fichier orphelin est supprimé au prochain démarrage.
    }
  },
};
