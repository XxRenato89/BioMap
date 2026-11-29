import { Group } from 'three';
import {
  box,
  cone,
  cyl,
  dark,
  grassPad,
  mat,
  metal,
  prism,
  signText,
  white,
  wood,
} from './materials.js';

/*
 * Cervecería artesanal rural (Cervecería Huequecura, Fundo Lo Nieve, Ruta Q-685).
 * Modelo ilustrativo: no hay fotos del edificio en el proyecto. Toma lo que dicen las
 * fuentes: sala de elaboración y venta, y el «patio cervecero» para comer y probar
 * cerveza (inaugurado en el verano de 2022). Unidades ≈ m / 3,5 (ver METERS_PER_UNIT).
 */
const amber = () => mat('beerAmber', 0xd08a1e);
const roofGreen = () => mat('breweryRoof', 0x35503a);
const umbrella = () => mat('umbrellaCream', 0xe9dcc0);

/** Estanque fermentador de acero: cilindro con fondo cónico sobre patas y tapa en domo. */
function fermenter(g, x, z) {
  g.add(cyl(0.05, 0.05, 0.6, 5, metal(), x, 0.3, z));
  const bottom = cone(0.5, 0.5, 14, metal(), x, 0.55, z);
  bottom.rotation.x = Math.PI; /* cono invertido: el fondo del estanque */
  g.add(bottom);
  g.add(cyl(0.5, 0.5, 2, 14, metal(), x, 1.8, z));
  g.add(cone(0.5, 0.35, 14, metal(), x, 2.97, z));
}

/** Mesa de picnic con sus dos bancas. */
function picnic(g, x, z) {
  g.add(box(1.4, 0.07, 0.7, wood(), x, 0.75, z));
  [-0.55, 0.55].forEach((dx) => g.add(box(0.07, 0.72, 0.6, wood(), x + dx, 0.38, z)));
  [-0.55, 0.55].forEach((dz) => g.add(box(1.4, 0.06, 0.25, wood(), x, 0.45, z + dz)));
}

/**
 * @returns {Group}
 */
export function buildBrewery() {
  const g = new Group();
  /* Terreno de la parcela: maicillo bajo el edificio y pasto bajo el patio. */
  g.add(box(9.5, 0.12, 6, mat('breweryPad', 0xbfb39a), 0, 0.06, -0.6));
  g.add(box(6, 0.1, 3.6, grassPad(), -1.2, 0.05, 3.9));

  /* Sala de elaboración y venta: galpón de madera con techo a dos aguas. */
  g.add(box(6, 3, 4, wood(), -1.2, 1.62, -0.6));
  const roof = prism(4.8, 6.6, roofGreen(), -1.2, 3.12, -0.6);
  roof.rotation.y = Math.PI / 2;
  g.add(roof);
  g.add(box(1.2, 2, 0.06, dark(), -1.2, 1.12, 1.42));
  /* Ventanales de la sala de venta y el letrero ámbar sobre la puerta. */
  [-3.1, 0.7].forEach((x) => g.add(box(1.2, 0.9, 0.05, mat('window', 0x2f4f5a), x, 1.9, 1.42)));
  g.add(box(4.4, 0.75, 0.08, amber(), -1.2, 2.73, 1.45));
  const name = signText('CERVECERÍA HUEQUECURA', 4.2, 0.64, {
    background: '#d08a1e',
    color: '#2a1d0c',
  });
  name.position.set(-1.2, 2.73, 1.5);
  g.add(name);

  /* Fermentadores al costado del galpón. */
  [-1.8, -0.6, 0.6].forEach((z) => fermenter(g, 3, z));
  /* Barriles (kegs) junto a la puerta. */
  [-2.6, -2.15, -2.4].forEach((x, k) =>
    g.add(cyl(0.2, 0.2, 0.55, 10, metal(), x, 0.33 + (k === 2 ? 0.55 : 0), 1.85)),
  );

  /* Patio cervecero: dos mesas y un quitasol. */
  picnic(g, -2.6, 3.8);
  picnic(g, 0.2, 4.2);
  g.add(cyl(0.04, 0.04, 2.3, 6, wood(), -1.2, 1.15, 4));
  g.add(cone(1.2, 0.45, 10, umbrella(), -1.2, 2.45, 4));

  /* Letrero de camino: poste y panel ámbar con un vaso blanco. */
  g.add(cyl(0.06, 0.06, 2.4, 6, wood(), 3.8, 1.2, 3.2));
  g.add(box(1, 0.9, 0.08, amber(), 3.8, 2.5, 3.2));
  g.add(box(0.36, 0.5, 0.1, white(), 3.75, 2.45, 3.24));
  g.add(box(0.1, 0.28, 0.1, white(), 4.0, 2.48, 3.24));
  return g;
}
