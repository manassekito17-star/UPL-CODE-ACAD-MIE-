/** Pas de fichiers d'images sur le web : les images sont des URI `data:` dans le document. */
export const assetFiles = {
  directoryUri: (): string => 'web://assets/',
  list: (): string[] => [],
  remove: (_uris: readonly string[]): void => undefined,
};
