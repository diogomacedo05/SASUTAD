/**
 * props/torch.js — Fábrica de tochas de parede para todos os mundos.
 *
 * OTIMIZAÇÕES:
 *  1. Geometrias partilhadas — criadas uma vez, reutilizadas em todas as tochas.
 *  2. Materiais em cache por textura/cor.
 *  3. Budget de PointLights — máx. MAX_TORCH_LIGHTS luzes dinâmicas por cena;
 *     tochas acima do limite ficam só emissivas (visualmente idênticas, sem custo shader).
 *  4. TorchBatch (NOVO) — usa THREE.InstancedMesh para agrupar TODAS as tochas de um
 *     mundo em 6–10 draw calls, em vez de N×6 draw calls individuais.
 *     Mundos com lazy-loading por salas (level 3) podem continuar a usar createWallTorch.
 *
 * — Uso básico (individual, retrocompatível):
 *
 *   import { createWallTorch as _buildTorch } from '../props/torch.js';
 *   function createWallTorch(x, y, z, rotY, lightColor, withLight) {
 *       const { group, torchEntry } = _buildTorch(x, y, z, rotY, { texWall, lightColor, withLight });
 *       _getTarget().add(group);
 *       if (torchEntry.light) _getTarget().add(torchEntry.light);
 *       torchLights.push(torchEntry);
 *   }
 *
 * — Uso batch (InstancedMesh, recomendado para mundos sem lazy-loading):
 *
 *   import { TorchBatch } from '../props/torch.js';
 *   const _torchBatch = new TorchBatch();
 *   function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
 *       _torchBatch.add(x, y, z, rotY, { texWall, lightColor, withLight, lightRadius: 8 });
 *   }
 *   // antes de scene.add(worldGroup):
 *   const { instanceGroup, torchLights: _bl } = _torchBatch.build(scene);
 *   worldGroup.add(instanceGroup);
 *   torchLights.push(..._bl);
 */

import * as THREE from 'three';

// ── GEOMETRIAS PARTILHADAS ────────────────────────────────────────────────────
// Criadas uma vez e reutilizadas em todas as tochas (economiza memória e draw calls).
//
// ─────────────────────────────────────────────────────────────────────────────
//  COMO ALTERAR PARA APRESENTAÇÃO
// ─────────────────────────────────────────────────────────────────────────────
//  TAMANHO → alterar os valores numéricos nos construtores abaixo
//   BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
//   CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
//   TorusGeometry(RAIO, espessura, segTubo, segAnel)
//   ConeGeometry(raio, ALTURA, nrFaces)
//   SphereGeometry(RAIO, segLargura, segAltura)
//
//  COR    → alterar color: 0xRRGGBB nos materiais logo abaixo (_matIron, etc.)
//  BRILHO → alterar emissiveIntensity nos materiais da chama e da brasa
// ─────────────────────────────────────────────────────────────────────────────

// SUPORTE — caixinha de madeira colada à parede
// BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
const _gSupport = new THREE.BoxGeometry(
    0.2,   // LARGURA DO SUPORTE  ← alterar aqui
    0.4,   // ALTURA DO SUPORTE   ← alterar aqui
    0.5    // PROFUNDIDADE (espessura, colada à parede)  ← alterar aqui
);

// HASTE — tubo vertical de ferro que sustenta a taça
// CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
const _gStem = new THREE.CylinderGeometry(
    0.04,  // raio do topo da haste
    0.04,  // raio da base (igual ao topo = haste reta; diferente = cónica)
    0.6    // COMPRIMENTO DA HASTE  ← alterar aqui
);

// TAÇA — copo de madeira/cerâmica que segura a chama
// CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
const _gCup = new THREE.CylinderGeometry(
    0.12,  // raio do topo da taça (abertura)  ← aumentar = taça mais larga
    0.08,  // raio da base (mais estreito = taça cónica)
    0.18,  // ALTURA DA TAÇA  ← alterar aqui
    8
);

// ARO SUPERIOR — anel de ferro no bordo da taça
// TorusGeometry(RAIO, espessura, segTubo, segAnel)
const _gRim = new THREE.TorusGeometry(
    0.12,   // RAIO DO ARO  ← deve ser igual ao raioTopo de _gCup
    0.025,  // espessura do aro  ← aumentar = aro mais grosso
    6,
    8
);

