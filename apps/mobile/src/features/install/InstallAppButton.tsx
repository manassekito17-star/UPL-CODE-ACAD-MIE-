import { useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import { installState, openInstallGuide, promptInstall, subscribeInstall } from '@/services/install/install';
import { colors, radius, spacing } from '@/theme';

export interface InstallAppButtonProps {
  /** Texte affiché quand l'application est déjà installée (null : rien n'est affiché). */
  installedText?: string | null;
  testID?: string;
}

/**
 * « Installer l'application » : ouvre la fenêtre d'installation du navigateur
 * quand il en propose une, sinon la page de consignes (/installer/).
 * Rien n'est affiché dans l'application native.
 */
export function InstallAppButton({ installedText = null, testID = 'install-app' }: InstallAppButtonProps) {
  const state = useSyncExternalStore(subscribeInstall, installState, installState);
  const [refused, setRefused] = useState(false);

  if (state === 'native') return null;
  if (state === 'installed') {
    return installedText ? (
      <View style={styles.installed} testID={`${testID}-done`}>
        <Icon name="check-circle-outline" size={20} color={colors.success} />
        <AppText tone="secondary">{installedText}</AppText>
      </View>
    ) : null;
  }

  const press = async () => {
    if (state !== 'ready') {
      openInstallGuide();
      return;
    }
    const outcome = await promptInstall();
    if (outcome === 'dismissed') setRefused(true);
    if (outcome === 'unavailable') openInstallGuide();
  };

  const hint =
    state === 'ios'
      ? 'Sur iPhone : Partager › Sur l’écran d’accueil (consignes détaillées).'
      : state === 'ready'
        ? 'Gratuit. L’icône s’ajoute à l’écran d’accueil et l’application s’ouvre en plein écran.'
        : 'Consignes pour Chrome, Edge ou Samsung Internet.';

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Installer l’application"
        accessibilityHint={hint}
        onPress={() => void press()}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        testID={testID}
      >
        <Icon name="cellphone-arrow-down" size={20} color={colors.accent} />
        <AppText variant="subtitle">Installer l’application</AppText>
      </Pressable>
      <AppText variant="caption" tone="secondary">
        {refused ? 'Installation annulée. Vous pourrez la relancer à tout moment depuis ce bouton.' : hint}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs, alignItems: 'flex-start' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  pressed: { backgroundColor: colors.panel },
  installed: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
