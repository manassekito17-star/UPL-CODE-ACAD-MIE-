import { Skia, loadData, type SkImage, type SkTypeface, type SkTypefaceFontProvider } from '@shopify/react-native-skia';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Layer } from '@/engine/layers';
import { NO_RESOURCES, TEXT_FONT_FAMILY, typefaceKey, type RenderResources } from '@/engine/renderer';

import { pinnedImages, producedImages, setCurrentResources } from './tileCache';

/**
 * Ressources de rendu de l'éditeur : la police embarquée (Inter, licence
 * OFL) et les images du document décodées par Skia. Le canvas
 * et l'export (M4) utilisent exactement les mêmes.
 */
const RenderResourcesContext = createContext<RenderResources>(NO_RESOURCES);

export function useRenderResources(): RenderResources {
  return useContext(RenderResourcesContext);
}

/** Polices embarquées (licence OFL) : famille, graisse, italique, fichier. */
const FONT_FILES: readonly [string, number, boolean, number][] = [
  [TEXT_FONT_FAMILY, 400, false, require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf')],
  [TEXT_FONT_FAMILY, 700, false, require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf')],
  [TEXT_FONT_FAMILY, 400, true, require('@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf')],
  [TEXT_FONT_FAMILY, 700, true, require('@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf')],
  ['Playfair Display', 400, false, require('@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf')],
  ['Playfair Display', 700, false, require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf')],
  ['Playfair Display', 400, true, require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf')],
  ['Roboto Mono', 400, false, require('@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf')],
  ['Roboto Mono', 700, false, require('@expo-google-fonts/roboto-mono/700Bold/RobotoMono_700Bold.ttf')],
  ['Pacifico', 400, false, require('@expo-google-fonts/pacifico/400Regular/Pacifico_400Regular.ttf')],
];

interface LoadedFonts {
  provider: SkTypefaceFontProvider;
  typefaces: ReadonlyMap<string, SkTypeface>;
}

/** Charge les polices une fois (fournisseur pour les paragraphes, et chaque police pour les contours). */
function useFontSet(): LoadedFonts | null {
  const [loaded, setLoaded] = useState<LoadedFonts | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      FONT_FILES.map(([family, weight, italic, source]) =>
        loadData(source, (data) => Skia.Typeface.MakeFreeTypeFaceFromData(data)).then((tf) => [family, weight, italic, tf] as const),
      ),
    ).then((faces) => {
      // Aucune police lisible : pas de fournisseur (le texte attend, comme avant le chargement).
      if (cancelled || faces.every(([, , , tf]) => !tf)) return;
      const provider = Skia.TypefaceFontProvider.Make();
      const typefaces = new Map<string, SkTypeface>();
      for (const [family, weight, italic, tf] of faces) {
        if (!tf) continue;
        provider.registerFont(tf, family);
        typefaces.set(typefaceKey(family, weight, italic), tf);
      }
      setLoaded({ provider, typefaces });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return loaded;
}

/**
 * Décode les images des calques. Chaque fichier n'est décodé qu'une fois ;
 * les images qui ne sont plus utilisées sortent du cache (le ramasse-miettes
 * libère alors leur mémoire native).
 */
function useDecodedImages(layers: readonly Layer[]): ReadonlyMap<string, SkImage> {
  const uris = useMemo(
    // Copies de travail des images et tuiles des calques de pixels (pas les originaux, jamais affichés).
    () =>
      [
        ...new Set(
          layers.flatMap((l) => [
            ...(l.type === 'image' ? [l.asset.uri] : l.type === 'pixel' ? Object.values(l.tiles) : []),
            ...(l.mask ? Object.values(l.mask.tiles) : []),
          ]),
        ),
      ]
        .sort()
        .join('\n'),
    [layers],
  );
  const [images, setImages] = useState<ReadonlyMap<string, SkImage>>(new Map());
  const cache = useRef(new Map<string, SkImage>());

  useEffect(() => {
    let cancelled = false;
    const wanted = uris === '' ? [] : uris.split('\n');
    const wantedSet = new Set(wanted);
    for (const uri of [...cache.current.keys()]) {
      if (!wantedSet.has(uri)) cache.current.delete(uri);
    }
    for (const uri of [...producedImages.keys()]) {
      if (!wantedSet.has(uri) && !pinnedImages.has(uri)) producedImages.delete(uri);
    }
    for (const uri of wanted) {
      const made = producedImages.get(uri);
      if (made) cache.current.set(uri, made);
    }
    const missing = wanted.filter((uri) => !cache.current.has(uri));
    const decode = async (uri: string): Promise<[string, SkImage | null]> => {
      try {
        const data = await Skia.Data.fromURI(uri);
        return [uri, Skia.Image.MakeImageFromEncoded(data)];
      } catch {
        return [uri, null];
      }
    };
    // Publication asynchrone (jamais de mise à jour d'état synchrone dans un effet).
    Promise.all(missing.map(decode)).then((decoded) => {
      if (cancelled) return;
      for (const [uri, image] of decoded) if (image) cache.current.set(uri, image);
      setImages(new Map(cache.current));
    });
    return () => {
      cancelled = true;
    };
  }, [uris]);

  // Images produites à l'instant : visibles dès ce rendu, sans attendre le décodage.
  return useMemo(() => {
    const wanted = uris === '' ? [] : uris.split('\n');
    if (wanted.every((u) => images.has(u) || !producedImages.has(u))) return images;
    const merged = new Map(images);
    for (const u of wanted) {
      const made = producedImages.get(u);
      if (made && !merged.has(u)) merged.set(u, made);
    }
    return merged;
  }, [images, uris]);
}

export function RenderResourcesProvider({ layers, children }: { layers: readonly Layer[]; children: ReactNode }) {
  const fontSet = useFontSet();
  const images = useDecodedImages(layers);
  const value = useMemo<RenderResources>(() => ({ fonts: fontSet?.provider ?? null, typefaces: fontSet?.typefaces, images }), [fontSet, images]);
  useEffect(() => setCurrentResources(value), [value]);
  return <RenderResourcesContext.Provider value={value}>{children}</RenderResourcesContext.Provider>;
}