// CHAMA — cone que representa a chama da tocha
// ConeGeometry(raio, ALTURA, nrFaces)
const _gFlame = new THREE.ConeGeometry(
    0.09,  // raio da base da chama  ← aumentar = chama mais larga
    0.28,  // ALTURA DA CHAMA  ← alterar aqui (mais alto = chama maior)
    6      // nr de faces (6=hexagonal, 12=mais redondo)
);

// BRASA — esfera brilhante na base da chama
// SphereGeometry(RAIO, segLargura, segAltura)
const _gEmber = new THREE.SphereGeometry(
    0.05,  // RAIO DA BRASA  ← aumentar = brasa maior
    6, 6
);

// ── MATERIAIS (em cache — criados uma vez, reutilizados em todas as tochas) ───
// Para mudar cor: alterar color: 0xRRGGBB
// Para mudar brilho da chama/brasa: alterar emissiveIntensity (criado em _flameCache / _emberCache abaixo)

const _matIron = new THREE.MeshStandardMaterial({
    color:     0x222222,   // COR DO FERRO (haste + aro)  ← alterar aqui (preto escuro)
    metalness: 0.8,        // quanto brilha como metal (0 = plástico, 1 = espelho)
    roughness: 0.4,        // rugosidade (0 = liso brilhante, 1 = fosco)
});
// _matIron usado em: haste (_gStem) e aro (_gRim) de TODAS as tochas
const _supportCache = new WeakMap();
const _cupCache     = new WeakMap();
const _flameCache   = new Map();
const _emberCache   = new Map();
const _noTexKey     = Symbol('noTex');

function _getOrCreate(cache, key, factory) {
    if (!cache.has(key)) cache.set(key, factory());
    return cache.get(key);
}

// ── Budget de PointLights ─────────────────────────────────────────────────────
// Máx. luzes dinâmicas por cena. Tochas acima do limite ficam só emissivas (sem custo shader extra).
// Aumentar = mais atmosfera, menos FPS. Diminuir = mais FPS, menos atmosfera.
const MAX_TORCH_LIGHTS = 6;
let _lightCount = 0;

/** Repõe o contador. Chamar em app.js antes de cada carregamento de mundo. */
export function resetTorchLightBudget() { _lightCount = 0; }

// ── Fábrica individual (retrocompatível) ──────────────────────────────────────
/**
 * Cria uma tocha de parede com meshes individuais.
 * Usar em mundos com lazy-loading por salas (level 3).
 */
export function createWallTorch(x, y, z, rotY, {
    texWall     = null,
    lightColor  = 0xff8833,
    withLight   = true,
    lightRadius = 8,
} = {}) {
    const group  = new THREE.Group();
    const texKey = texWall ?? _noTexKey;

    // SUPORTE — textura da parede + cor de pedra/madeira  ← alterar color: 0xRRGGBB
    const matSupport = _getOrCreate(_supportCache, texKey, () =>
        new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 }));

    // TAÇA — cor de madeira escura  ← alterar color: 0xRRGGBB (ex: 0x8b4513 = castanho)
    const matCup = _getOrCreate(_cupCache, texKey, () =>
        new THREE.MeshStandardMaterial({ map: texWall, color: 0x4a3010, roughness: 0.8 }));

    // CHAMA — cor e brilho emissivo da chama  ← alterar lightColor no createWallTorch()
    //   emissiveIntensity: 1.5  ← INTENSIDADE DO BRILHO DA CHAMA  ← aumentar/diminuir
    const matFlame = _getOrCreate(_flameCache, lightColor, () =>
        new THREE.MeshStandardMaterial({
            color:             lightColor,                    // COR DA CHAMA  ← vem do parâmetro lightColor
            emissive:          new THREE.Color(lightColor),   // COR DO BRILHO EMISSIVO DA CHAMA  ← idem
            emissiveIntensity: 1.5,   // INTENSIDADE DO BRILHO DA CHAMA  ← alterar aqui
            roughness:         1.0,
            transparent:       true,
            opacity:           0.9,   // 0 = invisível, 1 = sólido
        }));

    // BRASA — ponto brilhante branco/cor na base da chama
    //   emissiveIntensity: 2.0  ← INTENSIDADE DO BRILHO DA BRASA  ← aumentar/diminuir
    const matEmber = _getOrCreate(_emberCache, lightColor, () =>
        new THREE.MeshStandardMaterial({
            color:             0xffffff,                      // branco (mistura com o emissivo)
            emissive:          new THREE.Color(lightColor),   // COR DO BRILHO DA BRASA  ← igual à chama
            emissiveIntensity: 2.0,   // INTENSIDADE DO BRILHO DA BRASA  ← alterar aqui
        }));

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

    let light = null;
    if (withLight && _lightCount < MAX_TORCH_LIGHTS) {
        light = new THREE.PointLight(lightColor, 2.0, lightRadius);
        light.position.set(
            x + Math.sin(rotY) * 0.5,
            y + 0.9,
            z + Math.cos(rotY) * 0.5,
        );
        _lightCount++;
    }

    return {
        group,
        torchEntry: {
            light,
            baseIntensity: light ? 2.0 : 0,
            flameMesh: flame,
            emberMesh: ember,
            iFlame: null, iEmber: null, idx: -1,
        },
    };
}

