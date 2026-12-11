import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { AppText, DialogFrame, Icon, SegmentedControl, TextField } from '@/components/ui';
import type { GraphicDocument } from '@/engine/documents';
import type { Anchor } from '@/engine/transform';
import { BUILTIN_PALETTES } from '@/features/color/palettes';
import { useEditorUiStore } from '@/stores/editorUiStore';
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

/** Un champ, une valeur : contour progressif, plage de couleurs, contour, mémoriser. */
function SingleFieldBody({
  title,
  label,
  initial,
  suffix,
  numeric = true,
  hint,
  onSubmit,
  onClose,
  testID,
}: {
  title: string;
  label: string;
  initial: string;
  suffix?: string;
  numeric?: boolean;
  hint?: string;
  onSubmit: (value: string) => string | null;
  onClose: () => void;
  testID: string;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const message = onSubmit(text);
    if (message) setError(message);
    else onClose();
  };
  return (
    <DialogFrame title={title} confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID={testID}>
      {hint ? (
        <AppText variant="caption" tone="secondary">
          {hint}
        </AppText>
      ) : null}
      <View style={styles.row}>
        <TextField
          label={label}
          suffix={suffix}
          value={text}
          onChangeText={setText}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          selectTextOnFocus
          autoFocus
          error={error}
          returnKeyType="done"
          onSubmitEditing={submit}
          testID={`${testID}-value`}
        />
      </View>
    </DialogFrame>
  );
}

/** Édition › Remplir… : couleur de premier plan, d'arrière-plan, noir, blanc ou gris 50 %, et opacité. */
function FillBody({ document, onClose }: { document: GraphicDocument; onClose: () => void }) {
  const tools = useDocumentTools(document.id);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const background = useWorkspaceStore((s) => s.background);
  const [what, setWhat] = useState<'fg' | 'bg' | 'black' | 'white' | 'gray'>('fg');
  const [opacity, setOpacity] = useState('100');
  const [error, setError] = useState<string | undefined>(undefined);
  const color = { fg: foreground, bg: background, black: '#000000', white: '#FFFFFF', gray: '#808080' }[what];
  const submit = () => {
    const o = parse(opacity);
    if (!(o >= 1 && o <= 100)) {
      setError('Opacité : entre 1 et 100 %.');
      return;
    }
    if (tools.pixels.fill(color, o / 100)) onClose();
    else onClose();
  };
  return (
    <DialogFrame title="Remplir" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="fill-dialog">
      <AppText variant="caption" tone="secondary">
        {document.selection ? 'Remplit la sélection' : 'Remplit tout le calque'} (calque de pixels actif, créé au besoin).
      </AppText>
      <SegmentedControl
        label="Contenu"
        value={what}
        onChange={setWhat}
        options={[
          { value: 'fg', label: 'Premier plan' },
          { value: 'bg', label: 'Arrière-plan' },
          { value: 'black', label: 'Noir' },
          { value: 'white', label: 'Blanc' },
          { value: 'gray', label: 'Gris 50 %' },
        ]}
      />
      <View style={styles.row}>
        <TextField label="Opacité" suffix="%" value={opacity} onChangeText={setOpacity} keyboardType="number-pad" selectTextOnFocus error={error} testID="fill-opacity" />
      </View>
    </DialogFrame>
  );
}

/** Deux valeurs (inclinaison, perspective). */
function TwoFieldBody({
  title,
  labels,
  suffix,
  hint,
  onSubmit,
  onClose,
  testID,
}: {
  title: string;
  labels: [string, string];
  suffix: string;
  hint: string;
  onSubmit: (a: number, b: number) => string | null;
  onClose: () => void;
  testID: string;
}) {
  const [a, setA] = useState('0');
  const [b, setB] = useState('0');
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const message = onSubmit(parse(a), parse(b));
    if (message) setError(message);
    else onClose();
  };
  return (
    <DialogFrame title={title} confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID={testID}>
      <AppText variant="caption" tone="secondary">
        {hint}
      </AppText>
      <View style={styles.row}>
        <TextField label={labels[0]} suffix={suffix} value={a} onChangeText={setA} keyboardType="numbers-and-punctuation" selectTextOnFocus testID={`${testID}-a`} />
        <TextField label={labels[1]} suffix={suffix} value={b} onChangeText={setB} keyboardType="numbers-and-punctuation" selectTextOnFocus error={error} testID={`${testID}-b`} />
      </View>
    </DialogFrame>
  );
}

