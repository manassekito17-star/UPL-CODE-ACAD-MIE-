import { useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { BackgroundSwatch, Icon, type IconName } from '@/components/ui';
import { ADJUSTMENT_NAMES, findLayer, isEffectivelyLocked, type AdjustmentKind, type BlendMode, type ColorLabel, type Layer } from '@/engine/layers';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useDocumentTools } from '@/features/tools/useDocumentTools';
import { BACKGROUND_LABELS } from '@/features/projects/labels';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { ws, wsMetrics } from '@/theme';

import { layerTypeLabel } from '../../panels';
import { useInsertMenu } from '../../useInsertMenu';
import { Divider, MenuList, Popover, WIconButton, WNumberField, WSelect, WText, type Anchor, type MenuEntry, type ViewRef } from '@/components/workspace/ui';
import { measureAnchor } from '@/components/workspace/measure';
import { useWorkspace } from '../WorkspaceContext';

const ADJUSTMENT_KINDS: readonly AdjustmentKind[] = ['brightness-contrast', 'hue-saturation', 'exposure', 'black-white', 'invert'];

type FilterKind = 'pixels' | 'adjustments' | 'text' | 'shape';

/** Filtres par type, dans l'ordre habituel : pixels, réglages, textes, formes, objets dynamiques. */
/** Étiquettes de couleur des calques. */
export const COLOR_LABEL_NAMES: Record<ColorLabel, string> = { red: 'Rouge', orange: 'Orange', yellow: 'Jaune', green: 'Vert', blue: 'Bleu', violet: 'Violet', gray: 'Gris' };
export const COLOR_LABEL_VALUES: Record<ColorLabel, string> = { red: '#E5484D', orange: '#F38B2B', yellow: '#F5D90A', green: '#46A758', blue: '#3E8BFF', violet: '#8E4EC6', gray: '#8B8D98' };

type AttrFilter = 'name' | 'effect' | 'mode' | 'attribute' | 'selected' | 'color';
const ATTR_FILTERS: readonly { id: AttrFilter; label: string }[] = [
  { id: 'name', label: 'Nom' },
  { id: 'effect', label: 'Effet (styles, masques)' },
  { id: 'mode', label: 'Mode de fusion' },
  { id: 'attribute', label: 'Attribut (verrous, masqués, liés…)' },
  { id: 'selected', label: 'Sélectionnés' },
  { id: 'color', label: 'Couleur (étiquetés)' },
];

const KIND_FILTERS: readonly { label: string; icon: IconName; kind: FilterKind | null; types?: readonly Layer['type'][]; module?: string }[] = [
  { label: 'calques de pixels et d’image', icon: 'image-outline', kind: 'pixels', types: ['pixel', 'image'] },
  { label: 'calques de réglage et de remplissage', icon: 'circle-half-full', kind: 'adjustments', types: ['adjustment', 'fill', 'gradient'] },
  { label: 'calques de texte', icon: 'format-text', kind: 'text', types: ['text'] },
  { label: 'calques de forme', icon: 'vector-square', kind: 'shape', types: ['shape'] },
  { label: 'objets dynamiques', icon: 'file-image-outline', kind: null, module: 'phase 9' },
];

/** Noms des modes de fusion, groupés comme dans les logiciels de retouche. */
export const BLEND_LABELS: Record<BlendMode, string> = {
  'pass-through': 'Transfert',
  normal: 'Normal',
  darken: 'Obscurcir',
  multiply: 'Produit',
  'color-burn': 'Densité couleur +',
  lighten: 'Éclaircir',
  screen: 'Superposition',
  'color-dodge': 'Densité couleur −',
  plus: 'Densité linéaire − (Ajout)',
  overlay: 'Incrustation',
  'soft-light': 'Lumière tamisée',
  'hard-light': 'Lumière crue',
  difference: 'Différence',
  exclusion: 'Exclusion',
  hue: 'Teinte',
  saturation: 'Saturation',
  color: 'Couleur',
  luminosity: 'Luminosité',
};

const BLEND_GROUPS: readonly (readonly BlendMode[])[] = [
  ['normal'],
  ['darken', 'multiply', 'color-burn'],
  ['lighten', 'screen', 'color-dodge', 'plus'],
  ['overlay', 'soft-light', 'hard-light'],
  ['difference', 'exclusion'],
  ['hue', 'saturation', 'color', 'luminosity'],
];

