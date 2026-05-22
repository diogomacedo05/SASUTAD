/**
 * pathfinding.js — A* Pathfinding para IA de inimigos.
 *
 * Problema actual:
 *   Os inimigos movem-se em linha recta para o jogador (targetMovePos = playerPos).
 *   Ficam presos em pilares, cantos e paredes fechadas.
 *
 * Solução:
 *   Grelha 2D de nós navegáveis (PathGrid) cobrindo o mapa.
 *   A* encontra o caminho mais curto entre dois pontos contornando obstáculos.
 *   Os inimigos seguem os waypoints resultantes em vez de ir directamente.
 *
 * Limitações propositais para manter performance:
 *   - Grelha a 1.5 u/célula (ajustável via cellSize)
 *   - Max 200 nós abertos antes de desistir (previne lag em mapas grandes)
 *   - Cache de 2 s por par (from, to) para evitar recalcular a cada frame
 *   - Pathfinding assíncrono opcional (requestPath) para distribuir por frames
 *
 * Uso em enemy.js (método update):
 *   import { PathGrid } from './pathfinding.js';
 *   // Criado uma vez em carregarMapa():
 *   const grid = new PathGrid(-60, 60, -60, 60, 1.5);
 *   grid.markCollidersAsWalls(colliders);
 *
 *   // No update() do inimigo:
 *   const path = grid.findPath(this.container.position, playerPos);
 *   if (path && path.length > 1) targetMovePos = path[1]; // próximo waypoint
 *
 * Integração com o jogo:
 *   O PathGrid é exposto globalmente via pathGrid em app.js e passado aos inimigos.
 */

import * as THREE from 'three';

// ── Tipos de nó ───────────────────────────────────────────────────────────────
const OPEN   = 0;
const WALL   = 1;
const MARGIN = 2; // adjacente a parede (aumentar custo para evitar raspar)

// ── Cache de caminhos ─────────────────────────────────────────────────────────
const PATH_CACHE_TTL = 2.0; // segundos antes de recalcular

export class PathGrid {
    /**
     * @param {number} worldMinX   Limite oeste do mapa em unidades do mundo
     * @param {number} worldMaxX   Limite este
     * @param {number} worldMinZ   Limite norte
     * @param {number} worldMaxZ   Limite sul
     * @param {number} [cellSize=1.5]   Tamanho de cada célula em unidades do mundo
     */
    constructor(worldMinX, worldMaxX, worldMinZ, worldMaxZ, cellSize = 1.5) {
        this.minX = worldMinX;
        this.minZ = worldMinZ;
        this.cellSize = cellSize;

        this.cols = Math.ceil((worldMaxX - worldMinX) / cellSize) + 1;
        this.rows = Math.ceil((worldMaxZ - worldMinZ) / cellSize) + 1;

        /** @type {Uint8Array} grid[row * cols + col] → OPEN|WALL|MARGIN */
        this.grid = new Uint8Array(this.cols * this.rows);

        /** Cache de caminhos: Map<string, {path, expiry}> */
        this._cache = new Map();

        /** Contador de tempo (actualizado externamente via tick). */
        this._time = 0;

        console.log(`[PathGrid] ${this.cols}×${this.rows} células (${cellSize}u/cel)`);
    }

    // ── CONSTRUÇÃO DA GRELHA ──────────────────────────────────────────────────────

    /**
     * Actualiza o contador de tempo interno (deve ser chamado no loop).
     * @param {number} delta
     */
    tick(delta) { this._time += delta; }

    /**
     * Marca todas as células cobertas por colliders como WALL.
     * @param {THREE.Object3D[]} colliders
     */
    markCollidersAsWalls(colliders) {
        const box = new THREE.Box3();
        for (const c of colliders) {
            if (!c) continue;
            c.updateMatrixWorld(false);
            box.setFromObject(c);

            // Ignorar chãos (PlaneGeometry horizontal) e tetos — só paredes bloqueiam
            if ((box.max.y - box.min.y) < 0.5) continue;
            if (c.userData?.isCeiling) continue;

            // Converter box para coordenadas de célula
            const c1 = this._worldToCell(box.min.x, box.min.z);
            const c2 = this._worldToCell(box.max.x, box.max.z);

            for (let row = Math.max(0, c1.row - 1); row <= Math.min(this.rows - 1, c2.row + 1); row++) {
                for (let col = Math.max(0, c1.col - 1); col <= Math.min(this.cols - 1, c2.col + 1); col++) {
                    const isInner = row >= c1.row && row <= c2.row && col >= c1.col && col <= c2.col;
                    this.grid[row * this.cols + col] = isInner ? WALL : MARGIN;
                }
            }
        }
        console.log(`[PathGrid] Paredes marcadas a partir de ${colliders.length} colliders.`);
    }

