/**
 * boss_gnome.js — O Mentiroso, boss final do Nível 3 (Sala 5).
 *
 * Modelo: Models/the_green_wizard_gnome_n64_style.glb
 * Animações do GLB:
 *   walking   — andar/perseguir o jogador
 *   curse     — disparar projéteis mágicos
 *   hit       — ataque melee
 *   agree     — reação de fase 2 (50% HP) — repete 3× antes de entrar em fase 2
 *   disagree  — animação de morte — repete 4× antes de explodir
 *
 * Fixes v2:
 *   - Modelo virado correctamente (sem +PI no _lookAt)
 *   - Hitbox maior e melhor centrada
 *   - Escala maior (5.0×)
 *   - Animações controladas por timer (sem events — sem freeze)
 *   - Ataque misto: melee E curse têm cooldowns independentes
 *   - BEAM_CHARGE: boss move-se para o centro da arena antes de disparar
 */

import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

export class BossGnome {
    constructor(x, y, z, scene) {
        this.health    = 700;
        this.maxHealth = 700;
        this.scene     = scene;

        // ── Estatísticas Fase 1 ──────────────────────────────────────────────
        this.speed          = 7.0;
        this.damage         = 20;    // melee
        this.projectileDmg  = 15;    // projétil curse
        this.meleeRange     = 14.0;
        this.shootRange     = 42.0;
        this.aggroRange     = 90.0;

        // ── Cooldowns independentes (misto de ataques) ───────────────────────
        this.meleeCooldownTime = 1.4;
        this.meleeCooldown     = 0;
        this.shootCooldownTime = 2.0;
        this.shootCooldown     = 0.5;  // pequeno delay inicial

        // ── Hit stun ─────────────────────────────────────────────────────────
        this.hitStunTime  = 0.3;
        this.hitStunTimer = 0;

        // ── Invencibilidade por dano ──────────────────────────────────────────
        this.invincibleTime  = 0.7;
        this.invincibleTimer = 0;

        // ── Estado ────────────────────────────────────────────────────────────
        this.state = 'IDLE';

        // ── Container Three.js ────────────────────────────────────────────────
        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        this.container.userData.bossGnome = this;
        scene.add(this.container);

        // ── Modelo / Animações ────────────────────────────────────────────────
        this.model        = null;
        this.mixer        = null;
        this.actions      = {};
        this.currentAction = null;

        // ── Colisão (esfera) — valores antes de setModel ─────────────────────
        this.colliderSphere  = new THREE.Sphere(new THREE.Vector3(), 4.5);
        this.colliderOffsetY = 5.0;

        // ── Morte ─────────────────────────────────────────────────────────────
        this.deathTimer = 0;

        // ── Ataque melee ──────────────────────────────────────────────────────
        this._meleeInProgress  = false;
        this._meleeDamageDealt = false;
        this._meleeTimer       = 0;
        this._meleeDuration    = 0.8;  // actualizado em setModel()

        // ── Disparo (curse) ───────────────────────────────────────────────────
        this._shootInProgress = false;
        this._shootTimer      = 0;
        this._shootDuration   = 1.0;  // actualizado em setModel()
        this._shotsFired      = 0;
        this._shotsPerCycle   = 3;

        // ── Fase 2 ────────────────────────────────────────────────────────────
        this._phase2Activated = false;
        // Timer-based (sem event listener — evita freeze)
        this._agreeTimer    = 0;
        this._agreeDuration = 1.5;  // actualizado em setModel()
        this._agreeCount    = 0;
        this._agreeTarget   = 3;    // repete 3 vezes

        // ── Raio especial (único, fase 2) ─────────────────────────────────────
        this._beamUsed        = false;
        this._beamChargeTime  = 2.8;   // tempo de carregamento
        this._beamChargeTimer = 0;
        this._beamDir         = new THREE.Vector3();
        // Centro da arena para onde o boss se desloca antes de disparar
        this._beamCenter      = new THREE.Vector3(x, y, z - 0);  // será ajustado por arenaBounds

        // ── Morte: timer-based disagree ───────────────────────────────────────
        this._disagreeTimer    = 0;
        this._disagreeDuration = 1.5;  // actualizado em setModel()
        this._disagreeCount    = 0;
        this._disagreeTarget   = 4;

        // ── Outros ───────────────────────────────────────────────────────────
        this.arenaBounds = null;
        this.isActive    = false;
        this.floorY      = y;
        this._readyToExplode = false;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // MODELO
    // ─────────────────────────────────────────────────────────────────────────
    setModel(gltf) {
        if (this.model) this.container.remove(this.model);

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

        // ── Escala — maior que v1 ─────────────────────────────────────────────
        this.model.scale.set(11.0, 11.0, 11.0);
        this.model.position.set(0, 0, 0);
        
        // Criar modelWrapper para isolar transformações da raiz da animação
        this.modelWrapper = new THREE.Group();
        this.modelWrapper.add(this.model);
        this.container.add(this.modelWrapper);

        // Criar a esfera de carregamento do raio (Fase 2)
        const orbGeom = new THREE.SphereGeometry(2.2, 16, 16);
        const orbMat  = new THREE.MeshBasicMaterial({
            color: 0x00ff66,
            transparent: true,
            opacity: 0.75,
            blending: THREE.AdditiveBlending
        });
        this.chargeOrb = new THREE.Mesh(orbGeom, orbMat);
        this.chargeOrb.position.set(0, 13.0, 0); // Posicionar acima da cabeça do gnomo gigante
        this.chargeOrb.visible = false;
        this.container.add(this.chargeOrb);

        // Hitbox proporcional à nova escala
        this.colliderSphere.radius = 6.0;
        this.colliderOffsetY       = 6.5;

        // ── Mapear animações pelos nomes do GLB ──────────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase().trim();
                if (n === 'walking' || n.includes('walk'))
                    this.actions['walk'] = this.mixer.clipAction(clip);
                if (n === 'curse' || n.includes('curse'))
                    this.actions['curse'] = this.mixer.clipAction(clip);
                if (n === 'hit' || (n.includes('hit') && !n.includes('hitted')))
                    this.actions['hit'] = this.mixer.clipAction(clip);
                if (n === 'agree' || n.includes('agree'))
                    this.actions['agree'] = this.mixer.clipAction(clip);
                if (n === 'disagree' || n.includes('disagree'))
                    this.actions['disagree'] = this.mixer.clipAction(clip);
                if (n === 'idle' || n.startsWith('idle'))
                    this.actions['idle'] = this.mixer.clipAction(clip);
            });

