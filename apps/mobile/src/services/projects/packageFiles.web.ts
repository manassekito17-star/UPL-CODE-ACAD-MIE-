/**
 * Sur le web (aperçu) : téléchargement à l'enregistrement, sélecteur de
 * fichier du navigateur à l'ouverture. Les images sont des URI `data:`
 * (voir services/imageImportDeps.web.ts) : lues et écrites sans fichier.
 */

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export const packageFiles = {
  readAsset(uri: string): Uint8Array {
    const match = /^data:[^;,]*;base64,(.*)$/.exec(uri);
    if (!match) throw new Error('Image introuvable dans cet aperçu web.');
    const binary = atob(match[1] as string);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  },
  writeAsset(packagePath: string, bytes: Uint8Array): string {
    // URI durable (une URL blob: ne survivrait pas au rechargement de la page).
    const ext = /\.([a-z0-9]+)$/i.exec(packagePath)?.[1]?.toLowerCase() ?? '';
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${MIME[ext] ?? 'application/octet-stream'};base64,${btoa(binary)}`;
  },
  async saveToFolder(fileName: string, bytes: Uint8Array): Promise<{ uri: string; name: string } | null> {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { uri: `download:${fileName}`, name: fileName };
  },
  async overwrite(uri: string, bytes: Uint8Array): Promise<void> {
    await packageFiles.saveToFolder(uri.replace(/^download:/, ''), bytes);
  },
  pick(): Promise<{ uri: string; name: string; bytes: Uint8Array } | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.zdesign';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return resolve(null);
        resolve({ uri: `upload:${f.name}`, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      };
      input.click();
    });
  },
};
