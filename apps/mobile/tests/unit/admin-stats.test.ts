import { filterRegistrants, summarize, toCsv, type Registrant } from '@/services/access/adminStats';

const r = (id: string, prenom: string, nom: string, province: string, creeLe: string, poste = 'Graphiste', telephone = '+243812345678'): Registrant => ({
  id, prenom, nom, province, creeLe, poste, telephone,
});
const now = new Date(2026, 11, 12, 15, 0, 0);
const at = (daysAgo: number) => new Date(2026, 11, 12 - daysAgo, 10, 0, 0).toISOString();
const list = [
  r('1', 'Grâce', 'Mukendi', 'Kinshasa', at(0)),
  r('2', 'Jean', 'Kabila', 'Haut-Katanga', at(0), 'Étudiant', '+243990000001'),
  r('3', 'Aline', 'Mbuyi', 'Kinshasa', at(3)),
  r('4', 'Paul', 'Ilunga', 'Lualaba', at(10)),
  r('5', 'Ancien', 'Inscrit', 'Kinshasa', at(30)),
];

describe('administration : statistiques et recherche', () => {
  it('compte le total, le jour, les 7 derniers jours et les provinces', () => {
    const s = summarize(list, now);
    expect(s.total).toBe(5);
    expect(s.today).toBe(2);
    expect(s.last7Days).toBe(3);
    expect(s.perDay).toHaveLength(14);
    expect(s.perDay.at(-1)).toEqual({ day: '2026-12-12', count: 2 });
    expect(s.perDay.reduce((n, d) => n + d.count, 0)).toBe(4);
    expect(s.perProvince[0]).toEqual({ province: 'Kinshasa', count: 3 });
  });

  it('cherche sans tenir compte des accents ni de la casse, et filtre par province', () => {
    expect(filterRegistrants(list, 'grace', null).map((x) => x.id)).toEqual(['1']);
    expect(filterRegistrants(list, 'ETUDIANT', null).map((x) => x.id)).toEqual(['2']);
    expect(filterRegistrants(list, '0000 01', null).map((x) => x.id)).toEqual(['2']);
    expect(filterRegistrants(list, '', 'Kinshasa').map((x) => x.id)).toEqual(['1', '3', '5']);
    expect(filterRegistrants(list, 'aline', 'Lualaba')).toEqual([]);
  });

  it('exporte un CSV lisible par un tableur, sans formule injectée', () => {
    const csv = toCsv([r('x', '=CMD()', 'Dupont; fils', 'Kinshasa', '2026-12-12T10:00:00.000Z', 'Chef "projet"')]);
    expect(csv.startsWith('﻿Nom;Prénom;Poste;Province;Téléphone;Inscrit le\r\n')).toBe(true);
    expect(csv).toContain(`"Dupont; fils";'=CMD();"Chef ""projet""";Kinshasa;+243812345678;`);
  });
});
