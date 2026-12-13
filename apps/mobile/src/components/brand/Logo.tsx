import { Image, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { APP_NAME, APP_TAGLINE } from '@/constants/app';
import { spacing } from '@/theme';

// Oiseau multicolore de ZENORA DESIGN, détouré sur fond transparent.
const OISEAU = require('../../../assets/brand/oiseau.png');
const RATIO = 185 / 320; // largeur / hauteur de l'image

export interface LogoProps {
  /** Taille de référence : l'oiseau, plus haut que large, fait 1,3 fois cette hauteur. */
  size?: number;
  showName?: boolean;
}

/** Logo ZENORA DESIGN : l'oiseau multicolore, suivi du nom et du slogan. */
export function Logo({ size = 44, showName = true }: LogoProps) {
  const height = Math.round(size * 1.3);
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel={`Logo ${APP_NAME}`}>
      <Image source={OISEAU} style={{ width: height * RATIO, height }} resizeMode="contain" />
      {showName ? (
        <View>
          <AppText variant="title" style={styles.name}>
            {APP_NAME}
          </AppText>
          <AppText variant="caption" tone="secondary">
            {APP_TAGLINE}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { letterSpacing: 0.5 },
});
