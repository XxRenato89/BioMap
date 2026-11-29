import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import TREE_SOURCES from './treeModels.json';

/*
 * Modelos de los tipos de árbol de la maqueta: un solo modelo por especie (del pack de
 * Quaternius, completo): de cerca el modelo 3D y de lejos su imagen (impostor). Todos miden
 * 1 de alto: la matriz de cada árbol los escala a su altura real. El atributo `foliage` marca el follaje (1),
 * que toma el tono de cada árbol, y el tronco (0), que conserva su color.
 */

const hex = (value) => [
  ((value >> 16) & 255) / 255,
  ((value >> 8) & 255) / 255,
  (value & 255) / 255,
];

const TRUNK_COLORS = {
  native: hex(0x5a4231),
  pine: hex(0x6b4a33),
  eucalyptus: hex(0x8f7f68),
  coigue: hex(0x4b3a2c),
  peumo: hex(0x5c4a3a),
  rauli: hex(0x6a5a4a),
  canelo: hex(0xa39b8e),
  olivillo: hex(0x6e6558),
};

/**
 * Sombreado vertical del follaje entre `bottom` y `top` (en la altura del modelo).
 */
const canopyShade = (bottom, top) => (y) =>
  0.68 + 0.42 * Math.min(Math.max((y - bottom) / (top - bottom), 0), 1);

/**
 * Árbol de un tipo, de cerca o de lejos (`lod`): los del «Ultimate Nature Pack» de
 * Quaternius (CC0), completos, convertidos por scripts/diorama/convert-trees.mjs. El tronco toma
 * el color de su especie (TRUNK_COLORS), con las manchas oscuras del abedul.
 *
 * @param {string} kind
 */
function importedTree(kind) {
  const model = TREE_SOURCES.models[TREE_SOURCES.kinds[kind]];
  const color = Float32Array.from(model.color);
  /* Los arbustos no tienen tronco que recolorear: sus bayas conservan su rojo. */
  const trunk = TRUNK_COLORS[kind];
  const shade = canopyShade(0.3, 1);
  for (let v = 0; v < model.foliage.length; v += 1) {
    if (model.foliage[v]) {
      /* La copa se sombrea a sí misma: más oscura abajo. */
      const light = shade(model.position[v * 3 + 1]);
      for (let k = 0; k < 3; k += 1) color[v * 3 + k] *= light;
      continue;
    }
    if (!trunk) continue;
    const dark = color[v * 3] + color[v * 3 + 1] + color[v * 3 + 2] < 0.5 ? 0.55 : 1;
    for (let k = 0; k < 3; k += 1) color[v * 3 + k] = trunk[k] * dark;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(model.position), 3));
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setAttribute('foliage', new BufferAttribute(Float32Array.from(model.foliage), 1));
  /* La simplificación mueve un poco los extremos: de vuelta a 1 de alto sobre y = 0. */
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry
    .translate(0, -min.y, 0)
    .scale(1 / (max.y - min.y), 1 / (max.y - min.y), 1 / (max.y - min.y));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Nativo (roble, coigüe): tronco con dos ramas y una copa ancha de varias
 * masas irregulares.
 */

/**
 * Pino (plantación de pino radiata): tronco alto y recto y la copa en pisos
 * de ramas que se angostan hacia la punta.
 */

/**
 * Eucalipto (plantación): tronco claro, alto y delgado que se bifurca, y una
 * copa alta, rala y alargada.
 */

/**
 * Coigüe: tronco alto y recto y el follaje en pisos horizontales, planos y
 * escalonados, lo que lo distingue del roble en el bosque nativo.
 */

/**
 * Peumo / quillay (bosque esclerófilo de los valles): árbol bajo, de tronco
 * corto y copa redonda, densa y ancha.
 */

/**
 * Raulí: tronco alto y recto y una copa ovalada que se angosta hacia arriba,
 * más esbelta que la del roble.
 */

/**
 * Canelo: tronco delgado y claro y una copa cónica y compacta, en tres pisos
 * anchos (árbol de lugares húmedos, sagrado para el pueblo mapuche).
 */

/**
 * Olivillo: copa densa, oscura y en forma de huevo, sobre un tronco corto.
 */

/**
 * Tipos de árbol de la maqueta, con sus dos modelos. Los nativos son las
 * especies que la SMA constató en el arboreto de Quilaco (ver docs/referencias.md).
 */
export const TREE_KINDS = [
  'native',
  'coigue',
  'peumo',
  'rauli',
  'canelo',
  'olivillo',
  'pine',
  'eucalyptus',
];

