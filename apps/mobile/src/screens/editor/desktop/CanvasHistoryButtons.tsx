import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui';
import { useHistory } from '@/features/history/useHistory';
import { ws } from '@/theme';

/**
 * Annuler et Rétablir à portée de doigt, en bas à gauche de la toile :
 * sur téléphone et tablette, sans clavier, le panneau Historique et
 * Ctrl+Z ne sont pas pratiques. Grisés quand il n'y a rien à annuler.
 */
export function CanvasHistoryButtons({ documentId }: { documentId: string }) {
  const h = useHistory(documentId);
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View style={styles.bar} accessibilityRole="toolbar" accessibilityLabel="Historique">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Annuler la dernière action"
          accessibilityHint={h.undoLabel ? `Annuler : ${h.undoLabel}` : 'Rien à annuler'}
          accessibilityState={{ disabled: !h.canUndo }}
          disabled={!h.canUndo}
          onPress={h.undo}
          hitSlop={6}
          style={({ pressed }) => [styles.button, pressed && styles.pressed, !h.canUndo && styles.off]}
          testID="canvas-undo"
        >
          <Icon name="undo" size={22} color={ws.text} />
        </Pressable>
        <View style={styles.sep} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Rétablir l’action annulée"
          accessibilityHint={h.redoLabel ? `Rétablir : ${h.redoLabel}` : 'Rien à rétablir'}
          accessibilityState={{ disabled: !h.canRedo }}
          disabled={!h.canRedo}
          onPress={h.redo}
          hitSlop={6}
          style={({ pressed }) => [styles.button, pressed && styles.pressed, !h.canRedo && styles.off]}
          testID="canvas-redo"
        >
          <Icon name="redo" size={22} color={ws.text} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, bottom: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', borderRadius: 22, backgroundColor: ws.panel, borderWidth: 1, borderColor: ws.border, overflow: 'hidden' },
  button: { width: 46, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: ws.selected },
  off: { opacity: 0.35 },
  sep: { width: 1, height: 24, backgroundColor: ws.border },
});
