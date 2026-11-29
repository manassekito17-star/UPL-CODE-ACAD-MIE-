import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText, DialogFrame, Icon, TextField } from '@/components/ui';
import type { AdjustKind, AdjustParams, FilterKind, FilterParams } from '@/engine/adjust';
import type { GraphicDocument } from '@/engine/documents';
import { findLayer, normalizeHexColor, type LayerEffects } from '@/engine/layers';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { colors, spacing } from '@/theme';

import { useDocumentTools } from './useDocumentTools';

const parse = (text: string) => Number(text.replace(',', '.').trim() || 'NaN');

interface Field {
  key: string;
  label: string;
  min: number;
  max: number;
  initial: number;
  suffix?: string;
}

const f = (key: string, label: string, min: number, max: number, initial: number, suffix?: string): Field => ({ key, label, min, max, initial, suffix });

/** Image › Réglages : nom et champs de chaque réglage appliqué aux pixels. */
export const ADJUST_DEFS: Record<AdjustKind, { label: string; hint?: string; fields: Field[] }> = {
  'brightness-contrast': { label: 'Luminosité/Contraste', fields: [f('brightness', 'Luminosité', -150, 150, 0), f('contrast', 'Contraste', -50, 100, 0)] },
  levels: {
    label: 'Niveaux',
    fields: [f('inBlack', 'Entrée : noir', 0, 253, 0), f('gamma', 'Gamma', 0.1, 9.99, 1), f('inWhite', 'Entrée : blanc', 2, 255, 255), f('outBlack', 'Sortie : noir', 0, 255, 0), f('outWhite', 'Sortie : blanc', 0, 255, 255)],
  },
  curves: {
    label: 'Courbes',
    hint: 'Trois points de la courbe (entrée → sortie, de 0 à 255) ; la courbe passe par eux sans dépasser.',
    fields: [f('in1', 'Point 1 : entrée', 0, 255, 64), f('out1', 'Point 1 : sortie', 0, 255, 64), f('in2', 'Point 2 : entrée', 0, 255, 128), f('out2', 'Point 2 : sortie', 0, 255, 128), f('in3', 'Point 3 : entrée', 0, 255, 192), f('out3', 'Point 3 : sortie', 0, 255, 192)],
  },
  exposure: { label: 'Exposition', fields: [f('exposure', 'Exposition', -5, 5, 0, 'IL')] },
  vibrance: { label: 'Vibrance', fields: [f('vibrance', 'Vibrance', -100, 100, 0), f('saturation', 'Saturation', -100, 100, 0)] },
  'hue-saturation': { label: 'Teinte/Saturation', fields: [f('hue', 'Teinte', -180, 180, 0, '°'), f('saturation', 'Saturation', -100, 100, 0), f('lightness', 'Luminosité', -100, 100, 0)] },
  'color-balance': {
    label: 'Balance des couleurs',
    hint: 'Tons moyens.',
    fields: [f('cyanRed', 'Cyan ↔ Rouge', -100, 100, 0), f('magentaGreen', 'Magenta ↔ Vert', -100, 100, 0), f('yellowBlue', 'Jaune ↔ Bleu', -100, 100, 0)],
  },
  'black-white': { label: 'Noir et blanc', fields: [] },
  'photo-filter': { label: 'Filtre photo', hint: 'Couleur : celle de premier plan.', fields: [f('density', 'Densité', 1, 100, 25, '%')] },
  'channel-mixer': {
    label: 'Mélangeur de couches',
    fields: [
      f('rr', 'Rouge ← R', -200, 200, 100, '%'),
      f('rg', 'Rouge ← V', -200, 200, 0, '%'),
      f('rb', 'Rouge ← B', -200, 200, 0, '%'),
      f('gr', 'Vert ← R', -200, 200, 0, '%'),
      f('gg', 'Vert ← V', -200, 200, 100, '%'),
      f('gb', 'Vert ← B', -200, 200, 0, '%'),
      f('br', 'Bleu ← R', -200, 200, 0, '%'),
      f('bg', 'Bleu ← V', -200, 200, 0, '%'),
      f('bb', 'Bleu ← B', -200, 200, 100, '%'),
    ],
  },
  invert: { label: 'Négatif', fields: [] },
  posterize: { label: 'Postériser', fields: [f('levels', 'Niveaux', 2, 255, 4)] },
  threshold: { label: 'Seuil', fields: [f('threshold', 'Seuil', 1, 255, 128)] },
  'gradient-map': { label: 'Courbe de transfert de dégradé', hint: 'Des ombres (premier plan) aux hautes lumières (arrière-plan).', fields: [] },
  desaturate: { label: 'Désaturation', fields: [] },
  equalize: { label: 'Égaliser', fields: [] },
};

