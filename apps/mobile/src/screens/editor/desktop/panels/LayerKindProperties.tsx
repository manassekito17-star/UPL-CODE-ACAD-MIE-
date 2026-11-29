import { StyleSheet, View } from 'react-native';

import type { GraphicDocument } from '@/engine/documents';
import {
  ADJUSTMENT_NAMES,
  ADJUSTMENT_RANGES,
  GRADIENT_SCALE_RANGE,
  PIXEL_TILE_SIZE,
  descendantIds,
  isEffectivelyLocked,
  type GradientKind,
  type GradientStop,
  type Layer,
} from '@/engine/layers';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { formatDimensions } from '@/features/projects/labels';
import { WCheckbox, WIconButton, WNumberField, WSelect, WText } from '@/components/workspace/ui';

import { ColorRow, Info, Section } from './propertyParts';

const GRADIENT_KINDS: Record<GradientKind, string> = {
  linear: 'Linéaire',
  radial: 'Radial',
  angle: 'Angulaire',
  reflected: 'Réfléchi',
  diamond: 'Losange',
};

const PARAM_LABELS: Record<keyof typeof ADJUSTMENT_RANGES, { label: string; suffix?: string; decimals?: number }> = {
  brightness: { label: 'Luminosité' },
  contrast: { label: 'Contraste' },
  hue: { label: 'Teinte', suffix: '°' },
  saturation: { label: 'Saturation' },
  lightness: { label: 'Luminosité' },
  exposure: { label: 'Exposition', suffix: 'IL', decimals: 2 },
  offset: { label: 'Décalage', decimals: 2 },
  inBlack: { label: 'Entrée : noir' },
  inWhite: { label: 'Entrée : blanc' },
  outBlack: { label: 'Sortie : noir' },
  outWhite: { label: 'Sortie : blanc' },
  rr: { label: 'Rouge ← R', suffix: '%' },
  rg: { label: 'Rouge ← V', suffix: '%' },
  rb: { label: 'Rouge ← B', suffix: '%' },
  gr: { label: 'Vert ← R', suffix: '%' },
  gg: { label: 'Vert ← V', suffix: '%' },
  gb: { label: 'Vert ← B', suffix: '%' },
  br: { label: 'Bleu ← R', suffix: '%' },
  bg: { label: 'Bleu ← V', suffix: '%' },
  bb: { label: 'Bleu ← B', suffix: '%' },
  filterR: { label: 'Filtre R' },
  filterG: { label: 'Filtre V' },
  filterB: { label: 'Filtre B' },
  density: { label: 'Densité', suffix: '%' },
  cyanRed: { label: 'Cyan ↔ Rouge' },
  magentaGreen: { label: 'Magenta ↔ Vert' },
  yellowBlue: { label: 'Jaune ↔ Bleu' },
};

/**
 * Propriétés propres aux calques de couleur unie, de dégradé, de réglage,
 * aux groupes et aux calques de pixels (tablette et téléphone).
 */
