"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { safeRedirectPath } from "@/lib/security/safe-redirect";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { clientIp } from "@/lib/rate-limit";
import { ACCOUNT_RULE, IP_RULES, attemptKey, hitAttempt, resetAttempts, waitMessage } from "@/lib/security/attempts";
import { decodeAvatar, saveAvatar } from "@/lib/avatar";
import { fullNameOf, quickProfileSchema } from "@/lib/quick-access";
import { getSettings } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export interface AuthState {
  error?: string;
  success?: string;
  /** Adresse à laquelle un e-mail vient d'être envoyé (bouton « Ouvrir ma boîte » et renvoi). */
  inbox?: string;
  /** Type d'e-mail, pour le renvoi : confirmation d'inscription ou réinitialisation. */
  mail?: "inscription" | "reinitialisation";
}

const emailSchema = z.string().trim().toLowerCase().email("Adresse e-mail invalide.").max(254);
const passwordSchema = z
  .string()
  .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
  .max(72)
  .regex(/[A-Za-z]/, "Le mot de passe doit contenir au moins une lettre.")
  .regex(/[0-9]/, "Le mot de passe doit contenir au moins un chiffre.");

/** Évite les redirections ouvertes : seuls les chemins internes sont acceptés. */
function safeNext(value: FormDataEntryValue | null): string {
  return safeRedirectPath(value);
}

async function limited(kind: keyof typeof IP_RULES): Promise<string | null> {
  const ip = clientIp(await headers());
  // Limite partagée par toutes les instances (base), par adresse IP (empreinte, jamais en clair).
  const r = await hitAttempt(attemptKey(`ip-${kind}`, ip), IP_RULES[kind]);
  return r.ok ? null : `Trop de tentatives. Réessayez dans ${waitMessage(r.retryAfterSeconds)}.`;
}

function origin(h: Headers): string {
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : publicEnv.siteUrl;
}

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: "L'authentification n'est pas configurée (mode démonstration)." };
  const tooMany = await limited("connexion");
  if (tooMany) return { error: tooMany };
  const email = emailSchema.safeParse(form.get("email"));
  const password = z.string().min(1).max(72).safeParse(form.get("password"));
  if (!email.success || !password.success) return { error: "E-mail ou mot de passe invalide." };
  // Compte temporairement protégé après plusieurs échecs (même si l'attaquant change d'adresse IP).
  const accountKey = attemptKey("compte-connexion", email.data);
  const locked = await hitAttempt(accountKey, ACCOUNT_RULE, false);
  if (!locked.ok) return { error: `Trop d'échecs de connexion pour ce compte. Réessayez dans ${waitMessage(locked.retryAfterSeconds)}, ou utilisez « Mot de passe oublié ».` };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: email.data, password: password.data });
  if (error) {
    if (/confirm/i.test(error.message)) return { error: "Votre adresse e-mail n'est pas encore vérifiée. Consultez votre messagerie.", inbox: email.data, mail: "inscription" };
    const after = await hitAttempt(accountKey, ACCOUNT_RULE);
    if (!after.ok) {
      // Comportement suspect journalisé (sans e-mail ni mot de passe en clair).
      await audit(null, "securite.compte_protege", { type: "compte", id: accountKey.slice(-12) }, { echecs: ACCOUNT_RULE.max }, clientIp(await headers()));
      return { error: `Trop d'échecs de connexion pour ce compte. Réessayez dans ${waitMessage(after.retryAfterSeconds)}, ou utilisez « Mot de passe oublié ».` };
    }
    return { error: "E-mail ou mot de passe incorrect." };
  }
  await resetAttempts(accountKey);
  redirect(safeNext(form.get("suite")));
}

/**
 * Connexion / inscription avec Google (OAuth officiel, géré par Supabase Auth).
 * Si une personne possède déjà un compte avec la même adresse vérifiée,
 * Supabase rattache l'identité Google à ce compte (pas de doublon).
 */