    /**
     * Força uma célula como OPEN (útil para abrir caminhos por portais/portas).
     * @param {number} wx  coordenada X no mundo
     * @param {number} wz  coordenada Z no mundo
     */
    forceOpen(wx, wz) {
        const { row, col } = this._worldToCell(wx, wz);
        const idx = row * this.cols + col;
        if (idx >= 0 && idx < this.grid.length) this.grid[idx] = OPEN;
    }

    // ── PATHFINDING (A*) ──────────────────────────────────────────────────────────

    /**
     * Encontra um caminho entre dois pontos no mundo.
     * @param {THREE.Vector3} from   posição inicial (ex: inimigo)
     * @param {THREE.Vector3} to     posição alvo (ex: jogador)
     * @param {number} [maxOpen=300]   nós máximos a explorar (previne lag)
     * @returns {THREE.Vector3[]|null}  array de waypoints em coordenadas do mundo, ou null
     */
    findPath(from, to, maxOpen = 300) {
        // Cache hit
        const cacheKey = this._cacheKey(from, to);
        const cached = this._cache.get(cacheKey);
        if (cached && cached.expiry > this._time) return cached.path;

        const startCell = this._worldToCell(from.x, from.z);
        const goalCell  = this._worldToCell(to.x,   to.z);

        // Se start ou goal fora da grelha → caminho directo
        if (!this._inBounds(startCell) || !this._inBounds(goalCell)) return null;

        // Se o nó de destino é uma parede, tentar as células adjacentes
        const goalIdx = goalCell.row * this.cols + goalCell.col;
        if (this.grid[goalIdx] === WALL) {
            // Ajustar destino para célula livre mais próxima
            const adj = this._freeNeighbors(goalCell);
            if (adj.length === 0) return null;
            goalCell.row = adj[0].row;
            goalCell.col = adj[0].col;
        }

        // A* clássico com heap mínima (lista simples ordenada — suficiente para grid pequenas)
        const openList  = [];
        const cameFrom  = new Map();
        const gScore    = new Map();
        const fScore    = new Map();

        const startKey = this._cellKey(startCell);
        gScore.set(startKey, 0);
        fScore.set(startKey, this._heuristic(startCell, goalCell));
        openList.push({ ...startCell, f: fScore.get(startKey) });

        let explored = 0;

        while (openList.length > 0 && explored < maxOpen) {
            // Retirar nó com menor f (ordenar lazy)
            openList.sort((a, b) => a.f - b.f);
            const current = openList.shift();
            explored++;

            const currentKey = this._cellKey(current);

            if (current.row === goalCell.row && current.col === goalCell.col) {
                // Reconstruir caminho
                const path = this._reconstructPath(cameFrom, current, from.y, to.y);
                this._cache.set(cacheKey, { path, expiry: this._time + PATH_CACHE_TTL });
                return path;
            }

            for (const neighbor of this._neighbors(current)) {
                const nKey = this._cellKey(neighbor);
                const nIdx = neighbor.row * this.cols + neighbor.col;
                const cellType = this.grid[nIdx];

                if (cellType === WALL) continue;

                const moveCost = neighbor.diagonal ? 1.414 : 1.0;
                const marginPenalty = cellType === MARGIN ? 2.0 : 0.0;
                const tentativeG = (gScore.get(currentKey) ?? Infinity) + moveCost + marginPenalty;

                if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
                    cameFrom.set(nKey, current);
                    gScore.set(nKey, tentativeG);
                    const f = tentativeG + this._heuristic(neighbor, goalCell);
                    fScore.set(nKey, f);
                    // Verificar se já está em openList
                    const existing = openList.find(n => this._cellKey(n) === nKey);
                    if (existing) existing.f = f;
                    else openList.push({ ...neighbor, f });
                }
            }
        }

