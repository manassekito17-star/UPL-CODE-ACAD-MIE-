import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/Logo';
import { AppText, Icon, type IconName } from '@/components/ui';
import { APP_NAME } from '@/constants/app';
import { InstallAppButton } from '@/features/install/InstallAppButton';
import { colors, radius, spacing } from '@/theme';

import { useAccessStore } from './accessStore';

const nativeDriver = Platform.OS !== 'web';

/** Photos d'illustration (générées par IA, sans marque). */
const PHOTOS: { source: ImageSourcePropType; caption: string }[] = [
  { source: require('../../../assets/accueil/createrice.jpg'), caption: 'Retouche d’un portrait, calques et réglages à portée de pouce' },
  { source: require('../../../assets/accueil/retouche.jpg'), caption: 'Netteté et couleurs : comparez avant et après' },
  { source: require('../../../assets/accueil/createur.jpg'), caption: 'Flou d’arrière-plan sur un portrait, où que vous soyez' },
];

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'layers-triple-outline', title: 'Calques et masques', text: 'Empilez images, textes et formes ; masquez, fusionnez, réorganisez.' },
  { icon: 'blur', title: 'Flou', text: 'Flou gaussien, directionnel et radial pour adoucir un fond ou créer du mouvement.' },
  { icon: 'image-filter-hdr', title: 'Qualité d’image', text: 'Accentuation, réduction du bruit, luminosité, contraste, niveaux, courbes, exposition.' },
  { icon: 'palette-outline', title: 'Couleurs', text: 'Teinte/Saturation, vibrance, balance des couleurs, noir et blanc, sépia.' },
  { icon: 'auto-fix', title: 'Filtres créatifs', text: 'Tourbillon, ondulation, sphérisation, mosaïque, estampage, contours.' },
  { icon: 'brush-outline', title: 'Pinceau, gomme, sélection', text: 'Peignez, effacez, sélectionnez une zone et retouchez-la seule.' },
  { icon: 'format-text', title: 'Texte et formes', text: 'Titres, paragraphes, rectangles, ellipses, lignes : affiches et visuels.' },
  { icon: 'export-variant', title: 'Export', text: 'PNG, JPEG ou WebP, prêts à partager sur WhatsApp ou les réseaux sociaux.' },
];

const STEPS = [
  { title: 'Inscrivez-vous', text: 'Nom, prénom, poste, province et téléphone : une seule fois sur cet appareil.' },
  { title: 'Importez une photo', text: 'Depuis votre galerie, ou créez un document vierge au format voulu.' },
  { title: 'Retouchez', text: 'Calques, flou, netteté, couleurs, texte : chaque action s’annule.' },
  { title: 'Exportez', text: 'Téléchargez l’image finale et partagez-la.' },
];

/** Apparition douce au chargement (décalée pour chaque bloc). */
function Reveal({ delay = 0, children }: { delay?: number; children: ReactNode }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 600,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: nativeDriver,
    }).start();
  }, [delay, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });
  return <Animated.View style={{ opacity: progress, transform: [{ translateY }] }}>{children}</Animated.View>;
}

/** Diaporama des photos : fondu enchaîné toutes les 5 secondes. */
function Slideshow({ height }: { height: number }) {
  const [index, setIndex] = useState(0);
  const [fades] = useState(() => PHOTOS.map((_, i) => new Animated.Value(i === 0 ? 1 : 0)));
  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % PHOTOS.length), 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    Animated.parallel(
      fades.map((fade, i) =>
        Animated.timing(fade, { toValue: i === index ? 1 : 0, duration: 900, useNativeDriver: nativeDriver }),
      ),
    ).start();
  }, [fades, index]);
  return (
    <View style={[styles.slideshow, { height }]} accessibilityRole="image" accessibilityLabel={PHOTOS[index]?.caption}>
      {PHOTOS.map((photo, i) => (
        <Animated.Image
          key={photo.caption}
          source={photo.source}
          resizeMode="cover"
          style={[StyleSheet.absoluteFill, { opacity: fades[i] }]}
        />
      ))}
      <View style={styles.slideShade} />
      <View style={styles.slideCaption}>
        <AppText variant="caption" style={styles.onPhoto}>
          {PHOTOS[index]?.caption}
        </AppText>
        <View style={styles.dots}>
          {PHOTOS.map((photo, i) => (
            <Pressable
              key={photo.caption}
              onPress={() => setIndex(i)}
              accessibilityRole="button"
              accessibilityLabel={`Photo ${i + 1} sur ${PHOTOS.length}`}
              hitSlop={12}
              style={[styles.dot, i === index && styles.dotActive]}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

function CallToAction({ label, testID }: { label: string; testID: string }) {
  const showScreen = useAccessStore((s) => s.showScreen);
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.04, duration: 900, useNativeDriver: nativeDriver }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: nativeDriver }),
      ]),
      // Trois pulsations pour attirer l'œil, puis le bouton reste immobile.
      { iterations: 3 },
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View style={{ transform: [{ scale: pulse }], alignSelf: 'flex-start' }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        onPress={() => showScreen('inscription')}
        style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
      >
        <AppText variant="subtitle" style={styles.onPhoto}>
          {label}
        </AppText>
        <Icon name="arrow-right" size={20} color={colors.textOnAccent} />
      </Pressable>
    </Animated.View>
  );
}

