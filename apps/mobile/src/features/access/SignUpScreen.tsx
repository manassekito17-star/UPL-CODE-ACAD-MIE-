import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, Button, Icon, TextField } from '@/components/ui';
import {
  AccessError,
  PROVINCES_RDC,
  registerWithForm,
  validateProfile,
  type ProfileErrors,
  type ProfileInput,
} from '@/services/access';
import { colors, radius, spacing, touchTarget } from '@/theme';

import { useAccessStore } from './accessStore';

const EMPTY: ProfileInput = { nom: '', prenom: '', poste: '', province: '', telephone: '', consentement: false };

/** Liste défilante des 26 provinces. */
function ProvincePicker({ value, error, onChange }: { value: string; error?: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <AppText variant="label" tone="secondary">
        Province
      </AppText>
      <Pressable
        testID="signup-province"
        accessibilityRole="button"
        accessibilityLabel={`Province : ${value || 'non choisie'}`}
        accessibilityHint={error}
        onPress={() => setOpen(true)}
        style={[styles.select, error ? styles.invalid : null]}
      >
        <AppText tone={value ? 'primary' : 'disabled'}>{value || 'Choisir votre province'}</AppText>
        <Icon name="chevron-down" size={22} color={colors.textSecondary} />
      </Pressable>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} importantForAccessibility="no" />
          <View style={styles.sheet} accessibilityViewIsModal testID="province-list">
            <AppText variant="title" accessibilityRole="header">
              Votre province
            </AppText>
            <ScrollView style={styles.sheetList}>
              {PROVINCES_RDC.map((province) => (
                <Pressable
                  key={province}
                  accessibilityRole="button"
                  accessibilityState={{ selected: province === value }}
                  onPress={() => {
                    onChange(province);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [styles.option, (pressed || province === value) && styles.optionActive]}
                >
                  <AppText>{province}</AppText>
                  {province === value ? <Icon name="check" size={20} color={colors.accentText} /> : null}
                </Pressable>
              ))}
            </ScrollView>
            <Button label="Fermer" variant="secondary" fullWidth onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Inscription obligatoire avant d'utiliser l'éditeur. */
export function SignUpScreen() {
  const setProfile = useAccessStore((s) => s.setProfile);
  const showScreen = useAccessStore((s) => s.showScreen);
  const [input, setInput] = useState<ProfileInput>(EMPTY);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const update = <K extends keyof ProfileInput>(key: K, value: ProfileInput[K]) => {
    setInput((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async () => {
    const found = validateProfile(input);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setSending(true);
    try {
      setProfile(await registerWithForm(input));
    } catch (error) {
      setFailure(error instanceof AccessError ? error.message : 'L’inscription a échoué. Réessayez dans un instant.');
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']} testID="signup-screen">
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.column}>
            <Pressable
              accessibilityRole="button"
              onPress={() => showScreen('accueil')}
              style={styles.back}
              hitSlop={8}
              testID="signup-back"
            >
              <Icon name="arrow-left" size={20} color={colors.accentText} />
              <AppText tone="accent">Retour à l’accueil</AppText>
            </Pressable>
            <Logo size={36} />
            <View style={styles.intro}>
              <AppText variant="display" accessibilityRole="header">
                Inscription
              </AppText>
              <AppText tone="secondary">
                Avant d’utiliser l’éditeur, présentez-vous. Vous ne remplirez ce formulaire qu’une fois sur cet appareil.
              </AppText>
            </View>

            <View style={styles.form}>
              <View style={styles.row}>
                <TextField
                  label="Nom"
                  value={input.nom}
                  onChangeText={(v) => update('nom', v)}
                  error={errors.nom}
                  autoComplete="family-name"
                  textContentType="familyName"
                  maxLength={60}
                  testID="signup-nom"
                />
                <TextField
                  label="Prénom"
                  value={input.prenom}
                  onChangeText={(v) => update('prenom', v)}
                  error={errors.prenom}
                  autoComplete="given-name"
                  textContentType="givenName"
                  maxLength={60}
                  testID="signup-prenom"
                />
              </View>
              <TextField
                label="Poste ou métier"
                placeholder="Ex. : graphiste, étudiant, commerçante"
                value={input.poste}
                onChangeText={(v) => update('poste', v)}
                error={errors.poste}
                autoComplete="organization-title"
                textContentType="jobTitle"
                maxLength={80}
                testID="signup-poste"
              />
              <ProvincePicker value={input.province} error={errors.province} onChange={(v) => update('province', v)} />
              <TextField
                label="Numéro de téléphone"
                placeholder="Ex. : 0812345678"
                value={input.telephone}
                onChangeText={(v) => update('telephone', v)}
                error={errors.telephone}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                maxLength={20}
                testID="signup-telephone"
              />

              <Pressable
                testID="signup-consent"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: input.consentement }}
                onPress={() => update('consentement', !input.consentement)}
                style={styles.consent}
              >
                <View style={[styles.box, input.consentement && styles.boxChecked, errors.consentement ? styles.invalid : null]}>
                  {input.consentement ? <Icon name="check" size={18} color={colors.textOnAccent} /> : null}
                </View>
                <AppText tone="secondary" style={styles.fill}>
                  J’accepte que ces informations soient enregistrées pour gérer mon accès à ZENORA DESIGN. Elles ne sont
                  ni vendues ni publiées. Mes photos et mes projets restent sur mon appareil.
                </AppText>
              </Pressable>
              {errors.consentement ? (
                <AppText variant="caption" tone="danger" accessibilityRole="alert">
                  {errors.consentement}
                </AppText>
              ) : null}

              {failure ? (
                <View style={styles.failure} accessibilityRole="alert" testID="signup-failure">
                  <Icon name="alert-circle-outline" size={20} color={colors.danger} />
                  <AppText tone="danger" style={styles.fill}>
                    {failure}
                  </AppText>
                </View>
              ) : null}

              <Button
                label={sending ? 'Inscription en cours…' : 'Accéder à l’éditeur'}
                onPress={() => void submit()}
                disabled={sending}
                fullWidth
                testID="signup-submit"
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, alignItems: 'center' },
  column: { width: '100%', maxWidth: 560, gap: spacing.xl },
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: touchTarget },
  intro: { gap: spacing.sm },
  form: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md },
  field: { gap: spacing.xs },
  select: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  invalid: { borderColor: colors.danger },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  sheet: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  sheetList: { flexGrow: 0 },
  option: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  optionActive: { backgroundColor: colors.panelPressed },
  consent: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', minHeight: touchTarget },
  box: {
    width: 26,
    height: 26,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  boxChecked: { backgroundColor: colors.accentSolid, borderColor: colors.accentSolid },
  failure: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
});
