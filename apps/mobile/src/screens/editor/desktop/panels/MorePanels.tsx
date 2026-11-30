import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui';
import { Divider, WIconButton, WNumberField, WSelect, WText } from '@/components/workspace/ui';
import { ADJUSTMENT_NAMES, TEXT_FONTS, findLayer, type AdjustmentKind, type Layer } from '@/engine/layers';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useDocumentTools } from '@/features/tools/useDocumentTools';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { ws, wsMetrics } from '@/theme';

import { useWorkspace } from '../WorkspaceContext';

/**
 * Panneaux Réglages, Couches, Tracés, Caractère et Paragraphe (phase 7) :
 * chacun agit réellement sur le document.
 */

const ADJUSTMENT_ICONS: readonly { kind: AdjustmentKind; icon: IconName }[] = [
  { kind: 'brightness-contrast', icon: 'brightness-6' },
  { kind: 'levels', icon: 'chart-histogram' },
  { kind: 'exposure', icon: 'camera-iris' },
  { kind: 'hue-saturation', icon: 'palette-outline' },
  { kind: 'color-balance', icon: 'scale-balance' },
  { kind: 'black-white', icon: 'circle-half-full' },
  { kind: 'photo-filter', icon: 'camera-outline' },
  { kind: 'channel-mixer', icon: 'tune-variant' },
  { kind: 'invert', icon: 'invert-colors' },
];

/** Réglages : un toucher ajoute le calque de réglage non destructif au-dessus du calque actif. */
export function AdjustmentsPanel() {
  const { document } = useWorkspace();
  const actions = useLayerActions(document.id);
  return (
    <View style={styles.panel} testID="adjustments-panel">
      <WText dim style={styles.small}>
        Ajouter un calque de réglage (non destructif) :
      </WText>
      <View style={styles.grid}>
        {ADJUSTMENT_ICONS.map(({ kind, icon }) => (
          <WIconButton key={kind} icon={icon} label={ADJUSTMENT_NAMES[kind]} size={20} style={styles.cellButton} onPress={() => actions.addAdjustment(kind)} testID={`adjust-${kind}`} />
        ))}
      </View>
      <WText dim style={styles.small}>
        Courbes, Seuil, Vibrance… s’appliquent aux pixels : Image › Réglages.
      </WText>
    </View>
  );
}

const CHANNELS: readonly { channel: 'rgb' | 'r' | 'g' | 'b'; label: string; color: string }[] = [
  { channel: 'rgb', label: 'RVB', color: ws.text },
  { channel: 'r', label: 'Rouge', color: '#FF5C5C' },
  { channel: 'g', label: 'Vert', color: '#5CD65C' },
  { channel: 'b', label: 'Bleu', color: '#5C8CFF' },
];

/** Couches : charger une couche comme sélection (pixels clairs de la couche). */
export function ChannelsPanel() {
  const { document, controller } = useWorkspace();
  const tools = useDocumentTools(document.id, controller);
  return (
    <View style={styles.panel} testID="channels-panel">
      {CHANNELS.map((c) => (
        <View key={c.channel} style={styles.row}>
          <View style={[styles.dot, { backgroundColor: c.color }]} />
          <WText style={styles.flex}>{c.label}</WText>
          <WIconButton icon="selection-ellipse-arrow-inside" label={`Charger la couche ${c.label} comme sélection`} size={16} onPress={() => tools.pixels.channelSelection(c.channel)} testID={`channel-select-${c.channel}`} />
        </View>
      ))}
      <WText dim style={styles.small}>
        Sélection : pixels dont la couche est claire (50 % ou plus), sur l’image visible.
      </WText>
      <Divider />
      <View style={styles.row}>
        <WText style={styles.flex}>Couches alpha</WText>
        <WIconButton
          icon="plus-box-outline"
          label="Nouvelle couche alpha depuis la sélection"
          size={16}
          disabled={!document.selection}
          onPress={() => tools.saveSelection(`Alpha ${(document.savedSelections?.length ?? 0) + 1}`)}
          testID="alpha-new"
        />
      </View>
      {(document.savedSelections ?? []).map((a) => (
        <View key={a.name} style={styles.row}>
          <View style={[styles.dot, { backgroundColor: '#FFFFFF' }]} />
          <WText style={styles.flex}>{a.name}</WText>
          <WIconButton icon="selection-ellipse-arrow-inside" label={`Charger ${a.name} comme sélection`} size={16} onPress={() => tools.loadSelection(a.name)} testID={`alpha-load-${a.name}`} />
          <WIconButton icon="delete-outline" label={`Supprimer ${a.name}`} size={16} onPress={() => tools.deleteSavedSelection(a.name)} testID={`alpha-delete-${a.name}`} />
        </View>
      ))}
      {(document.savedSelections?.length ?? 0) === 0 ? (
        <WText dim style={styles.small}>
          Aucune couche alpha : faites une sélection puis « + ». Elles sont enregistrées avec le projet.
        </WText>
      ) : null}
    </View>
  );
}

