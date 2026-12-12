import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, Button, Icon, TextField } from '@/components/ui';
import { PROVINCES_RDC } from '@/services/access';
import { AdminError, adminSignIn, adminSignOut, currentAdminEmail, isAdmin, listRegistrants } from '@/services/access/admin';
import { filterRegistrants, summarize, toCsv, type Registrant } from '@/services/access/adminStats';
import { colors, radius, spacing, touchTarget } from '@/theme';

type State =
  | { kind: 'loading' }
  | { kind: 'signed-out'; error?: string }
  | { kind: 'refused'; email: string }
  | { kind: 'ready'; email: string; list: Registrant[]; loadedAt: Date }
  | { kind: 'failed'; email: string; error: string };

const message = (e: unknown) => (e instanceof AdminError ? e.message : 'Une erreur inattendue est survenue.');

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR')} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};

function download(csv: string) {
  const name = `zenora-inscrits-${new Date().toISOString().slice(0, 10)}.csv`;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    void Share.share({ title: name, message: csv });
  }
}

function SignInForm({ error, onSignedIn }: { error?: string; onSignedIn: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState(error);
  const [sending, setSending] = useState(false);
  const submit = async () => {
    if (!email.trim() || !password) {
      setFailure('Saisissez votre e-mail et votre mot de passe.');
      return;
    }
    setSending(true);
    setFailure(undefined);
    try {
      onSignedIn(await adminSignIn(email, password));
    } catch (e) {
      setFailure(message(e));
      setSending(false);
    }
  };
  return (
    <View style={styles.signIn} testID="admin-sign-in">
      <AppText variant="display" accessibilityRole="header">
        Administration
      </AppText>
      <AppText tone="secondary">Réservé à l’administrateur de ZENORA DESIGN.</AppText>
      <TextField
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        testID="admin-email"
      />
      <TextField
        label="Mot de passe"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={() => void submit()}
        testID="admin-password"
      />
      {failure ? (
        <AppText tone="danger" accessibilityRole="alert" testID="admin-error">
          {failure}
        </AppText>
      ) : null}
      <Button label={sending ? 'Connexion…' : 'Se connecter'} onPress={() => void submit()} disabled={sending} fullWidth testID="admin-submit" />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label} : ${value}`}>
      <AppText variant="display">{value}</AppText>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
}

function Dashboard({ email, list, loadedAt, onReload, onSignOut }: { email: string; list: Registrant[]; loadedAt: Date; onReload: () => void; onSignOut: () => void }) {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [query, setQuery] = useState('');
  const [province, setProvince] = useState<string | null>(null);
  const summary = useMemo(() => summarize(list, loadedAt), [list, loadedAt]);
  const shown = useMemo(() => filterRegistrants(list, query, province), [list, query, province]);
  const maxDay = Math.max(1, ...summary.perDay.map((d) => d.count));

  return (
    <View style={styles.dashboard} testID="admin-dashboard">
      <View style={styles.header}>
        <View style={styles.headerText}>
          <AppText variant="display" accessibilityRole="header">
            Inscrits
          </AppText>
          <AppText variant="caption" tone="secondary">
            Connecté : {email} · mis à jour à {loadedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </AppText>
        </View>
        <View style={styles.actions}>
          <Button label="Actualiser" variant="secondary" onPress={onReload} testID="admin-reload" />
          <Button label="Exporter (CSV)" variant="secondary" onPress={() => download(toCsv(shown))} disabled={shown.length === 0} testID="admin-export" />
          <Button label="Se déconnecter" variant="ghost" onPress={onSignOut} testID="admin-sign-out" />
        </View>
      </View>

      <View style={styles.stats}>
        <Stat label="Inscrits au total" value={summary.total} />
        <Stat label="Aujourd’hui" value={summary.today} />
        <Stat label="7 derniers jours" value={summary.last7Days} />
        <Stat label="Provinces représentées" value={summary.perProvince.length} />
      </View>

      <View style={[styles.panels, wide && styles.panelsWide]}>
        <View style={[styles.panel, wide && styles.flex]}>
          <AppText variant="subtitle">Inscriptions par jour (14 jours)</AppText>
          <View style={styles.chart} accessibilityLabel={summary.perDay.map((d) => `${d.day} : ${d.count}`).join(', ')}>
            {summary.perDay.map((d) => (
              <View key={d.day} style={styles.barColumn}>
                <AppText variant="caption" tone="secondary">
                  {d.count || ''}
                </AppText>
                <View style={[styles.bar, { height: Math.max(2, (d.count / maxDay) * 100) }, d.count === 0 && styles.barEmpty]} />
                <AppText variant="caption" tone="disabled">
                  {d.day.slice(8)}
                </AppText>
              </View>
            ))}
          </View>
        </View>
        <View style={[styles.panel, wide && styles.flex]}>
          <AppText variant="subtitle">Par province</AppText>
          {summary.perProvince.length === 0 ? (
            <AppText tone="secondary">Aucune inscription pour l’instant.</AppText>
          ) : (
            summary.perProvince.slice(0, 8).map((p) => (
              <View key={p.province} style={styles.provinceRow}>
                <AppText style={styles.provinceName}>{p.province}</AppText>
                <View style={styles.provinceTrack}>
                  <View style={[styles.provinceBar, { width: `${(p.count / summary.total) * 100}%` }]} />
                </View>
                <AppText variant="label">{p.count}</AppText>
              </View>
            ))
          )}
        </View>
      </View>

      <View style={styles.panel}>
        <TextField label="Rechercher (nom, prénom, poste, téléphone)" value={query} onChangeText={setQuery} testID="admin-search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[null, ...PROVINCES_RDC].map((p) => (
            <Pressable
              key={p ?? 'toutes'}
              accessibilityRole="button"
              accessibilityState={{ selected: province === p }}
              onPress={() => setProvince(p)}
              style={[styles.chip, province === p && styles.chipActive]}
            >
              <AppText variant="label" style={province === p ? styles.chipTextActive : undefined}>
                {p ?? 'Toutes les provinces'}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
        <AppText variant="caption" tone="secondary" testID="admin-count">
          {shown.length} inscrit{shown.length > 1 ? 's' : ''} affiché{shown.length > 1 ? 's' : ''}
        </AppText>
        {shown.map((r) => (
          <View key={r.id} style={styles.row} testID="admin-row">
            <View style={styles.flex}>
              <AppText variant="subtitle">
                {r.prenom} {r.nom}
              </AppText>
              <AppText tone="secondary">
                {r.poste} · {r.province}
              </AppText>
            </View>
            <View style={styles.rowRight}>
              <AppText variant="label" selectable>
                {r.telephone}
              </AppText>
              <AppText variant="caption" tone="disabled">
                {formatDate(r.creeLe)}
              </AppText>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Page d'administration : liste et statistiques des inscrits. */
export function AdminScreen() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async (email: string) => {
    setState({ kind: 'loading' });
    try {
      if (!(await isAdmin())) {
        setState({ kind: 'refused', email });
        return;
      }
      setState({ kind: 'ready', email, list: await listRegistrants(), loadedAt: new Date() });
    } catch (e) {
      setState({ kind: 'failed', email, error: message(e) });
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void currentAdminEmail().then((email) => {
      if (!alive) return;
      if (email) void load(email);
      else setState({ kind: 'signed-out' });
    });
    return () => {
      alive = false;
    };
  }, [load]);

  const signOut = async () => {
    await adminSignOut();
    setState({ kind: 'signed-out' });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']} testID="admin-screen">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <Logo size={32} />
          {state.kind === 'loading' ? <AppText tone="secondary">Chargement…</AppText> : null}
          {state.kind === 'signed-out' ? <SignInForm error={state.error} onSignedIn={(email) => void load(email)} /> : null}
          {state.kind === 'refused' ? (
            <View style={styles.signIn} testID="admin-refused">
              <Icon name="shield-alert-outline" size={32} color={colors.warning} />
              <AppText variant="title">Accès refusé</AppText>
              <AppText tone="secondary">
                Le compte {state.email} n’a pas les droits d’administration de ZENORA DESIGN.
              </AppText>
              <Button label="Se déconnecter" variant="secondary" onPress={() => void signOut()} />
            </View>
          ) : null}
          {state.kind === 'failed' ? (
            <View style={styles.signIn} testID="admin-failed">
              <AppText tone="danger" accessibilityRole="alert">
                {state.error}
              </AppText>
              <Button label="Réessayer" onPress={() => void load(state.email)} />
              <Button label="Se déconnecter" variant="secondary" onPress={() => void signOut()} />
            </View>
          ) : null}
          {state.kind === 'ready' ? (
            <Dashboard
              email={state.email}
              list={state.list}
              loadedAt={state.loadedAt}
              onReload={() => void load(state.email)}
              onSignOut={() => void signOut()}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, alignItems: 'center' },
  column: { width: '100%', maxWidth: 1100, gap: spacing.xl },
  flex: { flex: 1 },
  signIn: { gap: spacing.lg, maxWidth: 440, width: '100%' },
  dashboard: { gap: spacing.xl },
  header: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, justifyContent: 'space-between', alignItems: 'flex-end' },
  headerText: { gap: spacing.xs, flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  stat: {
    flexGrow: 1,
    flexBasis: 150,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  panels: { gap: spacing.lg },
  panelsWide: { flexDirection: 'row' },
  panel: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs, height: 150 },
  barColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xxs },
  bar: { width: '70%', borderRadius: 3, backgroundColor: colors.accent },
  barEmpty: { backgroundColor: colors.border },
  provinceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  provinceName: { width: 120 },
  provinceTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.panel, overflow: 'hidden' },
  provinceBar: { height: 8, backgroundColor: colors.accent },
  chips: { gap: spacing.sm },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.accentSolid, borderColor: colors.accentSolid },
  chipTextActive: { color: colors.textOnAccent },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    minHeight: touchTarget,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowRight: { alignItems: 'flex-end' },
});