export function LayerKindProperties({ document, layer }: { document: GraphicDocument; layer: Layer }) {
  const actions = useLayerActions(document.id);
  const editable = !isEffectivelyLocked(document, layer.id) && !layer.locks.pixels;

  if (layer.type === 'fill') {
    return (
      <Section title="Couleur unie">
        <ColorRow label="Couleur" value={layer.color} editable={editable} onCommit={(color) => actions.setStyle(layer.id, { color })} testID="prop-fill-color" />
      </Section>
    );
  }

  if (layer.type === 'gradient') {
    const g = layer.gradient;
    const setStop = (index: number, patch: Partial<GradientStop>) =>
      actions.setGradient(layer.id, { stops: g.stops.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
    return (
      <Section title="Dégradé">
        <View style={styles.row}>
          <WSelect
            label="Type de dégradé"
            value={GRADIENT_KINDS[g.kind]}
            width={120}
            testID="prop-gradient-kind"
            entries={(Object.keys(GRADIENT_KINDS) as GradientKind[]).map((kind) => ({
              type: 'item',
              label: GRADIENT_KINDS[kind],
              checked: g.kind === kind,
              disabled: !editable,
              onPress: () => actions.setGradient(layer.id, { kind }),
            }))}
          />
          <WCheckbox label="Inverser" checked={g.reverse} disabled={!editable} onChange={(reverse) => actions.setGradient(layer.id, { reverse })} testID="prop-gradient-reverse" />
        </View>
        <View style={styles.row}>
          <WNumberField label="Angle" value={g.angle} suffix="°" editable={editable} onCommit={(angle) => actions.setGradient(layer.id, { angle })} testID="prop-gradient-angle" />
          <WNumberField
            label="Échelle"
            value={g.scale}
            suffix="%"
            editable={editable}
            onCommit={(scale) =>
              scale < GRADIENT_SCALE_RANGE.min || scale > GRADIENT_SCALE_RANGE.max
                ? `Entre ${GRADIENT_SCALE_RANGE.min} et ${GRADIENT_SCALE_RANGE.max} %.`
                : actions.setGradient(layer.id, { scale })
            }
            testID="prop-gradient-scale"
          />
        </View>
        <WText dim style={styles.small}>
          Points de couleur
        </WText>
        {g.stops.map((stop, i) => (
          <View key={i} style={styles.stop} testID={`prop-gradient-stop-${i}`}>
            <ColorRow label={`Point ${i + 1}`} value={stop.color} editable={editable} onCommit={(color) => setStop(i, { color })} testID={`prop-gradient-stop-${i}-color`} />
            <View style={styles.row}>
              <WNumberField
                label="Position"
                value={stop.offset * 100}
                suffix="%"
                width={56}
                editable={editable}
                onCommit={(p) => (p < 0 || p > 100 ? 'Entre 0 et 100 %.' : setStop(i, { offset: p / 100 }))}
                testID={`prop-gradient-stop-${i}-offset`}
              />
              <WNumberField
                label="Opacité"
                value={stop.opacity * 100}
                suffix="%"
                width={56}
                editable={editable}
                onCommit={(p) => (p < 0 || p > 100 ? 'Entre 0 et 100 %.' : setStop(i, { opacity: p / 100 }))}
                testID={`prop-gradient-stop-${i}-opacity`}
              />
              <WIconButton
                icon="minus-circle-outline"
                label={`Supprimer le point ${i + 1}`}
                size={15}
                disabled={!editable || g.stops.length <= 2}
                onPress={() => actions.setGradient(layer.id, { stops: g.stops.filter((_, j) => j !== i) })}
              />
            </View>
          </View>
        ))}
        <WIconButton
          icon="plus-circle-outline"
          label="Ajouter un point de couleur"
          size={16}
          disabled={!editable || g.stops.length >= 16}
          onPress={() => {
            // Nouveau point au milieu du plus grand intervalle, de la couleur de son voisin de gauche.
            let at = 0;
            for (let i = 1; i < g.stops.length - 1; i += 1) {
              if ((g.stops[i + 1]!.offset - g.stops[i]!.offset) > (g.stops[at + 1]!.offset - g.stops[at]!.offset)) at = i;
            }
            const a = g.stops[at]!;
            const b = g.stops[at + 1]!;
            actions.setGradient(layer.id, { stops: [...g.stops, { offset: (a.offset + b.offset) / 2, color: a.color, opacity: (a.opacity + b.opacity) / 2 }] });
          }}
          testID="prop-gradient-add-stop"
        />
      </Section>
    );
  }

  if (layer.type === 'adjustment') {
    const a = layer.adjustment;
    const params = (Object.keys(a) as string[]).filter((k): k is keyof typeof ADJUSTMENT_RANGES => k in ADJUSTMENT_RANGES);
    return (
      <Section title={ADJUSTMENT_NAMES[a.kind]}>
        {params.length === 0 ? (
          <WText dim style={styles.small}>
            Réglage sans paramètre. Masquez le calque pour le désactiver, baissez son opacité pour le doser.
          </WText>
        ) : null}
        {params.map((key) => {
          const [min, max] = ADJUSTMENT_RANGES[key];
          const meta = PARAM_LABELS[key];
          const value = (a as unknown as Record<string, number>)[key] ?? 0;
          return (
            <WNumberField
              key={key}
              label={meta.label}
              value={value}
              suffix={meta.suffix}
              decimals={meta.decimals ?? 0}
              width={68}
              editable={editable}
              hint={`De ${min} à ${max}`}
              onCommit={(v) => (v < min || v > max ? `Entre ${min} et ${max}.` : actions.setAdjustment(layer.id, { [key]: v }))}
              testID={`prop-adjust-${key}`}
            />
          );
        })}
        <WText dim style={styles.small}>
          Non destructif : agit sur les calques dessous sans modifier leurs pixels.
        </WText>
      </Section>
    );
  }

  if (layer.type === 'group') {
    return (
      <Section title="Groupe">
        <Info label="Calques" value={String(descendantIds(document, layer.id).length)} />
        <WText dim style={styles.small}>
          {layer.blendMode === 'pass-through'
            ? 'Transfert : les calques du groupe se composent avec ce qui est dessous.'
            : 'Groupe isolé : ses calques se composent entre eux, puis le groupe avec ce qui est dessous.'}
        </WText>
      </Section>
    );
  }

  if (layer.type === 'pixel') {
    const total = Math.ceil(layer.pixelWidth / PIXEL_TILE_SIZE) * Math.ceil(layer.pixelHeight / PIXEL_TILE_SIZE);
    return (
      <Section title="Pixels">
        <Info label="Image" value={formatDimensions(layer.pixelWidth, layer.pixelHeight)} />
        <Info label="Tuiles peintes" value={`${Object.keys(layer.tiles).length} / ${total}`} />
        <WText dim style={styles.small}>
          Pinceaux, gomme et remplissages : phase 4.
        </WText>
      </Section>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  stop: { gap: 2, paddingVertical: 2 },
  small: { fontSize: 11 },
});