export const TREE_MODELS = {
  native: { detailed: importedTree('native') },
  coigue: { detailed: importedTree('coigue') },
  peumo: { detailed: importedTree('peumo') },
  rauli: { detailed: importedTree('rauli') },
  canelo: { detailed: importedTree('canelo') },
  olivillo: { detailed: importedTree('olivillo') },
  pine: { detailed: importedTree('pine') },
  eucalyptus: { detailed: importedTree('eucalyptus') },
  /* Arbustos: solo se dibujan de cerca (NearForest), sin modelo de lejos. */
  bush: { detailed: importedTree('bush') },
  berryBush: { detailed: importedTree('berryBush') },
};

/** Arbustos del sotobosque y los matorrales (ver plantBushes). */
export const BUSH_KINDS = ['bush', 'berryBush'];

/**
 * Material de todos los árboles: color por vértice, el tono de cada árbol
 * solo en el follaje (el tronco conserva su color) y un vaivén suave del
 * follaje con el viento, más marcado arriba. Más allá de `fadeKm` de la
 * cámara los árboles se achican hasta desaparecer (el bosque lo muestra la
 * textura). `material.userData.time.value` avanza el viento (s).
 *
 * Paso suave entre modelos: alrededor de `lod.focus` (el punto que mira la
 * cámara), dentro de `lod.radius` km, los modelos detallados crecen mientras
 * los livianos se achican en un anillo, así ningún árbol cambia de golpe.
 *
 * @param {number} fadeKm
 * @param {{ detailed?: boolean, time?: { value: number },
 *   lod?: { focus: { value: import('three').Vector3 }, radius: { value: number } } }} [options]
 */
export function treeMaterial(fadeKm, { detailed = false, time = { value: 0 }, lod } = {}) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
    flatShading: true,
  });
  material.userData.time = time;
  material.userData.lod = lod;
  /* Un programa distinto por modelo (si no, three los comparte por tener el mismo código). */
  if (detailed) material.defines = { TREE_DETAILED: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = time;
    shader.uniforms.treeFade = { value: new Vector2(fadeKm * 0.7, fadeKm) };
    shader.uniforms.lodFocus = lod?.focus ?? { value: new Vector3() };
    shader.uniforms.lodRadius = lod?.radius ?? { value: 0.0001 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float foliage;\nuniform float windTime;\nuniform vec2 treeFade;\nuniform vec3 lodFocus;\nuniform float lodRadius;',
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
vColor.xyz = mix(color.xyz, color.xyz * instanceColor.xyz, foliage);
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
vec3 treeBase = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
transformed *= 1.0 - smoothstep(treeFade.x, treeFade.y, distance(cameraPosition, treeBase));
/* Arbustos (material detallado): solo dentro del círculo de lodFocus, con borde suave. */
float lodOut = smoothstep(lodRadius * 0.75, lodRadius, distance(treeBase.xz, lodFocus.xz));
#ifdef TREE_DETAILED
transformed *= 1.0 - lodOut;
#endif
float sway = sin(windTime * 1.4 + instanceMatrix[3].x * 700.0 + instanceMatrix[3].z * 500.0);
transformed.x += sway * 0.025 * position.y * position.y * foliage;
transformed.z += cos(windTime * 1.1 + instanceMatrix[3].z * 600.0) * 0.015 * position.y * position.y * foliage;
#endif`,
      );
  };
  return material;
}

/**
 * Rocas (Quaternius, CC0; ver convert-trees.mjs): tres formas, una con musgo, de 1 de
 * ancho y 1 de alto con la base algo enterrada. La matriz de cada roca la achata y le
 * da su tamaño; el color por vértice es relativo a la piedra y lo tiñe cada roca.
 */
export const ROCK_MODELS = TREE_SOURCES.rocks.map((rock) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(rock.position), 3));
  geometry.setAttribute('color', new BufferAttribute(Float32Array.from(rock.color), 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
});

/**
 * Material de las rocas: facetado y mate; el tono lo pone cada roca.
 */
export function rockMaterial() {
  return new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
  });
}

/*
 * Impostores: de lejos cada árbol es una imagen de su mismo modelo (2 triángulos)
 * que gira para mirar a la cámara. El bosque entero cuesta menos de medio millón de
 * triángulos y se ve en toda la maqueta; el modelo 3D solo se dibuja cerca de donde
 * mira la cámara (NearForest), y los dos se cruzan en el mismo anillo (lodFocus).
 */
const IMPOSTOR_CELL = 128;
/* Cuadro de cada imagen en unidades del modelo (1 de alto): un poco de holgura. */
const IMPOSTOR_SIZE = 1.1;
export const IMPOSTOR_GEOMETRY = new PlaneGeometry(IMPOSTOR_SIZE, IMPOSTOR_SIZE).translate(
  0,
  IMPOSTOR_SIZE / 2,
  0,
);

