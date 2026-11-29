/*
 * Sitios con su terreno preparado: campings, playas y la cervecería ocupan un claro
 * parejo (sin árboles entre las carpas ni carpas colgando de una ladera). Cada uno es
 * un círculo de `radius` km donde el relieve se empareja, el bosque se despeja y el
 * suelo toma su material (`ground`). Coordenadas de los lugares en la API (seeds).
 */
export const SITES = [
  { name: 'Camping Los Notros', center: [-71.7987735, -37.7264148], radius: 0.07, ground: 'grass' },
  {
    name: 'Camping Trompelhueno de Quilaco',
    center: [-71.79239, -37.7426992],
    radius: 0.07,
    ground: 'grass',
  },
  {
    name: 'Camping La Patagua de Lo Nieve',
    center: [-71.767142, -37.702461],
    radius: 0.08,
    ground: 'grass',
  },
  { name: 'Playa Santa Bárbara', center: [-71.7977756, -37.7075806], radius: 0.07, ground: 'sand' },
  { name: 'Playa Quilaco', center: [-71.7939082, -37.7415318], radius: 0.06, ground: 'sand' },
  {
    name: 'Cervecería Huequecura',
    center: [-71.741954, -37.681863],
    radius: 0.05,
    ground: 'gravel',
  },
];
