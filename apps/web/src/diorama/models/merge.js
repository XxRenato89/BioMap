import { Box3, BufferAttribute, Group, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundedMaterial } from './materials.js';

/**
 * Une las piezas de un modelo que comparten material en una sola malla: un
 * camping pasa de más de cien llamadas de dibujo a una por color. Las piezas
 * que no se pueden unir (reflejadas, o con otros atributos) quedan como estaban.
 *
 * @param {Group} model Modelo armado con piezas sueltas (ver materials.js).
 * @returns {Group}
 */
export function mergeByMaterial(model) {
  model.updateMatrixWorld(true);
  const byMaterial = new Map();
  const merged = new Group();
  model.traverse((object) => {
    if (!object.isMesh) return;
    /* Una pieza reflejada quedaría con las caras al revés: se deja suelta. */
    if (Array.isArray(object.material) || object.matrixWorld.determinant() < 0) {
      const loose = new Mesh(object.geometry, object.material);
      object.matrixWorld.decompose(loose.position, loose.quaternion, loose.scale);
      loose.castShadow = true;
      loose.receiveShadow = true;
      merged.add(loose);
      return;
    }
    const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
    if (!byMaterial.has(object.material)) byMaterial.set(object.material, []);
    byMaterial.get(object.material).push(geometry.index ? geometry.toNonIndexed() : geometry);
  });
  occludeContacts([...byMaterial.values()].flat());
  for (const [material, geometries] of byMaterial) {
    /* Solo los atributos que todas las piezas tienen (algunas no traen uv). */
    const shared = Object.keys(geometries[0].attributes).filter((name) =>
      geometries.every((geometry) => geometry.attributes[name]),
    );
    for (const geometry of geometries)
      for (const name of Object.keys(geometry.attributes))
        if (!shared.includes(name)) geometry.deleteAttribute(name);
    const single = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
    for (const geometry of single ? [single] : geometries) {
      const mesh = new Mesh(geometry, groundedMaterial(material));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      merged.add(mesh);
    }
  }
  return merged;
}

/* Holgura (unidades del modelo) con que una pieza «toca» a otra. */
const CONTACT = 0.06;

/**
 * Sombra de contacto horneada por vértice (atributo `ao`, ver groundedMaterial):
 * un vértice dentro de otra pieza (techo sobre la pared, barril sobre el piso) se
 * oscurece un poco. Se calcula una vez por modelo, al unirlo.
 *
 * @param {import('three').BufferGeometry[]} pieces Ya en el espacio del modelo.
 */
export function occludeContacts(pieces) {
  const boxes = pieces.map((geometry) =>
    new Box3().setFromBufferAttribute(geometry.getAttribute('position')).expandByScalar(CONTACT),
  );
  const point = new Vector3();
  pieces.forEach((geometry, own) => {
    const position = geometry.getAttribute('position');
    const ao = new Float32Array(position.count);
    for (let k = 0; k < position.count; k += 1) {
      point.fromBufferAttribute(position, k);
      let touching = 0;
      for (let b = 0; b < boxes.length && touching < 2; b += 1)
        if (b !== own && boxes[b].containsPoint(point)) touching += 1;
      ao[k] = 1 - 0.16 * touching;
    }
    geometry.setAttribute('ao', new BufferAttribute(ao, 1));
  });
}
