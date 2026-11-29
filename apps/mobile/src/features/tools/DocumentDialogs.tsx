import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { AppText, DialogFrame, Icon, SegmentedControl, TextField } from '@/components/ui';
import type { GraphicDocument } from '@/engine/documents';
import type { Anchor } from '@/engine/transform';
import { useWorkspaceStore, type DocumentDialog } from '@/stores/workspaceStore';
import { colors, spacing } from '@/theme';

import { useDocumentTools } from './useDocumentTools';

const parse = (text: string) => Number(text.replace(',', '.').trim() || 'NaN');

type Unit = 'px' | 'percent';

/** Image › Taille de l'image… : largeur et hauteur, proportions conservées si demandé. */
function ImageSizeBody({ document, onClose }: { document: GraphicDocument; onClose: () => void }) {
  const tools = useDocumentTools(document.id);
  const [unit, setUnit] = useState<Unit>('px');
  const [keepRatio, setKeepRatio] = useState(true);
  const [w, setW] = useState(String(document.width));
  const [h, setH] = useState(String(document.height));
  const [error, setError] = useState<string | undefined>(undefined);
  const ratio = document.width / document.height;

  const toPx = (value: number, side: number) => (unit === 'px' ? value : (value / 100) * side);
  const fromPx = (value: number, side: number) => (unit === 'px' ? value : (value / side) * 100);
  const fmt = (n: number) => String(Math.round(n * 100) / 100);

  const changeW = (text: string) => {
    setW(text);
    const v = parse(text);
    if (keepRatio && Number.isFinite(v)) setH(fmt(fromPx(toPx(v, document.width) / ratio, document.height)));
  };
  const changeH = (text: string) => {
    setH(text);
    const v = parse(text);
    if (keepRatio && Number.isFinite(v)) setW(fmt(fromPx(toPx(v, document.height) * ratio, document.width)));
  };
  const changeUnit = (next: Unit) => {
    const pw = toPx(parse(w), document.width);
    const ph = toPx(parse(h), document.height);
    setUnit(next);
    const conv = (px: number, side: number) => (next === 'px' ? px : (px / side) * 100);
    if (Number.isFinite(pw)) setW(fmt(conv(pw, document.width)));
    if (Number.isFinite(ph)) setH(fmt(conv(ph, document.height)));
  };
  const submit = () => {
    const width = Math.round(toPx(parse(w), document.width));
    const height = Math.round(toPx(parse(h), document.height));
    const message = Number.isFinite(width) && Number.isFinite(height) ? tools.imageSize(width, height) : 'Saisissez une largeur et une hauteur.';
    if (message) setError(message);
    else onClose();
  };

  return (
    <DialogFrame title="Taille de l’image" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="image-size-dialog">
      <AppText variant="caption" tone="secondary">
        Actuellement {document.width} × {document.height} px. Tout le contenu est mis à l’échelle.
      </AppText>
      <SegmentedControl
        label="Unité"
        value={unit}
        onChange={changeUnit}
        options={[
          { value: 'px', label: 'Pixels' },
          { value: 'percent', label: 'Pourcentage' },
        ]}
      />
      <View style={styles.row}>
        <TextField label="Largeur" suffix={unit === 'px' ? 'px' : '%'} value={w} onChangeText={changeW} keyboardType="decimal-pad" selectTextOnFocus testID="image-size-width" />
        <TextField label="Hauteur" suffix={unit === 'px' ? 'px' : '%'} value={h} onChangeText={changeH} keyboardType="decimal-pad" selectTextOnFocus error={error} testID="image-size-height" />
      </View>
      <RatioToggle value={keepRatio} onChange={setKeepRatio} />
    </DialogFrame>
  );
}

function RatioToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      accessibilityLabel="Conserver les proportions"
      onPress={() => onChange(!value)}
      style={styles.toggle}
      testID="keep-ratio"
    >
      <Icon name={value ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={colors.textPrimary} />
      <AppText>Conserver les proportions</AppText>
    </Pressable>
  );
}

