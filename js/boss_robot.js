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
        this.health = 350;
        this.maxHealth = 350;
        this.speed = 18.0;
        this.damage = 30;
        this.scene = scene;

        // Ranges
        this.punchRange = 7.0;   // distância XZ para soco
        this.shootRange = 20.0;  // distância máxima para disparar (reduzido)
        this.aggroRange = 30.0;  // detecta o jogador (reduzido)

        // Cooldowns
        this.punchCooldownTime = 0.8;
        this.punchCooldown = 0;
        this.shootCooldownTime = 1.2;
        this.shootCooldown = 0;
        this._shotsFired = 0;

        // Hit stun
        this.hitStunTime = 0.4;
        this.hitStunTimer = 0;

        // Estado: IDLE | CHASE | SHOOT | PUNCH | HIT | DEAD
        this.state = 'IDLE';

        // Container principal
        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        this.container.userData.bossRobot = this;
        scene.add(this.container);

        // Modelo e animações
        this.model = null;
        this.mixer = null;
        this.actions = {};
        this.currentAction = null;

        // Posição inicial
        this.initialPos = new THREE.Vector3(x, y, z);

        // Colisão
        this.colliderSphere = new THREE.Sphere(new THREE.Vector3(), 2.0);
        this.colliderOffsetY = 3.0;

        // Temporizador de morte
        this.deathTimer = 0;

        // Flags de ataque — controlados por temporizador (mais fiável que action.time)
        this._punchDamageDealt = false;
        this._punchInProgress = false;
        this._punchTimer = 0;
        this._punchDuration = 0.8;   // atualizado ao carregar o modelo
        this._shootDamageDealt = false;
        this._shootInProgress = false;
        this._shootTimer = 0;
        this._shootDuration = 0.8;   // atualizado ao carregar o modelo

        // Invencibilidade (iframes)
        this.invincibleTime = 0.8;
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
                child.visible = true;
                child.castShadow = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
                if (child.material) {
                    child.material = Array.isArray(child.material)
                        ? child.material.map(m => m?.clone?.() ?? m)
                        : (child.material.clone?.() ?? child.material);
                }
            }
        });

        // Escala do robot (+1 terço = 3.2)
        this.model.scale.set(3.2, 3.2, 3.2);
        this.model.position.set(0, 0, 0);
        this.container.add(this.model);

        // Hitbox ajustada à nova escala
        this.colliderSphere.radius = 3.5;
        this.colliderOffsetY = 5.3;

        // ── Mapear animações pelos nomes ────────────────────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase().trim();
                if (n.includes('idle')) {
                    if (!this.actions['idle'] || n.includes('linear')) this.actions['idle'] = this.mixer.clipAction(clip);
                }
                if (n.includes('walk')) {
                    if (!this.actions['walk'] || n.includes('3xspeed') || n.includes('forward')) this.actions['walk'] = this.mixer.clipAction(clip);
                }
                if (n.includes('aiming') || n.includes('shoot')) {
                    if (!this.actions['shoot'] || n.includes('aiming_and_shooting')) this.actions['shoot'] = this.mixer.clipAction(clip);
                }
                if (n.includes('punch')) {
                    if (!this.actions['punch'] || n.includes('2x speed')) this.actions['punch'] = this.mixer.clipAction(clip);
                }
                if (n.includes('death') || n.includes('die')) {
                    if (!this.actions['death'] || !n.includes('4x')) {
                        this.actions['death'] = this.mixer.clipAction(clip);
                    }
                }
            });

            // Fallbacks
            if (!this.actions['idle']) this.actions['idle'] = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['walk']) this.actions['walk'] = this.actions['idle'];
            if (!this.actions['shoot']) this.actions['shoot'] = this.actions['idle'];
            if (!this.actions['punch']) this.actions['punch'] = this.actions['idle'];
            if (!this.actions['death']) this.actions['death'] = this.actions['idle'];

            // Velocidades
            if (this.actions['walk']) this.actions['walk'].timeScale = 1.0;
            if (this.actions['shoot']) this.actions['shoot'].timeScale = 2.0;
            if (this.actions['punch']) this.actions['punch'].timeScale = 2.0;
            if (this.actions['death']) this.actions['death'].timeScale = 1.0;

            // Durações reais (já divididas pelo timeScale) — usadas no temporizador de ataque
            const shootClip = this.actions['shoot']?.getClip?.();
            const punchClip = this.actions['punch']?.getClip?.();
            this._shootDuration = shootClip ? shootClip.duration / 2.0 : 0.8;
            this._punchDuration = punchClip ? punchClip.duration / 2.0 : 0.7;

            this.playAnimation('idle');
        }

        console.log('[BossRobot] Animações | shoot:', this._shootDuration.toFixed(2), 's | punch:', this._punchDuration.toFixed(2), 's');
    }

    // ── Animação ────────────────────────────────────────────────────────────────
    playAnimation(name, once = false) {
        if (!this.mixer || !this.actions[name]) return;
        const action = this.actions[name];
        if (this.currentAction === action && !once) return;
        if (this.currentAction) this.currentAction.fadeOut(0.12);
        action.reset().fadeIn(0.12).play();
        this.currentAction = action;
        if (once) {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = true; // fica no último frame — não reset para 0
        }
    }

    // ── Dano ────────────────────────────────────────────────────────────────────
    takeDamage(amount, weaponType = 'generic') {
        if (this.state === 'DEAD') return;
        if (this.invincibleTimer > 0) return;

        this.health = Math.max(0, this.health - amount);

        if (this.health <= 0) {
            // MORREU
            this.state = 'DEAD';
            this.deathTimer = 6.0;

            // Não rodar o container, pois a própria animação de morte já deita o modelo ao chão
            this.container.position.y = this.floorY + 0.1;

            // Mover colider para longe
            this.colliderSphere.center.set(0, -9999, 0);

            // Animação de morte
            this.playAnimation('death', true);
            return;
        }

        // Flash vermelho — verificar tipo antes de aceder a .emissive
        if (this.model) {
            this.model.traverse(child => {
                if (!child.isMesh || !child.material) return;
                const mat = child.material;
                const hasEmissive = mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial;
                if (hasEmissive) {
                    child.userData.origEmissive ??= mat.emissive.clone();
                    mat.emissive.setHex(0xff2200);
                }
            });
            setTimeout(() => {
                if (!this.model) return;
                this.model.traverse(child => {
                    if (!child.isMesh || !child.material) return;
                    const mat = child.material;
                    const hasEmissive = mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial;
                    if (hasEmissive && child.userData.origEmissive) {
                        mat.emissive.copy(child.userData.origEmissive);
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
            this.speed = 24.0;
            this.shootCooldownTime = 0.6;
            this.punchCooldownTime = 0.5;
            this.invincibleTime = 0.5;
            this.damage = 45;
        }

        // Dano — ativar hit stun
        this.state = 'HIT';
        this.hitStunTimer = this.hitStunTime;
        this.playAnimation('idle'); // pode interromper punch/shoot

        if (cruzouMetade) return 'phase2';
    }

    // ── Colisão de Movimento (evitar atravessar paredes) ────────────────────────
    checkMovementCollision(x, z, colliderBoxes) {
        if (!colliderBoxes || colliderBoxes.length === 0) return false;
        const r = this.colliderSphere.radius * 0.7; // Raio um pouco menor para facilitar deslize
        const sphere = new THREE.Sphere(
            new THREE.Vector3(x, this.container.position.y + this.colliderOffsetY, z),
            r
        );
        for (const box of colliderBoxes) {
            if (box && box.intersectsSphere(sphere)) return true;
        }
        return false;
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

        // Avisar app.js que a Fase 2 ativou para spawnar mobs
        if (this._phase2Activated && !this._phase2Spawned) {
            this._phase2Spawned = true;
            return 'phase2';
        }

        // Ancorar ao chão
        this.container.position.y = this.floorY + 0.1;

        // Cooldowns
        if (this.punchCooldown > 0) this.punchCooldown -= delta;
        if (this.shootCooldown > 0) this.shootCooldown -= delta;
        if (this.invincibleTimer > 0) this.invincibleTimer -= delta;

        // Distância ao jogador (XZ)
        const dx = playerPos.x - this.container.position.x;
        const dz = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        // ── HIT STUN ─────────────────────────────────────────────────────────────
        if (this.state === 'HIT') {
            this.hitStunTimer -= delta;
            if (this.hitStunTimer <= 0) this.state = 'CHASE';
            this._lookAt(playerPos);
            return null;
        }

        // Virar para o jogador em todos os outros estados
        this._lookAt(playerPos);

        // ── EM ATAQUE: avançar timers e retornar dano no momento certo ────────────
        if (this._punchInProgress) {
            this._punchTimer += delta;
            // Dano a 33% da duração do soco
            if (!this._punchDamageDealt && this._punchTimer >= this._punchDuration * 0.33) {
                this._punchDamageDealt = true;
                return { type: 'melee', damage: this.damage };
            }
            // Fim do soco
            if (this._punchTimer >= this._punchDuration) {
                this._punchInProgress = false;
                this._punchTimer = 0;
                this.currentAction = null;
            }
            return null;
        }

        if (this._shootInProgress) {
            this._shootTimer += delta;

            // Rajada dinâmica de 5 tiros
            const maxShots = 5;
            const shotInterval = 0.60 / (maxShots - 1); // Tiros espalhados entre 10% e 70% da animação

            if (this._shotsFired < maxShots) {
                const targetTime = this._shootDuration * (0.10 + this._shotsFired * shotInterval);
                if (this._shootTimer >= targetTime) {
                    this._shotsFired++;
                    return { type: 'projectile', damage: this.damage };
                }
            }

            // Fim do disparo
            if (this._shootTimer >= this._shootDuration) {
                this._shootInProgress = false;
                this._shootTimer = 0;
                this.currentAction = null;
            }
            return null;
        }

        // ── PERTO: SOCO ────────────────────────────────────────────────────────
        if (dist <= this.punchRange) {
            if (this.punchCooldown <= 0) {
                this.state = 'PUNCH';
                this._punchInProgress = true;
                this._punchDamageDealt = false;
                this._punchTimer = 0;
                this.punchCooldown = this.punchCooldownTime;
                this.playAnimation('punch', true);
            } else {
                this.state = 'PUNCH';
                this.playAnimation('idle');
            }
            return null;
        }

        // ── MÉDIO: DISPARAR ────────────────────────────────────────────────────
        let hasLineOfSight = true;
        if (_colliderBoxes && _colliderBoxes.length > 0) {
            // Usar exatamente a posição de onde o laser vai sair (canhão no braço direito)
            const cannonOffset = new THREE.Vector3(3.0, this.colliderOffsetY + 2.5, 4.0);
            cannonOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.container.rotation.y);

            const origin = new THREE.Vector3(
                this.container.position.x + cannonOffset.x,
                this.container.position.y + cannonOffset.y,
                this.container.position.z + cannonOffset.z
            );
            const target = new THREE.Vector3(playerPos.x, playerPos.y, playerPos.z);
            const distToPlayer = origin.distanceTo(target);
            const dir = new THREE.Vector3().subVectors(target, origin).normalize();
            const ray = new THREE.Ray(origin, dir);

            for (const box of _colliderBoxes) {
                if (!box) continue;
                const intersectPoint = new THREE.Vector3();
                if (ray.intersectBox(box, intersectPoint)) {
                    if (origin.distanceTo(intersectPoint) < distToPlayer - 0.5) { // Tolerância de meio metro
                        hasLineOfSight = false;
                        break;
                    }
                }
            }
        }

        if (dist <= this.shootRange && hasLineOfSight) {
            if (this.shootCooldown <= 0) {
                this.state = 'SHOOT';
                this._shootInProgress = true;
                this._shootDamageDealt = false;
                this._shotsFired = 0;
                this._shootTimer = 0;
                this.shootCooldown = this.shootCooldownTime;
                this.playAnimation('shoot', true);
            } else {
                this.state = 'SHOOT';
                this.playAnimation('idle');
            }
            return null;
        }

        // ── LONGE: PERSEGUIR ───────────────────────────────────────────────────
        this.state = 'CHASE';
        this.playAnimation('walk');

        const moveSpeed = this.speed * delta;
        let nx = dx / dist;
        let nz = dz / dist;

        // Se não tiver linha de visão (obstáculo à frente), contornar andando de lado
        if (!hasLineOfSight) {
            if (!this._strafeDir) this._strafeDir = Math.random() > 0.5 ? 1 : -1;

            const perpX = -nz * this._strafeDir;
            const perpZ = nx * this._strafeDir;

            // Mistura: 20% em frente, 80% de lado para efetivamente rodear o poste
            nx = nx * 0.2 + perpX * 0.8;
            nz = nz * 0.2 + perpZ * 0.8;

            const len = Math.sqrt(nx * nx + nz * nz);
            nx /= len;
            nz /= len;
        } else {
            this._strafeDir = null; // Repor direcionalidade quando tiver visão
        }

        let novoX = this.container.position.x + nx * moveSpeed;
        let novoZ = this.container.position.z + nz * moveSpeed;

        if (this.arenaBounds) {
            novoX = Math.max(this.arenaBounds.minX, Math.min(this.arenaBounds.maxX, novoX));
            novoZ = Math.max(this.arenaBounds.minZ, Math.min(this.arenaBounds.maxZ, novoZ));
        }

        // Wall sliding: testa X e Z separadamente
        const moveX = !this.checkMovementCollision(novoX, this.container.position.z, _colliderBoxes);
        const moveZ = !this.checkMovementCollision(this.container.position.x, novoZ, _colliderBoxes);

        if (moveX) this.container.position.x = novoX;
        if (moveZ) this.container.position.z = novoZ;

        // Se bater de frente e ambos os eixos estiverem bloqueados (num canto),
        // testa ângulos laterais para escorregar e contornar o poste
        if (!moveX && !moveZ) {
            const baseAng = Math.atan2(nz, nx);
            for (let a = 0; a < 4; a++) {
                // Testa +-45º, depois +-90º
                const angOffset = (Math.PI / 4) * (Math.floor(a / 2) + 1) * (a % 2 === 0 ? 1 : -1);
                const nxStrafe = this.container.position.x + Math.cos(baseAng + angOffset) * moveSpeed;
                const nzStrafe = this.container.position.z + Math.sin(baseAng + angOffset) * moveSpeed;

                if (!this.checkMovementCollision(nxStrafe, nzStrafe, _colliderBoxes)) {
                    this.container.position.x = nxStrafe;
                    this.container.position.z = nzStrafe;
                    break;
                }
            }
        }

        return null;
    }
}
