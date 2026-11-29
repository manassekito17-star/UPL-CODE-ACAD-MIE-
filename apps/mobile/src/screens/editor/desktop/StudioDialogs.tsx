import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/ui';
import { WCheckbox, WText } from '@/components/workspace/ui';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { ws, wsMetrics } from '@/theme';

import { TOOL_FAMILIES, isUsable, toolMode } from '../toolFamilies';
import { useMenus } from './useMenus';

/**
 * Boîtes de l'espace studio (phase 7) : recherche dans l'application (toutes
 * les commandes des menus et tous les outils), guide des outils,
 * personnalisation de la barre d'outils.
 */

interface Command {
  label: string;
  where: string;
  run: () => void;
}

const normalize = (t: string) =>
  t
    .toLocaleLowerCase('fr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function SearchBody({ onClose }: { onClose: () => void }) {
  const menus = useMenus();
  const [query, setQuery] = useState('');
  const commands = useMemo<Command[]>(() => {
    const out: Command[] = [];
    for (const menu of menus) {
      for (const e of menu.entries) {
        if (e.type === 'item' && e.onPress && !e.disabled && !e.planned) out.push({ label: e.label, where: menu.title, run: e.onPress });
      }
    }
    for (const family of TOOL_FAMILIES) {
      for (const tool of family.items) {
        if (!isUsable(tool)) continue;
        out.push({
          label: tool.label,
          where: `Outil (${family.shortcut})`,
          run: () => {
            const ws = useWorkspaceStore.getState();
            ws.setRailTool(family.id, tool.key);
            if (tool.behavior.kind === 'shape') ws.setShapeKind(tool.behavior.shape);
            const mode = toolMode(tool);
            if (mode) useEditorUiStore.getState().setTool(mode);
          },
        });
      }
    }
    return out;
  }, [menus]);
  const q = normalize(query.trim());
  const found = q ? commands.filter((c) => normalize(c.label).includes(q)).slice(0, 40) : [];
  return (
    <View style={styles.card} testID="app-search">
      <TextInput
        autoFocus
        accessibilityLabel="Rechercher une commande ou un outil"
        placeholder="Rechercher une commande ou un outil…"
        placeholderTextColor={ws.textDisabled}
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => {
          if (found[0]) {
            onClose();
            found[0].run();
          }
        }}
        style={styles.input}
        testID="app-search-input"
      />
      <ScrollView style={styles.list}>
        {q && found.length === 0 ? <WText dim>Aucun résultat.</WText> : null}
        {found.map((c) => (
          <Pressable
            key={`${c.where}/${c.label}`}
            accessibilityRole="button"
            accessibilityLabel={`${c.label} (${c.where})`}
            onPress={() => {
              onClose();
              c.run();
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <WText style={styles.flex}>{c.label}</WText>
            <WText dim>{c.where}</WText>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function GuideBody() {
  return (
    <ScrollView style={styles.list} testID="tool-guide">
      {TOOL_FAMILIES.map((family) => (
        <View key={family.id} style={styles.section}>
          <WText style={styles.title}>
            {family.label} ({family.shortcut})
          </WText>
          {family.items.map((tool) => (
            <View key={tool.key} style={styles.guideRow}>
              <Icon name={tool.icon} size={16} color={isUsable(tool) ? ws.text : ws.textDisabled} />
              <View style={styles.flex}>
                <WText disabled={!isUsable(tool)}>{tool.label}</WText>
                {tool.note ? (
                  <WText dim style={styles.small}>
                    {isUsable(tool) ? tool.note : `Prévu · ${tool.note}`}
                  </WText>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

function ToolbarBody() {
  const hidden = useWorkspaceStore((s) => s.hiddenFamilies);
  const toggle = useWorkspaceStore((s) => s.toggleFamilyHidden);
  return (
    <ScrollView style={styles.list} testID="toolbar-customize">
      <WText dim style={styles.small}>
        Familles d’outils affichées dans la barre (les raccourcis restent actifs).
      </WText>
      {TOOL_FAMILIES.map((family) => (
        <WCheckbox key={family.id} label={`${family.label} (${family.shortcut})`} checked={!hidden.includes(family.id)} onChange={() => toggle(family.id)} />
      ))}
    </ScrollView>
  );
}

export function StudioDialogs() {
  const dialog = useWorkspaceStore((s) => s.studioDialog);
  const setDialog = useWorkspaceStore((s) => s.setStudioDialog);
  const close = () => setDialog(null);
  const title = dialog === 'guide' ? 'Guide des outils' : dialog === 'toolbar' ? 'Modifier la barre d’outils' : '';
  return (
    <Modal visible={dialog !== null} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Fermer">
        <Pressable style={styles.sheet} onPress={() => undefined}>
          {dialog === 'search' ? (
            <SearchBody onClose={close} />
          ) : (
            <View style={styles.card}>
              <View style={styles.header}>
                <WText style={styles.title}>{title}</WText>
                <Pressable accessibilityRole="button" accessibilityLabel="Fermer" onPress={close} hitSlop={8}>
                  <Icon name="close" size={18} color={ws.text} />
                </Pressable>
              </View>
              {dialog === 'guide' ? <GuideBody /> : <ToolbarBody />}
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', paddingTop: 60, paddingHorizontal: 16 },
  sheet: { width: '100%', maxWidth: 560 },
  card: { backgroundColor: ws.panel, borderRadius: 6, borderWidth: 1, borderColor: ws.border, padding: 10, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { height: 36, color: ws.text, backgroundColor: ws.input, borderRadius: 4, paddingHorizontal: 10, fontSize: 14 },
  list: { maxHeight: 460 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingHorizontal: 6, borderRadius: 3 },
  pressed: { backgroundColor: ws.accent },
  flex: { flex: 1 },
  section: { paddingVertical: 4, gap: 2 },
  title: { fontWeight: '600' },
  guideRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  small: { fontSize: wsMetrics.smallFontSize },
});
