import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui';
import { TEXT_FONTS, findLayer, isDocumentWide, type AlignEdge, type BlendMode, type Layer, type ShapeKind } from '@/engine/layers';
import { BLEND_LABELS } from './panels/LayersPanel';
import { useExportStore } from '@/features/export';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useDocumentTools } from '@/features/tools/useDocumentTools';
import type { ToolId } from '@/engine/canvas';
import type { SelectionMode } from '@/engine/selection';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { BUILTIN_WORKSPACES, DEFAULT_PAINT, DEFAULT_WORKSPACE, useWorkspaceStore } from '@/stores/workspaceStore';
import { sampleColor } from '@/engine/pixels';
import { currentResources } from '@/features/rendering/tileCache';
import { ws, wsMetrics } from '@/theme';

import { findTool } from '../toolFamilies';
import { goHome } from '../EditorTopBar';
import { useEffectiveToolKey } from './ToolRail';
import { Divider, WCheckbox, WIconButton, WNumberField, WSelect, WText, type MenuEntry } from '@/components/workspace/ui';
import { ZOOM_STEP, useWorkspace } from './WorkspaceContext';

const ALIGN: { edge: AlignEdge; icon: 'align-horizontal-left' | 'align-horizontal-center' | 'align-horizontal-right' | 'align-vertical-top' | 'align-vertical-center' | 'align-vertical-bottom'; label: string }[] = [
  { edge: 'left', icon: 'align-horizontal-left', label: 'Aligner à gauche du document' },
  { edge: 'center', icon: 'align-horizontal-center', label: 'Centrer horizontalement' },
  { edge: 'right', icon: 'align-horizontal-right', label: 'Aligner à droite du document' },
  { edge: 'top', icon: 'align-vertical-top', label: 'Aligner en haut du document' },
  { edge: 'middle', icon: 'align-vertical-center', label: 'Centrer verticalement' },
  { edge: 'bottom', icon: 'align-vertical-bottom', label: 'Aligner en bas du document' },
];

/** Pastille « appliquer la couleur de premier plan » au calque sélectionné. */
/**
 * Couleur d'un objet (texte, forme) : toucher la pastille ouvre le sélecteur
 * pour CETTE couleur (la couleur de premier plan ne change pas) ; la flèche
 * applique la couleur de premier plan.
 */
function ColorChip({ label, color, onApply, onPick, disabled }: { label: string; color: string; onApply: () => void; onPick: (hex: string) => string | null; disabled: boolean }) {
  const foreground = useWorkspaceStore((s) => s.foreground);
  const openColorPicker = useWorkspaceStore((s) => s.openColorPicker);
  return (
    <View style={styles.group}>
      <WText dim>{label}</WText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} actuelle ${color} : ouvrir le sélecteur`}
        disabled={disabled}
        onPress={() => openColorPicker({ title: label, initial: color, apply: onPick })}
        style={[styles.chip, { backgroundColor: color }, disabled && styles.off]}
        testID={`opt-color-${label}`}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Appliquer la couleur de premier plan (${foreground})`}
        disabled={disabled}
        onPress={onApply}
        style={({ pressed }) => [styles.applyButton, pressed && styles.pressed, disabled && styles.off]}
      >
        <View style={[styles.miniChip, { backgroundColor: foreground }]} />
        <Icon name="arrow-right" size={12} color={ws.textDim} />
      </Pressable>
    </View>
  );
}

function GeometryFields({ layer, onCommit }: { layer: Layer | undefined; onCommit: (patch: Record<string, number>) => string | null }) {
  // Calques couvrant le document (couleur unie, dégradé, réglage, groupe) : pas de géométrie propre.
  const editable = !!layer && !layer.locked && !layer.locks.position && !isDocumentWide(layer);
  const v = layer ?? { x: 0, y: 0, width: 0, height: 0, rotation: 0 };
  return (
    <>
      <WNumberField label="X" value={v.x} suffix="px" editable={editable} onCommit={(x) => onCommit({ x })} testID="opt-x" />
      <WNumberField label="Y" value={v.y} suffix="px" editable={editable} onCommit={(y) => onCommit({ y })} testID="opt-y" />
      <WNumberField label="L" value={v.width} suffix="px" editable={editable} onCommit={(width) => onCommit({ width })} testID="opt-width" />
      <WNumberField label="H" value={v.height} suffix="px" editable={editable} onCommit={(height) => onCommit({ height })} testID="opt-height" />
      <WNumberField label="Angle" value={v.rotation} suffix="°" decimals={1} width={60} editable={editable} onCommit={(rotation) => onCommit({ rotation })} testID="opt-angle" />
    </>
  );
}

