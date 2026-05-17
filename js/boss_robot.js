/**
 * boss_robot.js — Boss Robot com laser
 *
 * Modelo: enemy_robot_with_laser.glb
 * Animações:
 *   - idle_linear: parado
 *   - walking 3xspeed: andar
 *   - aiming_and_shooting 2xspeed: disparar
 *   - punch 2x speed: soco
 *   - death 4x speed: morte
 *
 * Comportamento:
 *   - De longe (dist > punchRange): dispara laser (aiming_and_shooting)
 *   - Perto (dist <= punchRange): soco para afastar (punch)
 */

import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

export class BossRobot {
    constructor(x, y, z, scene) {
        this.health    = 350;
        this.maxHealth = 350;
        this.speed     = 7.0;
        this.damage    = 30;
        this.scene     = scene;

        // Ranges
        this.punchRange  = 5.0;   // distância XZ para soco
        this.shootRange  = 20.0;  // distância máxima para disparar (reduzido)
        this.aggroRange  = 30.0;  // detecta o jogador (reduzido)

        // Cooldowns
        this.punchCooldownTime  = 0.8;
        this.punchCooldown      = 0;
        this.shootCooldownTime  = 0.5;
        this.shootCooldown      = 0;

        // Hit stun
        this.hitStunTime    = 0.4;
        this.hitStunTimer   = 0;

        // Estado: IDLE | CHASE | SHOOT | PUNCH | HIT | DEAD
        this.state = 'IDLE';

        // Container principal
        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        this.container.userData.bossRobot = this;
        scene.add(this.container);

        // Modelo e animações
        this.model        = null;
        this.mixer        = null;
        this.actions      = {};
        this.currentAction = null;

        // Posição inicial
        this.initialPos = new THREE.Vector3(x, y, z);

        // Colisão
        this.colliderSphere  = new THREE.Sphere(new THREE.Vector3(), 2.0);
        this.colliderOffsetY = 3.0;

        // Temporizador de morte
        this.deathTimer = 0;

        // Flags de ataque
        this._punchDamageDealt = false;
        this._punchInProgress  = false;
        this._shootDamageDealt = false;
        this._shootInProgress  = false;

        // Invencibilidade (iframes)
        this.invincibleTime  = 0.8;
        this.invincibleTimer = 0;

        // Limites da arena
        this.arenaBounds = null;

        // Ativo quando entra na arena
        this.isActive = false;

        // Y do chão
        this.floorY = y;

        // Fase 2 ativada?
        this._phase2Activated = false;
    }

