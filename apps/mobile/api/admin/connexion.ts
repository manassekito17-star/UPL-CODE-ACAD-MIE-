import { adresseIp, erreur, json, lireCorps, limiteur, texte } from '../_lib/http';
import { creerJeton, normaliserEmail, verifierMotDePasse, type CompteAdmin } from '../_lib/securite';
import { COMPTE_ADMIN, lireJson } from '../_lib/stockage';

/** POST /api/admin/connexion : { email, motDePasse } → { email, jeton, expire }. */

const parIp = limiteur(10, 15 * 60 * 1000);

export async function POST(request: Request): Promise<Response> {
  if (!parIp(adresseIp(request))) return erreur(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
  const corps = await lireCorps(request);
  if (!corps) return erreur(400, 'Requête invalide.');
  const email = normaliserEmail(texte(corps.email));
  const motDePasse = texte(corps.motDePasse);
  try {
    const compte = await lireJson<CompteAdmin>(COMPTE_ADMIN);
    if (!compte) return erreur(404, 'Aucun compte administrateur n’a encore été créé.');
    if (motDePasse.length === 0 || motDePasse.length > 200 || email !== compte.email || !verifierMotDePasse(compte, motDePasse))
      return erreur(401, 'E-mail ou mot de passe incorrect.');
    return json(200, { email: compte.email, ...creerJeton(compte) });
  } catch (e) {
    console.error('admin/connexion', e);
    return erreur(503, 'Serveur momentanément indisponible.');
  }
}
