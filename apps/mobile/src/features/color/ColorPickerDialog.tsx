import { Canvas, LinearGradient, Rect, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { AppText, Button } from '@/components/ui';
import { normalizeHexColor } from '@/engine/layers';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { colors, spacing } from '@/theme';
import { hexToHsv, hexToRgb, hsvToHex, type Hsv } from '@/utils/color';

import { BUILTIN_PALETTES } from './palettes';

/**
 * Sélecteur de couleurs (carré de couleur de la barre d'outils, couleur d'un
 * texte ou d'une forme) : champ saturation / luminosité, barre de teinte,
 * barres de saturation et de luminosité, HEX, RVB, TSL, couleur actuelle et
 * nouvelle, couleurs récentes, palettes. Rien n'est appliqué avant
 * « Valider » ; « Annuler » ne change rien.
 */

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const HUES = ['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FF0000'];

function useTouchArea(onMove: (fx: number, fy: number) => void) {
  const [size, setSize] = useState({ width: 1, height: 1 });
  const handle = (e: GestureResponderEvent) => onMove(clamp01(e.nativeEvent.locationX / size.width), clamp01(e.nativeEvent.locationY / size.height));
  return {
    size,
    props: {
      onLayout: (e: LayoutChangeEvent) => setSize(e.nativeEvent.layout),
      onStartShouldSetResponder: () => true,
      onMoveShouldSetResponder: () => true,
      onResponderGrant: handle,
      onResponderMove: handle,
    },
  };
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgb(hex);
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h: Math.round(hexToHsv(hex).h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export const rgbHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();
export function hslHex(h: number, s: number, l: number): string {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

/** Petit champ numérique : la valeur s'applique à la validation du clavier ou en quittant le champ. */
function Num({ label, value, max, onSet, testID }: { label: string; value: number; max: number; onSet: (v: number) => void; testID: string }) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(String(value));
  }
  const commit = () => {
    const v = Number(text.replace(',', '.'));
    if (Number.isFinite(v) && v >= 0 && v <= max) onSet(v);
    else setText(String(value));
  };
  return (
    <View style={styles.num}>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="number-pad"
        selectTextOnFocus
        style={styles.numInput}
        testID={testID}
      />
    </View>
  );
}

function PickerBody({ title, initial, onClose, onApply }: { title: string; initial: string; onClose: () => void; onApply: (hex: string) => string | null }) {
  const recent = useWorkspaceStore((s) => s.recentColors);
  const setRecent = useWorkspaceStore((s) => s.setRecentColors);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const background = useWorkspaceStore((s) => s.background);
  const userPalettes = useWorkspaceStore((s) => s.userPalettes);
  const setUserPalettes = useWorkspaceStore((s) => s.setUserPalettes);
  const activePalette = useWorkspaceStore((s) => s.activePalette);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(initial));
  const hex = hsvToHex(hsv);
  const [hexText, setHexText] = useState(hex);
  const [shownHex, setShownHex] = useState(hex);
  const [error, setError] = useState<string | null>(null);
  if (shownHex !== hex) {
    setShownHex(hex);
    setHexText(hex);
  }
  const setFromHex = (h: string) => setHsv(hexToHsv(h));

  const sv = useTouchArea((fx, fy) => setHsv({ h: hsv.h, s: fx, v: 1 - fy }));
  const hue = useTouchArea((_fx, fy) => setHsv({ ...hsv, h: Math.min(359.9, fy * 360) }));
  const sat = useTouchArea((fx) => setHsv({ ...hsv, s: fx }));
  const bri = useTouchArea((fx) => setHsv({ ...hsv, v: fx }));
  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const { r, g, b } = hexToRgb(hex);
  const l = hexToHsl(hex);
  const palette = userPalettes.find((p) => p.name === activePalette) ?? BUILTIN_PALETTES.find((p) => p.name === activePalette) ?? BUILTIN_PALETTES[0]!;
  const ownPalette = userPalettes.find((p) => p.name === activePalette) ?? userPalettes[0];

  const validate = () => {
    const message = onApply(hex);
    if (message) {
      setError(message);
      return;
    }
    setRecent([hex, ...recent.filter((c) => c !== hex)].slice(0, 16));
    onClose();
  };

  const swatch = (c: string, key: string, label: string) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${label} ${c}`} onPress={() => setFromHex(c)} style={[styles.swatch, { backgroundColor: c }, c === hex && styles.swatchOn]} testID={`picker-${key}`} />
  );

  return (
    <View style={styles.card} testID="color-picker">
      <AppText variant="title">{title}</AppText>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.pickerRow}>
          <View style={styles.sv} accessibilityLabel={`Saturation ${Math.round(hsv.s * 100)} %, luminosité ${Math.round(hsv.v * 100)} %`} {...sv.props} testID="picker-sv">
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              <Rect x={0} y={0} width={sv.size.width} height={sv.size.height}>
                <LinearGradient start={vec(0, 0)} end={vec(sv.size.width, 0)} colors={['#FFFFFF', pure]} />
              </Rect>
              <Rect x={0} y={0} width={sv.size.width} height={sv.size.height}>
                <LinearGradient start={vec(0, 0)} end={vec(0, sv.size.height)} colors={['#00000000', '#000000']} />
              </Rect>
            </Canvas>
            <View pointerEvents="none" style={[styles.marker, { left: hsv.s * sv.size.width - 8, top: (1 - hsv.v) * sv.size.height - 8 }]} />
          </View>
          <View style={styles.hue} accessibilityLabel={`Teinte ${Math.round(hsv.h)}°`} {...hue.props} testID="picker-hue">
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              <Rect x={0} y={0} width={hue.size.width} height={hue.size.height}>
                <LinearGradient start={vec(0, 0)} end={vec(0, hue.size.height)} colors={HUES} />
              </Rect>
            </Canvas>
            <View pointerEvents="none" style={[styles.hueMarker, { top: (hsv.h / 360) * hue.size.height - 3 }]} />
          </View>
        </View>

        <AppText variant="caption" tone="secondary">
          Saturation {Math.round(hsv.s * 100)} %
        </AppText>
        <View style={styles.bar} {...sat.props} accessibilityLabel="Saturation" testID="picker-saturation">
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Rect x={0} y={0} width={sat.size.width} height={sat.size.height}>
              <LinearGradient start={vec(0, 0)} end={vec(sat.size.width, 0)} colors={[hsvToHex({ ...hsv, s: 0 }), hsvToHex({ ...hsv, s: 1 })]} />
            </Rect>
          </Canvas>
          <View pointerEvents="none" style={[styles.barMarker, { left: hsv.s * sat.size.width - 3 }]} />
        </View>
        <AppText variant="caption" tone="secondary">
          Luminosité {Math.round(hsv.v * 100)} %
        </AppText>
        <View style={styles.bar} {...bri.props} accessibilityLabel="Luminosité" testID="picker-brightness">
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Rect x={0} y={0} width={bri.size.width} height={bri.size.height}>
              <LinearGradient start={vec(0, 0)} end={vec(bri.size.width, 0)} colors={['#000000', hsvToHex({ ...hsv, v: 1 })]} />
            </Rect>
          </Canvas>
          <View pointerEvents="none" style={[styles.barMarker, { left: hsv.v * bri.size.width - 3 }]} />
        </View>

        <View style={styles.previewRow}>
          <View style={styles.previewBox} accessible accessibilityLabel={`Couleur actuelle ${initial}`}>
            <View style={[styles.preview, { backgroundColor: initial }]} />
            <AppText variant="caption" tone="secondary">
              Actuelle
            </AppText>
          </View>
          <View style={styles.previewBox} accessible accessibilityLabel={`Nouvelle couleur ${hex}`}>
            <View style={[styles.preview, { backgroundColor: hex }]} testID="picker-new" />
            <AppText variant="caption" tone="secondary">
              Nouvelle
            </AppText>
          </View>
          <View style={styles.hexBox}>
            <AppText variant="caption" tone="secondary">
              HEX
            </AppText>
            <TextInput
              accessibilityLabel="Code hexadécimal"
              value={hexText}
              onChangeText={setHexText}
              onSubmitEditing={() => {
                const h = normalizeHexColor(hexText);
                if (h) setFromHex(h);
                else setHexText(hex);
              }}
              onBlur={() => {
                const h = normalizeHexColor(hexText);
                if (h) setFromHex(h);
                else setHexText(hex);
              }}
              autoCapitalize="characters"
              maxLength={7}
              style={styles.hexInput}
              testID="picker-hex"
            />
          </View>
        </View>

        <View style={styles.fields}>
          <Num label="R" value={r} max={255} onSet={(v) => setFromHex(rgbHex(v, g, b))} testID="picker-r" />
          <Num label="V" value={g} max={255} onSet={(v) => setFromHex(rgbHex(r, v, b))} testID="picker-g" />
          <Num label="B" value={b} max={255} onSet={(v) => setFromHex(rgbHex(r, g, v))} testID="picker-b" />
          <Num label="T °" value={l.h} max={360} onSet={(v) => setFromHex(hslHex(v, l.s, l.l))} testID="picker-h" />
          <Num label="S %" value={l.s} max={100} onSet={(v) => setFromHex(hslHex(l.h, v, l.l))} testID="picker-s" />
          <Num label="L %" value={l.l} max={100} onSet={(v) => setFromHex(hslHex(l.h, l.s, v))} testID="picker-l" />
        </View>

        <AppText variant="caption" tone="secondary">
          Premier plan · arrière-plan · récentes
        </AppText>
        <View style={styles.swatches}>
          {swatch(foreground, 'fg', 'Premier plan')}
          {swatch(background, 'bg', 'Arrière-plan')}
          <View style={styles.sep} />
          {recent.length === 0 ? (
            <AppText variant="caption" tone="secondary">
              Aucune couleur récente.
            </AppText>
          ) : (
            recent.map((c, i) => swatch(c, `recent-${i}`, 'Récente'))
          )}
        </View>
        <View style={styles.paletteHead}>
          <AppText variant="caption" tone="secondary" style={styles.flex}>
            Palette : {palette.name}
          </AppText>
          {ownPalette ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Ajouter ${hex} à ${ownPalette.name}`}
              disabled={ownPalette.colors.includes(hex)}
              onPress={() => setUserPalettes(userPalettes.map((p) => (p.name === ownPalette.name ? { ...p, colors: [...p.colors, hex] } : p)))}
              style={styles.addButton}
              testID="picker-add-to-palette"
            >
              <AppText variant="caption">+ {ownPalette.name}</AppText>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.swatches}>{palette.colors.map((c, i) => swatch(c, `palette-${i}`, palette.name))}</View>
        {error ? <AppText style={styles.error}>{error}</AppText> : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button label="Annuler" variant="secondary" onPress={onClose} testID="picker-cancel" />
        <Button label="Valider" onPress={validate} testID="picker-ok" />
      </View>
    </View>
  );
}

