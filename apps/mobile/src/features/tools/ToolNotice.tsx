import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { colors } from '@/theme';

/**
 * Messages des outils sur la toile (téléphone, espace studio) : le panneau
 * Calques, qui les affiche aussi, y est le plus souvent replié. Le bandeau se
 * retire au bout de 7 s ou en le touchant ; la toile reste utilisable autour.
 * Placé au-dessus des boutons Annuler et Rétablir de la toile.
 */
export function ToolNotice() {
  const notice = useEditorUiStore((s) => s.notice);
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setHidden(notice), 7000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice || hidden === notice) return null;
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <Pressable accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityHint="Toucher pour fermer" onPress={() => setHidden(notice)} style={styles.card} testID="tool-notice">
        <Icon name="alert-circle-outline" size={18} color={colors.warning} />
        <AppText variant="caption" style={styles.text}>
          {notice}
        </AppText>
        <Icon name="close" size={16} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, bottom: 68, alignItems: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 520, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.warning },
  text: { flexShrink: 1 },
});
