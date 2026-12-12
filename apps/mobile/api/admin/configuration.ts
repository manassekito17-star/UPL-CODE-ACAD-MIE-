import { adresseIp, erreur, json, lireCorps, limiteur, texte } from '../_lib/http';
import { creerJeton, egaux, emailValide, hacher, normaliserEmail, type CompteAdmin } from '../_lib/securite';
import { COMPTE_ADMIN, ecrireJson, lireJson } from '../_lib/stockage';

/**
 * POST /api/admin/configuration : création, une seule fois, du compte administrateur.
 * Corps : { code, email, motDePasse }. Le code est la variable ADMIN_SETUP_CODE ;
 * il ne sert plus à rien une fois le compte créé (l'écriture refuse d'écraser).
 */

const parIp = limiteur(5, 15 * 60 * 1000);

export async function POST(request: Request): Promise<Response> {
  if (!parIp(adresseIp(request))) return erreur(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
  const corps = await lireCorps(request);
  if (!corps) return erreur(400, 'Requête invalide.');
  const code = texte(corps.code).trim();
  const email = normaliserEmail(texte(corps.email));
  const motDePasse = texte(corps.motDePasse);

  const attendu = process.env.ADMIN_SETUP_CODE ?? '';
  if (attendu.length < 12 || !egaux(code, attendu)) return erreur(403, 'Code de création incorrect.');
  if (!emailValide(email)) return erreur(422, 'Adresse e-mail invalide.');
  if (motDePasse.length < 10 || motDePasse.length > 200)
    return erreur(422, 'Le mot de passe doit contenir au moins 10 caractères.');

  try {
    if ((await lireJson(COMPTE_ADMIN)) !== null) return erreur(409, 'Le compte administrateur existe déjà.');
    const compte: CompteAdmin = { email, ...hacher(motDePasse), creeLe: new Date().toISOString() };
    try {
      await ecrireJson(COMPTE_ADMIN, compte, false);
    } catch {
      return erreur(409, 'Le compte administrateur existe déjà.');
    }
    return json(201, { email, ...creerJeton(compte) });
  } catch (e) {
    console.error('admin/configuration', e);
    return erreur(503, 'Serveur momentanément indisponible.');
  }
}