        // Sem caminho encontrado — devolver null (inimigo irá tentar caminho directo)
        this._cache.set(cacheKey, { path: null, expiry: this._time + PATH_CACHE_TTL * 0.5 });
        return null;
    }

    // ── PRIVADOS ──────────────────────────────────────────────────────────────────

    _worldToCell(wx, wz) {
        return {
            col: Math.floor((wx - this.minX) / this.cellSize),
            row: Math.floor((wz - this.minZ) / this.cellSize),
        };
    }

    _cellToWorld(row, col) {
        return new THREE.Vector3(
            this.minX + col * this.cellSize + this.cellSize * 0.5,
            0,
            this.minZ + row * this.cellSize + this.cellSize * 0.5
        );
    }

    _inBounds({ row, col }) {
        return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
    }

    _cellKey({ row, col }) { return `${row},${col}`; }

    _cacheKey(from, to) {
        const r = Math.round;
        return `${r(from.x)},${r(from.z)}->${r(to.x)},${r(to.z)}`;
    }

    _heuristic(a, b) {
        // Octile distance (admissível para movimentos diagonais)
        const dx = Math.abs(a.col - b.col);
        const dz = Math.abs(a.row - b.row);
        return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    }

    _neighbors({ row, col }) {
        const dirs = [
            { dr: -1, dc:  0, diagonal: false },
            { dr:  1, dc:  0, diagonal: false },
            { dr:  0, dc: -1, diagonal: false },
            { dr:  0, dc:  1, diagonal: false },
            { dr: -1, dc: -1, diagonal: true  },
            { dr: -1, dc:  1, diagonal: true  },
            { dr:  1, dc: -1, diagonal: true  },
            { dr:  1, dc:  1, diagonal: true  },
        ];
        return dirs
            .map(({ dr, dc, diagonal }) => ({ row: row + dr, col: col + dc, diagonal }))
            .filter(n => this._inBounds(n));
    }

    _freeNeighbors(cell) {
        return this._neighbors(cell).filter(n => {
            const idx = n.row * this.cols + n.col;
            return this.grid[idx] !== WALL;
        });
    }

    _reconstructPath(cameFrom, goal, fromY, toY) {
        const cells = [goal];
        let key = this._cellKey(goal);
        while (cameFrom.has(key)) {
            const prev = cameFrom.get(key);
            cells.push(prev);
            key = this._cellKey(prev);
        }
        cells.reverse();

        // Converter células em posições no mundo
        const totalCells = cells.length;
        return cells.map((cell, i) => {
            const wp = this._cellToWorld(cell.row, cell.col);
            // Interpolar Y linearmente entre início e fim
            wp.y = fromY + (toY - fromY) * (i / Math.max(1, totalCells - 1));
            return wp;
        });
    }
}

// ── HELPER DE INTEGRAÇÃO ──────────────────────────────────────────────────────

/**
 * Cria e configura um PathGrid para o nível actual.
 * Chamado em carregarMapa() sempre que o mapa muda.
 *
 * @param {string}             mapId     - identificador do mapa
 * @param {THREE.Object3D[]}   colliders - coliders do mapa actual
 * @returns {PathGrid}
 */
export function buildPathGrid(mapId, colliders) {
    // Limites aproximados por mapa (devem cobrir toda a área navegável + margem)
    const limits = {
        'hub':       { minX: -200, maxX:  0,   minZ: -20,  maxZ:  80  },
        'story':     { minX:  -50, maxX:  210,  minZ: -200, maxZ:  70  },
        'level3':    { minX: -60,  maxX:  60,   minZ: -480, maxZ:  20  },
        'deathmatch':{ minX: -50,  maxX:  50,   minZ: -50,  maxZ:  50  },
    };

    const lim = limits[mapId] ?? { minX: -200, maxX: 200, minZ: -480, maxZ: 80 };
    const grid = new PathGrid(lim.minX, lim.maxX, lim.minZ, lim.maxZ, 1.5);
    grid.markCollidersAsWalls(colliders);
    return grid;
}