const CORNERS = ['Haut-gauche', 'Haut-droit', 'Bas-droit', 'Bas-gauche'] as const;

/** Édition › Transformation › Torsion… : décalage de chacun des quatre coins. */
function DistortBody({ layerId, initial, onSubmit, onClose }: { layerId: string; initial: readonly number[]; onSubmit: (id: string, v: number[]) => string | null; onClose: () => void }) {
  const [values, setValues] = useState<string[]>(Array.from({ length: 8 }, (_, i) => String(Math.round(initial[i] ?? 0))));
  const [error, setError] = useState<string | undefined>(undefined);
  const submit = () => {
    const nums = values.map(parse);
    if (nums.some((n) => !Number.isFinite(n))) {
      setError('Saisissez des nombres.');
      return;
    }
    const message = onSubmit(layerId, nums);
    if (message) setError(message);
    else onClose();
  };
  return (
    <DialogFrame title="Torsion" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="distort-dialog">
      <AppText variant="caption" tone="secondary">
        Déplacement de chaque coin du calque (pixels, x puis y).
      </AppText>
      {CORNERS.map((corner, c) => (
        <View key={corner} style={styles.row}>
          {[0, 1].map((k) => (
            <TextField
              key={k}
              label={`${corner} ${k === 0 ? 'x' : 'y'}`}
              suffix="px"
              value={values[c * 2 + k] ?? '0'}
              onChangeText={(t) => setValues((v) => v.map((old, i) => (i === c * 2 + k ? t : old)))}
              keyboardType="numbers-and-punctuation"
              selectTextOnFocus
              error={c === 3 && k === 1 ? error : undefined}
              testID={`distort-${c * 2 + k}`}
            />
          ))}
        </View>
      ))}
    </DialogFrame>
  );
}