/** Tracés : les calques de tracé du document. */
export function PathsPanel() {
  const { document, controller } = useWorkspace();
  const tools = useDocumentTools(document.id, controller);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const select = useEditorUiStore((s) => s.selectLayer);
  const paths = document.layers.filter((l) => l.type === 'shape' && l.shape === 'path');
  return (
    <ScrollView style={styles.panel} testID="paths-panel">
      {paths.length === 0 ? (
        <WText dim style={styles.small}>
          Aucun tracé : dessinez-en un avec la Plume (P).
        </WText>
      ) : null}
      {paths.map((l) => (
        <Pressable
          key={l.id}
          accessibilityRole="button"
          accessibilityLabel={`Tracé ${l.name}`}
          accessibilityState={{ selected: l.id === selectedId }}
          onPress={() => select(l.id)}
          style={[styles.row, l.id === selectedId && styles.rowOn]}
        >
          <Icon name="vector-curve" size={16} color={ws.text} />
          <WText style={styles.flex}>{l.name}</WText>
          <WIconButton icon="selection-drag" label={`Sélection depuis ${l.name}`} size={16} onPress={() => tools.vector.selectionFromLayer(l.id)} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

function useTextLayer() {
  const { document } = useWorkspace();
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const layer = selectedId ? findLayer(document, selectedId) : undefined;
  return { document, text: layer?.type === 'text' ? layer : undefined };
}

function NoText() {
  return (
    <WText dim style={styles.small}>
      Choisissez un calque de texte (outil Texte, ou panneau Calques).
    </WText>
  );
}

/** Caractère : police, taille, graisse, style, interlignage, approche, couleur. */
export function CharacterPanel() {
  const { document, text } = useTextLayer();
  const actions = useLayerActions(document.id);
  const foreground = useWorkspaceStore((s) => s.foreground);
  if (!text) return <View style={styles.panel}>{<NoText />}</View>;
  const off = text.locked;
  const set = (patch: Parameters<typeof actions.setStyle>[1]) => actions.setStyle(text.id, patch);
  return (
    <View style={styles.panel} testID="character-panel">
      <WSelect label="Police" value={text.fontFamily} width={170} entries={TEXT_FONTS.map((f) => ({ type: 'item', label: f, checked: text.fontFamily === f, disabled: off, onPress: () => set({ fontFamily: f }) }))} testID="char-font" />
      <View style={styles.row}>
        <WNumberField label="Taille" value={text.fontSize} suffix="px" editable={!off} onCommit={(fontSize) => set({ fontSize })} testID="char-size" />
        <WIconButton icon="format-bold" label="Gras" active={text.bold} disabled={off} onPress={() => set({ bold: !text.bold })} />
        <WIconButton icon="format-italic" label="Italique" active={!!text.italic} disabled={off} onPress={() => set({ italic: !text.italic })} />
        <WIconButton icon="format-underline" label="Souligné" active={!!text.underline} disabled={off} onPress={() => set({ underline: !text.underline })} />
      </View>
      <View style={styles.row}>
        <WNumberField label="Interlignage" value={Math.round((text.lineHeight ?? 1.2) * 100)} suffix="%" editable={!off} onCommit={(v) => set({ lineHeight: v / 100 })} testID="char-leading" />
        <WNumberField label="Approche" value={text.letterSpacing ?? 0} suffix="px" editable={!off} onCommit={(letterSpacing) => set({ letterSpacing })} testID="char-tracking" />
      </View>
      <View style={styles.row}>
        <WSelect
          label="Crénage"
          value={text.kerning === false ? 'Crénage : désactivé' : 'Crénage : métrique'}
          width={170}
          testID="char-kerning"
          entries={[
            { type: 'item', label: 'Crénage : métrique (police)', checked: text.kerning !== false, disabled: off, onPress: () => set({ kerning: true }) },
            { type: 'item', label: 'Crénage : désactivé', checked: text.kerning === false, disabled: off, onPress: () => set({ kerning: false }) },
          ]}
        />
        <WNumberField label="Mots" value={text.wordSpacing ?? 0} suffix="px" editable={!off} onCommit={(wordSpacing) => set({ wordSpacing })} testID="char-word-spacing" />
      </View>
      <Divider />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Couleur du texte : premier plan (${foreground})`}
        disabled={off}
        onPress={() => set({ color: foreground })}
        style={styles.row}
      >
        <View style={[styles.swatch, { backgroundColor: text.color }]} />
        <WText style={styles.flex}>{text.color}</WText>
        <WText dim>← premier plan</WText>
        <View style={[styles.swatch, { backgroundColor: foreground }]} />
      </Pressable>
    </View>
  );
}

/** Paragraphe : alignement et orientation. */
export function ParagraphPanel() {
  const { document, text } = useTextLayer();
  const actions = useLayerActions(document.id);
  if (!text) return <View style={styles.panel}>{<NoText />}</View>;
  const off = text.locked;
  return (
    <View style={styles.panel} testID="paragraph-panel">
      <View style={styles.row}>
        {(['left', 'center', 'right'] as const).map((align) => (
          <WIconButton
            key={align}
            icon={`format-align-${align}`}
            label={{ left: 'Aligner à gauche', center: 'Centrer', right: 'Aligner à droite' }[align]}
            active={text.align === align}
            disabled={off}
            onPress={() => actions.setStyle(text.id, { align })}
          />
        ))}
        <Divider vertical />
        <WIconButton icon="format-text-rotation-vertical" label="Texte vertical" active={!!text.vertical} disabled={off} onPress={() => actions.setStyle(text.id, { vertical: !text.vertical })} />
      </View>
      <WText dim style={styles.small}>
        Le texte revient à la ligne dans la largeur du calque.
      </WText>
    </View>
  );
}

export type { Layer };

const styles = StyleSheet.create({
  panel: { padding: 8, gap: 6 },
  flex: { flex: 1 },
  small: { fontSize: wsMetrics.smallFontSize },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  cellButton: { width: 40, height: 36 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingHorizontal: 4 },
  rowOn: { backgroundColor: ws.accent, borderRadius: 3 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  swatch: { width: 18, height: 18, borderRadius: 3, borderWidth: 1, borderColor: ws.border },
});