// ── TorchBatch — InstancedMesh para todos os mundos sem lazy-loading ──────────
/**
 * Acumula posições de tochas e constrói InstancedMesh de uma só vez.
 *
 * Cada level sem lazy-loading cria um TorchBatch, chama .add() para cada tocha
 * (usando a mesma assinatura que createWallTorch individual) e, antes de
 * scene.add(worldGroup), chama .build(scene) para obter o instanceGroup e
 * o array de torchLights para animação.
 */
export class TorchBatch {
    constructor() { this._items = []; }

    /** Acumula dados de uma tocha (não cria nenhum objeto Three.js ainda). */
    add(x, y, z, rotY, opts = {}) {
        this._items.push({ x, y, z, rotY, ...opts });
    }

    /**
     * Constrói os InstancedMesh e as PointLights.
     * @param {THREE.Scene} scene  — para adicionar PointLights
     * @returns {{ instanceGroup: THREE.Group, torchLights: object[] }}
     */
    build(scene) {
        const items = this._items;
        const n     = items.length;
        const instanceGroup = new THREE.Group();
        if (n === 0) return { instanceGroup, torchLights: [] };

        // Helpers para calcular matrizes no espaço mundial
        const _p = new THREE.Object3D();
        const _c = new THREE.Object3D();
        function _worldMat(tx, ty, tz, tRY, lx, ly, lz, lRX = 0, sx = 1, sy = 1) {
            _p.position.set(tx, ty, tz);
            _p.rotation.set(0, tRY, 0);
            _p.updateMatrix();
            _c.position.set(lx, ly, lz);
            _c.rotation.set(lRX, 0, 0);
            _c.scale.set(sx, sy, sx);
            _c.updateMatrix();
            const m = new THREE.Matrix4();
            m.multiplyMatrices(_p.matrix, _c.matrix);
            return m;
        }

        // ── Stem + Rim: InstancedMesh único para TODOS (material ferro) ──────────
        const iStem = new THREE.InstancedMesh(_gStem, _matIron, n);
        const iRim  = new THREE.InstancedMesh(_gRim,  _matIron, n);
        iStem.castShadow = false; iStem.receiveShadow = true;
        iRim.castShadow  = false; iRim.receiveShadow  = true;
        for (let i = 0; i < n; i++) {
            const { x, y, z, rotY } = items[i];
            iStem.setMatrixAt(i, _worldMat(x, y, z, rotY, 0, 0.3,  0.35));
            iRim.setMatrixAt( i, _worldMat(x, y, z, rotY, 0, 0.73, 0.35, Math.PI / 2));
        }
        iStem.instanceMatrix.needsUpdate = true;
        iRim.instanceMatrix.needsUpdate  = true;
        instanceGroup.add(iStem, iRim);

        // ── Support + Cup: agrupados por texWall ─────────────────────────────────
        const byTex = new Map();
        for (let i = 0; i < n; i++) {
            const tk = items[i].texWall ?? _noTexKey;
            if (!byTex.has(tk)) byTex.set(tk, []);
            byTex.get(tk).push(i);
        }
        for (const [tk, idxs] of byTex) {
            const tw   = (tk === _noTexKey) ? null : items[idxs[0]].texWall;
            const matS = _getOrCreate(_supportCache, tk, () =>
                new THREE.MeshStandardMaterial({ map: tw, color: 0x555555, roughness: 0.9 }));
            const matC = _getOrCreate(_cupCache, tk, () =>
                new THREE.MeshStandardMaterial({ map: tw, color: 0x4a3010, roughness: 0.8 }));
            const iSupp = new THREE.InstancedMesh(_gSupport, matS, idxs.length);
            const iCup  = new THREE.InstancedMesh(_gCup,     matC, idxs.length);
            iSupp.castShadow = false; iSupp.receiveShadow = true;
            iCup.castShadow  = false; iCup.receiveShadow  = true;
            idxs.forEach((gi, li) => {
                const { x, y, z, rotY } = items[gi];
                iSupp.setMatrixAt(li, _worldMat(x, y, z, rotY, 0, 0.2,  0.25));
                iCup.setMatrixAt( li, _worldMat(x, y, z, rotY, 0, 0.64, 0.35));
            });
            iSupp.instanceMatrix.needsUpdate = true;
            iCup.instanceMatrix.needsUpdate  = true;
            instanceGroup.add(iSupp, iCup);
        }

        // ── Flame + Ember: agrupados por lightColor (animados por frame) ─────────
        const byCol = new Map();
        for (let i = 0; i < n; i++) {
            const ck = items[i].lightColor ?? 0xff8833;
            if (!byCol.has(ck)) byCol.set(ck, []);
            byCol.get(ck).push(i);
        }

        const torchLights = [];
        for (const [ck, idxs] of byCol) {
            const matF = _getOrCreate(_flameCache, ck, () =>
                new THREE.MeshStandardMaterial({
                    color: ck, emissive: new THREE.Color(ck), emissiveIntensity: 1.5,
                    roughness: 1.0, transparent: true, opacity: 0.9,
                }));
            const matE = _getOrCreate(_emberCache, ck, () =>
                new THREE.MeshStandardMaterial({
                    color: 0xffffff, emissive: new THREE.Color(ck), emissiveIntensity: 2.0,
                }));
            const iFlame = new THREE.InstancedMesh(_gFlame, matF, idxs.length);
            const iEmber = new THREE.InstancedMesh(_gEmber, matE, idxs.length);
            // Chamas não projetam sombras (reduz cálculos de shadow maps)
            iFlame.castShadow = false;
            iEmber.castShadow = false;
            iFlame.receiveShadow = false;
            iEmber.receiveShadow = false;

            idxs.forEach((gi, li) => {
                const { x, y, z, rotY, withLight = true, lightRadius = 8 } = items[gi];
                const sinR = Math.sin(rotY);
                const cosR = Math.cos(rotY);

                // Posição mundial da chama: offset local (0, 0.92, 0.35) rodado por rotY
                // Ry*lz: new_x = +sin(R)*lz, new_z = +cos(R)*lz  →  sinal POSITIVO em X
                const flameWX = x + 0.35 * sinR;
                const flameWY = y + 0.92;
                const flameWZ = z + 0.35 * cosR;

                iFlame.setMatrixAt(li, _worldMat(x, y, z, rotY, 0, 0.92, 0.35));
                iEmber.setMatrixAt(li, _worldMat(x, y, z, rotY, 0, 0.74, 0.35));

                let light = null;
                if (withLight && _lightCount < MAX_TORCH_LIGHTS) {
                    light = new THREE.PointLight(ck, 2.0, lightRadius);
                    light.position.set(x + sinR * 0.5, y + 0.9, z + cosR * 0.5);
                    scene.add(light);
                    _lightCount++;
                }

                torchLights.push({
                    light,
                    baseIntensity: light ? 2.0 : 0,
                    flameMesh:     null,   // não usada no batch (iFlame substitui)
                    emberMesh:     null,
                    iFlame, iEmber, idx: li,
                    flameWX, flameWY, flameWZ,
                    rotY,
                });
            });

            iFlame.instanceMatrix.needsUpdate = true;
            iEmber.instanceMatrix.needsUpdate = true;
            instanceGroup.add(iFlame, iEmber);
        }

        return { instanceGroup, torchLights };
    }
}
