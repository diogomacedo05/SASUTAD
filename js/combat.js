/**
 * combat.js — Toda a lógica de disparo, projéteis e efeitos visuais de combate.
 *
 * Exporta a classe `Combat`, instanciada uma vez em app.js.
 * Não acede diretamente a variáveis globais — recebe tudo via o objeto `opts`
 * no construtor (padrão de injeção de dependências), o que facilita testes.
 *
 * API pública:
 *   dispararRPG()         — dispara um míssil RPG com rastro de fumo
 *   dispararShotgun()     — hitscan de 6 chumbo com dispersão aleatória
 *   atualizarProjeteis()  — move projéteis, deteta colisões, desencadeia explosões
 *   atualizarExplosoes()  — anima shockwaves/explosões (escala + fade out)
 *   atualizarParticulas() — anima partículas (gravidade + fade out)
 *   spawnShotgunShards()  — partículas de impacto de bala na parede
 *
 * Listas internas (acedidas por app.js para projéteis do boss/inimigos):
 *   projeteis[]  — projéteis ativos no mundo
 *   explosioes[] — meshes de explosão/shockwave em animação
 *   particulas[] — partículas de fogo/fumo/impacto
 */

import * as THREE from 'three';
import { showHitmarker, showBossMessage } from './hud.js';

// ── Objectos Three.js pré-alocados para evitar alocações por frame ──────────
// Reutilizados em atualizarProjeteis() e _explosionRPG() para evitar GC pressure.
const _cbtVec3A = new THREE.Vector3();
const _cbtVec3B = new THREE.Vector3();
const _cbtVec3C = new THREE.Vector3();
const _cbtSphere = new THREE.Sphere();

/**
 * Interseção raio → cilindro vertical (eixo Y).
 * Retorna o menor t positivo onde o raio entra no cilindro, ou Infinity se não há hit.
 * @param {THREE.Vector3} ro  Origem do raio
 * @param {THREE.Vector3} rd  Direção do raio (normalizada)
 * @param {number} cx,cz      Centro do cilindro em XZ
 * @param {number} yBot,yTop  Limites verticais (world space)
 * @param {number} r          Raio do cilindro
 */
function _rayCylinder(ro, rd, cx, cz, yBot, yTop, r) {
    const ocx = ro.x - cx, ocz = ro.z - cz;
    const a = rd.x * rd.x + rd.z * rd.z;
    if (a < 1e-10) return Infinity;          // raio paralelo ao eixo Y
    const b = rd.x * ocx + rd.z * ocz;
    const c = ocx * ocx + ocz * ocz - r * r;
    const disc = b * b - a * c;
    if (disc < 0) return Infinity;
    const sq = Math.sqrt(disc);
    for (const t of [(-b - sq) / a, (-b + sq) / a]) {
        if (t <= 0) continue;
        const hy = ro.y + t * rd.y;
        if (hy >= yBot && hy <= yTop) return t;
    }
    return Infinity;
}

/**
 * Verifica se uma esfera (centro p, raio sr) intersecta um cilindro vertical.
 */
function _sphereCylinder(px, py, pz, sr, cx, cz, yBot, yTop, r) {
    if (py + sr < yBot || py - sr > yTop) return false;
    const dx = px - cx, dz = pz - cz;
    return (dx * dx + dz * dz) <= (r + sr) * (r + sr);
}

/**
 * Verifica se um ponto está dentro da zona de explosão de um cilindro.
 * Usa a distância ao segmento do eixo clamped entre yBot e yTop.
 */
function _pointNearCylinder(px, py, pz, cx, cz, yBot, yTop, r, blastR) {
    const cy = Math.max(yBot, Math.min(yTop, py));   // Y clampado ao cilindro
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    return (dx * dx + dy * dy + dz * dz) <= (r + blastR) * (r + blastR);
}
const _cbtBox3 = new THREE.Box3();

export class Combat {
    /**
     * @param {{
     *   cena: THREE.Scene,
     *   camara: THREE.Camera,
     *   colliders: THREE.Object3D[],
     *   colliderBoxes: THREE.Box3[],
     *   getInimigos: () => import('./enemy.js').Enemy[],
     *   getBoss: () => import('./boss.js').Boss|null,
     *   getBossRobot: () => import('./boss_robot.js').BossRobot|null,
     *   onEnemyKilled: (enemy: any, weaponId: number) => void,
     *   onBossDefeated: () => void,
     *   onBossRobotDefeated: () => void,
     *   levarDano: (dano: number) => void,
     * }} opts
     */
    constructor(opts) {
        this._cena = opts.cena;
        this._camara = opts.camara;
        this._colliders = opts.colliders;
        this._colliderBoxes = opts.colliderBoxes;
        this._getInimigos = opts.getInimigos;
        this._getBoss = opts.getBoss;
        this._getBossRobot = opts.getBossRobot;
        this._getBossGnome = opts.getBossGnome ?? (() => null);
        this._onEnemyKilled = opts.onEnemyKilled;
        this._onBossDefeated = opts.onBossDefeated;
        this._onBossRobotDefeated = opts.onBossRobotDefeated;
        this._onBossGnomeDefeated = opts.onBossGnomeDefeated ?? (() => {});
        this._levarDano = opts.levarDano;
        this._onCrateHit = opts.onCrateHit ?? null; // callback(hitboxMesh) para caixas quebráveis

        /** @type {Array<{mesh:THREE.Mesh, velocity:THREE.Vector3, lifetime:number, type:string, damage?:number}>} */
        this.projeteis = [];
        /** @type {Array<{mesh:THREE.Mesh, scale:number, maxScale:number, lifetime:number, totalLifetime?:number}>} */
        this.explosioes = [];
        /** @type {Array<{mesh:THREE.Mesh, velocity:THREE.Vector3, lifetime:number, maxLifetime:number}>} */
        this.particulas = [];
    }

