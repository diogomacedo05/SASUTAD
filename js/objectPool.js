/**
 * objectPool.js — Object Pooling para projéteis e partículas.
 *
 * Problema actual:
 *   Cada tiro (dispararRPG, dispararBlaster, spawnShotgunShards) cria novos
 *   THREE.Mesh com geometria e material novos, e remove-os após o impacto.
 *   Isso causa picos de garbage collection que se traduzem em frame drops.
 *
 * Solução:
 *   Pre-alocar um pool de objetos reutilizáveis. Em vez de criar/destruir,
 *   usa-se get() (retira do pool, torna visível) e release() (esconde e devolve).
 *
 * Uso em combat.js:
 *   import { ObjectPool } from './objectPool.js';
 *
 *   // Pool de projéteis RPG
 *   const rpgPool = new ObjectPool(
 *       () => {
 *           const m = new THREE.Mesh(new THREE.SphereGeometry(0.18), matRPG);
 *           cena.add(m); m.visible = false; return m;
 *       },
 *       (m) => { m.visible = false; m.position.set(0, -9999, 0); },
 *       30   // máx 30 projéteis simultâneos
 *   );
 *
 *   // Disparar
 *   const proj = rpgPool.get();
 *   proj.position.copy(origin);
 *   proj.visible = true;
 *
 *   // Ao impactar
 *   rpgPool.release(proj);
 *
 * Nota: os objetos do pool ficam na cena permanentemente (visível=false quando
 * não utilizados). Isso evita add/remove por frame.
 */

export class ObjectPool {
    /**
     * @param {Function} factory    - () => T  — cria um novo objecto
     * @param {Function} reset      - (T) => void  — repõe o estado do objecto
     * @param {number}   [maxSize=50]  — tamanho máximo do pool
     */
    constructor(factory, reset, maxSize = 50) {
        /** @type {Function} */
        this._factory  = factory;
        /** @type {Function} */
        this._reset    = reset;
        /** @type {number} */
        this.maxSize   = maxSize;
        /** @type {any[]} objectos disponíveis (não em uso) */
        this._free     = [];
        /** @type {Set<any>} objectos em uso */
        this._inUse    = new Set();

        // Diagnóstico
        this._created  = 0;
        this._peak     = 0;
    }

    // ── API PÚBLICA ───────────────────────────────────────────────────────────────

    /**
     * Obtém um objecto do pool (ou cria um novo se o pool estiver vazio).
     * @returns {*}
     */
    get() {
        let obj;
        if (this._free.length > 0) {
            obj = this._free.pop();
        } else {
            if (this._inUse.size >= this.maxSize) {
                // Pool esgotado — reutilizar o mais antigo (FIFO implícito via Set)
                const oldest = this._inUse.values().next().value;
                this._inUse.delete(oldest);
                this._reset(oldest);
                obj = oldest;
                console.warn(`[ObjectPool] Pool esgotado (max=${this.maxSize}); reutilizando objecto antigo.`);
            } else {
                obj = this._factory();
                this._created++;
            }
        }
        this._inUse.add(obj);
        if (this._inUse.size > this._peak) this._peak = this._inUse.size;
        return obj;
    }

    /**
     * Devolve um objecto ao pool e repõe o seu estado.
     * @param {*} obj
     */
    release(obj) {
        if (!this._inUse.has(obj)) return; // já foi devolvido ou não pertence ao pool
        this._inUse.delete(obj);
        this._reset(obj);
        this._free.push(obj);
    }

    /**
     * Devolve todos os objectos em uso ao pool (útil ao carregar mapa).
     */
    releaseAll() {
        for (const obj of [...this._inUse]) {
            this.release(obj);
        }
    }

    /** Número de objectos actualmente em uso. */
    get activeCount() { return this._inUse.size; }

    /** Número de objectos disponíveis no pool. */
    get freeCount() { return this._free.length; }

    /**
     * Diagnóstico: estatísticas do pool.
     * @returns {{ created, active, free, peak, maxSize }}
     */
    stats() {
        return {
            created: this._created,
            active:  this._inUse.size,
            free:    this._free.length,
            peak:    this._peak,
            maxSize: this.maxSize,
        };
    }
}

// ── POOLS PRÉ-DEFINIDOS ───────────────────────────────────────────────────────
// Exportamos factories de pools para os tipos mais comuns.
// Chamados em combat.js com a cena injectada.

import * as THREE from 'three';

/**
 * Cria um pool de projéteis esféricos genérico.
 * @param {THREE.Scene}    cena
 * @param {THREE.Material} material
 * @param {number}         radius
 * @param {number}         [maxSize=30]
 * @returns {ObjectPool}
 */
export function criarPoolProjeteis(cena, material, radius = 0.18, maxSize = 30) {
    return new ObjectPool(
        () => {
            const mesh = new THREE.Mesh(
                new THREE.SphereGeometry(radius, 6, 6),
                material
            );
            mesh.frustumCulled = false;
            mesh.visible = false;
            mesh.position.set(0, -9999, 0);
            cena.add(mesh);
            return mesh;
        },
        (mesh) => {
            mesh.visible = false;
            mesh.position.set(0, -9999, 0);
        },
        maxSize
    );
}

/**
 * Cria um pool de partículas (caixas pequenas para fragmentos e estilhaços).
 * @param {THREE.Scene}    cena
 * @param {THREE.Material} material
 * @param {number}         [maxSize=100]
 * @returns {ObjectPool}
 */
export function criarPoolParticulas(cena, material, maxSize = 100) {
    return new ObjectPool(
        () => {
            const size = 0.06 + Math.random() * 0.10;
            const mesh = new THREE.Mesh(
                new THREE.BoxGeometry(size, size * 0.6, size),
                material.clone()   // cada partícula tem o seu material (para opacity individual)
            );
            mesh.frustumCulled = false;
            mesh.visible = false;
            mesh.position.set(0, -9999, 0);
            cena.add(mesh);
            return mesh;
        },
        (mesh) => {
            mesh.visible = false;
            mesh.position.set(0, -9999, 0);
            if (mesh.material) {
                mesh.material.opacity = 1.0;
                mesh.material.transparent = false;
            }
        },
        maxSize
    );
}
