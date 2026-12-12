// Parcours e2e existants : ils testent l'éditeur, pas l'inscription. On
// enregistre avant le chargement un profil de test dans le stockage local,
// comme après une inscription réussie (aucun appel au serveur).
// L'inscription réelle est testée par e2e/parcours-acces.js.
const PROFIL = {
  id: '00000000-0000-4000-8000-0000000000e2',
  nom: 'Test',
  prenom: 'E2E',
  poste: 'Testeur',
  province: 'Kinshasa',
  telephone: '+243812345678',
  consentementLe: '2026-12-12T00:00:00.000Z',
};

exports.inscrire = (ctx) =>
  ctx.addInitScript((profil) => {
    try {
      if (!localStorage.getItem('zenora.acces.profil')) localStorage.setItem('zenora.acces.profil', profil);
    } catch (e) {}
  }, JSON.stringify(PROFIL));
