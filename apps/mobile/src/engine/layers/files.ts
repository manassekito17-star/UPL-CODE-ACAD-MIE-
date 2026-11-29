import type { Layer } from './types';

/**
 * Fichiers référencés par un calque : copie de travail et original d'une
 * image importée, tuiles d'un calque de pixels. Seul point qui connaît la
 * place des fichiers dans le modèle (enregistrement, archive .zdesign,
 * nettoyage, rattachement des chemins).
 */
export function layerFiles(layer: Layer): string[] {
  if (layer.type === 'image') return [layer.asset.uri, layer.asset.originalUri];
  if (layer.type === 'pixel') return Object.values(layer.tiles);
  return [];
}

/** Applique `map` à chaque fichier du calque ; renvoie le même calque si rien ne change. */
export function mapLayerFiles(layer: Layer, map: (uri: string) => string): Layer {
  if (layer.type === 'image') {
    const uri = map(layer.asset.uri);
    const originalUri = map(layer.asset.originalUri);
    return uri === layer.asset.uri && originalUri === layer.asset.originalUri ? layer : { ...layer, asset: { ...layer.asset, uri, originalUri } };
  }
  if (layer.type === 'pixel') {
    let changed = false;
    const tiles: Record<string, string> = {};
    for (const [key, uri] of Object.entries(layer.tiles)) {
      tiles[key] = map(uri);
      if (tiles[key] !== uri) changed = true;
    }
    return changed ? { ...layer, tiles } : layer;
  }
  return layer;
}