function Section({ title, kicker, children }: { title: string; kicker: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="label" tone="accent" style={styles.kicker}>
        {kicker}
      </AppText>
      <AppText variant="display" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Page d'accueil des personnes qui ouvrent le lien sans être inscrites. */
export function WelcomeScreen() {
  const { width, height } = useWindowDimensions();
  const wide = width >= 900;
  const columns = width >= 1100 ? 4 : width >= 640 ? 2 : 1;
  const scroll = useRef<ScrollViewInstance>(null);
  const [featuresY, setFeaturesY] = useState(0);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']} testID="welcome-screen">
      <ScrollView ref={scroll} contentContainerStyle={styles.content}>
        <View style={styles.column}>
          <View style={styles.topBar}>
            <Logo size={36} />
          </View>

          <View style={[styles.hero, wide && styles.heroWide]}>
            <View style={[styles.heroText, wide && styles.half]}>
              <Reveal>
                <View style={styles.badge}>
                  <Icon name="cellphone" size={16} color={colors.accentText} />
                  <AppText variant="caption" tone="accent">
                    Gratuit · dans le navigateur · aucune installation
                  </AppText>
                </View>
              </Reveal>
              <Reveal delay={120}>
                <AppText variant="display" style={styles.headline} accessibilityRole="header">
                  Retouchez vos photos comme un pro, directement sur votre téléphone.
                </AppText>
              </Reveal>
              <Reveal delay={240}>
                <AppText tone="secondary" style={styles.lead}>
                  Le lien que vous avez reçu ouvre {APP_NAME}, un studio graphique complet : calques, flou, netteté,
                  couleurs, texte et export. Créez une affiche, embellissez un portrait ou préparez un visuel pour votre
                  activité, sans ordinateur.
                </AppText>
              </Reveal>
              <Reveal delay={360}>
                <View style={styles.ctaRow}>
                  <CallToAction label="Commencer" testID="welcome-start" />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => scroll.current?.scrollTo({ y: featuresY, animated: true })}
                    style={({ pressed }) => [styles.secondary, pressed && styles.secondaryPressed]}
                  >
                    <AppText variant="subtitle">Voir les outils</AppText>
                  </Pressable>
                </View>
              </Reveal>
              <Reveal delay={420}>
                <InstallAppButton testID="welcome-install" />
              </Reveal>
            </View>
            <View style={wide ? styles.half : undefined}>
              <Reveal delay={200}>
                <Slideshow height={wide ? Math.min(460, height * 0.6) : Math.round(Math.min(width, 720) * 0.62)} />
              </Reveal>
            </View>
          </View>

          <Section kicker="À QUOI SERT CE LIEN ?" title="Un atelier photo dans votre poche">
            <View style={[styles.grid, columns > 1 && styles.gridRow]}>
              {[
                { icon: 'link-variant' as IconName, title: 'Ouvrez, c’est prêt', text: 'L’éditeur fonctionne dans le navigateur de votre téléphone, tablette ou ordinateur.' },
                { icon: 'shield-lock-outline' as IconName, title: 'Vos images restent chez vous', text: 'Photos et projets sont enregistrés sur votre appareil, jamais envoyés.' },
                { icon: 'wifi-off' as IconName, title: 'Même hors ligne', text: 'Après la première visite, l’application s’ouvre sans connexion.' },
              ].map((item) => (
                <View key={item.title} style={[styles.card, columns > 1 && styles.cardThird]}>
                  <Icon name={item.icon} size={28} color={colors.accent} />
                  <AppText variant="subtitle">{item.title}</AppText>
                  <AppText tone="secondary">{item.text}</AppText>
                </View>
              ))}
            </View>
          </Section>

          <View onLayout={(e) => setFeaturesY(e.nativeEvent.layout.y)}>
            <Section kicker="LES OUTILS" title="Tout ce qu’il faut pour un rendu professionnel">
              <View style={[styles.grid, columns > 1 && styles.gridRow]}>
                {FEATURES.map((feature) => (
                  <View
                    key={feature.title}
                    style={[styles.card, columns === 2 && styles.cardHalf, columns === 4 && styles.cardQuarter]}
                  >
                    <View style={styles.featureIcon}>
                      <Icon name={feature.icon} size={22} color={colors.textOnAccent} />
                    </View>
                    <AppText variant="subtitle">{feature.title}</AppText>
                    <AppText tone="secondary">{feature.text}</AppText>
                  </View>
                ))}
              </View>
            </Section>
          </View>

          <View style={[styles.gallery, columns > 1 && styles.gridRow]}>
            {PHOTOS.slice(1).map((photo) => (
              <View key={photo.caption} style={[styles.galleryItem, columns > 1 && styles.cardHalf]}>
                <Image source={photo.source} style={styles.galleryImage} resizeMode="cover" accessibilityIgnoresInvertColors />
                <AppText variant="caption" tone="secondary">
                  {photo.caption}
                </AppText>
              </View>
            ))}
          </View>

          <Section kicker="EN 4 ÉTAPES" title="Comment ça marche">
            <View style={[styles.grid, columns > 1 && styles.gridRow]}>
              {STEPS.map((step, i) => (
                <View key={step.title} style={[styles.step, columns === 2 && styles.cardHalf, columns === 4 && styles.cardQuarter]}>
                  <View style={styles.stepNumber}>
                    <AppText variant="subtitle" style={styles.onPhoto}>
                      {i + 1}
                    </AppText>
                  </View>
                  <AppText variant="subtitle">{step.title}</AppText>
                  <AppText tone="secondary">{step.text}</AppText>
                </View>
              ))}
            </View>
          </Section>

          <View style={styles.finalCta}>
            <AppText variant="title">Prêt à créer ?</AppText>
            <AppText tone="secondary">L’inscription prend moins d’une minute.</AppText>
            <CallToAction label="Je m’inscris" testID="welcome-start-bottom" />
          </View>

          <AppText variant="caption" tone="disabled" style={styles.footer}>
            {APP_NAME} · Les photos de cette page sont des illustrations générées par intelligence artificielle. Seules
            les informations d’inscription sont enregistrées sur notre serveur ; vos projets restent sur votre appareil.
          </AppText>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, alignItems: 'center' },
  column: { width: '100%', maxWidth: 1200, gap: spacing.xxxl },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hero: { gap: spacing.xl },
  heroWide: { flexDirection: 'row', alignItems: 'center' },
  half: { flex: 1 },
  heroText: { gap: spacing.lg },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.accentSolid,
    backgroundColor: 'rgba(54,133,255,0.10)',
  },
  headline: { fontSize: 34, lineHeight: 42 },
  lead: { fontSize: 17, lineHeight: 26 },
  ctaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSolid,
  },
  ctaPressed: { backgroundColor: colors.accentSolidPressed },
  secondary: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryPressed: { backgroundColor: colors.panel },
  onPhoto: { color: colors.textOnAccent },
  slideshow: { width: '100%', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.panel },
  slideShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 72, backgroundColor: 'rgba(0,0,0,0.55)' },
  slideCaption: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.md,
    gap: spacing.sm,
  },
  dots: { flexDirection: 'row', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.45)' },
  dotActive: { width: 24, backgroundColor: colors.textOnAccent },
  section: { gap: spacing.lg },
  kicker: { letterSpacing: 1.5 },
  grid: { gap: spacing.lg },
  gridRow: { flexDirection: 'row', flexWrap: 'wrap' },
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardThird: { flexBasis: '30%', flexGrow: 1 },
  cardHalf: { flexBasis: '45%', flexGrow: 1 },
  cardQuarter: { flexBasis: '22%', flexGrow: 1 },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSolid,
  },
  gallery: { gap: spacing.lg },
  galleryItem: { gap: spacing.sm },
  galleryImage: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg },
  step: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.panel },
  stepNumber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSolid,
  },
  finalCta: {
    gap: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.accentSolid,
    backgroundColor: 'rgba(54,133,255,0.08)',
  },
  footer: { textAlign: 'center', paddingBottom: spacing.lg },
});