    // ---------------------------------------------------------------
    // PUBLIC API
    // ---------------------------------------------------------------

    /**
     * Dispara um míssil RPG na direção para onde a câmara aponta.
     * O míssil é um cilindro orientado com o quaternion da câmara.
     * A velocidade (30 u/s) garante que o projétil alcança alvos a ~45 u em ~1.5 s.
     * O rastro de fumo é gerado no momento do disparo (12 partículas estáticas iniciais);
     * um rastro contínuo durante o voo não existe por razões de performance.
     * Adiciona o míssil a projeteis[] para ser processado por atualizarProjeteis().
     */
    dispararRPG() {
        const direction = new THREE.Vector3();
        this._camara.getWorldDirection(direction);
        const shootDir = direction.clone().normalize();

        const spawnPos = this._camara.position.clone()
            .addScaledVector(shootDir, 1.0)
            .add(new THREE.Vector3(0, -0.25, 0));

        // ── MÍSSIL — forma e cor do projétil ─────────────────────────────────
        // CylinderGeometry(raioTopo, raioBase, COMPRIMENTO, nrFaces)
        const geometry = new THREE.CylinderGeometry(
            0.15,  // raio do topo  ← alterar (igual à base = projétil reto)
            0.15,  // raio da base  ← alterar (se diferente do topo = cónico)
            0.8,   // COMPRIMENTO DO MÍSSIL  ← alterar aqui (mais alto = míssil maior)
            8      // nr de faces (8=octogonal, 16=mais redondo)
        );
        const material = new THREE.MeshBasicMaterial({
            color: 0xffaa00,   // COR DO MÍSSIL (laranja)  ← alterar aqui
            // Ex: 0xff0000 = vermelho | 0x00ff00 = verde | 0x0000ff = azul
        });
        const missil = new THREE.Mesh(geometry, material);
        missil.position.copy(spawnPos);
        missil.quaternion.copy(this._camara.quaternion);
        missil.rotateX(Math.PI / 2);
        this._cena.add(missil);

        this.projeteis.push({
            mesh: missil,
            velocity: shootDir.clone().multiplyScalar(30.0),
            lifetime: 3.0,
            type: 'rpg',
        });

        // Smoke trail
        const smokeOrigin = spawnPos.clone();
        for (let s = 0; s < 12; s++) {
            const smokeGeo = new THREE.SphereGeometry(0.08 + Math.random() * 0.10, 4, 4);
            const smokeMat = new THREE.MeshBasicMaterial({
                color: 0xcccccc,
                transparent: true,
                opacity: 0.30 + Math.random() * 0.20,
                depthWrite: false,
            });
            const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
            smokeMesh.position.copy(smokeOrigin).add(new THREE.Vector3(
                (Math.random() - 0.5) * 0.4,
                Math.random() * 0.25,
                (Math.random() - 0.5) * 0.4
            ));
            this._cena.add(smokeMesh);
            this.particulas.push({
                mesh: smokeMesh,
                velocity: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.4,
                    0.5 + Math.random() * 0.6,
                    (Math.random() - 0.5) * 0.4
                ),
                lifetime: 1.0 + Math.random() * 0.5,
                maxLifetime: 1.4,
            });
        }
    }

    /**
     * Dispara um laser amarelo rápido (Blaster).
     * Laser fino e rápido com dano baixo por disparo mas alta cadência.
     * Viaja a 80 u/s com duração de 0.5s (alcance ~40 unidades).
     */
    dispararBlaster() {
        const direction = new THREE.Vector3();
        this._camara.getWorldDirection(direction);
        const shootDir = direction.clone().normalize();

        const spawnPos = this._camara.position.clone()
            .addScaledVector(shootDir, 1.0)
            .add(new THREE.Vector3(0, -0.25, 0));

        // Laser fino e alongado (octahedron fino)
        const geometry = new THREE.OctahedronGeometry(0.08, 2);
        const material = new THREE.MeshBasicMaterial({ color: 0xffff00, emissive: 0xffff00, emissiveIntensity: 1.2 });
        const laser = new THREE.Mesh(geometry, material);
        laser.position.copy(spawnPos);
        laser.quaternion.copy(this._camara.quaternion);
        laser.scale.set(1, 1, 2.5);  // alongado na direção de voo
        this._cena.add(laser);

        this.projeteis.push({
            mesh: laser,
            velocity: shootDir.clone().multiplyScalar(80.0),  // 80 u/s — muito rápido
            lifetime: 0.5,
            type: 'blaster_laser',
            damage: 15,  // dano por laser
        });

        // Trail de partículas amarelas leves (opcional, visual apenas)
        for (let p = 0; p < 3; p++) {
            const trailGeo = new THREE.SphereGeometry(0.04, 4, 4);
            const trailMat = new THREE.MeshBasicMaterial({
                color: 0xffff00,
                transparent: true,
                opacity: 0.6,
                depthWrite: false,
            });
            const trailMesh = new THREE.Mesh(trailGeo, trailMat);
            trailMesh.position.copy(spawnPos).add(new THREE.Vector3(
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2
            ));
            this._cena.add(trailMesh);
            this.particulas.push({
                mesh: trailMesh,
                velocity: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.3,
                    (Math.random() - 0.5) * 0.3,
                    (Math.random() - 0.5) * 0.3
                ),
                lifetime: 0.3 + Math.random() * 0.2,
                maxLifetime: 0.4,
            });
        }
    }

    /**
     * Shotgun hitscan — 6 chumbo com dispersão aleatória (spread).
     *
     * Para cada chumbo:
     *  1. Gera uma direção com offset aleatório ±spread em X/Y/Z (spread=0.03 ≈ cone ~1.7°).
     *  2. Lança um raio contra o mundo (coliders) para encontrar o ponto de impacto máximo.
     *  3. Faz intersecção raio-esfera analítica contra cada inimigo vivo:
     *       oc = origem - centro_esfera
     *       discriminante = b² - c  (b = oc·dir, c = |oc|² - r²)
     *       tHit = -b - sqrt(disc)   (interseção mais próxima)
     *     Se tHit < distância à parede, o inimigo é atingido primeiro.
     *  4. Mesmo check para o boss.
     *  5. Regista o primeiro hit para VFX de shards.
     *
     * A deteção raio-esfera é mais precisa do que Box3 para objetos cilíndricos (corpos)
     * e é O(n) por chumbo, aceitável com n < 20 inimigos.
     *
     * @returns {{ hitPoint: THREE.Vector3|null, worldImpact: THREE.Vector3|null, worldDir: THREE.Vector3|null }}
     */
    dispararShotgun() {
        const direction = new THREE.Vector3();
        this._camara.getWorldDirection(direction);

        const pellets      = 10;   // chumbo por disparo
        const pelletDmgMax = 4;    // dano base por chumbo (máx 40 com todos a acertar)
        const spread       = 0.12; // raio do cone circular (~7°)
        const range        = 45;
        const falloffMin   = 6.0;  // abaixo: 100% dano
        const falloffMax   = 25.0; // acima: 10% dano

        // Dano com falloff por distância — aplicado por pellet
        function dmgAt(dist) {
            if (dist <= falloffMin) return pelletDmgMax;
            if (dist >= falloffMax) return Math.max(1, Math.round(pelletDmgMax * 0.1));
            const t = (dist - falloffMin) / (falloffMax - falloffMin);
            return Math.max(1, Math.round(pelletDmgMax * (1.0 - 0.9 * t)));
        }

        const baseDir  = direction.clone().normalize();
        // Vetores ortogonais da câmara para cone circular uniforme
        const camRight = new THREE.Vector3().setFromMatrixColumn(this._camara.matrix, 0);
        const camUp    = new THREE.Vector3().setFromMatrixColumn(this._camara.matrix, 1);

        const raycaster = new THREE.Raycaster();
        raycaster.far = range;

        const worldTargets = [...this._colliders];

        // Acumular dano por alvo — aplica num único takeDamage() para evitar iframes do boss
        const damageMap = new Map();
        const hitDistMap = new Map(); // alvo → menor distância de impacto (para VFX)

        let fezHit = false;
        let primeiroHitPoint    = null;
        let primeiroImpactoMundo = null;
        let dirPrimeiroImpacto  = null;

        const inimigos  = this._getInimigos();
        const boss      = this._getBoss();
        const bossRobot = this._getBossRobot();
        const bossGnome = this._getBossGnome();

        for (let k = 0; k < pellets; k++) {
            // Cone circular uniforme: ângulo aleatório + raio com sqrt para distribuição uniforme em área
            const ang = Math.random() * Math.PI * 2;
            const r   = Math.sqrt(Math.random()) * spread;
            const pelletDir = baseDir.clone()
                .addScaledVector(camRight, Math.cos(ang) * r)
                .addScaledVector(camUp,    Math.sin(ang) * r)
                .normalize();

            raycaster.set(this._camara.position, pelletDir);

            const hitWorld = raycaster.intersectObjects(worldTargets, true)[0] ?? null;
            const maxDist  = Math.min(range, hitWorld ? hitWorld.distance : Infinity);

            if (hitWorld?.object?.userData?.isBreakableCrate && !hitWorld.object.userData.broken) {
                if (this._onCrateHit) this._onCrateHit(hitWorld.object);
            }

            let bestTarget = null;
            let bestT      = maxDist;

            // Inimigos regulares (raio-esfera)
            for (const enemy of inimigos) {
                if (!enemy || enemy.state === 'DEAD') continue;
                const cy = enemy.container.position.y + (enemy.colliderOffsetY ?? 1.0);
                _cbtVec3B.set(enemy.container.position.x, cy, enemy.container.position.z);
                const r2  = enemy.colliderSphere?.radius ?? 0.8;
                const oc  = _cbtVec3C.subVectors(this._camara.position, _cbtVec3B);
                const b   = oc.dot(pelletDir);
                const c   = oc.dot(oc) - r2 * r2;
                const disc = b * b - c;
                if (disc < 0) continue;
                const tHit = -b - Math.sqrt(disc);
                if (tHit > 0 && tHit < bestT) { bestT = tHit; bestTarget = enemy; }
            }

            // Boss nível 1 (cilindro vertical)
            if (boss && boss.state !== 'DEAD' && boss.isActive) {
                const bBase = boss.container.position.y;
                const btHit = _rayCylinder(
                    this._camara.position, pelletDir,
                    boss.container.position.x, boss.container.position.z,
                    bBase + (boss.cylBottom ?? 0.1), bBase + (boss.cylTop ?? 5.8),
                    boss.cylRadius ?? 1.4
                );
                if (btHit < bestT) { bestT = btHit; bestTarget = boss; }
            }

            // BossRobot nível 2 (esfera)
            if (bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
                const rcy = bossRobot.container.position.y + bossRobot.colliderOffsetY;
                _cbtVec3B.set(bossRobot.container.position.x, rcy, bossRobot.container.position.z);
                const rr   = bossRobot.colliderSphere?.radius ?? 2.0;
                const roc  = _cbtVec3C.subVectors(this._camara.position, _cbtVec3B);
                const rb   = roc.dot(pelletDir);
                const rcc  = roc.dot(roc) - rr * rr;
                const rdisc = rb * rb - rcc;
                if (rdisc >= 0) {
                    const rtHit = -rb - Math.sqrt(rdisc);
                    if (rtHit > 0 && rtHit < bestT) { bestT = rtHit; bestTarget = bossRobot; }
                }
            }

            // BossGnome nível 3 (esfera)
            if (bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
                const gcy = bossGnome.container.position.y + bossGnome.colliderOffsetY;
                _cbtVec3B.set(bossGnome.container.position.x, gcy, bossGnome.container.position.z);
                const gr   = bossGnome.colliderSphere?.radius ?? 2.2;
                const goc  = _cbtVec3C.subVectors(this._camara.position, _cbtVec3B);
                const gb   = goc.dot(pelletDir);
                const gcc  = goc.dot(goc) - gr * gr;
                const gdisc = gb * gb - gcc;
                if (gdisc >= 0) {
                    const gtHit = -gb - Math.sqrt(gdisc);
                    if (gtHit > 0 && gtHit < bestT) { bestT = gtHit; bestTarget = bossGnome; }
                }
            }

            if (bestTarget) {
                fezHit = true;
                // VFX no ponto mais próximo atingido
                if (!primeiroHitPoint) {
                    primeiroHitPoint = this._camara.position.clone().addScaledVector(pelletDir, bestT);
                }
                // Acumular dano com falloff por distância
                damageMap.set(bestTarget, (damageMap.get(bestTarget) ?? 0) + dmgAt(bestT));
                if (!hitDistMap.has(bestTarget) || bestT < hitDistMap.get(bestTarget)) {
                    hitDistMap.set(bestTarget, bestT);
                }
            } else if (hitWorld && !primeiroImpactoMundo) {
                primeiroImpactoMundo = hitWorld.point.clone();
                dirPrimeiroImpacto  = pelletDir.clone();
            }
        }

        // Aplicar dano acumulado — um único takeDamage() por alvo para contornar iframes dos bosses
        for (const [target, totalDmg] of damageMap) {
            const eraVivo = target.state !== 'DEAD';
            if (target === boss) {
                const dmgResult = boss.takeDamage(totalDmg, 'shotgun');
                if (dmgResult === 'phase2') showBossMessage('bad_to_the_bone.mp3', 3.0);
                if (eraVivo && boss.state === 'DEAD') this._onBossDefeated();
            } else if (target === bossRobot) {
                const dmgResult = bossRobot.takeDamage(totalDmg, 'shotgun');
                if (dmgResult === 'phase2') showBossMessage('stonger.mp3', 2.5);
                if (eraVivo && bossRobot.state === 'DEAD') this._onBossRobotDefeated();
            } else if (target === bossGnome) {
                const dmgResult = bossGnome.takeDamage(totalDmg, 'shotgun');
                if (dmgResult === 'phase2') showBossMessage('🌿 GNOMO FASE 2 — ELE ENRAIVECEU! 🌿', 3.0);
            } else {
                target.takeDamage(totalDmg);
                if (eraVivo && target.state === 'DEAD') this._onEnemyKilled(target, 1);
            }
        }

        if (fezHit && primeiroHitPoint) showHitmarker();

        return {
            hitPoint:    fezHit ? primeiroHitPoint : null,
            worldImpact: primeiroImpactoMundo,
            worldDir:    dirPrimeiroImpacto,
        };
    }

    /**
     * Spawn bullet-impact shotgun shards at a world position.
     * @param {THREE.Vector3} position
     * @param {THREE.Vector3} direction - shooting direction (for scatter bias)
     */
    spawnShotgunShards(position, direction) {
        if (!position) return;
        const baseDir = (direction && direction.isVector3) ? direction.clone().normalize() : new THREE.Vector3(0, 1, 0);
        const count = 14;
        for (let i = 0; i < count; i++) {
            const geom = new THREE.BoxGeometry(0.04, 0.02, 0.01);
            const mat = new THREE.MeshBasicMaterial({ color: 0xffddaa, transparent: true, opacity: 0.95, depthWrite: false });
            const shard = new THREE.Mesh(geom, mat);
            shard.position.copy(position);

            const rand = new THREE.Vector3(
                (Math.random() - 0.5) * 0.8,
                (Math.random() - 0.2) * 0.9,
                (Math.random() - 0.5) * 0.8
            );
            const dir = baseDir.clone().multiplyScalar(-0.2).add(rand).normalize();
            const speed = 5.5 + Math.random() * 6.5;

            shard.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
            shard.scale.setScalar(0.8 + Math.random() * 0.6);
            this._cena.add(shard);

            this.particulas.push({
                mesh: shard,
                velocity: dir.multiplyScalar(speed),
                lifetime: 0.35 + Math.random() * 0.15,
                maxLifetime: 0.5,
            });
        }
    }

    /**
     * Atualiza todos os projéteis ativos: movimento, deteção de colisão e spawning de explosões.
     *
     * Ordem de colisão por projétil (pára na primeira colisão):
     *  1. Paredes (Box3 vs Sphere)
     *  2. Chão (posição Y ≤ 0.2)
     *  3. Jogador (apenas enemy_fireball) OU inimigos + boss (apenas rpg/shotgun)
     *
     * Após colisão, chama o handler privado adequado (_explosionRPG, _impactShotgun, _impactFireball)
     * e remove o projétil de projeteis[].
     * A iteração é feita de trás para a frente para permitir splice() seguro no loop.
     *
     * @param {number} delta - tempo decorrido desde o último frame em segundos
     */
    atualizarProjeteis(delta) {
        const inimigos = this._getInimigos();
        const boss = this._getBoss();
        const bossRobot = this._getBossRobot();
        const bossGnome = this._getBossGnome();

        for (let i = this.projeteis.length - 1; i >= 0; i--) {
            const p = this.projeteis[i];
            p.lifetime -= delta;

            if (p.lifetime <= 0) {
                // Se o projétil veio do ObjectPool, devolver ao pool em vez de remover da cena
                if (p._pool) { p._pool.release(p.mesh); }
                else { this._cena.remove(p.mesh); }
                this.projeteis.splice(i, 1);
                continue;
            }

            // Move projectile
            const mov = p.velocity.clone().multiplyScalar(delta);
            p.mesh.position.add(mov);

            // Reuse pre-allocated sphere — avoids one heap alloc per projectile per frame
            _cbtSphere.center.copy(p.mesh.position);
            _cbtSphere.radius = p.type === 'rpg' ? 0.3 : (p.type === 'enemy_fireball' ? 0.25 : (p.type === 'blaster_laser' ? 0.15 : 0.1));
            const missilSphere = _cbtSphere;
            let hit = false;
            let hitBoss = false;
            const hitPoint = p.mesh.position.clone();

            // 1. Wall collisions
            for (let j = 0; j < this._colliders.length; j++) {
                const c = this._colliders[j];
                if (c?.userData?.active === false) continue;
                if (!this._colliderBoxes[j]) this._colliderBoxes[j] = new THREE.Box3();
                this._colliderBoxes[j].setFromObject(c);
                if (this._colliderBoxes[j].intersectsSphere(missilSphere)) {
                    // Caixa quebravel atingida pelo RPG?
                    if (this._colliders[j]?.userData?.isBreakableCrate && !this._colliders[j].userData.broken) {
                        if (this._onCrateHit) this._onCrateHit(this._colliders[j]);
                    }
                    hit = true;
                    break;
                }
            }

            // 2. Floor
            if (!hit && p.mesh.position.y <= 0.2) hit = true;

            // 3. Enemy / player collision
            if (!hit) {
                if (p.type === 'enemy_fireball' || p.type === 'robot_laser') {
                    // Reuse pre-allocated vector for player center — avoids alloc per frame
                    _cbtVec3A.set(
                        this._camara.position.x,
                        this._camara.position.y - 1.0,
                        this._camara.position.z
                    );
                    const playerCenter = _cbtVec3A;
                    if (missilSphere.center.distanceTo(playerCenter) < 0.6 + missilSphere.radius) {
                        hit = true;
                        this._levarDano(p.damage);
                    }
                } else {
                    for (const ini of inimigos) {
                        if (ini.state !== 'DEAD') {
                            ini.colliderSphere.center.set(
                                ini.container.position.x,
                                ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                                ini.container.position.z
                            );
                            if (ini.colliderSphere.intersectsSphere(missilSphere)) {
                                hit = true;
                                break;
                            }
                        }
                    }
                    // Boss hit check — cilindro vertical
                    if (!hit && boss && boss.state !== 'DEAD' && boss.isActive) {
                        const bBase = boss.container.position.y;
                        if (_sphereCylinder(
                            missilSphere.center.x, missilSphere.center.y, missilSphere.center.z, missilSphere.radius,
                            boss.container.position.x, boss.container.position.z,
                            bBase + (boss.cylBottom ?? 0.1), bBase + (boss.cylTop ?? 5.8),
                            boss.cylRadius ?? 1.4
                        )) { hit = true; hitBoss = true; }
                    }
                    // BossRobot hit check
                    if (!hit && bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
                        bossRobot.colliderSphere.center.set(
                            bossRobot.container.position.x,
                            bossRobot.container.position.y + bossRobot.colliderOffsetY,
                            bossRobot.container.position.z
                        );
                        if (bossRobot.colliderSphere.intersectsSphere(missilSphere)) {
                            hit = true;
                            hitBoss = true;
                        }
                    }
                    // BossGnome hit check
                    if (!hit && bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
                        bossGnome.colliderSphere.center.set(
                            bossGnome.container.position.x,
                            bossGnome.container.position.y + bossGnome.colliderOffsetY,
                            bossGnome.container.position.z
                        );
                        if (bossGnome.colliderSphere.intersectsSphere(missilSphere)) {
                            hit = true;
                            hitBoss = true;
                        }
                    }
                }
            }

            if (!hit) continue;

            // --- Handle impact by projectile type ---
            if (p.type === 'rpg') {
                this._explosionRPG(hitPoint, inimigos, boss, bossRobot, bossGnome);
            } else if (p.type === 'shotgun') {
                this._impactShotgun(hitPoint, hitBoss, p.damage, inimigos, boss, bossRobot, bossGnome);
            } else if (p.type === 'blaster_laser') {
                this._impactBlaster(hitPoint, hitBoss, p.damage, inimigos, boss, bossRobot, bossGnome);
            } else if (p.type === 'enemy_fireball' || p.type === 'robot_laser') {
                this._impactFireball(hitPoint);
            }

            // Devolver ao pool se aplicável, senão remover da cena
            if (p._pool) { p._pool.release(p.mesh); }
            else { this._cena.remove(p.mesh); }
            this.projeteis.splice(i, 1);
        }
    }

    /**
     * Anima os efeitos de explosão/shockwave.
     * Cada explosão cresce de scale=0 até maxScale e faz fade out de opacity=0.75 até 0,
     * ambos proporcionais ao tempo restante. Removida da cena quando lifetime ≤ 0.
     * @param {number} delta
     */
    atualizarExplosoes(delta) {
        for (let i = this.explosioes.length - 1; i >= 0; i--) {
            const exp = this.explosioes[i];
            const dur = exp.totalLifetime ?? 0.3; // duração total usada para normalizar a taxa de crescimento
            exp.lifetime -= delta;
            exp.scale += (exp.maxScale / dur) * delta; // crescimento linear da escala
            exp.mesh.scale.set(exp.scale, exp.scale, exp.scale);
            exp.mesh.material.opacity = Math.max(0, (exp.lifetime / dur) * 0.75);
            if (exp.lifetime <= 0) {
                this._cena.remove(exp.mesh);
                this.explosioes.splice(i, 1);
            }
        }
    }

    /**
     * Anima as partículas de fogo, fumo e impacto.
     * Cada partícula tem gravidade própria (9.8 u/s²), fade out e encolhe à medida
     * que a vida restante (pct = lifetime/maxLifetime) diminui para 0.
     * @param {number} delta
     */
    atualizarParticulas(delta) {
        for (let i = this.particulas.length - 1; i >= 0; i--) {
            const p = this.particulas[i];
            p.lifetime -= delta;
            if (p.lifetime <= 0) {
                this._cena.remove(p.mesh);
                this.particulas.splice(i, 1);
                continue;
            }
            p.velocity.y -= 9.8 * delta; // gravidade realista para as partículas caírem naturalmente
            p.mesh.position.addScaledVector(p.velocity, delta);
            const pct = p.lifetime / p.maxLifetime; // fração de vida restante [0..1]
            p.mesh.material.opacity = pct; // fade out linear
            p.mesh.scale.setScalar(pct);   // encolher com o fade
        }
    }

    // ---------------------------------------------------------------
    // PRIVATE HELPERS
    // ---------------------------------------------------------------

    /**
     * Explosão de área do RPG — aplica 45 de dano a todos os inimigos/boss
     * dentro de um raio de 4 unidades do ponto de impacto.
     * Não faz raycasting de linha de visão (a explosão atravessa paredes finas,
     * à semelhança do Quake original).
     */
    _explosionRPG(hitPoint, inimigos, boss, bossRobot, bossGnome) {
        const raioExplosao = 6.0;
        let rpgFezDano = false;

        for (const ini of inimigos) {
            if (ini.state !== 'DEAD') {
                // Reuse pre-allocated vector for enemy center
                _cbtVec3B.set(
                    ini.container.position.x,
                    ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                    ini.container.position.z
                );
                if (_cbtVec3B.distanceTo(hitPoint) <= raioExplosao) {
                    const eraVivo = ini.state !== 'DEAD';
                    ini.takeDamage(45);
                    rpgFezDano = true;
                    if (eraVivo && ini.state === 'DEAD') this._onEnemyKilled(ini, 2);
                }
            }
        }

        if (boss && boss.state !== 'DEAD' && boss.isActive) {
            const bBase = boss.container.position.y;
            if (_pointNearCylinder(
                hitPoint.x, hitPoint.y, hitPoint.z,
                boss.container.position.x, boss.container.position.z,
                bBase + (boss.cylBottom ?? 0.1), bBase + (boss.cylTop ?? 5.8),
                boss.cylRadius ?? 1.4, raioExplosao
            )) {
                const eraVivo = boss.state !== 'DEAD';
                const rpgResult = boss.takeDamage(45, 'rpg');
                if (rpgResult === 'phase2') showBossMessage('☠ O ENTERRADO ACORDA — A TERRA TREME! ☠', 3.0);
                rpgFezDano = true;
                if (eraVivo && boss.state === 'DEAD') this._onBossDefeated();
            }
        }

        // BossRobot RPG damage
        if (bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
            _cbtVec3A.set(
                bossRobot.container.position.x,
                bossRobot.container.position.y + bossRobot.colliderOffsetY,
                bossRobot.container.position.z
            );
            if (_cbtVec3A.distanceTo(hitPoint) <= raioExplosao) {
                const eraVivo = bossRobot.state !== 'DEAD';
                const robotResult = bossRobot.takeDamage(40, 'rpg');
                if (robotResult === 'phase2') showBossMessage('⚡ ROBOT FASE 2 ATIVADA! ⚡', 2.5);
                rpgFezDano = true;
                if (eraVivo && bossRobot.state === 'DEAD') this._onBossRobotDefeated();
            }
        }

        // BossGnome RPG damage
        // NOTA: o hitPoint é a posição do míssil no momento em que intersecta a superfície
        // da esfera do gnome (raio 6.0). Isso significa que o centro do gnome está sempre
        // ~6 unidades de hitPoint. O raio de explosão efetivo tem de incluir esse offset
        // para que o blast alcance o centro e registe dano corretamente.
        if (bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
            _cbtVec3A.set(
                bossGnome.container.position.x,
                bossGnome.container.position.y + bossGnome.colliderOffsetY,
                bossGnome.container.position.z
            );
            const gnomeEfetivo = raioExplosao + (bossGnome.colliderSphere?.radius ?? 6.0);
            if (_cbtVec3A.distanceTo(hitPoint) <= gnomeEfetivo) {
                const gnResult = bossGnome.takeDamage(45, 'rpg');
                if (gnResult === 'phase2') showBossMessage('🌿 GNOMO FASE 2 — ELE ENRAIVECEU! 🌿', 3.0);
                rpgFezDano = true;
                // Morte tratada pelo loop update() em app.js via 'explode'
            }
        }

        if (rpgFezDano) showHitmarker();

        // Shockwave VFX
        const geomExplosao = new THREE.SphereGeometry(1, 16, 16);
        const matExplosao = new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.6, depthWrite: false });
        const shockwave = new THREE.Mesh(geomExplosao, matExplosao);
        shockwave.position.copy(hitPoint);
        this._cena.add(shockwave);
        this.explosioes.push({ mesh: shockwave, scale: 1.0, maxScale: raioExplosao, lifetime: 0.3 });

        // Fire particles
        const cores = [0xff4400, 0xff8800, 0xffcc00, 0xffffff, 0xff2200];
        for (let pIdx = 0; pIdx < 25; pIdx++) {
            const geomP = new THREE.SphereGeometry(0.08 + Math.random() * 0.1, 4, 4);
            const matP = new THREE.MeshBasicMaterial({
                color: cores[Math.floor(Math.random() * cores.length)],
                transparent: true,
                opacity: 1.0,
                depthWrite: false,
            });
            const meshP = new THREE.Mesh(geomP, matP);
            meshP.position.copy(hitPoint);
            this._cena.add(meshP);
            const vel = new THREE.Vector3(
                (Math.random() - 0.5) * 2,
                Math.random() * 1.5,
                (Math.random() - 0.5) * 2
            ).normalize().multiplyScalar(3.0 + Math.random() * 5.0);
            this.particulas.push({ mesh: meshP, velocity: vel, lifetime: 0.5 + Math.random() * 0.3, maxLifetime: 0.6 });
        }
    }

    /** Shotgun direct-impact against nearby enemies / boss. */
    _impactShotgun(hitPoint, hitBoss, damage, inimigos, boss, bossRobot, bossGnome) {
        const raioImpacto = 1.0;
        let shotgunFezDano = false;

        for (const ini of inimigos) {
            if (ini.state !== 'DEAD') {
                if (ini.container.position.distanceTo(hitPoint) <= raioImpacto) {
                    const eraVivo = ini.state !== 'DEAD';
                    ini.takeDamage(damage);
                    shotgunFezDano = true;
                    if (eraVivo && ini.state === 'DEAD') this._onEnemyKilled(ini, 1);
                }
            }
        }

        if (hitBoss && boss && boss.state !== 'DEAD' && boss.isActive) {
            const eraVivo = boss.state !== 'DEAD';
            const sgResult = boss.takeDamage(damage, 'shotgun');
            if (sgResult === 'phase2') showBossMessage('Fase 2', 3.0);
            shotgunFezDano = true;
            if (eraVivo && boss.state === 'DEAD') this._onBossDefeated();
        }

        if (hitBoss && bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
            const eraVivo = bossRobot.state !== 'DEAD';
            const sgResult = bossRobot.takeDamage(damage, 'shotgun');
            if (sgResult === 'phase2') showBossMessage('⚡ ROBOT FASE 2 ATIVADA! ⚡', 2.5);
            shotgunFezDano = true;
            if (eraVivo && bossRobot.state === 'DEAD') this._onBossRobotDefeated();
        }

        if (hitBoss && bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
            const gnResult = bossGnome.takeDamage(damage, 'shotgun');
            if (gnResult === 'phase2') showBossMessage('🌿 GNOMO FASE 2 — ELE ENRAIVECEU! 🌿', 3.0);
            shotgunFezDano = true;
        }

        if (shotgunFezDano) showHitmarker();

        // Spark VFX
        const geomFaisca = new THREE.SphereGeometry(0.15, 4, 4);
        const matFaisca = new THREE.MeshBasicMaterial({ color: 0xffffaa, transparent: true, opacity: 0.8 });
        const faisca = new THREE.Mesh(geomFaisca, matFaisca);
        faisca.position.copy(hitPoint);
        this._cena.add(faisca);
        this.explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.5, lifetime: 0.1 });
    }

    /** Blaster laser direct-impact against nearby enemies / boss (similar to shotgun but single ray). */
    _impactBlaster(hitPoint, hitBoss, damage, inimigos, boss, bossRobot, bossGnome) {
        // Raio maior — hitPoint é posição do laser no momento do impacto (pode ser na borda da esfera do inimigo)
        // Compara contra o centro da esfera do inimigo (container.y + colliderOffsetY) para evitar falhas
        const raioImpacto = 2.0;
        let blasterFezDano = false;

        for (const ini of inimigos) {
            if (ini.state !== 'DEAD') {
                const offsetY = ini.colliderOffsetY ?? 1.0;
                const dx = ini.container.position.x - hitPoint.x;
                const dy = (ini.container.position.y + offsetY) - hitPoint.y;
                const dz = ini.container.position.z - hitPoint.z;
                if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= raioImpacto) {
                    const eraVivo = ini.state !== 'DEAD';
                    ini.takeDamage(damage);
                    blasterFezDano = true;
                    if (eraVivo && ini.state === 'DEAD') this._onEnemyKilled(ini, 3);  // arma 3 = blaster
                }
            }
        }

        if (hitBoss && boss && boss.state !== 'DEAD' && boss.isActive) {
            const eraVivo = boss.state !== 'DEAD';
            boss.takeDamage(damage, 'blaster');
            blasterFezDano = true;
            if (eraVivo && boss.state === 'DEAD') this._onBossDefeated();
        }

        if (hitBoss && bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
            const eraVivo = bossRobot.state !== 'DEAD';
            const blResult = bossRobot.takeDamage(damage, 'blaster');
            if (blResult === 'phase2') showBossMessage('⚡ ROBOT FASE 2 ATIVADA! ⚡', 2.5);
            blasterFezDano = true;
            if (eraVivo && bossRobot.state === 'DEAD') this._onBossRobotDefeated();
        }

        if (hitBoss && bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
            const gnResult = bossGnome.takeDamage(damage, 'blaster');
            if (gnResult === 'phase2') showBossMessage('🌿 GNOMO FASE 2 — ELE ENRAIVECEU! 🌿', 3.0);
            blasterFezDano = true;
        }

        if (blasterFezDano) showHitmarker();

        // Yellow spark VFX (laser hit)
        const geomFaisca = new THREE.SphereGeometry(0.12, 4, 4);
        const matFaisca = new THREE.MeshBasicMaterial({ color: 0xffff00, emissive: 0xffff00, emissiveIntensity: 0.8, transparent: true, opacity: 0.9 });
        const faisca = new THREE.Mesh(geomFaisca, matFaisca);
        faisca.position.copy(hitPoint);
        this._cena.add(faisca);
        this.explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.4, lifetime: 0.08 });
    }

    /** Enemy fireball impact VFX (damage already applied on player hit). */
    _impactFireball(hitPoint) {
        const geomFaisca = new THREE.SphereGeometry(0.3, 8, 8);
        const matFaisca = new THREE.MeshBasicMaterial({ color: 0xff3300, transparent: true, opacity: 0.8 });
        const faisca = new THREE.Mesh(geomFaisca, matFaisca);
        faisca.position.copy(hitPoint);
        this._cena.add(faisca);
        this.explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.8, lifetime: 0.15 });
    }
}
