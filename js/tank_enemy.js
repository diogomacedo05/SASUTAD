/**
 * tank_enemy.js — Inimigo Torreta 100% procedural (sem modelo GLB).
 *
 * Design: torreta estacionária de canhão duplo montada num pedestal blindado.
 *   • Base de betão hexagonal ancorada ao chão
 *   • Pedestal blindado com riscas de aviso
 *   • Plataforma giratória que acompanha o jogador (yaw)
 *   • Canhão duplo com ajuste de inclinação (pitch)
 *   • Sensor radar pulsante no topo
 *   • Escudos laterais de blindagem
 *   • Flash de cano ao disparar
 *   • Animação de colapso ao morrer
 *
 * Stats: HP 45 | Dano 25 | Imóvel | Range 30u | Drop: RPG ammo
 */

import * as THREE from 'three';
import { Enemy } from './enemy.js';

export class TankEnemy {
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {THREE.Scene} scene
     */
    constructor(x, y, z, scene) {
        // ── IA: aiType 3 (Sniper), velocidade 0 — torreta não se move ─────────
        this._ai = new Enemy(x, y, z, scene, 3, 0);
        this._ai.health             = 45;
        this._ai.damage             = 25;
        this._ai.attackRange        = 30.0;
        this._ai.aggroRange         = 40.0;
        this._ai.attackCooldownTime = 2.2;
        this._ai.speed              = 0;

        // Hitbox maior (base larga da torreta)
        this._ai.colliderSphere.radius = 1.4;
        this._ai.colliderOffsetY       = 1.0;

        // Estado interno
        this._scene          = scene;
        this._time           = 0;
        this._shotFlashTimer = 0;
        this._isDead         = false;
        this._deathTimer     = 0;

        // Morte — física da plataforma lançada
        this._platformLaunched = false;
        this._platformVel      = new THREE.Vector3();
        this._platformAngVel   = new THREE.Vector3();
        this._deathParticles   = [];  // partículas da explosão

        // Referências para animação
        this._platform  = null;   // grupo giratório (yaw)
        this._gunMount  = null;   // grupo de inclinação do canhão (pitch)
        this._muzzleTip = null;   // ponto de origem do projétil
        this._flashMats = [];     // materiais do flash de disparo
        this._sensorMat = null;   // material do sensor pulsante
        this._baseMeshes = [];    // meshes da base/pedestal (para vermelho persistente)

        this._buildModel();

        this.container = this._ai.container;
        this.container.userData.isTankEnemy = true;
        this.container.userData.tankRef     = this;
    }

    // ── Getters compatíveis com app.js / combat.js ───────────────────────────
    get state()           { return this._ai.state; }
    set state(v)          { this._ai.state = v; }
    get health()          { return this._ai.health; }
    set health(v)         { this._ai.health = v; }
    get colliderSphere()  { return this._ai.colliderSphere; }
    get colliderOffsetY() { return this._ai.colliderOffsetY; }

    /** Posição world da ponta dos canos (para spawn correto do projétil). */
    getMuzzleWorldPosition() {
        const pos = new THREE.Vector3();
        if (this._muzzleTip) this._muzzleTip.getWorldPosition(pos);
        else pos.set(this.container.position.x, this.container.position.y + 1.8, this.container.position.z);
        return pos;
    }

