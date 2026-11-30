/**
 * Palettes de couleurs fournies (nuancier). Chaque couleur est « #RRVVBB ».
 * Les palettes de l'utilisateur, elles, sont gardées sur l'appareil
 * (stores/workspaceStore : userPalettes).
 */
export interface Palette {
  name: string;
  colors: readonly string[];
}

export const BUILTIN_PALETTES: readonly Palette[] = [
  {
    name: 'Essentiels',
    colors: ['#FFFFFF', '#C8CCD4', '#6B707B', '#101114', '#FF5C5C', '#FF9F43', '#F5D547', '#3DD68C', '#2EC4B6', '#3685FF', '#7B61FF', '#E056FD', '#FFE7B0', '#F7B25B', '#C9645B', '#3B3A6B', '#141A2E', '#8B5E3C', '#2E7D32', '#B0BEC5', '#FFC1CC', '#00BCD4', '#9C27B0', '#795548'],
  },
  { name: 'Niveaux de gris', colors: ['#000000', '#1A1A1A', '#333333', '#4D4D4D', '#666666', '#808080', '#999999', '#B3B3B3', '#CCCCCC', '#E6E6E6', '#F2F2F2', '#FFFFFF'] },
  { name: 'Couleurs primaires (RVB / CMJ)', colors: ['#FF0000', '#00FF00', '#0000FF', '#00FFFF', '#FF00FF', '#FFFF00', '#000000', '#FFFFFF', '#800000', '#008000', '#000080', '#808000'] },
  { name: 'Pastels', colors: ['#FFD1DC', '#FFB7B2', '#FFDAC1', '#E2F0CB', '#B5EAD7', '#C7CEEA', '#F6EAC2', '#D5AAFF', '#AFF8DB', '#BFFCC6', '#FFC9DE', '#C4FAF8'] },
  { name: 'Néon', colors: ['#FF073A', '#FF6EC7', '#FE019A', '#BC13FE', '#4D4DFF', '#04D9FF', '#0FF0FC', '#39FF14', '#CCFF00', '#FFF01F', '#FF5F1F', '#FF2400'] },
  { name: 'Terre et nature', colors: ['#3E2723', '#5D4037', '#8D6E63', '#A1887F', '#6D4C41', '#827717', '#558B2F', '#33691E', '#1B5E20', '#C0A16B', '#E0C9A6', '#F4E9D8'] },
  { name: 'Tons chair', colors: ['#FFDFC4', '#F0D5BE', '#EECEB3', '#E1B899', '#E5C298', '#D29E7C', '#C68863', '#A56C4C', '#8D5524', '#6B4226', '#4A2C1A', '#2D1A10'] },
  { name: 'Océan', colors: ['#03045E', '#023E8A', '#0077B6', '#0096C7', '#00B4D8', '#48CAE4', '#90E0EF', '#ADE8F4', '#CAF0F8', '#006D77', '#83C5BE', '#EDF6F9'] },
  { name: 'Automne', colors: ['#7F1D1D', '#9A3412', '#C2410C', '#EA580C', '#F59E0B', '#D97706', '#B45309', '#78350F', '#A16207', '#CA8A04', '#65A30D', '#3F6212'] },
  { name: 'Couleurs web sûres', colors: ['#000000', '#333333', '#666666', '#999999', '#CCCCCC', '#FFFFFF', '#FF0000', '#FF6600', '#FFCC00', '#99CC00', '#339900', '#009966', '#0099CC', '#0033CC', '#6600CC', '#CC0099', '#CC3333', '#996633'] },
];

/** Nom de la palette personnelle créée par défaut. */
export const DEFAULT_USER_PALETTE = 'Ma palette';