/** Liste du sélecteur de mode de fusion (Transfert en tête pour un groupe). */
export function blendEntries(layer: Layer | undefined, onPick: (mode: BlendMode) => void): MenuEntry[] {
  const groups = layer?.type === 'group' ? [['pass-through'] as const, ...BLEND_GROUPS] : BLEND_GROUPS;
  return groups.flatMap((group, i) => [
    ...(i > 0 ? [{ type: 'separator' } as MenuEntry] : []),
    ...group.map((mode): MenuEntry => ({ type: 'item', label: BLEND_LABELS[mode], checked: layer?.blendMode === mode, disabled: !layer, onPress: () => onPick(mode) })),
  ]);
}

/** Lignes du panneau, du haut vers le bas, avec leur niveau d'imbrication (groupes dépliés). */
function treeRows(layers: readonly Layer[], parentId: string | null, depth: number): { layer: Layer; depth: number }[] {
  return [...layers]
    .reverse()
    .filter((l) => l.parentId === parentId)
    .flatMap((layer) => [{ layer, depth }, ...(layer.type === 'group' && !layer.collapsed ? treeRows(layers, layer.id, depth + 1) : [])]);
}

/** Bouton-icône qui ouvre un menu (barre du bas du panneau). */
function IconMenuButton({ icon, label, entries, testID }: { icon: IconName; label: string; entries: () => MenuEntry[]; testID?: string }) {
  const ref = useRef<ViewRef | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <>
      <WIconButton
        innerRef={(node) => {
          ref.current = node;
        }}
        icon={icon}
        label={label}
        size={16}
        onPress={() => measureAnchor(ref.current, setAnchor)}
        testID={testID}
      />
      <Popover anchor={anchor} onClose={() => setAnchor(null)} width={240} testID={testID ? `${testID}-menu` : undefined}>
        {anchor ? <MenuList entries={entries()} onClose={() => setAnchor(null)} /> : null}
      </Popover>
    </>
  );
}

function Thumb({ layer }: { layer: Layer }) {
  if (layer.type === 'fill') return <View style={[styles.thumb, { backgroundColor: layer.color }, !layer.visible && styles.dimmed]} />;
  if (layer.type === 'gradient') {
    const first = layer.gradient.stops[0]?.color ?? '#000000';
    const last = layer.gradient.stops[layer.gradient.stops.length - 1]?.color ?? '#FFFFFF';
    return (
      <View style={[styles.thumb, styles.thumbSplit, !layer.visible && styles.dimmed]}>
        <View style={[styles.flex, { backgroundColor: layer.gradient.reverse ? last : first }]} />
        <View style={[styles.flex, { backgroundColor: layer.gradient.reverse ? first : last }]} />
      </View>
    );
  }
  if (layer.type === 'adjustment' || layer.type === 'group' || layer.type === 'pixel') {
    const icon: IconName = layer.type === 'adjustment' ? 'circle-half-full' : layer.type === 'group' ? 'folder-outline' : 'checkerboard';
    return (
      <View style={[styles.thumb, styles.thumbDark, !layer.visible && styles.dimmed]}>
        <Icon name={icon} size={18} color={ws.text} />
      </View>
    );
  }
  return (
    <View style={[styles.thumb, !layer.visible && styles.dimmed]}>
      {layer.type === 'image' ? (
        <Image source={{ uri: layer.asset.uri }} style={styles.thumbImage} resizeMode="contain" accessibilityIgnoresInvertColors />
      ) : layer.type === 'shape' ? (
        <View
          style={[
            layer.shape === 'line' ? styles.thumbLine : styles.thumbFill,
            { backgroundColor: layer.fill, opacity: layer.opacity },
            layer.shape === 'ellipse' && styles.thumbEllipse,
          ]}
        />
      ) : (
        <WText style={styles.thumbText}>T</WText>
      )}
    </View>
  );
}