/** Fenêtre du sélecteur, ouverte par `openColorPicker` (magasin de l'espace de travail). */
export function ColorPickerDialog() {
  const request = useWorkspaceStore((s) => s.colorPicker);
  const close = useWorkspaceStore((s) => s.closeColorPicker);
  return (
    <Modal visible={!!request} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={styles.backdrop}>{request ? <PickerBody key={request.id} title={request.title} initial={request.initial} onClose={close} onApply={request.apply} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  card: { width: '100%', maxWidth: 440, maxHeight: '94%', backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  scroll: { flexGrow: 0 },
  content: { gap: 8 },
  pickerRow: { flexDirection: 'row', gap: 10, height: 190 },
  sv: { flex: 1, borderRadius: 6, overflow: 'hidden', backgroundColor: '#888' },
  hue: { width: 26, borderRadius: 6, overflow: 'hidden', backgroundColor: '#888' },
  marker: { position: 'absolute', width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: '#FFFFFF' },
  hueMarker: { position: 'absolute', left: -1, right: -1, height: 6, borderWidth: 2, borderColor: '#FFFFFF' },
  bar: { height: 22, borderRadius: 6, overflow: 'hidden', backgroundColor: '#888' },
  barMarker: { position: 'absolute', top: -1, bottom: -1, width: 6, borderWidth: 2, borderColor: '#FFFFFF' },
  previewRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  previewBox: { alignItems: 'center', gap: 2 },
  preview: { width: 44, height: 32, borderRadius: 4, borderWidth: 1, borderColor: colors.border },
  hexBox: { flex: 1, gap: 2 },
  hexInput: { height: 36, color: colors.textPrimary, backgroundColor: colors.background, borderRadius: 6, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, fontSize: 15 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  num: { width: 62, gap: 2 },
  numInput: { height: 34, color: colors.textPrimary, backgroundColor: colors.background, borderRadius: 6, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, fontSize: 14 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  swatch: { width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border },
  swatchOn: { borderWidth: 2, borderColor: colors.accent },
  sep: { width: 1, height: 26, backgroundColor: colors.border, marginHorizontal: 2 },
  paletteHead: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  addButton: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  error: { color: colors.danger },
});