export const FILTER_DEFS: Record<FilterKind, { label: string; fields: Field[] }> = {
  'gaussian-blur': { label: 'Flou gaussien', fields: [f('radius', 'Rayon', 1, 100, 4, 'px')] },
  'motion-blur': { label: 'Flou directionnel', fields: [f('angle', 'Angle', -180, 180, 0, '°'), f('distance', 'Distance', 1, 200, 10, 'px')] },
  'unsharp-mask': { label: 'Accentuation', fields: [f('amount', 'Gain', 1, 500, 100, '%'), f('radius', 'Rayon', 1, 50, 2, 'px')] },
  'reduce-noise': { label: 'Réduction du bruit', fields: [] },
  'add-noise': { label: 'Ajout de bruit', fields: [f('amount', 'Quantité', 1, 100, 10, '%')] },
  mosaic: { label: 'Mosaïque', fields: [f('cell', 'Taille des cellules', 2, 200, 10, 'px')] },
  emboss: { label: 'Estampage', fields: [] },
  'find-edges': { label: 'Contours', fields: [] },
};

function FieldsBody({
  title,
  hint,
  fields,
  onSubmit,
  onClose,
  testID,
}: {
  title: string;
  hint?: string;
  fields: Field[];
  onSubmit: (values: Record<string, number>) => void;
  onClose: () => void;
  testID: string;
}) {
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(fields.map((x) => [x.key, String(x.initial)])));
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const out: Record<string, number> = {};
    for (const x of fields) {
      const v = parse(values[x.key] ?? '');
      if (!(v >= x.min && v <= x.max)) {
        setError(`${x.label} : entre ${x.min} et ${x.max}.`);
        return;
      }
      out[x.key] = v;
    }
    onSubmit(out);
    onClose();
  };
  return (
    <DialogFrame title={title} confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID={testID}>
      <AppText variant="caption" tone="secondary">
        {hint ? `${hint} ` : ''}Calque de pixels actif, dans la sélection s’il y en a une.
      </AppText>
      <ScrollView style={styles.scroll}>
        <View style={styles.grid}>
          {fields.map((x) => (
            <View key={x.key} style={styles.cell}>
              <TextField
                label={x.label}
                suffix={x.suffix}
                value={values[x.key] ?? ''}
                onChangeText={(t) => setValues((v) => ({ ...v, [x.key]: t }))}
                keyboardType="numbers-and-punctuation"
                selectTextOnFocus
                testID={`${testID}-${x.key}`}
              />
            </View>
          ))}
        </View>
      </ScrollView>
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
    </DialogFrame>
  );
}

export function toAdjustParams(kind: AdjustKind, v: Record<string, number>, foreground: string, background: string): AdjustParams {
  switch (kind) {
    case 'curves':
      return {
        points: [
          [0, 0],
          [v.in1 ?? 64, v.out1 ?? 64],
          [v.in2 ?? 128, v.out2 ?? 128],
          [v.in3 ?? 192, v.out3 ?? 192],
          [255, 255],
        ],
      };
    case 'photo-filter':
      return { color: foreground, density: v.density };
    case 'channel-mixer':
      return { mixer: ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'].map((k) => v[k] ?? 0) as AdjustParams['mixer'] };
    case 'gradient-map':
      return { from: foreground, to: background };
    default:
      return v as AdjustParams;
  }
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} accessibilityLabel={label} onPress={() => onChange(!value)} style={styles.toggle}>
      <Icon name={value ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={colors.textPrimary} />
      <AppText>{label}</AppText>
    </Pressable>
  );
}

