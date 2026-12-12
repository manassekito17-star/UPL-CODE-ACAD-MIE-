import { normalizePhone, validateProfile } from '../src/services/access/profile';
import { adresseIp, erreur, json, lireCorps, limiteur, texte } from './_lib/http';
import { DOSSIER_INSCRITS, ecrireJson, lireJson } from './_lib/stockage';

/**
 * POST /api/inscription : enregistre le profil d'un visiteur.
 * Corps : { id (UUID de l'appareil), nom, prenom, poste, province, telephone, consentement, plateforme }.
 * Le même appareil peut corriger son profil (même id) ; la date d'inscription d'origine est conservée.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const parIp = limiteur(8, 10 * 60 * 1000);

export interface Inscrit {
  id: string;
  nom: string;
  prenom: string;
  poste: string;
  province: string;
  telephone: string;
  plateforme: string;
  creeLe: string;
  majLe: string;
}

export async function POST(request: Request): Promise<Response> {
  if (!parIp(adresseIp(request))) return erreur(429, 'Trop d’inscriptions depuis ce réseau. Réessayez dans quelques minutes.');
  const corps = await lireCorps(request);
  if (!corps) return erreur(400, 'Requête invalide.');

  const id = texte(corps.id).toLowerCase();
  if (!UUID.test(id)) return erreur(400, 'Identifiant d’appareil invalide.');
  const input = {
    nom: texte(corps.nom),
    prenom: texte(corps.prenom),
    poste: texte(corps.poste),
    province: texte(corps.province),
    telephone: texte(corps.telephone),
    consentement: corps.consentement === true,
  };
  const erreurs = validateProfile(input);
  if (Object.keys(erreurs).length > 0) return json(422, { erreur: 'Formulaire incomplet.', champs: erreurs });

  const chemin = `${DOSSIER_INSCRITS}${id}.json`;
  const now = new Date().toISOString();
  try {
    const avant = await lireJson<Inscrit>(chemin).catch(() => null);
    const inscrit: Inscrit = {
      id,
      nom: input.nom.trim(),
      prenom: input.prenom.trim(),
      poste: input.poste.trim(),
      province: input.province,
      telephone: normalizePhone(input.telephone) ?? '',
      plateforme: ['web', 'ios', 'android'].includes(texte(corps.plateforme)) ? texte(corps.plateforme) : 'inconnue',
      creeLe: avant?.creeLe ?? now,
      majLe: now,
    };
    await ecrireJson(chemin, inscrit, true);
    return json(201, { id, creeLe: inscrit.creeLe, telephone: inscrit.telephone });
  } catch (e) {
    console.error('inscription', e);
    return erreur(503, 'Le serveur d’inscription est momentanément indisponible. Réessayez dans un instant.');
  }
}