export async function signInWithGoogle(form: FormData) {
  if (!isSupabaseConfigured() || !publicEnv.googleAuth) redirect("/connexion?erreur=google");
  const tooMany = await limited("google");
  if (tooMany) redirect("/connexion?erreur=limite");
  const next = safeNext(form.get("suite"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin(await headers())}/auth/callback?suite=${encodeURIComponent(next)}`,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data.url) redirect("/connexion?erreur=google");
  redirect(data.url);
}

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: "L'authentification n'est pas configurée (mode démonstration)." };
  const tooMany = await limited("inscription");
  if (tooMany) return { error: tooMany };
  const parsed = z
    .object({
      fullName: z.string().trim().min(2, "Indiquez votre nom complet.").max(120),
      email: emailSchema,
      password: passwordSchema,
      confirm: z.string(),
      terms: z.literal("on", { message: "Vous devez accepter les conditions d'utilisation." }),
    })
    .refine((d) => d.password === d.confirm, { message: "Les deux mots de passe ne correspondent pas.", path: ["confirm"] })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const settings = await getSettings();
  if (!settings.registration.open) return { error: "Les inscriptions sont actuellement fermées." };
  const domains = settings.registration.allowed_email_domains;
  if (domains.length && !domains.some((d) => parsed.data.email.endsWith(`@${d.toLowerCase()}`))) {
    return { error: `Les inscriptions sont réservées aux adresses : ${domains.map((d) => `@${d}`).join(", ")}.` };
  }

  const supabase = await createClient();
  const h = await headers();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { full_name: parsed.data.fullName }, emailRedirectTo: `${origin(h)}/auth/callback?suite=/tableau-de-bord` },
  });
  if (error) {
    if (/registered|exists/i.test(error.message)) return { error: "Un compte existe déjà avec cette adresse." };
    return { error: "Inscription impossible pour le moment. Réessayez plus tard." };
  }
  await audit(data.user?.id ?? null, "compte.inscription", data.user ? { type: "utilisateur", id: data.user.id } : undefined, {}, clientIp(h));
  if (data.session) redirect("/tableau-de-bord");
  return { success: "Compte créé ! Un e-mail de vérification vous a été envoyé : cliquez sur le lien pour activer votre compte.", inbox: parsed.data.email, mail: "inscription" };
}

export async function requestPasswordReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: "L'authentification n'est pas configurée (mode démonstration)." };
  const tooMany = await limited("reinitialisation");
  if (tooMany) return { error: tooMany };
  const email = emailSchema.safeParse(form.get("email"));
  if (!email.success) return { error: "Adresse e-mail invalide." };
  const supabase = await createClient();
  const h = await headers();
  await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: `${origin(h)}/auth/callback?suite=/reinitialiser-mot-de-passe` });
  // Même réponse que le compte existe ou non (pas de divulgation d'informations).
  return { success: "Si un compte correspond à cette adresse, un lien de réinitialisation vient d'être envoyé.", inbox: email.data, mail: "reinitialisation" };
}

/** Renvoie l'e-mail de confirmation d'inscription (limité par adresse IP). */
export async function resendConfirmation(email: string): Promise<{ ok: boolean; message: string }> {
  if (!isSupabaseConfigured()) return { ok: false, message: "L'authentification n'est pas configurée." };
  const tooMany = await limited("renvoi");
  if (tooMany) return { ok: false, message: tooMany };
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, message: "Adresse e-mail invalide." };
  const supabase = await createClient();
  const h = await headers();
  const { error } = await supabase.auth.resend({ type: "signup", email: parsed.data, options: { emailRedirectTo: `${origin(h)}/auth/callback?suite=/tableau-de-bord` } });
  if (error && /rate|limit|seconds/i.test(error.message)) return { ok: false, message: "Un e-mail vient déjà d'être envoyé. Patientez une minute avant de réessayer." };
  // Même réponse que le compte existe ou non (pas de divulgation d'informations).
  return { ok: true, message: "Si un compte en attente correspond à cette adresse, un nouvel e-mail de confirmation vient d'être envoyé." };
}

export async function updatePassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const password = passwordSchema.safeParse(form.get("password"));
  if (!password.success) return { error: password.error.issues[0].message };
  if (form.get("password") !== form.get("confirm")) return { error: "Les deux mots de passe ne correspondent pas." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Lien expiré : refaites une demande de réinitialisation." };
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return { error: "Impossible de modifier le mot de passe." };
  await audit(user.id, "compte.mot_de_passe_modifie", { type: "utilisateur", id: user.id });
  redirect("/tableau-de-bord?motdepasse=modifie");
}

/**
 * Accès rapide sans mot de passe : crée un utilisateur Supabase anonyme (identifiant
 * interne unique, session sécurisée par cookies httpOnly, renouvelée automatiquement)
 * avec le profil déclaré. Le rôle est toujours « etudiant » (fixé par la base).
 * Le profil pourra ensuite être lié à Google ou à une adresse e-mail.
 */
export async function quickAccess(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: "L'accès rapide n'est pas disponible en mode démonstration." };
  // Déjà connecté sur cet appareil : pas de deuxième compte, retour à son espace.
  if (await getCurrentUser()) redirect(safeNext(form.get("suite")));
  const parsed = quickProfileSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const photo = decodeAvatar(form.get("avatar_data"));
  if (photo === "invalide") return { error: "Photo invalide : choisissez une image JPEG ou PNG." };
  if (!photo) return { error: "Ajoutez votre photo : elle est obligatoire." };
  const tooMany = await limited("acces-rapide");
  if (tooMany) return { error: tooMany };
  const settings = await getSettings();
  if (!settings.registration.open) return { error: "Les inscriptions sont actuellement fermées." };
  if (settings.registration.allowed_email_domains.length) {
    return { error: "Cette plateforme est réservée à certaines adresses e-mail : utilisez « Continuer avec Google » ou votre adresse e-mail." };
  }
  const supabase = await createClient();
  const p = parsed.data;
  const { data, error } = await supabase.auth.signInAnonymously({
    options: { data: { first_name: p.first_name, last_name: p.last_name, position: p.position, sex: p.sex, university: p.university, faculty: p.faculty, full_name: fullNameOf(p) } },
  });
  if (error || !data.user) {
    if (/anonymous.*disabled|disabled/i.test(error?.message ?? "")) {
      return { error: "L'accès rapide n'est pas encore activé sur cette installation. Utilisez « Continuer avec Google »." };
    }
    if (/rate|limit/i.test(error?.message ?? "")) return { error: "Trop d'accès rapides depuis ce réseau. Réessayez plus tard ou utilisez Google." };
    return { error: "Accès impossible pour le moment. Réessayez dans un instant." };
  }
  // Photo obligatoire : si elle ne peut pas être enregistrée, l'accès est annulé (session fermée).
  if (!(await saveAvatar(supabase, data.user.id, photo))) {
    await supabase.auth.signOut();
    return { error: "Votre photo n'a pas pu être enregistrée. Réessayez dans un instant." };
  }
  await audit(data.user.id, "compte.acces_rapide", { type: "utilisateur", id: data.user.id }, {}, clientIp(await headers()));
  redirect(safeNext(form.get("suite")));
}
