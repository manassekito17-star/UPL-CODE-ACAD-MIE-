import { normalizePhone, parseCachedProfile, PROVINCES_RDC, validateProfile } from '@/services/access';
import { toRow } from '@/services/access/profile';

const valid = {
  nom: 'Kabila',
  prenom: 'Grâce',
  poste: 'Graphiste',
  province: 'Haut-Katanga',
  telephone: '081 234 5678',
  consentement: true,
};

describe('profil d’accès', () => {
  it('liste les 26 provinces de la RDC, sans doublon', () => {
    expect(PROVINCES_RDC).toHaveLength(26);
    expect(new Set(PROVINCES_RDC).size).toBe(26);
  });

  it('normalise les numéros congolais au format international', () => {
    expect(normalizePhone('0812345678')).toBe('+243812345678');
    expect(normalizePhone('081 234 5678')).toBe('+243812345678');
    expect(normalizePhone('243812345678')).toBe('+243812345678');
    expect(normalizePhone('+243 (81) 234-5678')).toBe('+243812345678');
    expect(normalizePhone('00243812345678')).toBe('+243812345678');
    expect(normalizePhone('+33612345678')).toBe('+33612345678');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('08123abc78')).toBeNull();
  });

  it('accepte un formulaire complet', () => {
    expect(validateProfile(valid)).toEqual({});
  });

  it('signale chaque champ manquant ou invalide', () => {
    const errors = validateProfile({ nom: ' ', prenom: '', poste: 'a', province: 'Paris', telephone: '12', consentement: false });
    expect(Object.keys(errors).sort()).toEqual(['consentement', 'nom', 'poste', 'prenom', 'province', 'telephone']);
    expect(errors.telephone).toMatch(/0812345678/);
  });

  it('prépare la ligne de la table avec des valeurs nettoyées', () => {
    const row = toRow('id-1', { ...valid, nom: '  Kabila ' }, new Date('2026-12-12T10:00:00Z'));
    expect(row).toMatchObject({ id: 'id-1', nom: 'Kabila', telephone: '+243812345678', consentement_le: '2026-12-12T10:00:00.000Z' });
  });

  it('ignore un profil en cache illisible ou incomplet', () => {
    expect(parseCachedProfile(null)).toBeNull();
    expect(parseCachedProfile('{pas du json')).toBeNull();
    expect(parseCachedProfile(JSON.stringify({ id: 'x', nom: 'a' }))).toBeNull();
    const ok = { id: 'x', nom: 'a', prenom: 'b', poste: 'c', province: 'Kinshasa', telephone: '+243812345678', consentementLe: 'd' };
    expect(parseCachedProfile(JSON.stringify(ok))).toEqual(ok);
  });
});
