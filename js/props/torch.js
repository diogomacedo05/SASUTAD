/**
 * props/torch.js — Fábrica de tochas de parede para todos os mundos.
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

/**
 * Cria uma tocha de parede decorativa.
 *
 * @param {number}  x
 * @param {number}  y
 * @param {number}  z
 * @param {number}  rotY         ângulo de rotação Y (orienta a tocha para a parede)
 * @param {object}  opts
 * @param {THREE.Texture|null}  [opts.texWall=null]      textura de pedra para suporte/taça
 * @param {number}              [opts.lightColor=0xff8833]
 * @param {boolean}             [opts.withLight=true]
 * @param {number}              [opts.lightRadius=8]     raio do PointLight (arenas maiores usam valores mais altos)
 * @returns {{ group: THREE.Group, torchEntry: { light: THREE.PointLight|null, baseIntensity: number, flameMesh: THREE.Mesh, emberMesh: THREE.Mesh } }}
 */
export function createWallTorch(x, y, z, rotY, {
    texWall     = null,
    lightColor  = 0xff8833,
    withLight   = true,
    lightRadius = 8,
} = {}) {
    const group = new THREE.Group();

    const matSupport = new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 });
    const matIron    = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });
    const matCup     = new THREE.MeshStandardMaterial({ map: texWall, color: 0x4a3010, roughness: 0.8 });
    const matFlame   = new THREE.MeshStandardMaterial({ color: lightColor, emissive: new THREE.Color(lightColor), emissiveIntensity: 1.5, roughness: 1.0, transparent: true, opacity: 0.9 });
    const matEmber   = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(lightColor), emissiveIntensity: 2.0 });

    const support = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.5), matSupport);
    support.position.set(0, 0.2, 0.25);
    group.add(support);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6), matIron);
    stem.position.set(0, 0.3, 0.35);
    group.add(stem);

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.18, 8), matCup);
    cup.position.set(0, 0.64, 0.35);
    group.add(cup);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 8), matIron);
    rim.position.set(0, 0.73, 0.35);
    rim.rotation.x = Math.PI / 2;
    group.add(rim);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame);
    flame.position.set(0, 0.92, 0.35);
    group.add(flame);

    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), matEmber);
    ember.position.set(0, 0.74, 0.35);
    group.add(ember);

    group.position.set(x, y, z);
    group.rotation.y = rotY;

    let light = null;
    if (withLight) {
        light = new THREE.PointLight(lightColor, 2.0, lightRadius);
        light.position.set(
            x + Math.sin(rotY) * 0.5,
            y + 0.9,
            z + Math.cos(rotY) * 0.5
        );
    }

    const torchEntry = {
        light,
        baseIntensity: withLight ? 2.0 : 0,
        flameMesh: flame,
        emberMesh: ember,
    };

    return { group, torchEntry };
}
