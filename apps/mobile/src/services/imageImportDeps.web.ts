import { createLocalId } from '@/utils/id';

import type { ImportDeps } from './imageImport';

/**
 * Aperçu web : pas de dossier de l'application. L'original et la copie de
 * travail sont gardés en URI `data:` dans le document (stockage du
 * navigateur, donc limité à quelques Mo par projet). La copie de travail est
 * décodée et réencodée par le navigateur (canvas), réduite si besoin.
 */

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Lecture impossible.'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible.'));
    img.src = uri;
  });
}

export const nativeImportDeps: ImportDeps = {
  newId: () => createLocalId('img'),
  copyOriginal: async (sourceUri) => blobToDataUri(await (await fetch(sourceUri)).blob()),
  makeWorkingCopy: async (sourceUri, plan) => {
    const img = await loadImage(sourceUri);
    const canvas = document.createElement('canvas');
    canvas.width = plan.width;
    canvas.height = plan.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible.');
    ctx.drawImage(img, 0, 0, plan.width, plan.height);
    const uri = plan.format === 'png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
    return { uri, width: plan.width, height: plan.height };
  },
  remove: () => undefined,
};
