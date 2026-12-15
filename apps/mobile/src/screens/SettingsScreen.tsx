import Constants from 'expo-constants';
import { Platform, StyleSheet, View } from 'react-native';

import { AppText, Button, Panel, Screen, SegmentedControl, type SegmentOption } from '@/components/ui';
import { APP_NAME } from '@/constants/app';
import { useAccessStore } from '@/features/access/accessStore';
import { InstallAppButton } from '@/features/install/InstallAppButton';
import { setAutoSave, usePersistenceStore } from '@/features/persistence';
import { spacing } from '@/theme';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label} : ${value}`}>
      <AppText tone="secondary">{label}</AppText>
      <AppText variant="label">{value}</AppText>
    </View>
  );
}

const AUTOSAVE_OPTIONS: readonly SegmentOption<'off' | '30' | '60' | '300'>[] = [
  { value: 'off', label: 'Désactivée' },
  { value: '30', label: '30 s' },
  { value: '60', label: '1 min' },
  { value: '300', label: '5 min' },
];

export function SettingsScreen() {
  const version = Constants.expoConfig?.version ?? 'inconnue';
  const autoSave = usePersistenceStore((s) => s.preferences.autoSaveSeconds);
  const profile = useAccessStore((s) => s.profile);
  const signOut = useAccessStore((s) => s.signOut);
  return (
    <Screen testID="settings-screen">
      <Panel title="Application">
        <Row label="Nom" value={APP_NAME} />
        <Row label="Version" value={version} />
        <Row label="Plateforme" value={`${Platform.OS} ${String(Platform.Version)}`} />
        <InstallAppButton installedText="Application installée sur cet appareil." testID="settings-install" />
      </Panel>

      <Panel title="Enregistrement">
        <SegmentedControl
          label="Sauvegarde automatique des projets déjà enregistrés"
          options={AUTOSAVE_OPTIONS}
          value={autoSave === null ? 'off' : (String(autoSave) as '30' | '60' | '300')}
          onChange={(v) => void setAutoSave(v === 'off' ? null : Number(v))}
        />
        <AppText variant="caption" tone="secondary">
          Désactivée, la version enregistrée ne change qu’avec Fichier › Enregistrer. Dans tous les cas, vos
          modifications sont copiées en continu : après une interruption (application fermée par le système,
          batterie vide), elles vous sont proposées à la réouverture.
        </AppText>
      </Panel>

      {profile ? (
        <Panel title="Compte">
          <Row label="Inscrit" value={`${profile.prenom} ${profile.nom}`} />
          <Row label="Poste" value={profile.poste} />
          <Row label="Province" value={profile.province} />
          <Row label="Téléphone" value={profile.telephone} />
          <Button
            label="Se déconnecter de cet appareil"
            variant="secondary"
            hint="Vos projets restent sur l’appareil ; l’inscription sera redemandée."
            onPress={() => void signOut()}
            testID="settings-sign-out"
          />
        </Panel>
      ) : null}

      <Panel title="Confidentialité">
        <AppText tone="secondary">
          Seules vos informations d’inscription (nom, prénom, poste, province, téléphone) sont enregistrées sur notre
          serveur, pour gérer votre accès. Vos projets et vos photos restent sur cet appareil : ils ne sont jamais
          envoyés, et l’application ne collecte aucune donnée d’utilisation.
        </AppText>
      </Panel>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
});
