/**
 * props/rpg_model.js — Fábrica do modelo do lança-mísseis sci-fi.
 *
 * Usado em dois contextos:
 *   - Pickup no mapa (world_level1.js) — posicionado no mundo
 *   - Modelo de câmara em 1ª pessoa (app.js / deathmatch) — adicionado à câmara
 *
 * Retorna um THREE.Group pronto a ser posicionado e adicionado pelo chamador.
 */

import * as THREE from 'three';

export function createRPGModel() {
    const g = new THREE.Group();

    const matBody   = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7, roughness: 0.3 });
    const matDark   = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.2 });
    const matOrange = new THREE.MeshStandardMaterial({ color: 0xff5500, metalness: 0.3, roughness: 0.5 });
    const matEnergy = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: new THREE.Color(0xff6600), emissiveIntensity: 3.0, roughness: 0.0, metalness: 0.0 });
    const matGlow   = new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: new THREE.Color(0xff5500), emissiveIntensity: 2.0, transparent: true, opacity: 0.7 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 8), matBody);
    body.rotation.x = Math.PI / 2;
    g.add(body);

    const capBack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.18, 8), matDark);
    capBack.rotation.x = Math.PI / 2;
    capBack.position.z = -0.79;
    g.add(capBack);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 1.2), matDark);
    rail.position.set(0, 0.28, -0.1);
    g.add(rail);

    for (const pz of [-0.3, 0.3]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 6), matOrange);
        bolt.position.set(0, 0.34, pz);
        g.add(bolt);
    }

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.28), matDark);
    grip.position.set(0, -0.34, -0.2);
    g.add(grip);

    for (const side of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.55), matOrange);
        vent.position.set(side * 0.25, 0.05, 0.1);
        g.add(vent);
    }

    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.07, 8, 20), matDark);
    muzzleRing.rotation.x = Math.PI / 2;
    muzzleRing.position.z = 0.72;
    g.add(muzzleRing);

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 20), matGlow);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.z = 0.74;
    g.add(glowRing);

    const plasma = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 14), matEnergy);
    plasma.position.z = 0.72;
    g.add(plasma);

    return g;
}
