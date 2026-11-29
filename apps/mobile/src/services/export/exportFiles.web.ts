import type { ExportResult } from '@/engine/renderer';

/**
 * Nom proposé au navigateur : sans accents. Certains navigateurs ignorent un
 * nom de téléchargement non ASCII et enregistrent alors « download ».
 */
export function downloadName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '_');
}

/** Sur le web (aperçu), l'image est téléchargée par le navigateur. */
export const exportTargets = { share: true, folder: false } as const;

export async function shareExport(result: ExportResult): Promise<void> {
  const blob = new Blob([result.bytes as BlobPart], { type: result.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = downloadName(result.fileName);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function saveExportToFolder(_result: ExportResult): Promise<string | null> {
  throw new Error('Non disponible sur le web.');
}

/** Télécharge un fichier produit par un export par lot (tranches, calques, sélection, PDF). */
export async function shareFile(result: { bytes: Uint8Array; fileName: string; mimeType: string }): Promise<void> {
  const blob = new Blob([result.bytes as BlobPart], { type: result.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = downloadName(result.fileName);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
