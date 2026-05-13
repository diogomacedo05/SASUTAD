import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

// Boss independente — não herda de Enemy para evitar qualquer conflito de física/colisão
export class Boss {
    constructor(x, y, z, scene) {
        this.health    = 500;
        this.maxHealth = 500;
        this.speed     = 6.0;
        this.damage    = 10;
        this.scene     = scene;

        // Ranges
        this.attackRange = 2.0;  // distância XZ para atacar
        this.aggroRange  = 120.0;

        // Cooldowns
        this.attackCooldownTime = 1.4;
        this.attackCooldown     = 0;

        // Hit stun (quanto tempo fica a fazer anim de dano)
        this.hitStunTime    = 0.5;
        this.hitStunTimer   = 0;

        // Estado interno: IDLE | CHASE | ATTACK | HIT | DEAD
        this.state = 'IDLE';

        // Container principal — controla posição e rotação
        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        this.container.userData.boss = this;
        scene.add(this.container);

        // Modelo e animações
        this.model        = null;
        this.mixer        = null;
        this.actions      = {};
        this.currentAction = null;

        // Posição inicial (para reset)
        this.initialPos = new THREE.Vector3(x, y, z);

        // Colisão — valores manuais, sem bounding box automática
        this.colliderSphere  = new THREE.Sphere(new THREE.Vector3(), 1.0);
        this.colliderOffsetY = 1.0;

        // Temporizador de morte
        this.deathTimer = 0;

        // Só ativa quando o jogador entra na arena
        this.isActive = false;

        // Y do chão da arena (definido externamente por app.js após spawn)
        this.floorY = y;
    }