const atlases = new WeakMap();

/**
 * Atlas con la imagen de cada especie (una celda por tipo de TREE_KINDS), dibujado
 * una vez por renderer con los modelos de TREE_MODELS: follaje claro (el tono lo
 * pone cada árbol) y luz suave, vistos de lado y algo desde arriba, como la cámara.
 *
 * @param {import('three').WebGLRenderer} renderer
 * @returns {import('three').Texture}
 */
export function treeAtlas(renderer) {
  if (atlases.has(renderer)) return atlases.get(renderer);
  const target = new WebGLRenderTarget(IMPOSTOR_CELL * TREE_KINDS.length, IMPOSTOR_CELL, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x6b7a55, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(-1, 2, 2);
  scene.add(sun);
  const mesh = new Mesh(
    TREE_MODELS[TREE_KINDS[0]].detailed,
    new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }),
  );
  scene.add(mesh);
  const half = IMPOSTOR_SIZE / 2;
  const camera = new OrthographicCamera(-half, half, half, -half, 0.1, 10);
  /* Vistos algo desde arriba (~30°), como los mira la cámara del visor. */
  camera.position.set(0, half + 1.9, 3.2);
  camera.lookAt(0, half, 0);
  const previous = {
    target: renderer.getRenderTarget(),
    color: renderer.getClearColor(new Color()),
    alpha: renderer.getClearAlpha(),
  };
  renderer.setClearColor(0x000000, 0);
  TREE_KINDS.forEach((kind, index) => {
    mesh.geometry = TREE_MODELS[kind].detailed;
    target.viewport.set(index * IMPOSTOR_CELL, 0, IMPOSTOR_CELL, IMPOSTOR_CELL);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
  });
  renderer.setRenderTarget(previous.target);
  renderer.setClearColor(previous.color, previous.alpha);
  atlases.set(renderer, target.texture);
  return target.texture;
}

/**
 * Material de los impostores de una especie: su celda del atlas, siempre de frente a
 * la cámara (gira solo en vertical), iluminado como suelo para que siga el día y la
 * noche, y oculto dentro del círculo donde va el modelo 3D (lodFocus, lodRadius).
 *
 * @param {import('three').Texture} atlas Ver treeAtlas.
 * @param {string} kind
 * @param {{ focus: { value: Vector3 }, radius: { value: number } }} lod
 */
export function impostorMaterial(atlas, kind, lod) {
  const material = new MeshLambertMaterial({ map: atlas, alphaTest: 0.45 });
  const cells = TREE_KINDS.length;
  const index = TREE_KINDS.indexOf(kind);
  material.customProgramCacheKey = () => 'tree-impostor';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lodFocus = lod.focus;
    shader.uniforms.lodRadius = lod.radius;
    shader.uniforms.cell = { value: new Vector2(index / cells, 1 / cells) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 lodFocus;
uniform float lodRadius;
uniform vec2 cell;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vMapUv = vec2(cell.x + uv.x * cell.y, uv.y);`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace(
        '#include <project_vertex>',
        `vec4 treeCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
/*
 * De frente a la cámara también en vertical: si solo girara en horizontal, vista desde
 * arriba la imagen se aplasta y el árbol parece una paleta (copa chata sobre un palo).
 */
vec3 across = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
vec3 upward = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
/* Un poco más ancho que el modelo: de lejos la copa se lee mejor. */
float treeWide = length(instanceMatrix[0].xyz) * 1.15;
float treeTall = length(instanceMatrix[1].xyz);
/* Dentro del círculo del modelo 3D no se ve (anillo suave, igual que el 3D). */
float outside = smoothstep(lodRadius * 0.75, lodRadius, distance(treeCenter.xz, lodFocus.xz));
vec3 world = treeCenter.xyz + (across * transformed.x * treeWide + upward * transformed.y * treeTall) * outside;
vec4 mvPosition = viewMatrix * vec4(world, 1.0);
gl_Position = projectionMatrix * mvPosition;`,
      );
    /*
     * De lejos la imagen usa mipmaps cada vez más chicos y su transparencia se promedia:
     * los árboles se adelgazaban hasta casi desaparecer. Se sube la opacidad según el
     * nivel de mipmap (corrección conocida de «alpha to coverage» sin multimuestreo).
     */
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
vec2 atlasTexels = vec2(fwidth(vMapUv.x) * ${IMPOSTOR_CELL * TREE_KINDS.length}.0, fwidth(vMapUv.y) * ${IMPOSTOR_CELL}.0);
diffuseColor.a *= 1.0 + max(log2(max(atlasTexels.x, atlasTexels.y)), 0.0) * 0.35;`,
    );
  };
  return material;
}