/** Calque › Style de calque… : ombre portée, lueur externe, contour, incrustation de couleur. */
function LayerStyleBody({ document, layerId, onClose }: { document: GraphicDocument; layerId: string; onClose: () => void }) {
  const tools = useDocumentTools(document.id);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const current = findLayer(document, layerId)?.effects ?? {};
  const [blur, setBlur] = useState({ on: !!current.blur?.enabled, radius: String(current.blur?.radius ?? 8) });
  const [on, setOn] = useState({
    shadow: !!current.dropShadow?.enabled,
    glow: !!current.outerGlow?.enabled,
    stroke: !!current.stroke?.enabled,
    overlay: !!current.colorOverlay?.enabled,
  });
  const [v, setV] = useState<Record<string, string>>({
    shadowColor: current.dropShadow?.color ?? '#000000',
    shadowOpacity: String(Math.round((current.dropShadow?.opacity ?? 0.75) * 100)),
    shadowAngle: String(current.dropShadow?.angle ?? 120),
    shadowDistance: String(current.dropShadow?.distance ?? 10),
    shadowSize: String(current.dropShadow?.size ?? 10),
    glowColor: current.outerGlow?.color ?? '#FFF3A0',
    glowOpacity: String(Math.round((current.outerGlow?.opacity ?? 0.75) * 100)),
    glowSize: String(current.outerGlow?.size ?? 15),
    strokeColor: current.stroke?.color ?? foreground,
    strokeSize: String(current.stroke?.size ?? 3),
    overlayColor: current.colorOverlay?.color ?? foreground,
    overlayOpacity: String(Math.round((current.colorOverlay?.opacity ?? 1) * 100)),
  });
  const [error, setError] = useState<string | undefined>(undefined);
  const field = (key: string, label: string, suffix?: string) => (
    <View style={styles.cell} key={key}>
      <TextField label={label} suffix={suffix} value={v[key] ?? ''} onChangeText={(t) => setV((o) => ({ ...o, [key]: t }))} selectTextOnFocus testID={`fx-${key}`} />
    </View>
  );
  const submit = () => {
    const num = (key: string, min: number, max: number) => {
      const n = parse(key === 'blurRadius' ? blur.radius : (v[key] ?? ''));
      if (!(n >= min && n <= max)) throw new Error(`Valeur hors limites (${min} à ${max}).`);
      return n;
    };
    const col = (key: string) => {
      const c = normalizeHexColor(v[key] ?? '');
      if (!c) throw new Error('Couleur : format #RRVVBB.');
      return c;
    };
    try {
      const fx: LayerEffects = {
        dropShadow: { enabled: on.shadow, color: col('shadowColor'), opacity: num('shadowOpacity', 0, 100) / 100, angle: num('shadowAngle', -360, 360), distance: num('shadowDistance', 0, 1000), size: num('shadowSize', 0, 250) },
        outerGlow: { enabled: on.glow, color: col('glowColor'), opacity: num('glowOpacity', 0, 100) / 100, size: num('glowSize', 0, 250) },
        stroke: { enabled: on.stroke, color: col('strokeColor'), size: num('strokeSize', 0, 250) },
        colorOverlay: { enabled: on.overlay, color: col('overlayColor'), opacity: num('overlayOpacity', 0, 100) / 100 },
      };
      fx.blur = { enabled: blur.on, radius: num('blurRadius', 0, 250) };
      const any = on.shadow || on.glow || on.stroke || on.overlay || blur.on;
      if (tools.pixels.setEffects(layerId, any ? fx : null)) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <DialogFrame title="Style de calque" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="layer-style-dialog">
      <ScrollView style={styles.scroll}>
        <Toggle label="Flou dynamique (filtre non destructif)" value={blur.on} onChange={(x) => setBlur((b) => ({ ...b, on: x }))} />
        {blur.on ? (
          <View style={styles.grid}>
            <View style={styles.cell}>
              <TextField label="Rayon" suffix="px" value={blur.radius} onChangeText={(t) => setBlur((b) => ({ ...b, radius: t }))} selectTextOnFocus testID="fx-blurRadius" />
            </View>
          </View>
        ) : null}
        <Toggle label="Ombre portée" value={on.shadow} onChange={(x) => setOn((o) => ({ ...o, shadow: x }))} />
        {on.shadow ? (
          <View style={styles.grid}>
            {[field('shadowColor', 'Couleur'), field('shadowOpacity', 'Opacité', '%'), field('shadowAngle', 'Angle', '°'), field('shadowDistance', 'Distance', 'px'), field('shadowSize', 'Taille', 'px')]}
          </View>
        ) : null}
        <Toggle label="Lueur externe" value={on.glow} onChange={(x) => setOn((o) => ({ ...o, glow: x }))} />
        {on.glow ? <View style={styles.grid}>{[field('glowColor', 'Couleur'), field('glowOpacity', 'Opacité', '%'), field('glowSize', 'Taille', 'px')]}</View> : null}
        <Toggle label="Contour" value={on.stroke} onChange={(x) => setOn((o) => ({ ...o, stroke: x }))} />
        {on.stroke ? <View style={styles.grid}>{[field('strokeColor', 'Couleur'), field('strokeSize', 'Taille', 'px')]}</View> : null}
        <Toggle label="Incrustation couleur" value={on.overlay} onChange={(x) => setOn((o) => ({ ...o, overlay: x }))} />
        {on.overlay ? <View style={styles.grid}>{[field('overlayColor', 'Couleur'), field('overlayOpacity', 'Opacité', '%')]}</View> : null}
      </ScrollView>
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
    </DialogFrame>
  );
}

/** Boîtes des réglages, des filtres et du style de calque. */
export function EffectDialogs({ document }: { document: GraphicDocument }) {
  const dialog = useWorkspaceStore((s) => s.documentDialog);
  const kind = useWorkspaceStore((s) => s.adjustKind);
  const setDialog = useWorkspaceStore((s) => s.setDocumentDialog);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const background = useWorkspaceStore((s) => s.background);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const tools = useDocumentTools(document.id);
  const close = () => setDialog(null);
  const adjust = dialog === 'adjust' && kind && kind in ADJUST_DEFS ? (kind as AdjustKind) : null;
  const filter = dialog === 'filter' && kind && kind in FILTER_DEFS ? (kind as FilterKind) : null;
  return (
    <>
      <Modal visible={!!adjust} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        {adjust ? (
          <FieldsBody
            title={ADJUST_DEFS[adjust].label}
            hint={ADJUST_DEFS[adjust].hint}
            fields={ADJUST_DEFS[adjust].fields}
            onSubmit={(vals) => tools.pixels.adjust(adjust, toAdjustParams(adjust, vals, foreground, background), ADJUST_DEFS[adjust].label)}
            onClose={close}
            testID="adjust-dialog"
          />
        ) : null}
      </Modal>
      <Modal visible={!!filter} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        {filter ? (
          <FieldsBody
            title={FILTER_DEFS[filter].label}
            fields={FILTER_DEFS[filter].fields}
            onSubmit={(vals) => tools.pixels.filter(filter, { ...(vals as FilterParams), seed: Date.now() % 100000 }, FILTER_DEFS[filter].label)}
            onClose={close}
            testID="filter-dialog"
          />
        ) : null}
      </Modal>
      <Modal visible={dialog === 'layerStyle' && !!selectedId} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        {dialog === 'layerStyle' && selectedId ? <LayerStyleBody document={document} layerId={selectedId} onClose={close} /> : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 420 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: { width: 140 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 },
  error: { color: colors.danger },
});