            // Fallbacks
            const fallback = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['idle'])     this.actions['idle']     = fallback;
            if (!this.actions['walk'])     this.actions['walk']     = fallback;
            if (!this.actions['curse'])    this.actions['curse']    = fallback;
            if (!this.actions['hit'])      this.actions['hit']      = fallback;
            if (!this.actions['agree'])    this.actions['agree']    = fallback;
            if (!this.actions['disagree']) this.actions['disagree'] = fallback;

            // Velocidades
            if (this.actions['walk'])     this.actions['walk'].timeScale     = 1.2;
            if (this.actions['curse'])    this.actions['curse'].timeScale    = 1.1;
            if (this.actions['hit'])      this.actions['hit'].timeScale      = 1.4;
            if (this.actions['agree'])    this.actions['agree'].timeScale    = 1.0;
            if (this.actions['disagree']) this.actions['disagree'].timeScale = 1.0;

            // Durações reais para timers
            const curseClip    = this.actions['curse']?.getClip?.();
            const hitClip      = this.actions['hit']?.getClip?.();
            const agreeClip    = this.actions['agree']?.getClip?.();
            const disagreeClip = this.actions['disagree']?.getClip?.();

            this._shootDuration   = curseClip    ? curseClip.duration    / 1.1 : 1.0;
            this._meleeDuration   = hitClip      ? hitClip.duration      / 1.4 : 0.6;
            this._agreeDuration   = agreeClip    ? agreeClip.duration    / 1.0 : 1.5;
            this._disagreeDuration = disagreeClip ? disagreeClip.duration / 1.0 : 1.5;

            this.playAnimation('idle');
        }

        console.log('[BossGnome] Animações:', Object.keys(this.actions));
        console.log('[BossGnome] curse:', this._shootDuration.toFixed(2),
            '| hit:', this._meleeDuration.toFixed(2),
            '| agree:', this._agreeDuration.toFixed(2),
            '| disagree:', this._disagreeDuration.toFixed(2));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ANIMAÇÃO
    // ─────────────────────────────────────────────────────────────────────────
    playAnimation(name, once = false) {
        if (!this.mixer || !this.actions[name]) return;
        const action = this.actions[name];
        if (this.currentAction === action && !once) return;
        if (this.currentAction) this.currentAction.fadeOut(0.12);
        action.reset().fadeIn(0.12).play();
        if (once) {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = false;
        } else {
            action.setLoop(THREE.LoopRepeat);
        }
        this.currentAction = action;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DANO
    // ─────────────────────────────────────────────────────────────────────────
    takeDamage(amount, weaponType = 'generic') {
        if (this.state === 'DEAD') return;
        if (this.invincibleTimer > 0) return;
        if (this.state === 'PHASE2_REACT') return;

        this.health = Math.max(0, this.health - amount);

        if (this.health <= 0) {
            this._startDeath();
            return;
        }

        this._flashRed();
        this.invincibleTimer = this.invincibleTime;

        // Cruzou 50% → Fase 2
        const cruzouMetade = !this._phase2Activated && this.health <= this.maxHealth * 0.5;
        if (cruzouMetade) {
            this._phase2Activated = true;
            this._startPhase2React();
            return 'phase2';
        }

        // Hit stun normal
        this.state        = 'HIT';
        this.hitStunTimer = this.hitStunTime;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // FASE 2 — REACT (timer-based, sem events — sem freeze)
    // ─────────────────────────────────────────────────────────────────────────
    _startPhase2React() {
        this.state           = 'PHASE2_REACT';
        this._agreeTimer     = 0;
        this._agreeCount     = 0;
        this.invincibleTimer = 999; // invencível durante toda a reação
        this.playAnimation('agree');
        // Nota: playAnimation em loop — o timer controla as repetições
    }

    _activatePhase2Stats() {
        this.speed             = 10.0;
        this.damage            = 35;
        this.projectileDmg     = 25;
        this.meleeCooldownTime = 0.9;
        this.shootCooldownTime = 1.4;
        this.invincibleTime    = 0.5;
        this.invincibleTimer   = 0;

        // Ir para o centro da arena antes de começar a carregar o raio
        this.state = 'MOVE_TO_CENTER';
        
        // Centro da arena definido pelos arenaBounds
        if (this.arenaBounds) {
            const cx = (this.arenaBounds.minX + this.arenaBounds.maxX) / 2;
            const cz = (this.arenaBounds.minZ + this.arenaBounds.maxZ) / 2;
            this._beamCenter.set(cx, this.floorY, cz);
        } else {
            this._beamCenter.copy(this.container.position);
        }
        this.playAnimation('walk');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // MORTE (timer-based, sem events — sem freeze)
    // ─────────────────────────────────────────────────────────────────────────
    _startDeath() {
        this.state            = 'DEAD';
        this.deathTimer       = 8.0;
        this._disagreeTimer   = 0;
        this._disagreeCount   = 0;
        this._readyToExplode  = false;

        // Remover hitbox
        this.colliderSphere.center.set(0, -9999, 0);

        this.playAnimation('disagree');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // FLASH VERMELHO DE DANO
    // ─────────────────────────────────────────────────────────────────────────
    _flashRed() {
        if (!this.model) return;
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

    // ─────────────────────────────────────────────────────────────────────────
    // AUXILIARES DE ATAQUE
    // ─────────────────────────────────────────────────────────────────────────
    _startMelee() {
        this._meleeInProgress  = true;
        this._meleeDamageDealt = false;
        this._meleeTimer       = 0;
        this.meleeCooldown     = this.meleeCooldownTime;
        this.playAnimation('hit', true);
    }

    _startShoot() {
        this._shootInProgress = true;
        this._shotsFired      = 0;
        this._shootTimer      = 0;
        this.shootCooldown    = this.shootCooldownTime;
        this.playAnimation('curse', true);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // LOOK AT — Rotação corrigida do modelo (frente virada para trás)
    // ─────────────────────────────────────────────────────────────────────────
    _lookAt(playerPos) {
        const dx = playerPos.x - this.container.position.x;
        const dz = playerPos.z - this.container.position.z;
        // O modelo foi exportado de frente para sul (+Z), por isso aponta diretamente sem +PI
        this.container.rotation.y = Math.atan2(dx, dz);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // UPDATE — chamado por app.js a cada frame
    // ─────────────────────────────────────────────────────────────────────────
    update(delta, playerPos, _colliders) {
        if (this.mixer) this.mixer.update(delta);
        if (this.state !== 'BEAM_CHARGE' && this.chargeOrb) this.chargeOrb.visible = false;

        // Se já explodiu, não faz mais nada
        if (this.state === 'EXPLODED') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) this.container.visible = false;
            }
            return null;
        }

        // ── MORREU ───────────────────────────────────────────────────────────
        if (this.state === 'DEAD') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) this.container.visible = false;
            }
            if (!this._readyToExplode) {
                // Timer-based: contar repetições de disagree sem depender de eventos
                this._disagreeTimer += delta;
                if (this._disagreeTimer >= this._disagreeDuration) {
                    this._disagreeTimer = 0;
                    this._disagreeCount++;
                    if (this._disagreeCount >= this._disagreeTarget) {
                        this._readyToExplode = true;
                    } else {
                        // Reiniciar animação manualmente
                        this.actions['disagree']?.reset()?.play();
                    }
                }
            } else {
                this._readyToExplode = false;
                this.state = 'EXPLODED';
                return 'explode';
            }
            return null;
        }

        if (!this.isActive) return null;

        // ── FASE 2 REACT (timer-based) ─────────────────────────────────────
        if (this.state === 'PHASE2_REACT') {
            this._agreeTimer += delta;
            if (this._agreeTimer >= this._agreeDuration) {
                this._agreeTimer = 0;
                this._agreeCount++;
                if (this._agreeCount >= this._agreeTarget) {
                    this._activatePhase2Stats();
                } else {
                    // Repetir agree
                    this.actions['agree']?.reset()?.play();
                }
            }
            return null;
        }

        // ── Ancorar ao chão ───────────────────────────────────────────────────
        this.container.position.y = this.floorY;

        // ── Cooldowns e iframes ───────────────────────────────────────────────
        if (this.meleeCooldown  > 0) this.meleeCooldown  -= delta;
        if (this.shootCooldown  > 0) this.shootCooldown  -= delta;
        if (this.invincibleTimer > 0) this.invincibleTimer -= delta;

        // ── Distância XZ ao jogador ───────────────────────────────────────────
        const dx   = playerPos.x - this.container.position.x;
        const dz   = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        // ── HIT STUN ──────────────────────────────────────────────────────────
        if (this.state === 'HIT') {
            this.hitStunTimer -= delta;
            if (this.hitStunTimer <= 0) this.state = 'CHASE';
            this._lookAt(playerPos);
            return null;
        }

        // Virar para o jogador
        this._lookAt(playerPos);

        // ── MOVE TO CENTER (fase 2, deslocamento antes do raio) ───────────────
        if (this.state === 'MOVE_TO_CENTER') {
            const tdx = this._beamCenter.x - this.container.position.x;
            const tdz = this._beamCenter.z - this.container.position.z;
            const tdist = Math.hypot(tdx, tdz);
            if (tdist > 2.0) {
                // Virar para o centro enquanto corre
                this.container.rotation.y = Math.atan2(tdx, tdz);
                this.container.position.x += (tdx / tdist) * this.speed * delta;
                this.container.position.z += (tdz / tdist) * this.speed * delta;
                this.playAnimation('walk');
            } else {
                // Chegou ao centro! Começa a carregar o raio
                this.state = 'BEAM_CHARGE';
                this._beamChargeTimer = 0;
                this.playAnimation('curse');
            }
            // Manter a hitbox sincronizada
            this.colliderSphere.center.set(
                this.container.position.x,
                this.container.position.y + this.colliderOffsetY,
                this.container.position.z
            );
            return null;
        }

        // ── BEAM CHARGE (fase 2, carregamento do raio no centro) ──────────────
        if (this.state === 'BEAM_CHARGE') {
            this._beamChargeTimer += delta;

            // Fica parado no centro, a carregar e virado para o jogador
            this._lookAt(playerPos);
            if (this.currentAction !== this.actions['curse']) {
                this.playAnimation('curse');
            }
            // Animar a bola de carregamento (crescimento e rotação/pulsação)
            if (this.chargeOrb) {
                this.chargeOrb.visible = true;
                const progress = Math.min(1.0, this._beamChargeTimer / this._beamChargeTime);
                const pulse = 1.0 + Math.sin(this._beamChargeTimer * 10.0) * 0.12;
                this.chargeOrb.scale.setScalar(progress * pulse);
                this.chargeOrb.rotation.y += delta * 4.0;
                this.chargeOrb.rotation.x += delta * 2.0;
            }

            if (this._beamChargeTimer >= this._beamChargeTime) {
                this.state     = 'CHASE';
                this._beamUsed = true;
                if (this.chargeOrb) this.chargeOrb.visible = false;
                // Calcular direção 3D real do emissor (altura do peito/cabeça do boss) para a câmara do jogador
                const bOriginY = this.container.position.y + this.colliderOffsetY + 1.0;
                const bDir = new THREE.Vector3(
                    playerPos.x - this.container.position.x,
                    playerPos.y - bOriginY,
                    playerPos.z - this.container.position.z
                ).normalize();
                this._beamDir.copy(bDir);
                return { type: 'beam', dir: this._beamDir.clone(), damage: 60 };
            }
            // Manter a hitbox sincronizada
            this.colliderSphere.center.set(
                this.container.position.x,
                this.container.position.y + this.colliderOffsetY,
                this.container.position.z
            );
            return null;
        }

        // ── DISPARO EM PROGRESSO ──────────────────────────────────────────────
        if (this._shootInProgress) {
            this._shootTimer += delta;
            const interval = this._shootDuration / this._shotsPerCycle;
            if (this._shotsFired < this._shotsPerCycle) {
                const targetTime = interval * (0.4 + this._shotsFired);
                if (this._shootTimer >= targetTime) {
                    this._shotsFired++;
                    return { type: 'projectile', damage: this.projectileDmg };
                }
            }
            if (this._shootTimer >= this._shootDuration) {
                this._shootInProgress = false;
                this._shootTimer      = 0;
                this.currentAction    = null;
            }
            return null;
        }

        // ── MELEE EM PROGRESSO ────────────────────────────────────────────────
        if (this._meleeInProgress) {
            this._meleeTimer += delta;
            if (!this._meleeDamageDealt && this._meleeTimer >= this._meleeDuration * 0.33) {
                this._meleeDamageDealt = true;
                return { type: 'melee', damage: this.damage };
            }
            if (this._meleeTimer >= this._meleeDuration) {
                this._meleeInProgress = false;
                this._meleeTimer      = 0;
                this.currentAction    = null;
            }
            return null;
        }

        // ── IDLE ──────────────────────────────────────────────────────────────
        if (this.state === 'IDLE') {
            this.playAnimation('idle');
            if (dist < this.aggroRange) this.state = 'CHASE';
            return null;
        }

        // ── LÓGICA DE ATAQUE MISTO ─────────────────────────────────────────────
        const canMelee = dist <= this.meleeRange && this.meleeCooldown <= 0;
        const canShoot = dist <= this.shootRange && this.shootCooldown <= 0;

        if (canMelee || canShoot) {
            if (dist <= this.meleeRange) {
                // Se ambos estiverem prontos, escolher aleatoriamente (60% melee, 40% curse)
                if (canMelee && canShoot) {
                    if (Math.random() < 0.6) {
                        this._startMelee();
                    } else {
                        this._startShoot();
                    }
                } else if (canMelee) {
                    this._startMelee();
                } else if (canShoot) {
                    this._startShoot();
                }
            } else if (canShoot) {
                this._startShoot();
            }
            return null;
        }

        // ── PERSEGUIÇÃO ───────────────────────────────────────────────────────
        this.state = 'CHASE';
        this.playAnimation('walk');

        if (dist > 0.1) {
            this.container.position.x += (dx / dist) * this.speed * delta;
            this.container.position.z += (dz / dist) * this.speed * delta;
        }

        // Clamp dentro da arena e atualizar hitbox
        if (this.arenaBounds) {
            this.container.position.x = THREE.MathUtils.clamp(
                this.container.position.x, this.arenaBounds.minX, this.arenaBounds.maxX
            );
            this.container.position.z = THREE.MathUtils.clamp(
                this.container.position.z, this.arenaBounds.minZ, this.arenaBounds.maxZ
            );
        }

        this.colliderSphere.center.set(
            this.container.position.x,
            this.container.position.y + this.colliderOffsetY,
            this.container.position.z
        );

        return null;
    }
}