const RETOUCH_KEYS: readonly string[] = [
  'blur',
  'sharpen',
  'smudge',
  'dodge',
  'burn',
  'sponge',
  'spot-healing',
  'healing',
  'clone-stamp',
  'pattern-stamp',
  'color-replace',
  'mixer-brush',
  'background-eraser',
  'history-brush',
];

/** Modes de fusion proposés au pinceau. */
const BRUSH_MODES: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-burn', 'color-dodge', 'soft-light', 'hard-light', 'difference', 'hue', 'saturation', 'color', 'luminosity'];

const GRADIENT_KINDS: readonly { kind: 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond'; icon: IconName; label: string }[] = [
  { kind: 'linear', icon: 'gradient-horizontal', label: 'Dégradé linéaire' },
  { kind: 'radial', icon: 'circle-double', label: 'Dégradé radial' },
  { kind: 'angle', icon: 'rotate-orbit', label: 'Dégradé angulaire' },
  { kind: 'reflected', icon: 'compare-horizontal', label: 'Dégradé réfléchi' },
  { kind: 'diamond', icon: 'rhombus-outline', label: 'Dégradé losange' },
];

const SELECTION_TOOLS: readonly ToolId[] = ['marquee-rect', 'marquee-ellipse', 'marquee-row', 'marquee-column', 'lasso', 'lasso-polygon'];

const SELECTION_MODES: readonly { mode: SelectionMode; icon: IconName; label: string }[] = [
  { mode: 'new', icon: 'checkbox-blank-outline', label: 'Nouvelle sélection' },
  { mode: 'add', icon: 'plus-box-multiple-outline', label: 'Ajouter à la sélection' },
  { mode: 'subtract', icon: 'minus-box-multiple-outline', label: 'Soustraire de la sélection' },
  { mode: 'intersect', icon: 'set-center', label: 'Intersection avec la sélection' },
];

const CUSTOM_SHAPES: readonly { kind: ShapeKind; label: string }[] = [
  { kind: 'star', label: 'Étoile' },
  { kind: 'heart', label: 'Cœur' },
  { kind: 'arrow', label: 'Flèche' },
];

function PaintField({ label, value, suffix, min, max, onCommit, testID }: { label: string; value: number; suffix?: string; min: number; max: number; onCommit: (v: number) => void; testID?: string }) {
  return (
    <View style={styles.group}>
      <WText dim>{label}</WText>
      <WNumberField
        label={label}
        hideLabel
        value={value}
        suffix={suffix}
        width={64}
        onCommit={(v) => (v < min || v > max ? `Entre ${min} et ${max}.` : (onCommit(Math.round(v)), null))}
        testID={testID}
      />
    </View>
  );
}

function TextButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed, disabled && styles.off]}
      testID={testID}
    >
      <WText disabled={disabled}>{label}</WText>
    </Pressable>
  );
}