    // ── Construção do modelo ─────────────────────────────────────────────────
    _buildModel() {
        const cont = this._ai.container;

        // ── Materiais ────────────────────────────────────────────────────────
        const mConcrete = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.95, metalness: 0.1 });
        const mArmor    = new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.85, metalness: 0.4 });
        const mBody     = new THREE.MeshStandardMaterial({ color: 0x4a5a30, roughness: 0.8,  metalness: 0.5 });
        const mMetal    = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.3,  metalness: 0.95 });
        const mWarning  = new THREE.MeshStandardMaterial({ color: 0xff8800, roughness: 0.6,  metalness: 0.1,
            emissive: new THREE.Color(0xff4400), emissiveIntensity: 0.5 });
        const mBarrel   = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.25, metalness: 1.0 });
        this._sensorMat = new THREE.MeshStandardMaterial({ color: 0xff2200, roughness: 0.1,  metalness: 0.0,
            emissive: new THREE.Color(0xff2200), emissiveIntensity: 2.5 });
        const mFlash    = new THREE.MeshStandardMaterial({ color: 0xffdd00, transparent: true, opacity: 0,
            emissive: new THREE.Color(0xffaa00), emissiveIntensity: 0, depthWrite: false });

        this._flashMats.push(mFlash);

        // ── 1. Base de betão hexagonal ────────────────────────────────────────
        const baseGeo = new THREE.CylinderGeometry(1.5, 1.7, 0.3, 6);
        const base    = new THREE.Mesh(baseGeo, mConcrete);
        base.position.y = 0.15;
        base.castShadow = base.receiveShadow = true;
        cont.add(base);
        this._baseMeshes.push(base);

        // Anel de reforço
        const ringGeo = new THREE.TorusGeometry(1.55, 0.07, 6, 6);
        const ring    = new THREE.Mesh(ringGeo, mMetal);
        ring.position.y = 0.3;
        ring.rotation.x = Math.PI / 2;
        cont.add(ring);
        this._baseMeshes.push(ring);

        // ── 2. Pedestal blindado ──────────────────────────────────────────────
        const pedGeo = new THREE.CylinderGeometry(0.9, 1.1, 1.1, 8);
        const ped    = new THREE.Mesh(pedGeo, mArmor);
        ped.position.y = 0.85;
        ped.castShadow = true;
        cont.add(ped);
        this._baseMeshes.push(ped);
        this._ped = ped; // referência para animação de morte

        // Riscas de aviso no pedestal
        for (let i = 0; i < 4; i++) {
            const stripe = new THREE.Mesh(
                new THREE.BoxGeometry(0.08, 0.28, 0.02),
                mWarning
            );
            stripe.position.y    = 0.92;
            stripe.position.x    = Math.cos(i * Math.PI / 2) * 0.92;
            stripe.position.z    = Math.sin(i * Math.PI / 2) * 0.92;
            stripe.rotation.y    = i * Math.PI / 2;
            cont.add(stripe);
            this._baseMeshes.push(stripe);
        }

        // ── 3. Plataforma giratória (segue o jogador em yaw) ─────────────────
        const platform = new THREE.Group();
        platform.position.y = 1.45;
        cont.add(platform);
        this._platform = platform;

        // Disco da plataforma
        const diskGeo = new THREE.CylinderGeometry(0.95, 0.88, 0.18, 12);
        const disk    = new THREE.Mesh(diskGeo, mBody);
        disk.castShadow = true;
        platform.add(disk);

        // Parafusos decorativos
        for (let i = 0; i < 8; i++) {
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 6), mMetal);
            bolt.position.set(Math.cos(i * Math.PI / 4) * 0.82, 0.12, Math.sin(i * Math.PI / 4) * 0.82);
            platform.add(bolt);
        }

        // ── 4. Corpo da torreta ───────────────────────────────────────────────
        const turretBox = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, 0.95), mBody);
        turretBox.position.set(0, 0.46, 0);
        turretBox.castShadow = true;
        platform.add(turretBox);

        // Placa frontal reforçada
        const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.65, 0.1), mMetal);
        frontPlate.position.set(0, 0.46, -0.52);
        platform.add(frontPlate);

        // Escudos laterais em ângulo
        for (const side of [-1, 1]) {
            const shield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 1.3), mArmor);
            shield.position.set(side * 0.69, 0.46, 0);
            shield.castShadow = true;
            platform.add(shield);

            // Recorte diagonal no escudo (visual)
            const shieldSlant = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.35), mMetal);
            shieldSlant.position.set(side * 0.69, 0.82, -0.5);
            shieldSlant.rotation.x = 0.4 * side;
            platform.add(shieldSlant);
        }

        // Tampa traseira com ventilação
        const backPlate = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.65, 0.08), mMetal);
        backPlate.position.set(0, 0.46, 0.48);
        platform.add(backPlate);

        for (let v = -1; v <= 1; v++) {
            const vent = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.05), mConcrete);
            vent.position.set(0, 0.46 + v * 0.18, 0.49);
            platform.add(vent);
        }

        // ── 5. Sensor / radar no topo ────────────────────────────────────────
        const sensorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 6), mMetal);
        sensorStalk.position.set(0.35, 0.87, 0.1);
        platform.add(sensorStalk);

        const sensorDome = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), this._sensorMat);
        sensorDome.position.set(0.35, 1.07, 0.1);
        platform.add(sensorDome);

        // Prato do radar
        const radarDish = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.04, 0.08, 8), mMetal);
        radarDish.position.set(-0.35, 0.88, 0.1);
        radarDish.rotation.z = 0.3;
        platform.add(radarDish);

        // ── 6. Suporte do canhão (grupo de pitch) ────────────────────────────
        const gunMount = new THREE.Group();
        gunMount.position.set(0, 0.46, -0.18);
        platform.add(gunMount);
        this._gunMount = gunMount;

        // Suporte U (garfo do canhão)
        for (const side of [-1, 1]) {
            const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.55), mMetal);
            fork.position.set(side * 0.32, 0.04, -0.22);
            gunMount.add(fork);
        }

        // ── 7. Canhões duplos ────────────────────────────────────────────────
        const barrelOffsets = [-0.28, 0.28]; // dois canos lado a lado
        for (const bx of barrelOffsets) {
            // Tubo principal
            const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.4, 10), mBarrel);
            tube.rotation.x = Math.PI / 2;
            tube.position.set(bx, 0, -0.88);
            tube.castShadow = true;
            gunMount.add(tube);

            // Bocal (muzzle brake)
            const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.16, 10), mMetal);
            muzzleBrake.rotation.x = Math.PI / 2;
            muzzleBrake.position.set(bx, 0, -1.63);
            gunMount.add(muzzleBrake);

            // Anel de reforço a meio do tubo
            const midRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 10), mMetal);
            midRing.position.set(bx, 0, -0.62);
            midRing.rotation.x = Math.PI / 2;
            gunMount.add(midRing);
        }

        // Flash de disparo (invisível até disparar)
        const flashMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), mFlash);
        flashMesh.position.set(0, 0, -1.8);
        gunMount.add(flashMesh);

        // Ponto de origem do projétil (entre os dois canos, na ponta)
        this._muzzleTip = new THREE.Object3D();
        this._muzzleTip.position.set(0, 0, -1.85);
        gunMount.add(this._muzzleTip);

        // ── 8. Caixa de munição na traseira ──────────────────────────────────
        const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.35, 0.55), mArmor);
        ammoBox.position.set(0, 0.2, 0.55);
        platform.add(ammoBox);

        const ammoLid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.57), mMetal);
        ammoLid.position.set(0, 0.39, 0.55);
        platform.add(ammoLid);

        // ── Dummy model reference (evitar null checks no enemy.js) ───────────
        this._ai.model = turretBox;
    }

    // ── API pública ──────────────────────────────────────────────────────────
    takeDamage(amount) {
        const wasAlive = this._ai.state !== 'DEAD';
        this._ai.takeDamage(amount);
        const justDied = wasAlive && this._ai.state === 'DEAD';
        if (justDied) this._isDead = true;

        if (justDied) {
            // Vermelho permanente em TUDO (base + plataforma ainda anexada)
            this._applyRedToAll(true);
            if (this._sensorMat) {
                this._sensorMat.emissive.setHex(0x000000);
                this._sensorMat.color.setHex(0x330000);
                this._sensorMat.emissiveIntensity = 0;
            }
        } else {
            // Flash temporário
            this._applyRedToAll(false);
        }
    }

    /** Aplica emissive vermelho a todos os meshes do container. */
    _applyRedToAll(permanent) {
        const applyRed = (mat) => {
            if (!mat || mat.emissive === undefined) return;
            if (mat.userData._origEmissive === undefined) {
                mat.userData._origEmissive    = mat.emissive.clone();
                mat.userData._origEmissiveInt = mat.emissiveIntensity;
            }
            mat.emissive.setHex(0xff0000);
            mat.emissiveIntensity = 2.5;
        };
        this.container.traverse(c => {
            if (c.isMesh && c.material) {
                const mats = Array.isArray(c.material) ? c.material : [c.material];
                mats.forEach(applyRed);
            }
        });
        if (!permanent) {
            setTimeout(() => {
                if (this._isDead) return; // morreu entretanto — manter vermelho
                this.container.traverse(c => {
                    if (c.isMesh && c.material) {
                        const mats = Array.isArray(c.material) ? c.material : [c.material];
                        mats.forEach(m => {
                            if (m.userData._origEmissive) {
                                m.emissive.copy(m.userData._origEmissive);
                                m.emissiveIntensity = m.userData._origEmissiveInt ?? 0;
                            }
                        });
                    }
                });
            }, 140);
        }
    }

    /** Reaplicar vermelho apenas à base (após plataforma ser lançada). */
    _applyRedToBase() {
        for (const mesh of this._baseMeshes) {
            if (!mesh.material) continue;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
                if (m.emissive !== undefined) {
                    m.emissive.setHex(0xff0000);
                    m.emissiveIntensity = 1.5;
                }
            }
        }
    }

    reset() {
        // Limpar plataforma lançada (se estiver na cena em vez do container)
        if (this._platformLaunched && this._platform && this._platform.parent === this._scene) {
            this._scene.remove(this._platform);
            this.container.add(this._platform);
            this._platform.position.set(0, 1.45, 0);
        }
        // Limpar partículas de explosão
        for (const p of this._deathParticles) this._scene.remove(p);
        this._deathParticles = [];

        this._ai.reset();
        this._isDead           = false;
        this._deathTimer       = 0;
        this._platformLaunched = false;
        this._time             = 0;
        if (this._platform) {
            this._platform.rotation.set(0, 0, 0);
            this._platform.position.set(0, 1.45, 0);
            this._platform.visible = true;
        }
        if (this._gunMount) this._gunMount.rotation.x = 0;
        if (this._sensorMat) {
            this._sensorMat.color.setHex(0xff2200);
            this._sensorMat.emissive.setHex(0xff2200);
            this._sensorMat.emissiveIntensity = 2.5;
        }
        // Restaurar cores originais
        this.container.traverse(c => {
            if (c.isMesh && c.material) {
                const mats = Array.isArray(c.material) ? c.material : [c.material];
                mats.forEach(m => {
                    if (m.userData._origEmissive) {
                        m.emissive.copy(m.userData._origEmissive);
                        m.emissiveIntensity = m.userData._origEmissiveInt ?? 0;
                    }
                });
            }
        });
        this.container.rotation.set(0, 0, 0);
        this.container.position.y = 0;
        this.container.visible = true;
    }

    /**
     * @param {number} delta
     * @param {THREE.Vector3} playerPos
     * @param {THREE.Box3[]} colliderBoxes
     * @param {Array} todosInimigos
     */
    update(delta, playerPos, colliderBoxes, todosInimigos) {
        this._time += delta;

        // Guardar/restaurar rotação do container — a IA chama lookAt() internamente
        const savedRotY = this.container.rotation.y;
        const result = this._ai.update(delta, playerPos, colliderBoxes, todosInimigos);
        this.container.rotation.y = savedRotY; // cancelar o lookAt do Enemy

        const isDead   = this._ai.state === 'DEAD';
        const isAttack = this._ai.state === 'ATTACK';

        // ── Plataforma: seguir jogador em yaw ────────────────────────────────
        if (this._platform && !isDead) {
            const dx = playerPos.x - this.container.position.x;
            const dz = playerPos.z - this.container.position.z;
            // Ângulo em espaço local do container (container.rotation.y não muda)
            const targetYaw = Math.atan2(dx, dz) - this.container.rotation.y + Math.PI;
            let diff = targetYaw - this._platform.rotation.y;
            while (diff >  Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            // Torreta roda rapidamente — completamente travada ao jogador
            this._platform.rotation.y += diff * Math.min(10.0 * delta, 1.0);
        }

        // ── Canhão: ajuste de pitch vertical ────────────────────────────────
        if (this._gunMount && !isDead) {
            const dy = (playerPos.y - 0.5) - (this.container.position.y + 1.6);
            const hz = Math.hypot(
                playerPos.x - this.container.position.x,
                playerPos.z - this.container.position.z
            );
            const targetPitch = THREE.MathUtils.clamp(-Math.atan2(dy, hz), -0.5, 0.5);
            this._gunMount.rotation.x = THREE.MathUtils.lerp(
                this._gunMount.rotation.x, targetPitch, 8 * delta
            );
        }

        // ── Sensor: pisca vermelho (rápido em ataque) ────────────────────────
        if (this._sensorMat && !isDead) {
            const freq = isAttack ? 10.0 : 2.0;
            this._sensorMat.emissiveIntensity = 1.5 + 1.5 * Math.abs(Math.sin(this._time * freq));
        }

        // ── Flash de disparo ─────────────────────────────────────────────────
        if (this._shotFlashTimer > 0) {
            this._shotFlashTimer -= delta;
            const t = Math.max(0, this._shotFlashTimer / 0.15);
            this._flashMats.forEach(m => { m.opacity = t * 0.92; m.emissiveIntensity = t * 8.0; });
        } else {
            this._flashMats.forEach(m => { m.opacity = 0; m.emissiveIntensity = 0; });
        }

        if (result && typeof result === 'object' && result.type === 'shoot') {
            this._shotFlashTimer = 0.15;
        }

        // ── Morte: plataforma salta e explode ────────────────────────────────
        if (isDead) {
            this._deathTimer += delta;

            // Primeiro frame de morte: lançar a plataforma
            if (!this._platformLaunched && this._platform) {
                this._platformLaunched = true;
                this._launchPlatform();
            }

            // Mover a plataforma com física
            if (this._platformLaunched && this._platform &&
                this._platform.parent === this._scene) {
                this._platformVel.y -= 14 * delta; // gravidade
                this._platform.position.addScaledVector(this._platformVel, delta);
                this._platform.rotation.x += this._platformAngVel.x * delta;
                this._platform.rotation.y += this._platformAngVel.y * delta;
                this._platform.rotation.z += this._platformAngVel.z * delta;

                // Remover quando bate no chão ou após 3s
                if (this._platform.position.y < -0.5 || this._deathTimer > 3.0) {
                    this._scene.remove(this._platform);
                }
            }

            // Animar partículas de explosão
            this._updateDeathParticles(delta);
        }

        return result;
    }

    /** Detacha a plataforma e lança-a com velocidade aleatória. */
    _launchPlatform() {
        const worldPos  = new THREE.Vector3();
        const worldQuat = new THREE.Quaternion();
        this._platform.getWorldPosition(worldPos);
        this._platform.getWorldQuaternion(worldQuat);

        // Desligar da hierarquia e colocar na cena com coordenadas world
        this.container.remove(this._platform);
        this._platform.position.copy(worldPos);
        this._platform.quaternion.copy(worldQuat);
        this._scene.add(this._platform);

        // Velocidade de lançamento: para cima + horizontal aleatório
        this._platformVel.set(
            (Math.random() - 0.5) * 5,
            6 + Math.random() * 3,
            (Math.random() - 0.5) * 5
        );
        // Spin caótico
        this._platformAngVel.set(
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9
        );

        this._spawnDeathExplosion(worldPos);

        // Garantir que a base fica vermelha (pode ter sido restaurada por timeout anterior)
        this._applyRedToBase();

        // Ligeiro tombamento do pedestal (visual de destruição)
        if (this._ped) this._ped.rotation.z = (Math.random() - 0.5) * 0.25;
    }

    /** Cria partículas de explosão (fogo + fumaça) na posição dada. */
    _spawnDeathExplosion(pos) {
        const fireColors = [0xff4400, 0xff8800, 0xffcc00, 0xffffff, 0xff2200];

        // Bolas de fogo
        for (let i = 0; i < 22; i++) {
            const geo  = new THREE.SphereGeometry(0.08 + Math.random() * 0.16, 4, 4);
            const mat  = new THREE.MeshBasicMaterial({
                color: fireColors[Math.floor(Math.random() * fireColors.length)],
                transparent: true, opacity: 1.0, depthWrite: false,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.copy(pos).add(new THREE.Vector3(
                (Math.random() - 0.5) * 0.6, Math.random() * 0.4, (Math.random() - 0.5) * 0.6
            ));
            this._scene.add(mesh);
            mesh.userData.vel     = new THREE.Vector3(
                (Math.random() - 0.5) * 9, 2 + Math.random() * 7, (Math.random() - 0.5) * 9
            );
            mesh.userData.life    = 0.5 + Math.random() * 0.4;
            mesh.userData.maxLife = mesh.userData.life;
            this._deathParticles.push(mesh);
        }

        // Fumaça negra
        for (let i = 0; i < 10; i++) {
            const geo  = new THREE.SphereGeometry(0.18 + Math.random() * 0.22, 5, 5);
            const mat  = new THREE.MeshBasicMaterial({
                color: 0x1a1a1a, transparent: true, opacity: 0.75, depthWrite: false,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.copy(pos).add(new THREE.Vector3(
                (Math.random() - 0.5) * 0.5, Math.random() * 0.5, (Math.random() - 0.5) * 0.5
            ));
            this._scene.add(mesh);
            mesh.userData.vel     = new THREE.Vector3(
                (Math.random() - 0.5) * 1.5, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 1.5
            );
            mesh.userData.life    = 1.2 + Math.random() * 0.6;
            mesh.userData.maxLife = mesh.userData.life;
            this._deathParticles.push(mesh);
        }
    }

    /** Atualiza física e fade das partículas de explosão. */
    _updateDeathParticles(delta) {
        for (let i = this._deathParticles.length - 1; i >= 0; i--) {
            const p = this._deathParticles[i];
            p.userData.life -= delta;
            if (p.userData.life <= 0) {
                this._scene.remove(p);
                this._deathParticles.splice(i, 1);
                continue;
            }
            p.userData.vel.y -= 9.8 * delta;
            p.position.addScaledVector(p.userData.vel, delta);
            const t = p.userData.life / p.userData.maxLife;
            if (p.material) p.material.opacity = t * (p.material.color.getHex() === 0x1a1a1a ? 0.75 : 1.0);
            p.scale.setScalar(0.3 + t * 0.7);
        }
    }

    setModel(_gltf) { /* no-op — modelo 100% procedural */ }
}
