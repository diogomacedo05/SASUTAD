import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

export class Boss {
    constructor(x, y, z, scene) {
        this.health    = 1000;
        this.maxHealth = 1000;
        this.speed     = 3.5;
        this.state     = 'IDLE'; // IDLE | CHASE | ATTACK_NEAR | ATTACK_FAR | DEAD
        this.scene     = scene;

        this.attackNearRange  = 3.5;
        this.attackFarRange   = 14.0;
        this.aggroRange       = 30.0;
        this.damageNear       = 35;
        this.damageFar        = 20;
        this.cooldownNear     = 1.2;
        this.cooldownFar      = 2.5;
        this.attackCooldown   = 0;

        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        this.container.userData.boss = this;
        scene.add(this.container);

        this.model        = null;
        this.mixer        = null;
        this.actions      = {};
        this.currentAction = null;

        this.initialPos      = new THREE.Vector3(x, y, z);
        this.colliderSphere  = new THREE.Sphere(new THREE.Vector3(), 1.5);
        this.colliderOffsetY = 2.0;
        this.raycaster       = new THREE.Raycaster();
        this.deathTimer      = 0;
        this.isActive        = false; // activado quando o jogador entra na arena
    }

    // ── Modelo ────────────────────────────────────────────────────────────────
    setModel(gltf) {
        if (this.model) this.container.remove(this.model);

        let hasSkinned = false;
        gltf.scene.traverse(c => { if (c.isSkinnedMesh) hasSkinned = true; });
        this.model = hasSkinned ? skeletonClone(gltf.scene) : gltf.scene.clone(true);

        this.model.traverse(child => {
            if (child.isMesh) {
                child.castShadow = child.receiveShadow = true;
                child.frustumCulled = false;
                if (child.material) {
                    child.material = Array.isArray(child.material)
                        ? child.material.map(m => m?.clone?.() ?? m)
                        : child.material.clone?.() ?? child.material;
                }
            }
        });

        // Escala: ajustar se o modelo for muito grande/pequeno
        this.model.scale.set(1.0, 1.0, 1.0);
        this.container.add(this.model);

        // Centrar pelo bounding box
        this.model.updateMatrixWorld(true);
        const box  = new THREE.Box3().setFromObject(this.model);
        const size = box.getSize(new THREE.Vector3());
        const localMinY = box.min.y - this.container.position.y;
        let   desiredY  = -localMinY;
        if (!Number.isFinite(desiredY) || Math.abs(desiredY) > size.y * 0.2) desiredY = 0;
        this.model.position.y = desiredY;

        this.colliderOffsetY = Math.max(1.5, size.y * 0.5);
        this.colliderSphere.radius = Math.max(1.2, Math.max(size.x, size.z) * 0.45);

        // ── Animações — nomes exatos do modelo ─────────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);
            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase();
                // Correspondência directa com os nomes do total_horror GLB
                if (n === 'idle'         || n.includes('idle'))         this.actions['idle']         = this.mixer.clipAction(clip);
                if (n === 'walk'         || n.includes('walk'))         this.actions['walk']         = this.mixer.clipAction(clip);
                if (n === 'attack near'  || n === 'attacknear'
                    || n.includes('attack near') || n.includes('near')) this.actions['attack_near']  = this.mixer.clipAction(clip);
                if ((n === 'attack'      || n.includes('attack')) && !n.includes('near'))
                                                                         this.actions['attack_far']   = this.mixer.clipAction(clip);
            });

            // Fallbacks
            if (!this.actions['idle'])        this.actions['idle']       = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['walk'])        this.actions['walk']       = this.actions['idle'];
            if (!this.actions['attack_near']) this.actions['attack_near']= this.actions['idle'];
            if (!this.actions['attack_far'])  this.actions['attack_far'] = this.actions['idle'];

            this.playAnimation('idle');
        }
    }

    // ── Animação ───────────────────────────────────────────────────────────────
    playAnimation(name) {
        if (!this.mixer || !this.actions[name]) return;
        const action = this.actions[name];
        if (this.currentAction === action) return;
        if (this.currentAction) this.currentAction.fadeOut(0.3);
        action.reset().fadeIn(0.3).play();
        this.currentAction = action;
        if (name === 'death') {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = true;
        }
    }

    // ── Dano ───────────────────────────────────────────────────────────────────
    takeDamage(amount) {
        if (this.state === 'DEAD') return;
        this.health = Math.max(0, this.health - amount);

        // Flash vermelho
        if (this.model) {
            this.model.traverse(child => {
                if (child.isMesh && child.material) {
                    if (child.material.emissive !== undefined) {
                        child.userData.origEmissive ??= child.material.emissive.clone();
                        child.material.emissive.setHex(0xff0000);
                    }
                }
            });
            setTimeout(() => {
                if (!this.model || this.state === 'DEAD') return;
                this.model.traverse(child => {
                    if (child.isMesh && child.material?.emissive && child.userData.origEmissive) {
                        child.material.emissive.copy(child.userData.origEmissive);
                    }
                });
            }, 120);
        }

        if (this.health <= 0) {
            this.state = 'DEAD';
            this.deathTimer = 10.0;
            this.container.rotation.x = -Math.PI / 2;
            this.container.position.y = 0.5;
            this.colliderSphere.center.set(0, -9999, 0);
            this.playAnimation('death');
        } else {
            this.state = 'CHASE';
        }
    }

    // ── Linha de visão ────────────────────────────────────────────────────────
    hasLineOfSight(playerPos, colliderBoxes) {
        const origin = new THREE.Vector3(
            this.container.position.x,
            this.container.position.y + this.colliderOffsetY,
            this.container.position.z
        );
        const target = new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z);
        const dir    = new THREE.Vector3().subVectors(target, origin);
        const dist   = dir.length();
        dir.normalize();
        this.raycaster.set(origin, dir);
        for (const box of colliderBoxes) {
            const hit = new THREE.Vector3();
            if (this.raycaster.ray.intersectBox(box, hit) && origin.distanceTo(hit) < dist) return false;
        }
        return true;
    }

    // ── Update ─────────────────────────────────────────────────────────────────
    update(delta, playerPos, colliderBoxes) {
        if (this.mixer) this.mixer.update(delta);

        if (this.state === 'DEAD') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) this.container.visible = false;
            }
            return null;
        }

        if (!this.isActive) return null;

        const dx   = playerPos.x - this.container.position.x;
        const dz   = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        if (this.attackCooldown > 0) this.attackCooldown -= delta;

        // Virar para o jogador
        const lookTarget = new THREE.Vector3(playerPos.x, this.container.position.y, playerPos.z);
        if (lookTarget.distanceTo(this.container.position) > 0.1) this.container.lookAt(lookTarget);

        switch (this.state) {
            case 'IDLE':
                this.playAnimation('idle');
                if (dist < this.aggroRange) this.state = 'CHASE';
                break;

            case 'CHASE': {
                this.playAnimation('walk');
                if (dist < this.attackNearRange) {
                    this.state = 'ATTACK_NEAR';
                } else if (dist < this.attackFarRange && this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'ATTACK_FAR';
                } else if (dist > this.aggroRange * 2) {
                    this.state = 'IDLE';
                } else {
                    // Mover em direção ao jogador com raio de movimento menor
                    const speed = this.speed * delta;
                    const dirX  = dx / dist;
                    const dirZ  = dz / dist;
                    const nx    = this.container.position.x + dirX * speed;
                    const nz    = this.container.position.z + dirZ * speed;
                    const r     = this.colliderSphere.radius * 0.55;
                    const movSphere = (x, z) => {
                        const s = new THREE.Sphere(new THREE.Vector3(x, this.container.position.y + this.colliderOffsetY, z), r);
                        return colliderBoxes.some(b => b.intersectsSphere(s));
                    };
                    if (!movSphere(nx, this.container.position.z)) this.container.position.x = nx;
                    if (!movSphere(this.container.position.x, nz)) this.container.position.z = nz;
                }
                break;
            }

            case 'ATTACK_NEAR':
                this.playAnimation('attack_near');
                if (dist > this.attackNearRange + 1) {
                    this.state = 'CHASE';
                } else if (this.attackCooldown <= 0) {
                    this.attackCooldown = this.cooldownNear;
                    return { type: 'melee', damage: this.damageNear };
                }
                break;

            case 'ATTACK_FAR':
                this.playAnimation('attack_far');
                if (dist > this.attackFarRange + 2 || !this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'CHASE';
                } else if (this.attackCooldown <= 0) {
                    this.attackCooldown = this.cooldownFar;
                    return { type: 'projectile', damage: this.damageFar };
                }
                break;
        }

        return null;
    }
}
