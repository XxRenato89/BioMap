import { Group, SphereGeometry } from 'three';
import { box, cone, cyl, mat, part } from './materials.js';

/*
 * Fauna de la zona del Angostura en low-poly, en metros y mirando a +z:
 * cisne de cuello negro y garza blanca (en el agua y la orilla), pudú y zorro
 * culpeo (en el borde del bosque).
 */
const white = () => mat('animalWhite', 0xf4f4f0);
const black = () => mat('animalBlack', 0x1d1d1f);

/** Bola achatada o estirada: el cuerpo de un animal. */
function body(rx, ry, rz, material, x, y, z) {
  const mesh = part(new SphereGeometry(1, 8, 6), material, x, y, z);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

/**
 * Cisne de cuello negro: cuerpo blanco que flota, cuello y cabeza negros,
 * pico gris azulado con la carúncula roja.
 */
export function buildSwan() {
  const g = new Group();
  g.add(body(0.32, 0.2, 0.62, white(), 0, 0.12, 0));
  const tail = cone(0.16, 0.36, 6, white(), 0, 0.2, -0.66);
  tail.rotation.x = -2.1;
  g.add(tail);
  const neck = cyl(0.05, 0.07, 0.62, 6, black(), 0, 0.5, 0.42);
  neck.rotation.x = -0.25;
  g.add(neck);
  g.add(body(0.08, 0.07, 0.12, black(), 0, 0.8, 0.52));
  g.add(box(0.05, 0.04, 0.14, mat('swanBill', 0x8a99a8), 0, 0.79, 0.67));
  g.add(body(0.035, 0.035, 0.035, mat('swanKnob', 0xd23b2f), 0, 0.82, 0.6));
  return g;
}

/**
 * Garza blanca: patas largas, cuerpo blanco, cuello en S y pico amarillo.
 */
export function buildEgret() {
  const g = new Group();
  [-0.06, 0.06].forEach((x) => g.add(cyl(0.012, 0.012, 0.55, 4, black(), x, 0.27, 0)));
  g.add(body(0.13, 0.13, 0.3, white(), 0, 0.62, -0.02));
  const neck = cyl(0.03, 0.04, 0.42, 5, white(), 0, 0.88, 0.16);
  neck.rotation.x = 0.45;
  g.add(neck);
  g.add(body(0.05, 0.05, 0.07, white(), 0, 1.06, 0.24));
  const bill = cone(0.02, 0.2, 4, mat('egretBill', 0xe7b928), 0, 1.06, 0.38);
  bill.rotation.x = Math.PI / 2;
  g.add(bill);
  return g;
}