function LayerRow({ layer, selected, depth = 0 }: { layer: Layer; selected: boolean; depth?: number }) {
  const { document } = useWorkspace();
  const actions = useLayerActions(document.id);
  const requestRename = useWorkspaceStore((s) => s.requestRenameLayer);
  return (
    <View style={[styles.row, selected && styles.rowSelected]} testID={`layer-row-${layer.id}`}>
      <WIconButton
        icon={layer.visible ? 'eye-outline' : 'eye-off-outline'}
        label={layer.visible ? `Masquer ${layer.name}` : `Afficher ${layer.name}`}
        size={16}
        style={styles.eye}
        onPress={() => actions.setVisible(layer.id, !layer.visible)}
      />
      {depth > 0 ? <View style={{ width: depth * 14 }} /> : null}
      {layer.type === 'group' ? (
        <WIconButton
          icon={layer.collapsed ? 'chevron-right' : 'chevron-down'}
          label={layer.collapsed ? `Déplier ${layer.name}` : `Replier ${layer.name}`}
          size={14}
          style={styles.disclosure}
          onPress={() => actions.setCollapsed(layer.id, !layer.collapsed)}
          testID={`layer-disclosure-${layer.id}`}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Calque ${layer.name}`}
        accessibilityHint={`${layerTypeLabel(layer)}${layer.visible ? '' : ', masqué'}${layer.locked ? ', verrouillé' : ''}. Appui long : renommer.`}
        accessibilityState={{ selected }}
        onPress={() => actions.select(layer.id)}
        onLongPress={() => requestRename(layer.id)}
        delayLongPress={400}
        style={styles.rowMain}
      >
        {layer.colorLabel ? <View style={[styles.label, { backgroundColor: COLOR_LABEL_VALUES[layer.colorLabel] }]} /> : null}
        <Thumb layer={layer} />
        <WText numberOfLines={1} style={styles.name} disabled={!layer.visible}>
          {layer.name}
        </WText>
        {layer.clipped ? <Icon name="arrow-down-left" size={13} color={ws.textDim} /> : null}
        {layer.linkId ? <Icon name="link-variant" size={13} color={ws.textDim} /> : null}
        {layer.effects ? <Icon name="function-variant" size={13} color={ws.textDim} /> : null}
        {layer.mask ? <Icon name="rectangle-outline" size={13} color={layer.mask.enabled ? ws.text : ws.textDisabled} /> : null}
        {layer.blendMode !== 'normal' && layer.blendMode !== 'pass-through' ? <WText dim style={styles.small}>{BLEND_LABELS[layer.blendMode]}</WText> : null}
        {layer.opacity < 1 ? <WText dim style={styles.small}>{Math.round(layer.opacity * 100)} %</WText> : null}
      </Pressable>
      {layer.locked ? (
        <WIconButton icon="lock" label={`Déverrouiller ${layer.name}`} size={14} style={styles.lock} onPress={() => actions.setLocked(layer.id, false)} />
      ) : null}
    </View>
  );
}

/** Panneau Calques : filtre, mode de fusion, opacité, verrous, pile, fond, actions. */
export function LayersPanel() {
  const { document } = useWorkspace();
  const actions = useLayerActions(document.id);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const notice = useEditorUiStore((s) => s.notice);
  const requestDelete = useWorkspaceStore((s) => s.requestDeleteLayer);
  const setDocumentDialog = useWorkspaceStore((s) => s.setDocumentDialog);
  const maskEditing = useWorkspaceStore((s) => s.maskEditing);
  const setMaskEditing = useWorkspaceStore((s) => s.setMaskEditing);
  const tools = useDocumentTools(document.id);
  const insertMenu = useInsertMenu(document.id);
  const [kinds, setKinds] = useState<readonly FilterKind[]>([]);
  const [filterOn, setFilterOn] = useState(true);
  const selected = selectedId ? findLayer(document, selectedId) : undefined;
  const [attr, setAttrState] = useState<AttrFilter | null>(null);
  const [query, setQuery] = useState('');
  const setAttr = (a: AttrFilter | null) => {
    setAttrState(a);
    setFilterOn(true);
  };
  const filtering = filterOn && (kinds.length > 0 || attr !== null);
  const types = new Set(KIND_FILTERS.filter((f) => f.kind && kinds.includes(f.kind)).flatMap((f) => f.types ?? []));
  const keep = (l: Layer) =>
    (kinds.length === 0 || types.has(l.type)) &&
    (attr === null ||
      (attr === 'name' && l.name.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr'))) ||
      (attr === 'effect' && (!!l.effects || !!l.mask || !!l.vectorMask)) ||
      (attr === 'mode' && l.blendMode !== 'normal' && l.blendMode !== 'pass-through') ||
      (attr === 'attribute' && (l.locked || !l.visible || l.locks.pixels || l.locks.position || !!l.clipped || !!l.linkId)) ||
      (attr === 'selected' && l.id === selectedId) ||
      (attr === 'color' && !!l.colorLabel));
  // Sans filtre : l'arbre (groupes dépliés) ; avec filtre : la liste à plat des calques retenus.
  const shown = filtering ? [...document.layers].reverse().filter(keep).map((layer) => ({ layer, depth: 0 })) : treeRows(document.layers, null, 0);
  const toggleKind = (kind: FilterKind) => {
    setFilterOn(true);
    setKinds((k) => (k.includes(kind) ? k.filter((x) => x !== kind) : [...k, kind]));
  };
  const editable = !!selected && !isEffectivelyLocked(document, selected.id);

  return (
    <View style={styles.panel} testID="layers-panel">
      <View style={styles.toolbar}>
        <WSelect
          label="Type de filtre"
          value="Type"
          icon="magnify"
          width={84}
          testID="layers-filter-kind"
          entries={[
            { type: 'item', label: 'Type', checked: attr === null, onPress: () => setAttr(null) },
            ...ATTR_FILTERS.map((f) => ({ type: 'item' as const, label: f.label, checked: attr === f.id, onPress: () => setAttr(f.id) })),
          ]}
        />
        {KIND_FILTERS.map((f) => (
          <WIconButton
            key={f.label}
            icon={f.icon}
            label={f.kind ? `Filtrer : ${f.label}` : `Filtrer : ${f.label}`}
            hint={f.kind ? undefined : `Prévu au module ${f.module}`}
            size={15}
            style={styles.lockButton}
            active={!!f.kind && filtering && kinds.includes(f.kind)}
            disabled={!f.kind}
            onPress={() => f.kind && toggleKind(f.kind)}
            testID={f.kind ? `layers-filter-${f.kind}` : undefined}
          />
        ))}
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Filtrage des calques"
          accessibilityState={{ checked: filtering }}
          disabled={kinds.length === 0 && attr === null}
          onPress={() => setFilterOn((on) => !on)}
          style={[styles.switch, filtering && styles.switchOn]}
          testID="layers-filter-switch"
        >
          <View style={[styles.knob, filtering && styles.knobOn]} />
        </Pressable>
      </View>
      {attr === 'name' ? (
        <View style={styles.toolbar}>
          <TextInput
            accessibilityLabel="Rechercher un calque par son nom"
            value={query}
            onChangeText={setQuery}
            placeholder="Nom du calque…"
            placeholderTextColor={ws.textDisabled}
            style={styles.search}
            testID="layers-filter-name"
          />
        </View>
      ) : null}
      <Divider />
      <View style={styles.toolbar}>
        <WSelect
          label="Mode de fusion"
          value={selected ? BLEND_LABELS[selected.blendMode] : 'Normal'}
          width={112}
          testID="layers-blend"
          entries={blendEntries(editable ? selected : undefined, (mode) => selected && actions.setBlendMode(selected.id, mode))}
        />
        <View style={styles.spacer} />
        <WNumberField
          label="Opacité :"
          value={selected ? selected.opacity * 100 : 100}
          suffix="%"
          width={58}
          editable={editable}
          onCommit={(p) => (!selected ? null : p < 0 || p > 100 ? 'Entre 0 et 100 %.' : actions.update(selected.id, { opacity: p / 100 }))}
          testID="layers-opacity"
        />
      </View>
      <View style={styles.toolbar}>
        <WText dim>Verrou :</WText>
        <WIconButton
          icon="checkerboard"
          label="Verrouiller les pixels transparents"
          hint="Calques de pixels : on ne peint que là où il y a déjà de la matière"
          size={15}
          style={styles.lockButton}
          active={!!selected?.locks.transparency}
          disabled={selected?.type !== 'pixel'}
          onPress={() => selected && actions.setLocks(selected.id, { transparency: !selected.locks.transparency })}
          testID="layers-lock-transparency"
        />
        <WIconButton
          icon="brush"
          label="Verrouiller les pixels"
          hint="Contenu non modifiable (style, texte, pixels)"
          size={15}
          style={styles.lockButton}
          active={selected?.locks.pixels}
          disabled={!selected}
          onPress={() => selected && actions.setLocks(selected.id, { pixels: !selected.locks.pixels })}
          testID="layers-lock-pixels"
        />
        <WIconButton
          icon="arrow-all"
          label="Verrouiller la position"
          hint="Ni déplacement ni transformation"
          size={15}
          style={styles.lockButton}
          active={selected?.locks.position}
          disabled={!selected}
          onPress={() => selected && actions.setLocks(selected.id, { position: !selected.locks.position })}
          testID="layers-lock-position"
        />
        <WIconButton
          icon="lock"
          label={selected ? (selected.locked ? `Tout déverrouiller : ${selected.name}` : `Tout verrouiller : ${selected.name}`) : 'Tout verrouiller'}
          size={15}
          style={styles.lockButton}
          active={selected?.locked}
          disabled={!selected}
          onPress={() => selected && actions.setLocked(selected.id, !selected.locked)}
          testID="layers-lock"
        />
        <View style={styles.spacer} />
        <WNumberField
          label="Fond :"
          value={selected ? selected.fillOpacity * 100 : 100}
          suffix="%"
          width={52}
          editable={editable && selected?.type !== 'group'}
          onCommit={(p) => (selected ? actions.setFillOpacity(selected.id, p) : null)}
          hint="Opacité du contenu seul"
          testID="layers-fill"
        />
      </View>
      <Divider />

      {notice ? (
        <View style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="layer-notice">
          <Icon name="alert-circle-outline" size={14} color="#F5B342" />
          <WText dim style={styles.flexText}>
            {notice}
          </WText>
        </View>
      ) : null}

      <ScrollView style={styles.list} accessibilityLabel="Pile des calques, du haut vers le bas">
        {shown.map(({ layer, depth }) => (
          <LayerRow key={layer.id} layer={layer} depth={depth} selected={layer.id === selectedId} />
        ))}
        {document.layers.length > 0 && shown.length === 0 ? (
          <WText dim style={styles.empty}>
            Aucun calque de ce type.
          </WText>
        ) : null}
        {/* Un document créé sur fond transparent n'a pas d'arrière-plan. */}
        {!filtering && document.background !== 'transparent' ? (
          // Le choisir désactive les calques : les outils de pixels (gomme, gomme magique, pinceau…)
          // le convertissent alors en calque modifiable.
          <Pressable
            style={[styles.row, !selectedId && styles.rowSelected]}
            accessibilityRole="button"
            accessibilityState={{ selected: !selectedId }}
            accessibilityLabel={`Arrière-plan : ${BACKGROUND_LABELS[document.background]}, verrouillé`}
            accessibilityHint="Le choisir pour le gommer ou le peindre : il devient alors un calque."
            onPress={() => useEditorUiStore.getState().selectLayer(null)}
            testID="layer-background"
          >
            <View style={styles.eye}>
              <Icon name="eye-outline" size={16} color={ws.textDim} />
            </View>
            <View style={styles.rowMain}>
              <BackgroundSwatch background={document.background} color={document.backgroundColor} style={styles.thumb} />
              <WText numberOfLines={1} style={[styles.name, styles.italic]}>
                Arrière-plan
              </WText>
            </View>
            <View style={styles.lock}>
              <Icon name="lock" size={14} color={ws.textDim} />
            </View>
          </Pressable>
        ) : null}
      </ScrollView>

      <Divider />
      <View style={styles.footer} accessibilityRole="toolbar" accessibilityLabel="Actions sur les calques">
        <WIconButton
          icon={selected?.linkId ? 'link-variant-off' : 'link-variant'}
          label={selected?.linkId ? 'Délier le calque' : 'Lier au calque dessous'}
          hint="Les calques liés se déplacent ensemble"
          size={16}
          disabled={!selected}
          onPress={() => selected && actions.toggleLink(selected.id)}
          testID="layers-link"
        />
        <WIconButton
          icon="function-variant"
          label="Style de calque"
          size={16}
          disabled={!selected || selected.type === 'group' || selected.type === 'adjustment'}
          onPress={() => setDocumentDialog('layerStyle')}
          testID="layers-fx"
        />
        <WIconButton
          icon="rectangle-outline"
          label={selected?.mask ? 'Peindre dans le masque' : 'Ajouter un masque'}
          hint={selected?.mask ? 'Pinceau : blanc fait apparaître, noir masque' : 'Masque de fusion (sélection, sinon tout apparent)'}
          size={16}
          active={!!selected?.mask && maskEditing}
          disabled={!selected}
          onPress={() => {
            if (!selected) return;
            if (selected.mask) setMaskEditing(!maskEditing);
            else tools.pixels.addMask(selected.id, document.selection ? 'selection' : 'reveal');
          }}
          testID="layers-mask"
        />
        <IconMenuButton
          icon="circle-half-full"
          label="Nouveau calque de remplissage ou de réglage"
          testID="layers-adjustment"
          entries={() => [
            { type: 'item', label: 'Couleur unie…', icon: 'format-color-fill', onPress: actions.addFill },
            { type: 'item', label: 'Dégradé…', icon: 'gradient-horizontal', onPress: actions.addGradient },
            { type: 'separator' },
            ...ADJUSTMENT_KINDS.map((kind): MenuEntry => ({ type: 'item', label: `${ADJUSTMENT_NAMES[kind]}…`, onPress: () => actions.addAdjustment(kind) })),
          ]}
        />
        <WIconButton
          icon="folder-outline"
          label={selected ? 'Grouper le calque sélectionné' : 'Nouveau groupe'}
          size={16}
          disabled={!!selected && !editable}
          onPress={() => actions.group(selected?.id ?? null)}
          testID="layers-group"
        />
        <IconMenuButton
          icon="plus-box-outline"
          label="Ajouter un calque"
          testID="layers-add"
          entries={() => [
            { type: 'item', label: 'Nouveau calque', icon: 'checkerboard', onPress: actions.addPixel },
            { type: 'item', label: 'Image…', icon: 'image-plus', onPress: () => void insertMenu.insert('image') },
            { type: 'separator' },
            { type: 'item', label: 'Texte', icon: 'format-text', onPress: () => void insertMenu.insert('text') },
            { type: 'item', label: 'Rectangle', icon: 'square-outline', onPress: () => void insertMenu.insert('rectangle') },
            { type: 'item', label: 'Cercle', icon: 'circle-outline', onPress: () => void insertMenu.insert('ellipse') },
            { type: 'item', label: 'Ligne', icon: 'minus', onPress: () => void insertMenu.insert('line') },
          ]}
        />
        <WIconButton
          icon="trash-can-outline"
          label="Supprimer le calque"
          hint={selected && !editable ? 'Déverrouillez le calque pour le supprimer' : undefined}
          size={16}
          disabled={!selected || !editable}
          onPress={() => selected && requestDelete(selected.id)}
          testID="layers-delete"
        />
      </View>
      {insertMenu.dialog}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexText: { flex: 1, fontSize: wsMetrics.smallFontSize },
  panel: { flex: 1 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 },
  notice: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', padding: 6 },
  list: { flex: 1 },
  row: { height: 40, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: ws.header },
  rowSelected: { backgroundColor: ws.selected },
  eye: { width: 30, minWidth: 30, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 0, borderRightWidth: 1, borderRightColor: ws.header },
  rowMain: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 },
  thumb: { width: 30, height: 30, padding: 3, borderWidth: 1, borderColor: ws.border, backgroundColor: '#EDEDED', borderRadius: 0, alignItems: 'center', justifyContent: 'center' },
  thumbImage: { width: 24, height: 24 },
  thumbFill: { width: 22, height: 22 },
  thumbEllipse: { borderRadius: 11 },
  thumbLine: { width: 22, height: 3 },
  thumbText: { color: '#222', fontWeight: '700', fontSize: 15 },
  thumbSplit: { flexDirection: 'row', padding: 0, alignItems: 'stretch' },
  thumbDark: { backgroundColor: ws.raised },
  disclosure: { minWidth: 20, width: 20, paddingHorizontal: 0 },
  dimmed: { opacity: 0.4 },
  name: { flex: 1 },
  italic: { fontStyle: 'italic' },
  small: { fontSize: wsMetrics.smallFontSize },
  lock: { width: 28, minWidth: 28, alignItems: 'center', justifyContent: 'center' },
  empty: { padding: 10 },
  spacer: { flexGrow: 1 },
  switch: { width: 22, height: 12, borderRadius: 6, borderWidth: 1, borderColor: ws.textDim, justifyContent: 'center', paddingHorizontal: 1, marginLeft: 2 },
  switchOn: { borderColor: ws.accent, backgroundColor: ws.accent },
  knob: { width: 8, height: 8, borderRadius: 4, backgroundColor: ws.textDim },
  knobOn: { alignSelf: 'flex-end', backgroundColor: '#FFFFFF' },
  label: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  search: { flex: 1, height: 26, color: ws.text, backgroundColor: ws.input, borderRadius: 3, paddingHorizontal: 6, fontSize: wsMetrics.smallFontSize },
  lockButton: { minWidth: 24, paddingHorizontal: 1 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 4, height: 32 },
});
