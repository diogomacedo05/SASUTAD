/**
 * lazyLevel.js — Activação/desactivação de salas por proximidade (Lazy Loading).
 *
 * Problema actual:
 *   buildLevel3() cria toda a geometria (640+ u de mapa) de uma vez → memória e
 *   tempo de build elevados, mesmo para salas que o jogador ainda não visitou.
 *
 * Solução implementada (híbrida — sem risco de quebrar o resto):
 *   1. O nível é construído normalmente (toda a geometria criada).
 *   2. Cada sala/corredor é agrupado num THREE.Group com um zone ID.
 *   3. O RoomActivator verifica cada frame quais grupos estão próximos do jogador.
 *   4. Grupos distantes ficam invisíveis e os seus colliders são removidos da
 *      lista activa → a colisão e o rendering apenas processam o que é relevante.
 *
 * Porquê não fazer load/unload de geometria real?
 *   - O Three.js não tem streaming de geometria nativo.
 *   - Criar/destruir BufferGeometry a cada transição causa GC spikes (o problema original).
 *   - Alternar visibility + collider activation é O(1) e não aloca memória.
 *   - Para o tamanho do Level 3 (~450 u × 100 u), a VRAM dos meshes cabe
 *     facilmente; o ganho vem de reduzir os draw calls por frame (~60% menos
 *     quando o jogador está na Sala 1).
 *
 * Uso em world_level3.js / worldManager.js:
 *   const activator = new RoomActivator(playerRadius = 120);
 *   activator.addRoom('sala1',      room1Group,      colliders1,      { zMin: -24,  zMax:  20 });
 *   activator.addRoom('corredor1',  c1Group,         collidersC1,     { zMin: -84,  zMax: -24 });
 *   // ... repetir para cada sala ...
 *
 *   // No loop de jogo (app.js):
 *   activator.update(camara.position.z, colliders);  // colliders = array global em app.js
 *
 * A lista `colliders` global em app.js é gerida pelo activator: remove os colliders
 * de salas inactivas e adiciona-os quando ficam activas.
 *
 * Definição de sala:
 *   { id, group, ownColliders, zMin, zMax, active }
 *   - zMin/zMax: limites Z da sala (para deteção de proximidade)
 *   - ownColliders: colliders desta sala (subconjunto do array global)
 *   - active: verdade quando dentro do raio de activação
 */

export class RoomActivator {
    /**
     * @param {number} [activationRadius=130]  Distância Z em que uma sala é activada.
     *                                          130 u cobre ~2 salas à frente + 1 atrás.
     */
    constructor(activationRadius = 130) {
        this.activationRadius = activationRadius;
        /** @type {Array<RoomEntry>} */
        this._rooms = [];
        /** Set de IDs activos actualmente (para deteção de mudanças). */
        this._activeIds = new Set();
    }

    /**
     * Regista uma sala no activator.
     * @param {string}             id
     * @param {THREE.Group}        group          - grupo de meshes desta sala
     * @param {THREE.Object3D[]}   ownColliders   - colliders desta sala
     * @param {{ zMin: number, zMax: number }} bounds
     */
    addRoom(id, group, ownColliders, bounds) {
        this._rooms.push({
            id,
            group,
            ownColliders: ownColliders ?? [],
            zMin: bounds.zMin,
            zMax: bounds.zMax,
            active: true,  // começa activo (player pode estar aqui ao carregar)
        });
    }

    /**
     * Deve ser chamado a cada frame enquanto o jogador estiver no Level 3.
     * Activa/desactiva grupos e sincroniza os colliders globais.
     *
     * @param {number}              playerZ    - camara.position.z
     * @param {THREE.Object3D[]}    colliders  - array global de colliders em app.js
     */
    update(playerZ, colliders) {
        const r = this.activationRadius;

        for (const room of this._rooms) {
            // A sala está "próxima" se o jogador está a < r unidades do seu centro Z
            const centerZ   = (room.zMin + room.zMax) / 2;
            const halfDepth = (room.zMax - room.zMin) / 2 + r;
            const near = Math.abs(playerZ - centerZ) <= halfDepth;

            if (near && !room.active) {
                // ── Activar sala ──────────────────────────────────────────────
                room.active = true;
                room.group.visible = true;
                // Adicionar os colliders desta sala ao array global (evitar duplicados)
                for (const c of room.ownColliders) {
                    if (!colliders.includes(c)) colliders.push(c);
                }
                this._activeIds.add(room.id);

            } else if (!near && room.active) {
                // ── Desactivar sala ───────────────────────────────────────────
                room.active = false;
                room.group.visible = false;
                // Remover os colliders desta sala do array global
                for (const c of room.ownColliders) {
                    const idx = colliders.indexOf(c);
                    if (idx !== -1) colliders.splice(idx, 1);
                }
                this._activeIds.delete(room.id);
            }
        }
    }

    /**
     * Reactiva todas as salas (chamado em reset/reload do mapa).
     * @param {THREE.Object3D[]} colliders
     */
    activateAll(colliders) {
        for (const room of this._rooms) {
            room.active = true;
            room.group.visible = true;
            for (const c of room.ownColliders) {
                if (!colliders.includes(c)) colliders.push(c);
            }
        }
        this._activeIds = new Set(this._rooms.map(r => r.id));
    }

    /** Número de salas actualmente visíveis. */
    get activeCount() { return this._activeIds.size; }

    /** Número total de salas registadas. */
    get totalCount() { return this._rooms.length; }

    /**
     * Diagnóstico: lista salas activas e inactivas.
     * @returns {string}
     */
    summary() {
        const active   = this._rooms.filter(r => r.active).map(r => r.id);
        const inactive = this._rooms.filter(r => !r.active).map(r => r.id);
        return `Activas: [${active.join(', ')}] | Inactivas: [${inactive.join(', ')}]`;
    }
}