    // ── Modelo ───────────────────────────────────────────────────────────────────
    setModel(gltf) {
        if (this.model) this.container.remove(this.model);

        // Clone seguro para modelos com SkinnedMesh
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

        // Escala: ligeiramente maior que o jogador (que tem CapsuleGeometry raio 0.7, altura 1.4)
        // Escala 2.0 faz o esqueleto ter ~2× o tamanho visual dos grunts normais (1.4)
        this.model.scale.set(2.0, 2.0, 2.0);

        // Forçar Y=0 no modelo — evitamos qualquer cálculo de bounding box que possa voar
        this.model.position.set(0, 0, 0);
        this.container.add(this.model);

        // Hitbox manual conservadora (raio e offset em unidades de mundo, já com escala aplicada)
        this.colliderSphere.radius  = 1.0;
        this.colliderOffsetY        = 1.2;

        // ── Animações — mapeadas pelos nomes do modelo ─────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase().trim();
                // Idle
                if (n === 'idle' || n.startsWith('idle'))
                    this.actions['idle'] = this.mixer.clipAction(clip);
                // Caminhar / perseguir
                if (n === 'lesha_walk' || n.includes('walk') || n.includes('run'))
                    this.actions['walk'] = this.mixer.clipAction(clip);
                // Ataque corpo a corpo
                if (n === 'lesha_attack' || n.includes('attack'))
                    this.actions['attack'] = this.mixer.clipAction(clip);
                // Dano — Shotgun
                if (n === 'hitted1' || n === 'hit1' || n.includes('hitted1'))
                    this.actions['hit1'] = this.mixer.clipAction(clip);
                // Dano — RPG / Explosão
                if (n === 'hitted2' || n === 'hit2' || n.includes('hitted2'))
                    this.actions['hit2'] = this.mixer.clipAction(clip);
                // Morte
                if (n.includes('death') || n.includes('die'))
                    this.actions['death'] = this.mixer.clipAction(clip);
            });

            // Fallbacks para animações em falta
            if (!this.actions['idle'])  this.actions['idle']  = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['walk'])  this.actions['walk']  = this.actions['idle'];
            if (!this.actions['attack'])this.actions['attack']= this.actions['idle'];
            if (!this.actions['hit1']) this.actions['hit1']  = this.actions['idle'];
            if (!this.actions['hit2']) this.actions['hit2']  = this.actions['hit1'];
            // Morte: se não houver animação de death, usa idle e tomba o container
            if (!this.actions['death']) this.actions['death'] = this.actions['idle'];

            this.playAnimation('idle');
        }

        console.log('[Boss] Animações mapeadas:', Object.keys(this.actions));
    }

    // ── Animação ─────────────────────────────────────────────────────────────────
    playAnimation(name, once = false) {
        if (!this.mixer || !this.actions[name]) return;
        const action = this.actions[name];
        if (this.currentAction === action && !once) return;
        if (this.currentAction) this.currentAction.fadeOut(0.15);
        action.reset().fadeIn(0.15).play();
        this.currentAction = action;
        if (once) {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = true;
        }
    }

    // ── Dano ─────────────────────────────────────────────────────────────────────
    // weaponType: 'shotgun' | 'rpg' | 'generic'
    takeDamage(amount, weaponType = 'generic') {
        if (this.state === 'DEAD') return;

        this.health = Math.max(0, this.health - amount);

        if (this.health <= 0) {
            // MORREU
            this.state     = 'DEAD';
            this.deathTimer = 8.0;

            // Tombar o container (cai de lado como os inimigos normais)
            this.container.rotation.x = -Math.PI / 2;
            this.container.position.y = this.floorY + 0.3;

            // Mover o colider para longe (sem hitbox depois de morrer)
            this.colliderSphere.center.set(0, -9999, 0);

            // Reproduzir animação de morte (ou idle se não houver)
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
                if (!this.model || this.state === 'DEAD') return;
                this.model.traverse(child => {
                    if (child.isMesh && child.material?.emissive && child.userData.origEmissive) {
                        child.material.emissive.copy(child.userData.origEmissive);
                    }
                });
            }, 180);
        }

        // Animação de dano baseada na arma
        const hitAnim = (weaponType === 'rpg') ? 'hit2' : 'hit1';
        this.state       = 'HIT';
        this.hitStunTimer = this.hitStunTime;
        this.playAnimation(hitAnim, true);
    }

    // ── Update ────────────────────────────────────────────────────────────────────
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

        // Não faz nada enquanto não estiver ativo
        if (!this.isActive) return null;

        // CRUCIAL: Forçar sempre o Boss no chão da arena (elimina qualquer possibilidade de voo)
        this.container.position.y = this.floorY;

        // Distância horizontal (XZ) ao jogador — ignora Y completamente
        const dx   = playerPos.x - this.container.position.x;
        const dz   = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        // Cooldowns
        if (this.attackCooldown > 0) this.attackCooldown -= delta;

        // ── HIT STUN ─────────────────────────────────────────────────────────────
        if (this.state === 'HIT') {
            this.hitStunTimer -= delta;
            if (this.hitStunTimer <= 0) {
                this.state = 'CHASE';
            }
            // Durante hit stun, vira para o jogador mas não se move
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

        // ── ATAQUE ───────────────────────────────────────────────────────────────
        if (dist <= this.attackRange) {
            this.state = 'ATTACK';
            this.playAnimation('attack');
            if (this.attackCooldown <= 0) {
                this.attackCooldown = this.attackCooldownTime;
                return { type: 'melee', damage: this.damage };
            }
            return null;
        }

        // ── PERSEGUIÇÃO ──────────────────────────────────────────────────────────
        this.state = 'CHASE';
        this.playAnimation('walk');

        // Movimento em linha reta — sem colisão de paredes para garantir que não empurra o modelo
        if (dist > 0.1) {
            this.container.position.x += (dx / dist) * this.speed * delta;
            this.container.position.z += (dz / dist) * this.speed * delta;
        }

        return null;
    }

    // Helper para virar o container horizontalmente para o jogador
    _lookAt(playerPos) {
        const target = new THREE.Vector3(playerPos.x, this.container.position.y, playerPos.z);
        if (target.distanceTo(this.container.position) > 0.1) {
            this.container.lookAt(target);
        }
    }
}
