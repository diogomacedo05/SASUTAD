/**
 * Verificar colisões contra o mundo (colideComMundo) é um dos maiores gargalos de desempenho,
 * spatialHash.js — Spatial Hashing 2D para optimização de colisões.
 *
 * Problema actual:
 *   colideComMundo() itera sobre TODOS os colliders do mapa a cada frame
 *   por cada projétil e por cada verificação de movimento → O(n) por teste.
 *
 * Solução:
 *   Dividir o espaço 2D (XZ) em células de tamanho fixo.
 *   Cada célula guarda apenas os colliders que a intersectam.
 *   Uma query em (x,z) com raio r só testa as células próximas → O(k) onde
 *   k << n na maioria dos casos (corredores estreitos, arenas abertas, etc.).
 *
 * Uso em app.js:
 *   import { SpatialHash } from './spatialHash.js';
 *   const sh = new SpatialHash(10); // células de 10×10 unidades
 *   sh.rebuild(colliders);          // chamado em carregarMapa()
 *   const candidatos = sh.query(x, z, raio); // em colideComMundo()
 *
 * Notas:
 *   - rebuild() deve ser chamado sempre que os colliders mudam (carregarMapa).
 *   - Colliders móveis (portas, elevadores) precisam de ser re-inseridos ao mover.
 *     Para simplificar, não os inserir no hash — manter a verificação linear para eles.
 *   - O hash é 2D (XZ); a altura (Y) é ignorada na divisão em células mas a Box3
 *     completa é devolvida para o teste de intersecção.
 */

import * as THREE from 'three';

export class SpatialHash {
    /**
     * @param {number} [cellSize=12]  tamanho de cada célula em unidades do mundo
     */
    constructor(cellSize = 12) {
        /** @type {number} */
        this.cellSize = cellSize;
        /**
         * Mapa de chave → Set de { collider, box } pares.
         * A chave é uma string "ix,iz" com as coordenadas da célula.
         * @type {Map<string, Array<{collider: THREE.Object3D, box: THREE.Box3}>>}
         */
        this._cells = new Map();
        /** Número total de entradas (para diagnóstico). */
        this.entryCount = 0;
    }

    // ── CONSTRUÇÃO ────────────────────────────────────────────────────────────────

    /**
     * Limpa o hash e reconstrói a partir da lista de colliders.
     * Deve ser chamado após cada carregarMapa().
     * @param {THREE.Object3D[]} colliders
     * @param {THREE.Box3[]}     [boxes]    cache opcional (colliderBoxes em app.js)
     */
    rebuild(colliders, boxes) {
        this._cells.clear();
        this.entryCount = 0;

        const tmpBox = new THREE.Box3();

        for (let i = 0; i < colliders.length; i++) {
            const c = colliders[i];
            if (!c) continue;
            // Usar box cacheada se disponível; caso contrário calcular
            let box;
            if (boxes && boxes[i]) {
                box = boxes[i];
            } else {
                c.updateMatrixWorld(false);
                tmpBox.setFromObject(c);
                box = tmpBox.clone();
                // Guardar no cache para que inimigos (checkMovementCollision) possam usar
                if (boxes) boxes[i] = box;
            }
            this._insert(c, box);
        }

        console.log(`[SpatialHash] Rebuilt: ${this.entryCount} entries in ${this._cells.size} cells (cellSize=${this.cellSize}).`);
    }

    /**
     * Insere um único collider no hash (por exemplo, ao criar um drop dinâmico).
     * @param {THREE.Object3D} collider
     * @param {THREE.Box3}     box
     */
    insert(collider, box) {
        this._insert(collider, box);
    }

    // ── QUERY ─────────────────────────────────────────────────────────────────────

    /**
     * Devolve todos os colliders cujas células intersectam o quadrado (x±r, z±r).
     * O chamador ainda deve fazer o teste preciso (Box3.intersectsSphere, etc.).
     * @param {number} x
     * @param {number} z
     * @param {number} [r=1]   raio de query (tipicamente o raio da esfera do jogador)
     * @returns {Array<{collider: THREE.Object3D, box: THREE.Box3}>}
     */
    query(x, z, r = 1) {
        const minIX = Math.floor((x - r) / this.cellSize);
        const maxIX = Math.floor((x + r) / this.cellSize);
        const minIZ = Math.floor((z - r) / this.cellSize);
        const maxIZ = Math.floor((z + r) / this.cellSize);

        // Usar Set para evitar duplicados (um collider pode estar em múltiplas células)
        const seen   = new Set();
        const result = [];

        for (let ix = minIX; ix <= maxIX; ix++) {
            for (let iz = minIZ; iz <= maxIZ; iz++) {
                const cell = this._cells.get(`${ix},${iz}`);
                if (!cell) continue;
                for (const entry of cell) {
                    if (!seen.has(entry)) {
                        seen.add(entry);
                        result.push(entry);
                    }
                }
            }
        }
        return result;
    }

    /**
     * Versão de query que devolve só os THREE.Object3D (sem box).
     * Usada como substituto drop-in de colideComMundo() quando só se quer
     * a lista de candidatos para depois testar Box3.intersectsSphere.
     * @param {number} x
     * @param {number} z
     * @param {number} [r=1]
     * @returns {THREE.Object3D[]}
     */
    queryObjects(x, z, r = 1) {
        return this.query(x, z, r).map(e => e.collider);
    }

    // ── DIAGNÓSTICO ───────────────────────────────────────────────────────────────

    /**
     * Devolve estatísticas de ocupação das células (útil para ajustar cellSize).
     * @returns {{ cells: number, entries: number, avgPerCell: number, maxPerCell: number }}
     */
    stats() {
        let maxPerCell = 0;
        for (const cell of this._cells.values()) {
            if (cell.length > maxPerCell) maxPerCell = cell.length;
        }
        const cells = this._cells.size;
        return {
            cells,
            entries: this.entryCount,
            avgPerCell: cells > 0 ? (this.entryCount / cells).toFixed(1) : 0,
            maxPerCell,
        };
    }

    // ── PRIVADO ───────────────────────────────────────────────────────────────────

    _insert(collider, box) {
        // Calcular as células que a box ocupa em XZ
        const minIX = Math.floor(box.min.x / this.cellSize);
        const maxIX = Math.floor(box.max.x / this.cellSize);
        const minIZ = Math.floor(box.min.z / this.cellSize);
        const maxIZ = Math.floor(box.max.z / this.cellSize);

        const entry = { collider, box };

        for (let ix = minIX; ix <= maxIX; ix++) {
            for (let iz = minIZ; iz <= maxIZ; iz++) {
                const key = `${ix},${iz}`;
                let cell = this._cells.get(key);
                if (!cell) { cell = []; this._cells.set(key, cell); }
                cell.push(entry);
                this.entryCount++;
            }
        }
    }
}
