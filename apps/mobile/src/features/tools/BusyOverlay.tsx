import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { colors } from '@/theme';

/** Indicateur des traitements lourds (réglages, filtres) : l'utilisateur sait que le calcul est en cours. */
export function BusyOverlay() {
  const label = useWorkspaceStore((s) => s.busyLabel);
  return (
    <Modal visible={label !== null} transparent animationType="none" statusBarTranslucent>
      <View style={styles.backdrop} accessibilityLiveRegion="polite" testID="busy-overlay">
        <View style={styles.card}>
          <ActivityIndicator color={colors.accent} />
          <AppText>Traitement : {label}…</AppText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
});
