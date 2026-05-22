/**
 * props/torch.js — Fábrica de tochas de parede para todos os mundos.
 *
 * OTIMIZAÇÕES (vs. versão anterior):
 *  1. Geometrias partilhadas — criadas uma vez, reutilizadas em todas as tochas
 *     (era: 6 novos BufferGeometry por tocha → 546 objetos para 91 tochas)
 *  2. Materiais em cache por textura/cor — matIron é singleton global;
 *     matSupport/matCup são cacheados por Texture; matFlame/matEmber por lightColor
 *     (era: 5 novos Material por tocha → 455 objetos, 455 draw calls separados)
 *  3. Budget de PointLights — máx. MAX_TORCH_LIGHTS luzes dinâmicas por cena;
 *     tochas acima do limite ficam emissivas (visualmente idênticas, sem custo shader)
 *     (era: 22 PointLights no level 3, 14 no hub → shader compilado com N loops)
 *
 * Retorna { group, torchEntry } — o chamador é responsável por adicionar
 * group ao worldGroup, light à scene e torchEntry ao array torchLights.
 *
 * Uso típico (dentro de um buildLevelX):
 *
 *   import { createWallTorch as _buildTorch } from '../props/torch.js';
 *
 *   function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
 *       const { group, torchEntry } = _buildTorch(x, y, z, rotY, { texWall, lightColor, withLight });
 *       worldGroup.add(group);
 *       if (torchEntry.light) scene.add(torchEntry.light);
 *       torchLights.push(torchEntry);
 *       return group;
 *   }
 */

import * as THREE from 'three';

// ── Geometrias partilhadas ────────────────────────────────────────────────────
// Criadas uma única vez ao carregar o módulo e reutilizadas em todas as tochas.
const _gSupport = new THREE.BoxGeometry(0.2, 0.4, 0.5);
const _gStem    = new THREE.CylinderGeometry(0.04, 0.04, 0.6);
const _gCup     = new THREE.CylinderGeometry(0.12, 0.08, 0.18, 8);
const _gRim     = new THREE.TorusGeometry(0.12, 0.025, 6, 8);
const _gFlame   = new THREE.ConeGeometry(0.09, 0.28, 6);
const _gEmber   = new THREE.SphereGeometry(0.05, 6, 6);

// ── Cache de materiais ────────────────────────────────────────────────────────
// matIron: não depende de nenhum input → singleton global
const _matIron = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });

// matSupport / matCup: dependem da texWall → WeakMap (GC-friendly, chaveado pela Texture)
const _supportCache = new WeakMap();
const _cupCache     = new WeakMap();

// matFlame / matEmber: dependem da lightColor → Map<number, Material>
const _flameCache = new Map();
const _emberCache = new Map();

// Chave sentinela para tochas sem textura (WeakMap não aceita primitivos)
const _noTexKey = Symbol('noTex');

function _getOrCreate(cache, key, factory) {
    if (!cache.has(key)) cache.set(key, factory());
    return cache.get(key);
}

// ── Budget de PointLights ─────────────────────────────────────────────────────
// Máximo de luzes dinâmicas por cena carregada. Tochas acima do limite são
// apenas emissivas — visualmente quase idênticas, mas sem custo de shader.
// O compilador GLSL gera um loop "for i < NUM_POINT_LIGHTS" que corre por
// TODOS os fragmentos no raio de cada luz; reduzir o count é o maior ganho.
const MAX_TORCH_LIGHTS = 8;
let _lightCount = 0;

/**
 * Repõe o contador de luzes. Chamar em app.js antes de carregar cada mundo,
 * para que cada cena comece com o budget completo.
 */
export function resetTorchLightBudget() {
    _lightCount = 0;
}

// ── Fábrica principal ─────────────────────────────────────────────────────────
/**
 * Cria uma tocha de parede decorativa.
 *
 * @param {number}  x
 * @param {number}  y
 * @param {number}  z
 * @param {number}  rotY          ângulo de rotação Y (orienta a tocha para a parede)
 * @param {object}  opts
 * @param {THREE.Texture|null}  [opts.texWall=null]
 * @param {number}              [opts.lightColor=0xff8833]
 * @param {boolean}             [opts.withLight=true]
 * @param {number}              [opts.lightRadius=8]
 * @returns {{ group: THREE.Group, torchEntry: object }}
 */
export function createWallTorch(x, y, z, rotY, {
    texWall     = null,
    lightColor  = 0xff8833,
    withLight   = true,
    lightRadius = 8,
} = {}) {
    const group = new THREE.Group();

    // Chave de cache para materiais dependentes de textura
    const texKey = texWall ?? _noTexKey;

    const matSupport = _getOrCreate(_supportCache, texKey, () =>
        new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 }));
    const matCup     = _getOrCreate(_cupCache, texKey, () =>
        new THREE.MeshStandardMaterial({ map: texWall, color: 0x4a3010, roughness: 0.8 }));
    const matFlame   = _getOrCreate(_flameCache, lightColor, () =>
        new THREE.MeshStandardMaterial({
            color: lightColor,
            emissive: new THREE.Color(lightColor),
            emissiveIntensity: 1.5,
            roughness: 1.0,
            transparent: true,
            opacity: 0.9,
        }));
    const matEmber   = _getOrCreate(_emberCache, lightColor, () =>
        new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: new THREE.Color(lightColor),
            emissiveIntensity: 2.0,
        }));

    // ── Geometria da tocha (geometrias reutilizadas do módulo) ────────────────
    // userData.skipDispose = true → worldManager.unload() não chama dispose() nestes meshes,
    // evitando destruir os recursos partilhados usados por todas as tochas.
    const support = new THREE.Mesh(_gSupport, matSupport);
    support.position.set(0, 0.2, 0.25);
    support.userData.skipDispose = true;
    group.add(support);

    const stem = new THREE.Mesh(_gStem, _matIron);
    stem.position.set(0, 0.3, 0.35);
    stem.userData.skipDispose = true;
    group.add(stem);

    const cup = new THREE.Mesh(_gCup, matCup);
    cup.position.set(0, 0.64, 0.35);
    cup.userData.skipDispose = true;
    group.add(cup);

    const rim = new THREE.Mesh(_gRim, _matIron);
    rim.position.set(0, 0.73, 0.35);
    rim.rotation.x = Math.PI / 2;
    rim.userData.skipDispose = true;
    group.add(rim);

    const flame = new THREE.Mesh(_gFlame, matFlame);
    flame.position.set(0, 0.92, 0.35);
    flame.userData.skipDispose = true;
    group.add(flame);

    const ember = new THREE.Mesh(_gEmber, matEmber);
    ember.position.set(0, 0.74, 0.35);
    ember.userData.skipDispose = true;
    group.add(ember);

    group.position.set(x, y, z);
    group.rotation.y = rotY;

    // ── PointLight: só se withLight=true E ainda há budget disponível ─────────
    let light = null;
    if (withLight && _lightCount < MAX_TORCH_LIGHTS) {
        light = new THREE.PointLight(lightColor, 2.0, lightRadius);
        light.position.set(
            x + Math.sin(rotY) * 0.5,
            y + 0.9,
            z + Math.cos(rotY) * 0.5
        );
        _lightCount++;
    }

    const torchEntry = {
        light,
        baseIntensity: light ? 2.0 : 0,
        flameMesh: flame,
        emberMesh: ember,
    };

    return { group, torchEntry };
}