/** Boîtes des menus Image et Sélection, communes au téléphone et à la tablette. */
export function DocumentDialogs({ document }: { document: GraphicDocument }) {
  const dialog = useWorkspaceStore((s) => s.documentDialog);
  const setDialog = useWorkspaceStore((s) => s.setDocumentDialog);
  const tools = useDocumentTools(document.id);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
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
      {modal('fill', <FillBody document={document} onClose={close} />)}
      {modal(
        'newPalette',
        <SingleFieldBody
          title="Nouvelle palette"
          label="Nom"
          numeric={false}
          initial={`Palette ${useWorkspaceStore.getState().userPalettes.length + 1}`}
          hint="Palette vide, gardée sur l’appareil ; « + » du nuancier y ajoute la couleur de premier plan."
          onSubmit={(v) => {
            const name = v.trim();
            const st = useWorkspaceStore.getState();
            if (!name) return 'Donnez un nom.';
            if (name.length > 60) return '60 caractères au plus.';
            if (st.userPalettes.some((p) => p.name === name) || BUILTIN_PALETTES.some((p) => p.name === name)) return 'Une palette porte déjà ce nom.';
            st.setUserPalettes([...st.userPalettes, { name, colors: [] }]);
            st.setActivePalette(name);
            return null;
          }}
          onClose={close}
          testID="new-palette-dialog"
        />,
      )}
      {modal(
        'toolPreset',
        <SingleFieldBody
          title="Paramètre prédéfini d’outil"
          label="Nom"
          numeric={false}
          initial={`Réglages ${useWorkspaceStore.getState().toolPresets.length + 1}`}
          hint="Garde la taille, la dureté, l’opacité des pinceaux, la tolérance et l’intensité (gardés sur l’appareil)."
          onSubmit={(v) => {
            const name = v.trim();
            if (!name) return 'Donnez un nom.';
            const st = useWorkspaceStore.getState();
            st.setToolPresets([...st.toolPresets.filter((p) => p.name !== name), { name, paint: st.paint }]);
            return null;
          }}
          onClose={close}
          testID="tool-preset-dialog"
        />,
      )}
      {modal(
        'textMask',
        <SingleFieldBody
          title="Masque de texte"
          label="Texte"
          numeric={false}
          initial="Texte"
          hint="Les lettres (Inter gras, 120 px) deviennent la sélection, à partir du point touché."
          onSubmit={(v) => tools.vector.textMask(v, 120)}
          onClose={close}
          testID="text-mask-dialog"
        />,
      )}
      {selectedId
        ? modal(
            'skew',
            <TwoFieldBody
              title="Inclinaison"
              labels={['Horizontale', 'Verticale']}
              suffix="°"
              hint="Incline le calque sélectionné (non destructif : Édition › Transformation › Retirer la déformation)."
              onSubmit={(a, b) => tools.vector.skew(selectedId, a, b)}
              onClose={close}
              testID="skew-dialog"
            />,
          )
        : null}
      {selectedId
        ? modal(
            'perspective',
            <TwoFieldBody
              title="Perspective"
              labels={['Horizontale', 'Verticale']}
              suffix="%"
              hint="Rétrécit le bord du haut (horizontale) ou de droite (verticale) ; valeurs négatives : l’autre bord."
              onSubmit={(a, b) => tools.vector.perspective(selectedId, a, b)}
              onClose={close}
              testID="perspective-dialog"
            />,
          )
        : null}
      {selectedId
        ? modal(
            'distort',
            <DistortBody
              layerId={selectedId}
              initial={document.layers.find((l) => l.id === selectedId)?.warp ?? []}
              onSubmit={(id, v) => tools.vector.distort(id, v)}
              onClose={close}
            />,
          )
        : null}
      {modal(
        'smooth',
        <SingleFieldBody
          title="Lisser la sélection"
          label="Rayon"
          suffix="px"
          initial="10"
          hint="Arrondit les angles et retire les îlots plus petits que le rayon."
          onSubmit={(v) => tools.smooth(parse(v))}
          onClose={close}
          testID="smooth-dialog"
        />,
      )}
      {modal(
        'border',
        <SingleFieldBody
          title="Bordure de la sélection"
          label="Largeur"
          suffix="px"
          initial="10"
          hint="Remplace la sélection par une bande centrée sur son bord."
          onSubmit={(v) => tools.border(parse(v))}
          onClose={close}
          testID="border-dialog"
        />,
      )}
      {modal(
        'feather',
        <SingleFieldBody
          title="Contour progressif"
          label="Rayon"
          suffix="px"
          initial={String(document.selectionFeather ?? 5)}
          hint="Adoucit le bord de la sélection pour la peinture, le remplissage et l’effacement."
          onSubmit={(v) => tools.feather(parse(v))}
          onClose={close}
          testID="feather-dialog"
        />,
      )}
      {modal(
        'colorRange',
        <SingleFieldBody
          title="Plage de couleurs"
          label="Tolérance (0 à 255)"
          initial="32"
          hint="Sélectionne dans toute l’image les pixels proches de la couleur de premier plan (prenez-la avec la pipette)."
          onSubmit={(v) => {
            const t = parse(v);
            return t >= 0 && t <= 255 ? tools.pixels.colorRange(Math.round(t)) : 'Entre 0 et 255.';
          }}
          onClose={close}
          testID="color-range-dialog"
        />,
      )}
      {modal(
        'stroke',
        <SingleFieldBody
          title="Contour"
          label="Épaisseur"
          suffix="px"
          initial="4"
          hint="Trace le bord de la sélection avec la couleur de premier plan, sur le calque de pixels actif."
          onSubmit={(v) => {
            const w = parse(v);
            if (!(w >= 1 && w <= 250)) return 'Entre 1 et 250 px.';
            tools.pixels.stroke(useWorkspaceStore.getState().foreground, w);
            return null;
          }}
          onClose={close}
          testID="stroke-dialog"
        />,
      )}
      {modal(
        'saveSelection',
        <SingleFieldBody
          title="Mémoriser la sélection"
          label="Nom"
          numeric={false}
          initial={`Sélection ${(document.savedSelections?.length ?? 0) + 1}`}
          onSubmit={(v) => tools.saveSelection(v)}
          onClose={close}
          testID="save-selection-dialog"
        />,
      )}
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