/** Barre d'options : son contenu suit l'outil actif. */
export function OptionsBar() {
  const { document, controller } = useWorkspace();
  const key = useEffectiveToolKey();
  const tool = findTool(key);
  const actions = useLayerActions(document.id);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const autoSelect = useWorkspaceStore((s) => s.autoSelect);
  const setAutoSelect = useWorkspaceStore((s) => s.setAutoSelect);
  const showControls = useWorkspaceStore((s) => s.showTransformControls);
  const setShowControls = useWorkspaceStore((s) => s.setShowTransformControls);
  const resetWorkspace = useWorkspaceStore((s) => s.resetWorkspace);
  const openExport = useExportStore((s) => s.open);
  const workspaceName = useWorkspaceStore((s) => s.workspaceName);
  const savedWorkspaces = useWorkspaceStore((s) => s.savedWorkspaces);
  const applyWorkspace = useWorkspaceStore((s) => s.applyWorkspace);
  const setWorkspaceDialog = useWorkspaceStore((s) => s.setWorkspaceDialog);
  const selectionMode = useWorkspaceStore((s) => s.selectionMode);
  const setSelectionMode = useWorkspaceStore((s) => s.setSelectionMode);
  const polygonPoints = useWorkspaceStore((s) => s.polygonPoints);
  const cropBox = useWorkspaceStore((s) => s.cropBox);
  const shapeKind = useWorkspaceStore((s) => s.shapeKind);
  const setShapeKind = useWorkspaceStore((s) => s.setShapeKind);
  const shapeStroke = useWorkspaceStore((s) => s.shapeStroke);
  const setShapeStroke = useWorkspaceStore((s) => s.setShapeStroke);
  const zoomOut = useWorkspaceStore((s) => s.zoomOut);
  const setZoomOut = useWorkspaceStore((s) => s.setZoomOut);
  const tools = useDocumentTools(document.id, controller);
  const paint = useWorkspaceStore((s) => s.paint);
  const penNodes = useWorkspaceStore((s) => s.penNodes);
  const lockRatio = useWorkspaceStore((s) => s.lockRatio);
  const setLockRatio = useWorkspaceStore((s) => s.setLockRatio);
  const toolPresets = useWorkspaceStore((s) => s.toolPresets);
  const colorSamplers = useWorkspaceStore((s) => s.colorSamplers);
  const setColorSamplers = useWorkspaceStore((s) => s.setColorSamplers);
  const pickingSource = useWorkspaceStore((s) => s.pickingSource);
  const cloneSource = useWorkspaceStore((s) => s.cloneSource);
  const setCloneState = useWorkspaceStore((s) => s.setCloneState);
  const setPaint = useWorkspaceStore((s) => s.setPaint);
  const background = useWorkspaceStore((s) => s.background);
  const layer = selectedId ? findLayer(document, selectedId) : undefined;
  const update = (patch: Record<string, number>) => (layer ? actions.update(layer.id, patch) : null);

  let content: React.ReactNode = null;
  if (!tool) content = null;
  else if (tool.status === 'todo') {
    content = <WText dim>Outil prévu ({tool.note}) : il n’est pas encore disponible.</WText>;
  } else if (tool.behavior.kind === 'mode' && SELECTION_TOOLS.includes(tool.behavior.mode)) {
    content = (
      <>
        {SELECTION_MODES.map((m) => (
          <WIconButton key={m.mode} icon={m.icon} label={m.label} active={selectionMode === m.mode} onPress={() => setSelectionMode(m.mode)} testID={`opt-selection-${m.mode}`} />
        ))}
        <Divider vertical />
        <PaintField label="Contour progressif" value={paint.selectionFeather} suffix="px" min={0} max={250} onCommit={(v) => setPaint({ selectionFeather: v })} testID="opt-selection-feather" />
        <Divider vertical />
        {key === 'lasso-polygon' ? (
          <>
            <WText dim>{polygonPoints.length} point{polygonPoints.length > 1 ? 's' : ''}</WText>
            <TextButton label="Fermer le lasso" disabled={polygonPoints.length < 3} onPress={tools.closePolygon} testID="opt-polygon-close" />
            <TextButton label="Annuler" disabled={polygonPoints.length === 0} onPress={tools.cancelPolygon} testID="opt-polygon-cancel" />
            <Divider vertical />
          </>
        ) : null}
        <TextButton label="Tout sélectionner" onPress={tools.selectAll} />
        <TextButton label="Désélectionner" disabled={!document.selection} onPress={tools.deselect} />
      </>
    );
  } else if (key === 'brush' || key === 'pencil' || key === 'eraser') {
    const prefix = key === 'brush' ? 'brush' : key === 'eraser' ? 'eraser' : 'pencil';
    const sizeKey = `${prefix}Size` as const;
    content = (
      <>
        <PaintField label="Taille" value={paint[sizeKey]} suffix="px" min={1} max={5000} onCommit={(v) => setPaint({ [sizeKey]: v })} testID="opt-brush-size" />
        {key !== 'pencil' ? (
          <>
            <PaintField
              label="Dureté"
              value={key === 'brush' ? paint.brushHardness : paint.eraserHardness}
              suffix="%"
              min={0}
              max={100}
              onCommit={(v) => setPaint(key === 'brush' ? { brushHardness: v } : { eraserHardness: v })}
              testID="opt-brush-hardness"
            />
            <PaintField
              label="Opacité"
              value={key === 'brush' ? paint.brushOpacity : paint.eraserOpacity}
              suffix="%"
              min={1}
              max={100}
              onCommit={(v) => setPaint(key === 'brush' ? { brushOpacity: v } : { eraserOpacity: v })}
              testID="opt-brush-opacity"
            />
          </>
        ) : null}
        {key !== 'pencil' ? (
          <PaintField
            label="Flux"
            value={key === 'brush' ? paint.brushFlow : paint.eraserFlow}
            suffix="%"
            min={1}
            max={100}
            onCommit={(v) => setPaint(key === 'brush' ? { brushFlow: v } : { eraserFlow: v })}
            testID="opt-brush-flow"
          />
        ) : null}
        <WSelect
          label="Pointe"
          value={paint.brushTip === 'square' ? 'Carrée' : 'Ronde'}
          width={84}
          testID="opt-brush-tip"
          entries={[
            { type: 'item', label: 'Ronde', checked: paint.brushTip === 'round', onPress: () => setPaint({ brushTip: 'round' }) },
            { type: 'item', label: 'Carrée', checked: paint.brushTip === 'square', onPress: () => setPaint({ brushTip: 'square' }) },
          ]}
        />
        {key !== 'pencil' ? (
          <>
            <PaintField label="Espacement" value={paint.brushSpacing} suffix="%" min={1} max={200} onCommit={(v) => setPaint({ brushSpacing: v })} testID="opt-brush-spacing" />
            <PaintField label="Lissage" value={paint.brushSmoothing} suffix="%" min={0} max={100} onCommit={(v) => setPaint({ brushSmoothing: v })} testID="opt-brush-smoothing" />
          </>
        ) : null}
        {key !== 'eraser' ? (
          <WSelect
            label="Mode"
            value={BRUSH_MODES.find((m) => m === paint.brushMode) ? BLEND_LABELS[paint.brushMode] : 'Normal'}
            width={120}
            testID="opt-brush-mode"
            entries={BRUSH_MODES.map((m) => ({ type: 'item', label: BLEND_LABELS[m], checked: paint.brushMode === m, onPress: () => setPaint({ brushMode: m }) }))}
          />
        ) : null}
        <Divider vertical />
        <WText dim>{key === 'eraser' ? 'Efface le calque actif (une image est convertie en pixels)' : 'Peint sur le calque de pixels actif (créé au besoin) ; pression du stylet prise en compte'}</WText>
      </>
    );
  } else if (key === 'slice') {
    const count = document.slices?.length ?? 0;
    content = (
      <>
        <WText>
          {count} tranche{count > 1 ? 's' : ''}
        </WText>
        <TextButton label="Effacer les tranches" disabled={count === 0} onPress={() => tools.clearSlices()} testID="opt-clear-slices" />
        <WText dim>Glissez pour tracer une tranche ; Fichier › Exporter les tranches.</WText>
      </>
    );
  } else if (key === 'color-sampler') {
    content = (
      <>
        {colorSamplers.length === 0 ? <WText dim>Touchez l’image : jusqu’à 4 points d’échantillonnage.</WText> : null}
        {colorSamplers.map((pt, i) => {
          const hex = sampleColor(document, currentResources(), pt.x, pt.y);
          return (
            <View key={i} style={styles.group} accessible accessibilityLabel={`Point ${i + 1} : ${hex ?? 'transparent'}`}>
              <WText dim>#{i + 1}</WText>
              <View style={[styles.chip, { backgroundColor: hex ?? 'transparent' }]} />
              <WText>{hex ?? '—'}</WText>
            </View>
          );
        })}
        <TextButton label="Effacer" disabled={colorSamplers.length === 0} onPress={() => setColorSamplers([])} />
      </>
    );
  } else if (RETOUCH_KEYS.includes(key)) {
    const sourced = key === 'clone-stamp' || key === 'healing';
    content = (
      <>
        <PaintField label="Taille" value={paint.brushSize} suffix="px" min={1} max={5000} onCommit={(v) => setPaint({ brushSize: v })} testID="opt-brush-size" />
        <PaintField label="Dureté" value={paint.brushHardness} suffix="%" min={0} max={100} onCommit={(v) => setPaint({ brushHardness: v })} />
        {key === 'background-eraser' ? (
          <PaintField label="Tolérance" value={paint.tolerance} min={0} max={255} onCommit={(v) => setPaint({ tolerance: v })} testID="opt-tolerance" />
        ) : (
          <PaintField label="Intensité" value={paint.strength} suffix="%" min={1} max={100} onCommit={(v) => setPaint({ strength: v })} testID="opt-strength" />
        )}
        {sourced ? (
          <>
            <Divider vertical />
            <TextButton
              label={pickingSource ? 'Touchez la source…' : cloneSource ? 'Nouvelle source' : 'Définir la source'}
              onPress={() => setCloneState({ pickingSource: !pickingSource })}
              testID="opt-clone-source"
            />
            <WText dim>{cloneSource ? `Source : ${Math.round(cloneSource.x)}, ${Math.round(cloneSource.y)}` : 'Aucune source'}</WText>
          </>
        ) : null}
      </>
    );
  } else if (key === 'paint-bucket' || key === 'magic-eraser' || key === 'magic-wand' || key === 'quick-select' || key === 'lasso-magnetic') {
    const selecting = key === 'magic-wand' || key === 'quick-select' || key === 'lasso-magnetic';
    content = (
      <>
        {selecting
          ? SELECTION_MODES.map((m) => (
              <WIconButton key={m.mode} icon={m.icon} label={m.label} active={selectionMode === m.mode} onPress={() => setSelectionMode(m.mode)} />
            ))
          : null}
        {selecting ? <Divider vertical /> : null}
        {key === 'lasso-magnetic' ? (
          <PaintField label="Largeur de détection" value={paint.edgeRadius} suffix="px" min={1} max={100} onCommit={(v) => setPaint({ edgeRadius: v })} testID="opt-edge-radius" />
        ) : (
          <>
            <PaintField label="Tolérance" value={paint.tolerance} min={0} max={255} onCommit={(v) => setPaint({ tolerance: v })} testID="opt-tolerance" />
            {key !== 'quick-select' ? <WCheckbox label="Pixels contigus" checked={paint.contiguous} onChange={(v) => setPaint({ contiguous: v })} testID="opt-contiguous" /> : null}
            {key === 'magic-eraser' || key === 'paint-bucket' ? (
              <>
                <WCheckbox label="Lissage" checked={paint.antialias} onChange={(v) => setPaint({ antialias: v })} testID="opt-antialias" />
                <PaintField label="Opacité" value={paint.fillOpacity} suffix="%" min={1} max={100} onCommit={(v) => setPaint({ fillOpacity: v })} testID="opt-fill-opacity" />
              </>
            ) : null}
            <WCheckbox label="Tous les calques" checked={paint.sampleAll} onChange={(v) => setPaint({ sampleAll: v })} testID="opt-sample-all" />
          </>
        )}
      </>
    );
  } else if (key === 'gradient') {
    content = (
      <>
        {GRADIENT_KINDS.map((g) => (
          <WIconButton key={g.kind} icon={g.icon} label={g.label} active={paint.gradientKind === g.kind} onPress={() => setPaint({ gradientKind: g.kind })} testID={`opt-gradient-${g.kind}`} />
        ))}
        <Divider vertical />
        <View style={[styles.chip, { backgroundColor: foreground }]} />
        <WText dim>→</WText>
        <View style={[styles.chip, paint.gradientTransparent ? styles.chipTransparent : { backgroundColor: background }]} />
        <WCheckbox label="Vers transparent" checked={paint.gradientTransparent} onChange={(v) => setPaint({ gradientTransparent: v })} />
        <WCheckbox label="Inverser" checked={paint.gradientReverse} onChange={(v) => setPaint({ gradientReverse: v })} />
        <PaintField label="Opacité" value={paint.gradientOpacity} suffix="%" min={1} max={100} onCommit={(v) => setPaint({ gradientOpacity: v })} />
        <WText dim>Glissez du point de départ au point d’arrivée (dans la sélection s’il y en a une).</WText>
      </>
    );
  } else if (key === 'eyedropper') {
    content = (
      <>
        <View style={[styles.chip, { backgroundColor: foreground }]} accessible accessibilityLabel={`Couleur de premier plan ${foreground}`} />
        <WText>{foreground}</WText>
        <WText dim>Touchez l’image pour prendre une couleur (tous les calques visibles).</WText>
      </>
    );
  } else if (key === 'crop') {
    content = cropBox ? (
      <>
        <WText>
          {cropBox.width} × {cropBox.height} px
        </WText>
        <Divider vertical />
        <TextButton label="Valider le recadrage" onPress={tools.applyCrop} testID="opt-crop-apply" />
        <TextButton label="Annuler" onPress={tools.cancelCrop} testID="opt-crop-cancel" />
      </>
    ) : (
      <>
        <WText dim>Glissez sur la toile pour tracer le cadre à garder.</WText>
        <TextButton label="Recadrer sur la sélection" disabled={!document.selection} onPress={tools.cropToSelection} />
      </>
    );
  } else if (key === 'move' && layer?.type !== 'text') {
    const shape = layer?.type === 'shape' ? layer : undefined;
    const objectEditable = !!layer && !layer.locked && !isDocumentWide(layer);
    content = (
      <>
        <WCheckbox label="Sélection auto :" checked={autoSelect} onChange={setAutoSelect} testID="opt-auto-select" />
        <WSelect
          label="Cible de la sélection auto"
          value="Calque"
          width={86}
          entries={[{ type: 'item', label: 'Calque', checked: true, disabled: true }, { type: 'item', label: 'Groupe', planned: true, right: 'phase 9' }]}
        />
        <WCheckbox label="Afficher les options de transformation" checked={showControls} onChange={setShowControls} testID="opt-transform-controls" />
        <Divider vertical />
        <GeometryFields
          layer={layer}
          onCommit={(patch) => {
            // Proportions verrouillées : la largeur entraîne la hauteur, et inversement.
            if (lockRatio && layer && patch.width !== undefined && !('height' in patch)) return update({ width: patch.width, height: Math.max(1, (layer.height * patch.width) / layer.width) });
            if (lockRatio && layer && patch.height !== undefined && !('width' in patch)) return update({ height: patch.height, width: Math.max(1, (layer.width * patch.height) / layer.height) });
            return update(patch);
          }}
        />
        <WIconButton icon={lockRatio ? 'link-variant' : 'link-variant-off'} label="Conserver les proportions" active={lockRatio} onPress={() => setLockRatio(!lockRatio)} testID="opt-lock-ratio" />
        <WNumberField
          label="Opacité"
          value={Math.round((layer?.opacity ?? 1) * 100)}
          suffix="%"
          width={58}
          editable={!!layer && !layer.locked}
          onCommit={(v) => (v < 0 || v > 100 ? 'Entre 0 et 100 %.' : update({ opacity: v / 100 }))}
          testID="opt-opacity"
        />
        <WIconButton icon="flip-horizontal" label="Symétrie horizontale du calque" disabled={!objectEditable} onPress={() => layer && tools.flipLayer(layer.id, 'horizontal')} testID="opt-flip-h" />
        <WIconButton icon="flip-vertical" label="Symétrie verticale du calque" disabled={!objectEditable} onPress={() => layer && tools.flipLayer(layer.id, 'vertical')} testID="opt-flip-v" />
        {shape ? (
          <>
            <Divider vertical />
            <ColorChip
              label="Remplissage"
              color={shape.fill}
              disabled={!objectEditable}
              onApply={() => actions.setStyle(shape.id, { color: foreground })}
              onPick={(hex) => actions.setStyle(shape.id, { color: hex })}
            />
            <ColorChip
              label="Contour"
              color={shape.stroke?.color ?? '#000000'}
              disabled={!objectEditable}
              onApply={() => actions.setStyle(shape.id, { stroke: { color: foreground, width: shape.stroke?.width || 2 } })}
              onPick={(hex) => actions.setStyle(shape.id, { stroke: { color: hex, width: shape.stroke?.width || 2 } })}
            />
            <WNumberField
              label="Épaisseur"
              value={shape.stroke?.width ?? 0}
              suffix="px"
              width={56}
              editable={objectEditable}
              onCommit={(w) => actions.setStyle(shape.id, { stroke: { color: shape.stroke?.color ?? '#000000', width: w } })}
              testID="opt-shape-stroke-width"
            />
            {shape.shape === 'rounded-rectangle' ? (
              <WNumberField label="Coins" value={shape.cornerRadius ?? 0} suffix="px" width={56} editable={objectEditable} onCommit={(cornerRadius) => actions.setStyle(shape.id, { cornerRadius })} testID="opt-corner-radius" />
            ) : null}
          </>
        ) : null}
        <Divider vertical />
        {ALIGN.map((a) => (
          <WIconButton key={a.edge} icon={a.icon} label={a.label} disabled={!layer || layer.locked} onPress={() => layer && actions.align(layer.id, a.edge)} />
        ))}
      </>
    );
  } else if (key === 'hand' || key === 'zoom') {
    content = (
      <>
        {key === 'zoom' ? (
          <>
            <WIconButton icon="magnify-plus-outline" label="Toucher : zoom avant" active={!zoomOut} onPress={() => setZoomOut(false)} testID="opt-zoom-in-mode" />
            <WIconButton icon="magnify-minus-outline" label="Toucher : zoom arrière" active={zoomOut} onPress={() => setZoomOut(true)} testID="opt-zoom-out-mode" />
            <Divider vertical />
          </>
        ) : null}
        <WIconButton icon="magnify-minus-outline" label="Zoom arrière" onPress={() => controller.current?.zoomBy(1 / ZOOM_STEP)} />
        <WIconButton icon="magnify-plus-outline" label="Zoom avant" onPress={() => controller.current?.zoomBy(ZOOM_STEP)} />
        <Divider vertical />
        <Pressable accessibilityRole="button" accessibilityLabel="100 %" onPress={() => controller.current?.setZoomPercent(100)} style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}>
          <WText>100 %</WText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Ajuster à l’écran" onPress={() => controller.current?.fitToScreen()} style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}>
          <WText>Ajuster à l’écran</WText>
        </Pressable>
        <Divider vertical />
        <WText dim>Un doigt déplace la vue ; deux doigts zooment ; double tap : ajuster ou 100 %</WText>
      </>
    );
  } else if (key === 'pen' || key === 'curvature-pen' || key === 'freeform-pen' || key === 'direct-select') {
    content = (
      <>
        {key === 'pen' || key === 'curvature-pen' ? (
          <>
            <WText dim>
              {penNodes.length} point{penNodes.length > 1 ? 's' : ''}
            </WText>
            <TextButton label="Fermer le tracé" disabled={penNodes.length < 3} onPress={() => tools.vector.finishPen(true)} testID="opt-pen-close" />
            <TextButton label="Terminer (ouvert)" disabled={penNodes.length < 2} onPress={() => tools.vector.finishPen(false)} testID="opt-pen-finish" />
            <TextButton label="Annuler" disabled={penNodes.length === 0} onPress={tools.vector.cancelPen} />
            <Divider vertical />
          </>
        ) : null}
        <WText dim>
          {key === 'direct-select'
            ? 'Glissez un point du tracé sélectionné pour le déplacer.'
            : 'Tracé fermé : rempli de la couleur de premier plan ; ouvert : contour.'}
        </WText>
      </>
    );
  } else if (key === 'type-horizontal' || key === 'type-vertical' || key === 'type-mask' || (key === 'move' && layer?.type === 'text')) {
    const text = layer?.type === 'text' ? layer : undefined;
    const off = !text || text.locked;
    content = (
      <>
        {key === 'type-mask' ? <WText dim>Touchez l’image pour créer une sélection en forme de texte.</WText> : null}
        <WSelect
          label="Police"
          value={text?.fontFamily ?? 'Inter'}
          width={140}
          entries={TEXT_FONTS.map((f) => ({ type: 'item', label: f, checked: text?.fontFamily === f, disabled: off, onPress: () => text && actions.setStyle(text.id, { fontFamily: f }) }))}
        />
        <WSelect
          label="Graisse"
          value={text?.bold ? 'Gras' : 'Normal'}
          width={96}
          entries={[
            { type: 'item', label: 'Normal', checked: text ? !text.bold : false, disabled: off, onPress: () => text && actions.setStyle(text.id, { bold: false }) },
            { type: 'item', label: 'Gras', checked: text?.bold, disabled: off, onPress: () => text && actions.setStyle(text.id, { bold: true }) },
          ]}
        />
        <WNumberField label="Taille" value={text?.fontSize ?? 0} suffix="px" editable={!off} onCommit={(fontSize) => (text ? actions.setStyle(text.id, { fontSize }) : null)} testID="opt-font-size" />
        <Divider vertical />
        {(['left', 'center', 'right'] as const).map((align) => (
          <WIconButton
            key={align}
            icon={`format-align-${align}`}
            label={{ left: 'Aligner le texte à gauche', center: 'Centrer le texte', right: 'Aligner le texte à droite' }[align]}
            active={text?.align === align}
            disabled={off}
            onPress={() => text && actions.setStyle(text.id, { align })}
          />
        ))}
        <Divider vertical />
        <ColorChip
          label="Couleur du texte"
          color={text?.color ?? foreground}
          disabled={off}
          onApply={() => text && actions.setStyle(text.id, { color: foreground })}
          onPick={(hex) => (text ? actions.setStyle(text.id, { color: hex }) : null)}
        />
        {text ? (
          <>
            <WIconButton icon="format-italic" label="Italique" active={!!text.italic} disabled={off} onPress={() => actions.setStyle(text.id, { italic: !text.italic })} />
            <WIconButton icon="format-underline" label="Souligné" active={!!text.underline} disabled={off} onPress={() => actions.setStyle(text.id, { underline: !text.underline })} />
            <WIconButton icon="format-text-rotation-vertical" label="Texte vertical" active={!!text.vertical} disabled={off} onPress={() => actions.setStyle(text.id, { vertical: !text.vertical })} />
            <WNumberField label="Interlignage" value={Math.round((text.lineHeight ?? 1.2) * 100)} suffix="%" width={60} editable={!off} onCommit={(v) => actions.setStyle(text.id, { lineHeight: v / 100 })} testID="opt-line-height" />
            <WNumberField label="Approche" value={text.letterSpacing ?? 0} suffix="px" width={56} editable={!off} onCommit={(letterSpacing) => actions.setStyle(text.id, { letterSpacing })} testID="opt-letter-spacing" />
            <WNumberField label="Angle" value={text.rotation} suffix="°" width={56} editable={!off && !text.locks.position} onCommit={(rotation) => actions.update(text.id, { rotation })} testID="opt-text-angle" />
            <TextButton label="Modifier le texte…" disabled={off} onPress={() => useWorkspaceStore.getState().setTextEditId(text.id)} testID="opt-edit-text" />
          </>
        ) : (
          <WText dim>Touchez la toile pour ajouter un texte ; touchez un texte pour le modifier.</WText>
        )}
      </>
    );
  } else if (key.startsWith('shape-')) {
    content = (
      <>
        {key === 'shape-custom' ? (
          <WSelect
            label="Forme"
            value={CUSTOM_SHAPES.find((c) => c.kind === shapeKind)?.label ?? 'Étoile'}
            width={96}
            testID="opt-custom-shape"
            entries={CUSTOM_SHAPES.map((c) => ({ type: 'item', label: c.label, checked: shapeKind === c.kind, onPress: () => setShapeKind(c.kind) }))}
          />
        ) : null}
        <View style={styles.group}>
          <WText dim>Fond</WText>
          <View style={[styles.chip, { backgroundColor: foreground }]} accessible accessibilityLabel={`Couleur de fond des nouvelles formes : ${foreground}`} />
        </View>
        <View style={styles.group}>
          <WText dim>Contour</WText>
          <View style={[styles.chip, { backgroundColor: shapeStroke.color }]} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Couleur du contour : couleur de premier plan (${foreground})`}
            onPress={() => setShapeStroke({ ...shapeStroke, color: foreground.toUpperCase() })}
            style={({ pressed }) => [styles.applyButton, pressed && styles.pressed]}
          >
            <View style={[styles.miniChip, { backgroundColor: foreground }]} />
          </Pressable>
          <WNumberField
            label="Épaisseur du contour"
            hideLabel
            value={shapeStroke.width}
            suffix="px"
            width={56}
            onCommit={(width) => (width < 0 || width > 1000 ? 'Entre 0 et 1000 px.' : (setShapeStroke({ ...shapeStroke, width }), null))}
            testID="opt-stroke-width"
          />
        </View>
        <Divider vertical />
        <WText dim>Glissez pour tracer ; touchez pour poser une forme.</WText>
      </>
    );
  }

  return (
    <View style={styles.bar} testID="options-bar">
      <WIconButton icon="home-outline" label="Accueil" size={17} onPress={goHome} testID="opt-home" />
      {tool ? (
        <View style={styles.toolName}>
          <WSelect
            label={`Outil ${tool.label}, paramètres prédéfinis`}
            value=""
            icon={tool.icon}
            width={52}
            entries={[
              { type: 'header', label: tool.label },
              {
                type: 'item',
                label: 'Réinitialiser l’outil',
                onPress: () => {
                  setAutoSelect(true);
                  setShowControls(true);
                  setPaint(DEFAULT_PAINT);
                },
              },
              { type: 'header', label: 'Paramètres prédéfinis (pinceaux, tolérance…)' },
              ...toolPresets.map((p): MenuEntry => ({ type: 'item', label: p.name, onPress: () => setPaint(p.paint) })),
              { type: 'item', label: 'Enregistrer les réglages actuels…', onPress: () => useWorkspaceStore.getState().setDocumentDialog('toolPreset') },
            ]}
          />
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} style={styles.flex}>
        {content}
      </ScrollView>
      <View style={styles.right}>
        <WIconButton icon="magnify" label="Rechercher dans l’application" size={17} onPress={() => useWorkspaceStore.getState().setStudioDialog('search')} testID="app-search-button" />
        <WSelect
          label="Espace de travail"
          value=""
          icon="dock-window"
          width={52}
          testID="opt-workspace"
          entries={[
            { type: 'item', label: `${DEFAULT_WORKSPACE} (par défaut)`, checked: workspaceName === DEFAULT_WORKSPACE, onPress: () => applyWorkspace(DEFAULT_WORKSPACE) },
            ...Object.keys(BUILTIN_WORKSPACES).map((name): MenuEntry => ({ type: 'item', label: name, checked: workspaceName === name, onPress: () => applyWorkspace(name) })),
            ...(savedWorkspaces.length ? [{ type: 'separator' } as MenuEntry] : []),
            ...savedWorkspaces.map((w): MenuEntry => ({ type: 'item', label: w.name, checked: workspaceName === w.name, onPress: () => applyWorkspace(w.name) })),
            { type: 'separator' },
            { type: 'item', label: `Réinitialiser ${workspaceName}`, onPress: resetWorkspace },
            { type: 'item', label: 'Nouvel espace de travail…', onPress: () => setWorkspaceDialog('new') },
          ]}
        />
        <WIconButton icon="export-variant" label="Exporter" size={17} onPress={() => openExport(document.id)} testID="opt-export" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: wsMetrics.optionsBar, flexDirection: 'row', alignItems: 'center', backgroundColor: ws.chrome, borderBottomWidth: 1, borderBottomColor: ws.border },
  flex: { flex: 1 },
  toolName: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, height: '100%', borderRightWidth: 1, borderRightColor: ws.divider },
  right: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, borderLeftWidth: 1, borderLeftColor: ws.divider, height: '100%' },
  content: { alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipTransparent: { width: 22, height: 22, borderRadius: 3, borderWidth: 1, borderColor: ws.border, borderStyle: 'dashed' },
  chip: { width: 22, height: 22, borderRadius: 3, borderWidth: 1, borderColor: ws.border },
  miniChip: { width: 14, height: 14, borderRadius: 2, borderWidth: 1, borderColor: ws.border },
  applyButton: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 26, paddingHorizontal: 6, borderRadius: 3, backgroundColor: ws.input, borderWidth: 1, borderColor: ws.border },
  textButton: { height: 26, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 3, backgroundColor: ws.input, borderWidth: 1, borderColor: ws.border },
  pressed: { backgroundColor: ws.raised },
  off: { opacity: 0.45 },
});