const ANCHORS: readonly Anchor[] = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
const ANCHOR_LABELS: Record<Anchor, string> = {
  'top-left': 'en haut à gauche',
  top: 'en haut',
  'top-right': 'en haut à droite',
  left: 'à gauche',
  center: 'au centre',
  right: 'à droite',
  'bottom-left': 'en bas à gauche',
  bottom: 'en bas',
  'bottom-right': 'en bas à droite',
};

/** Image › Taille de la zone de travail… : nouvelle taille et point d'ancrage du contenu. */
function CanvasSizeBody({ document, onClose }: { document: GraphicDocument; onClose: () => void }) {
  const tools = useDocumentTools(document.id);
  const [w, setW] = useState(String(document.width));
  const [h, setH] = useState(String(document.height));
  const [anchor, setAnchor] = useState<Anchor>('center');
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const message = tools.canvasSize(parse(w), parse(h), anchor);
    if (message) setError(message);
    else onClose();
  };
  return (
    <DialogFrame title="Taille de la zone de travail" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="canvas-size-dialog">
      <AppText variant="caption" tone="secondary">
        Actuellement {document.width} × {document.height} px. Le contenu garde sa taille ; la zone est agrandie ou rognée autour du point d’ancrage.
      </AppText>
      <View style={styles.row}>
        <TextField label="Largeur" suffix="px" value={w} onChangeText={setW} keyboardType="number-pad" selectTextOnFocus testID="canvas-size-width" />
        <TextField label="Hauteur" suffix="px" value={h} onChangeText={setH} keyboardType="number-pad" selectTextOnFocus error={error} testID="canvas-size-height" />
      </View>
      <AppText variant="caption" tone="secondary">
        Ancrage : {ANCHOR_LABELS[anchor]}
      </AppText>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Point d’ancrage">
        {ANCHORS.map((a) => (
          <Pressable
            key={a}
            accessibilityRole="radio"
            accessibilityState={{ checked: anchor === a }}
            accessibilityLabel={`Ancrage ${ANCHOR_LABELS[a]}`}
            onPress={() => setAnchor(a)}
            style={[styles.cell, anchor === a && styles.cellOn]}
            testID={`anchor-${a}`}
          />
        ))}
      </View>
    </DialogFrame>
  );
}

/** Sélection › Modifier › Dilater… ou Contracter… : nombre de pixels. */
function GrowBody({ document, contract, onClose }: { document: GraphicDocument; contract: boolean; onClose: () => void }) {
  const tools = useDocumentTools(document.id);
  const [text, setText] = useState('5');
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const n = parse(text);
    const message = !Number.isFinite(n) || n <= 0 ? 'Saisissez un nombre de pixels positif.' : tools.grow(contract ? -n : n);
    if (message) setError(message);
    else onClose();
  };
  return (
    <DialogFrame title={contract ? 'Contracter la sélection' : 'Dilater la sélection'} confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="grow-dialog">
      <View style={styles.row}>
        <TextField
          label={contract ? 'Contracter de' : 'Dilater de'}
          suffix="px"
          value={text}
          onChangeText={setText}
          keyboardType="decimal-pad"
          selectTextOnFocus
          autoFocus
          error={error}
          returnKeyType="done"
          onSubmitEditing={submit}
          testID="grow-amount"
        />
      </View>
    </DialogFrame>
  );
}

/** Boîtes des menus Image et Sélection, communes au téléphone et à la tablette. */
export function DocumentDialogs({ document }: { document: GraphicDocument }) {
  const dialog = useWorkspaceStore((s) => s.documentDialog);
  const setDialog = useWorkspaceStore((s) => s.setDocumentDialog);
  const close = () => setDialog(null);
  const modal = (which: DocumentDialog, body: React.ReactNode) => (
    <Modal visible={dialog === which} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      {dialog === which ? body : null}
    </Modal>
  );
  return (
    <>
      {modal('imageSize', <ImageSizeBody document={document} onClose={close} />)}
      {modal('canvasSize', <CanvasSizeBody document={document} onClose={close} />)}
      {modal('grow', <GrowBody document={document} contract={false} onClose={close} />)}
      {modal('contract', <GrowBody document={document} contract onClose={close} />)}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  grid: { width: 3 * 40 + 2 * 4, flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignSelf: 'center' },
  cell: { width: 40, height: 40, borderRadius: 4, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cellOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
