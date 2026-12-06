import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { WText } from '@/components/workspace/ui';
import { normalizeHexColor } from '@/engine/layers';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { ws, wsMetrics } from '@/theme';

/** Briques des panneaux de propriétés : section titrée, ligne d'information, couleur. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <WText style={styles.sectionTitle} dim>
        {title}
      </WText>
      {children}
    </View>
  );
}

export function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.info} accessible accessibilityLabel={`${label} : ${value}`}>
      <WText dim>{label}</WText>
      <WText style={styles.infoValue} numberOfLines={1}>
        {value}
      </WText>
    </View>
  );
}

/** Couleur : pastille, code hexadécimal modifiable, bouton « couleur de premier plan ». */
export function ColorRow({ label, value, editable, onCommit, testID }: { label: string; value: string; editable: boolean; onCommit: (hex: string) => string | null; testID?: string }) {
  const foreground = useWorkspaceStore((s) => s.foreground);
  const openColorPicker = useWorkspaceStore((s) => s.openColorPicker);
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  const [error, setError] = useState<string | null>(null);
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  const commit = () => {
    if (text === value) return;
    const hex = normalizeHexColor(text);
    const message = hex ? onCommit(hex) : 'Code couleur invalide (ex. #3685FF).';
    setError(message);
    if (message) setText(value);
  };
  return (
    <View>
      <View style={styles.colorRow}>
        <WText dim style={styles.colorLabel}>
          {label}
        </WText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} ${value} : ouvrir le sélecteur de couleurs`}
          disabled={!editable}
          onPress={() => openColorPicker({ title: label, initial: value, apply: (hex) => onCommit(hex) })}
          style={[styles.chip, { backgroundColor: value }]}
          testID={testID ? `${testID}-chip` : undefined}
        />
        <TextInput
          accessibilityLabel={`${label} (code hexadécimal)`}
          value={text}
          editable={editable}
          onChangeText={setText}
          onBlur={commit}
          onSubmitEditing={commit}
          autoCapitalize="characters"
          maxLength={7}
          style={[styles.hex, !editable && styles.off]}
          testID={testID}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Appliquer la couleur de premier plan (${foreground})`}
          disabled={!editable}
          onPress={() => setError(onCommit(foreground.toUpperCase()))}
          style={({ pressed }) => [styles.fgButton, pressed && styles.pressed, !editable && styles.off]}
        >
          <View style={[styles.miniChip, { backgroundColor: foreground }]} />
        </Pressable>
      </View>
      {error ? <WText style={styles.error}>{error}</WText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 6, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: ws.header },
  sectionTitle: { fontSize: wsMetrics.smallFontSize, textTransform: 'uppercase', letterSpacing: 0.6 },
  info: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  infoValue: { flexShrink: 1, textAlign: 'right' },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  colorLabel: { width: 78 },
  chip: { width: 22, height: 22, borderRadius: 3, borderWidth: 1, borderColor: ws.border },
  hex: { width: 80, height: 26, paddingVertical: 0, paddingHorizontal: 6, color: ws.text, fontSize: wsMetrics.fontSize, backgroundColor: ws.input, borderRadius: 3, borderWidth: 1, borderColor: ws.border },
  fgButton: { width: 30, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 3, backgroundColor: ws.input, borderWidth: 1, borderColor: ws.border },
  miniChip: { width: 14, height: 14, borderRadius: 2, borderWidth: 1, borderColor: ws.border },
  pressed: { backgroundColor: ws.raised },
  off: { opacity: 0.5 },
  error: { color: '#FF7A7A', fontSize: wsMetrics.smallFontSize, marginTop: 2 },
});
