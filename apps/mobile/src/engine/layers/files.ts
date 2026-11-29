import type { Layer } from './types';

/**
 * Fichiers référencés par un calque : copie de travail et original d'une
 * image importée, tuiles d'un calque de pixels. Seul point qui connaît la
 * place des fichiers dans le modèle (enregistrement, archive .zdesign,
 * nettoyage, rattachement des chemins).
 */
export function layerFiles(layer: Layer): string[] {
  const mask = layer.mask ? Object.values(layer.mask.tiles) : [];
  if (layer.type === 'image') return [layer.asset.uri, layer.asset.originalUri, ...mask];
  if (layer.type === 'pixel') return [...Object.values(layer.tiles), ...mask];
  return mask;
}

/** Applique `map` à chaque fichier du calque ; renvoie le même calque si rien ne change. */
export function mapLayerFiles(input: Layer, map: (uri: string) => string): Layer {
  let layer = input;
  if (layer.mask) {
    let changed = false;
    const tiles: Record<string, string> = {};
    for (const [key, uri] of Object.entries(layer.mask.tiles)) {
      tiles[key] = map(uri);
      if (tiles[key] !== uri) changed = true;
    }
    if (changed) layer = { ...layer, mask: { ...layer.mask, tiles } };
  }
  return mapContentFiles(layer, map);
}

function mapContentFiles(layer: Layer, map: (uri: string) => string): Layer {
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