    // ── Modelo ───────────────────────────────────────────────────────────────────
    setModel(gltf) {
        if (this.model) this.container.remove(this.model);

        // Clone seguro para SkinnedMesh
        let hasSkinned = false;
        gltf.scene.traverse(c => { if (c.isSkinnedMesh) hasSkinned = true; });
        this.model = hasSkinned ? skeletonClone(gltf.scene) : gltf.scene.clone(true);

        this.model.traverse(child => {
            if (child.isMesh) {
                child.visible       = true;
                child.castShadow    = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
                if (child.material) {
                    child.material = Array.isArray(child.material)
                        ? child.material.map(m => m?.clone?.() ?? m)
                        : (child.material.clone?.() ?? child.material);
                }
            }
        });

        // Escala do robot
        this.model.scale.set(1.8, 1.8, 1.8);
        this.model.position.set(0, 0, 0);
        this.container.add(this.model);

        // Hitbox
        this.colliderSphere.radius  = 2.0;
        this.colliderOffsetY        = 3.0;

        // ── Mapear animações pelos nomes ────────────────────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase().trim();
                
                // Idle
                if (n.includes('idle'))
                    this.actions['idle'] = this.mixer.clipAction(clip);
                
                // Walk — 3x speed
                if (n.includes('walk'))
                    this.actions['walk'] = this.mixer.clipAction(clip);
                
                // Shoot/Aiming — 2x speed
                if (n.includes('aiming') || n.includes('shoot'))
                    this.actions['shoot'] = this.mixer.clipAction(clip);
                
                // Punch — 2x speed
                if (n.includes('punch'))
                    this.actions['punch'] = this.mixer.clipAction(clip);
                
                // Death — 4x speed
                if (n.includes('death') || n.includes('die'))
                    this.actions['death'] = this.mixer.clipAction(clip);
            });

            // Fallbacks
            if (!this.actions['idle'])  this.actions['idle']  = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['walk'])  this.actions['walk']  = this.actions['idle'];
            if (!this.actions['shoot']) this.actions['shoot'] = this.actions['idle'];
            if (!this.actions['punch']) this.actions['punch'] = this.actions['idle'];
            if (!this.actions['death']) this.actions['death'] = this.actions['idle'];

            // Aplicar speed multipliers
            if (this.actions['walk'])  this.actions['walk'].timeScale  = 1.0;
            if (this.actions['shoot']) this.actions['shoot'].timeScale = 2.0;
            if (this.actions['punch']) this.actions['punch'].timeScale = 2.0;
            if (this.actions['death']) this.actions['death'].timeScale = 4.0;

            this.playAnimation('idle');
        }

        console.log('[BossRobot] Animações mapeadas:', Object.keys(this.actions));
    }

    // ── Animação ────────────────────────────────────────────────────────────────
    playAnimation(name, once = false) {
        if (!this.mixer || !this.actions[name]) return;
        
        // Se há um soco em curso, nada o interrompe
        if (this._punchInProgress && name !== 'punch') return;
        
        const action = this.actions[name];
        if (this.currentAction === action && !once) return;
        
        if (this.currentAction) this.currentAction.fadeOut(0.15);
        action.reset().fadeIn(0.15).play();
        this.currentAction = action;
        
        if (once) {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = false;
        }
    }

    // ── Dano ────────────────────────────────────────────────────────────────────
    takeDamage(amount, weaponType = 'generic') {
        if (this.state === 'DEAD') return;
        if (this.invincibleTimer > 0) return;

        this.health = Math.max(0, this.health - amount);

        if (this.health <= 0) {
            // MORREU
            this.state     = 'DEAD';
            this.deathTimer = 6.0;

            // Tombar o container
            this.container.rotation.x = -Math.PI / 2;
            this.container.position.y = this.floorY + 0.3;

            // Mover colider para longe
            this.colliderSphere.center.set(0, -9999, 0);

            // Animação de morte
            this.playAnimation('death', true);
            return;
        }

        // Flash vermelho
        if (this.model) {
            this.model.traverse(child => {
                if (child.isMesh && child.material?.emissive !== undefined) {
                    child.userData.origEmissive ??= child.material.emissive.clone();
                    child.material.emissive.setHex(0xff2200);
                }
            });
            setTimeout(() => {
                if (!this.model) return;
                this.model.traverse(child => {
                    if (child.isMesh && child.material?.emissive && child.userData.origEmissive) {
                        child.material.emissive.copy(child.userData.origEmissive);
                    }
                });
            }, 180);
        }

        // Invencibilidade
        this.invincibleTimer = this.invincibleTime;

        // Fase 2 ao descer abaixo de 50% HP
        const cruzouMetade = !this._phase2Activated && this.health <= this.maxHealth * 0.5;
        if (cruzouMetade) {
            this._phase2Activated = true;
            this.speed              = 9.5;
            this.shootCooldownTime  = 0.3;
            this.punchCooldownTime  = 0.6;
            this.invincibleTime     = 0.5;
            this.damage             = 45;
        }

        // Dano — ativar hit stun
        this.state       = 'HIT';
        this.hitStunTimer = this.hitStunTime;
        this.playAnimation('idle'); // pode interromper punch/shoot
        
        if (cruzouMetade) return 'phase2';
    }

    // ── Olhar para o jogador ────────────────────────────────────────────────────
    _lookAt(playerPos) {
        const dx = playerPos.x - this.container.position.x;
        const dz = playerPos.z - this.container.position.z;
        // Adicionar Math.PI para corrigir se o modelo tem frente invertida
        this.container.rotation.y = Math.atan2(dx, dz) + Math.PI;
    }

    // ── Update ──────────────────────────────────────────────────────────────────
    update(delta, playerPos, _colliderBoxes) {
        if (this.mixer) this.mixer.update(delta);

        // ── MORREU ───────────────────────────────────────────────────────────────
        if (this.state === 'DEAD') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) this.container.visible = false;
            }
            return null;
        }

        if (!this.isActive) return null;

        // Ancorar ao chão — sem gravidade, posição forçada
        this.container.position.y = this.floorY + 0.1;

        // Distância ao jogador
        const dx   = playerPos.x - this.container.position.x;
        const dz   = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        // Cooldowns
        if (this.punchCooldown  > 0) this.punchCooldown  -= delta;
        if (this.shootCooldown  > 0) this.shootCooldown  -= delta;
        if (this.invincibleTimer > 0) this.invincibleTimer -= delta;

        // ── HIT STUN ─────────────────────────────────────────────────────────────
        if (this.state === 'HIT') {
            this.hitStunTimer -= delta;
            if (this.hitStunTimer <= 0) {
                this.state = 'CHASE';
            }
            this._lookAt(playerPos);
            return null;
        }

        // ── IDLE → CHASE ─────────────────────────────────────────────────────────
        if (this.state === 'IDLE') {
            this.playAnimation('idle');
            if (dist < this.aggroRange) this.state = 'CHASE';
            return null;
        }

        // ── Virar sempre para o jogador ──────────────────────────────────────────
        this._lookAt(playerPos);

        // ── PERTO: SOCO PARA AFASTAR ─────────────────────────────────────────────
        if (dist <= this.punchRange) {
            this.state = 'PUNCH';

            // Iniciar novo soco quando cooldown terminou
            if (this.punchCooldown <= 0 && !this._punchInProgress) {
                this._punchInProgress  = true;
                this._punchDamageDealt = false;
                this.punchCooldown = this.punchCooldownTime;
                this.playAnimation('punch', true);
            }

            // Monitorizar progresso do soco para aplicar dano
            if (this._punchInProgress) {
                const punchAction = this.actions['punch'];
                if (punchAction) {
                    const clipDur = punchAction.getClip?.()?.duration
                                 ?? punchAction._clip?.duration
                                 ?? 1.0;

                    // Aplicar dano a 33% do clip
                    if (!this._punchDamageDealt && punchAction.time >= clipDur * 0.33) {
                        this._punchDamageDealt = true;
                        return { type: 'melee', damage: this.damage };
                    }

                    // Fim do soco
                    if (punchAction.time >= clipDur - 0.05) {
                        this._punchInProgress = false;
                        punchAction.stop();
                        this.currentAction = null;
                    }
                }
            } else if (this.punchCooldown > 0) {
                this.playAnimation('idle');
            }

            return null;
        }

        // ── LONGE: DISPARAR ──────────────────────────────────────────────────────
        if (dist <= this.shootRange && dist > this.punchRange) {
            this.state = 'SHOOT';

            // Iniciar novo disparo quando cooldown terminou
            if (this.shootCooldown <= 0 && !this._shootInProgress) {
                this._shootInProgress  = true;
                this._shootDamageDealt = false;
                this.shootCooldown = this.shootCooldownTime;
                this.playAnimation('shoot', true);
            }

            // Monitorizar progresso do disparo
            if (this._shootInProgress) {
                const shootAction = this.actions['shoot'];
                if (shootAction) {
                    const clipDur = shootAction.getClip?.()?.duration
                                 ?? shootAction._clip?.duration
                                 ?? 1.0;

                    // Disparar a 40% do clip (momento visual de tiro)
                    if (!this._shootDamageDealt && shootAction.time >= clipDur * 0.40) {
                        this._shootDamageDealt = true;
                        return { type: 'projectile', damage: this.damage };
                    }

                    // Fim do disparo
                    if (shootAction.time >= clipDur - 0.05) {
                        this._shootInProgress = false;
                        shootAction.stop();
                        this.currentAction = null;
                    }
                }
            } else if (this.shootCooldown > 0) {
                this.playAnimation('idle');
            }

            return null;
        }

        // ── PERSEGUIR ────────────────────────────────────────────────────────────
        if (dist > this.shootRange) {
            this.state = 'CHASE';
            this.playAnimation('walk');

            // Mover na direção do jogador, respeitando arena bounds
            const moveSpeed = this.speed * delta;
            const moveX = (dx / dist) * moveSpeed;
            const moveZ = (dz / dist) * moveSpeed;

            if (this.arenaBounds) {
                this.container.position.x = Math.max(
                    this.arenaBounds.minX,
                    Math.min(this.arenaBounds.maxX, this.container.position.x + moveX)
                );
                this.container.position.z = Math.max(
                    this.arenaBounds.minZ,
                    Math.min(this.arenaBounds.maxZ, this.container.position.z + moveZ)
                );
            } else {
                this.container.position.x += moveX;
                this.container.position.z += moveZ;
            }

            return null;
        }

        return null;
    }
}
