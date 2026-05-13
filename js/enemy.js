import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

export class Enemy {
    constructor(x, y, z, scene, aiType = 1, speed = 5.0) {
        this.aiType = aiType; // 1: Patrulha | 2: Emboscada | 3: Atirador Estacionário
        this.state = (aiType === 1 || aiType === 3) ? 'PATROL' : 'IDLE';
        this.health = 100;
        this.speed = aiType === 3 ? speed * 0.4 : speed;
        this.attackRange = aiType === 3 ? 20.0 : 2.0;
        this.aggroRange = aiType === 1 ? 15.0 : (aiType === 3 ? 30.0 : 25.0);
        this.damage = aiType === 3 ? 20 : 15;
        this.attackCooldown = 0;
        this.attackCooldownTime = aiType === 3 ? 2.0 : 1.0;

        // Variaveis IA 1 (Patrulha)
        this.patrolTarget = new THREE.Vector3(x, y, z);
        this.patrolTimer = 0;
        this.raycaster = new THREE.Raycaster(); // Para Linha de Visão

        // Variaveis IA 2 (Emboscada)
        this.lastPlayerPos = new THREE.Vector3();
        this.lastPlayerVel = new THREE.Vector3();

        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        // Ajuda para identificar rapidamente a que inimigo pertence um mesh (raycasts/hitscan)
        this.container.userData.enemy = this;
        scene.add(this.container);

        this.model = null;
        this.mixer = null;
        this.actions = {};
        this.currentAction = null;

        this.initialPos = new THREE.Vector3(x, y, z);
        this.colliderSphere = new THREE.Sphere(new THREE.Vector3(), 0.6);
        this.colliderOffsetY = 1.0;
    }

    reset() {
        this.container.position.copy(this.initialPos);
        this.container.rotation.set(0, 0, 0); // Repor rotação ao reviver
        this.state = this.aiType === 1 ? 'PATROL' : 'IDLE';
        this.health = 100;
        this.attackCooldown = 0;
        this.deathTimer = 0;
        this.container.visible = true;
        this.playAnimation('idle');
    }

    takeDamage(amount) {
        if (this.state === 'DEAD') return;

        this.health -= amount;

        // EFEITO VISUAL: Piscar a vermelho
        if (this.model) {
            this.model.traverse((child) => {
                if (child.isMesh && child.material) {
                    if (child.material.emissive !== undefined) {
                        if (child.userData.origEmissive === undefined) {
                            child.userData.origEmissive = child.material.emissive.clone();
                        }
                        child.material.emissive.setHex(0xff0000);
                    } else if (child.material.color !== undefined) {
                        if (child.userData.origColor === undefined) {
                            child.userData.origColor = child.material.color.clone();
                        }
                        child.material.color.setHex(0xff0000);
                    }
                }
            });

            setTimeout(() => {
                if (this.model && this.state !== 'DEAD') {
                    this.model.traverse((child) => {
                        if (child.isMesh && child.material) {
                            if (child.material.emissive && child.userData.origEmissive) {
                                child.material.emissive.copy(child.userData.origEmissive);
                            } else if (child.material.color && child.userData.origColor) {
                                child.material.color.copy(child.userData.origColor);
                            }
                        }
                    });
                }
            }, 150);
        }

        if (this.health <= 0) {
            this.state = 'DEAD';
            this.health = 0;
            this.deathTimer = 8.0;

            // Forçar o inimigo a deitar-se
            this.container.rotation.x = -Math.PI / 2;
            this.container.position.y = 0.3;
            this.colliderSphere.center.y = -100;

            this.playAnimation('death');

            if (this.model) {
                this.model.traverse((child) => {
                    if (child.isMesh && child.material) {
                        if (child.material.emissive && child.userData.origEmissive) {
                            child.material.emissive.copy(child.userData.origEmissive);
                        } else if (child.material.color && child.userData.origColor) {
                            child.material.color.copy(child.userData.origColor);
                        }
                    }
                });
            }
        } else {
            this.state = 'CHASE';
        }
    }

    setModel(gltf) {
        if (this.model) this.container.remove(this.model);

        // Alguns modelos (ex.: personagens) vêm rigados com SkinnedMesh.
        // Nesses casos, `scene.clone()` pode quebrar o skeleton/skin e o modelo pode não renderizar.
        let hasSkinnedMesh = false;
        gltf.scene.traverse((child) => {
            if (child.isSkinnedMesh) {
                hasSkinnedMesh = true;
            }
        });

        this.model = hasSkinnedMesh ? skeletonClone(gltf.scene) : gltf.scene.clone(true);
        this.model.traverse(child => {
            if (child.isMesh) {
                child.visible = true;
                child.castShadow = true;
                child.receiveShadow = true;

                // Segurança: evita que bounding volumes errados façam o inimigo desaparecer.
                child.frustumCulled = false;

                // IMPORTANTÍSSIMO: cada inimigo precisa dos seus próprios materiais.
                // Caso contrário, quando um leva dano e alteramos emissive, o outro também "pisca".
                if (child.material) {
                    if (Array.isArray(child.material)) {
                        child.material = child.material.map((m) => (m && m.clone) ? m.clone() : m);
                    } else if (child.material.clone) {
                        child.material = child.material.clone();
                    }
                }
            }
        });

        // Aplicar escala (o grunt.glb estava a ficar gigante)
        this.model.scale.set(1.4, 1.4, 1.4);
        this.container.add(this.model);

        // --- CORREÇÃO DE POSIÇÃO (FORÇAR PARA CIMA) ---
        // Forçar um update de matrizes para o Box3 ler os valores reais
        this.model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(this.model);
        const size = box.getSize(new THREE.Vector3());

        // Atualizar hitbox do inimigo com base no tamanho real do modelo
        // (melhora muito a sensação de acertar: não fica preso a "mirar nos pés").
        this.colliderOffsetY = Math.max(0.8, size.y * 0.5);
        this.colliderSphere.radius = Math.max(0.8, Math.max(size.x, size.z) * 0.45);

        // Posição relativa ao container (que está no Y=0)
        const worldMinY = box.min.y;
        const containerY = this.container.position.y;
        const localMinY = worldMinY - containerY;

        // Movemos o modelo para cima para que o ponto mais baixo fique no 0 do container
        let desiredY = -localMinY;

        // Segurança: em personagens rigados o bounding box pode incluir "restos" (bounds enormes)
        // e isto faz o modelo flutuar. Permitimos só um offset pequeno e proporcional à altura.
        const maxReasonableOffset = Math.max(0.25, size.y * 0.15);
        if (!Number.isFinite(desiredY) || Math.abs(desiredY) > maxReasonableOffset) {
            desiredY = 0;
        }

        this.model.position.y = desiredY;

        // Configurar animações
        if (gltf.animations && gltf.animations.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const name = clip.name.toLowerCase();
                if (name.includes('idle') || name.includes('static')) this.actions['idle'] = this.mixer.clipAction(clip);
                if (name.includes('walk') || name.includes('run') || name.includes('chase') || name.includes('wlk')) this.actions['walk'] = this.mixer.clipAction(clip);
                if (name.includes('death') || name.includes('die') || name.includes('dk')) this.actions['death'] = this.mixer.clipAction(clip);

                // Animações específicas do mutant_grunt
                if (name.includes('punch')) this.actions['punch'] = this.mixer.clipAction(clip);
                if (name.includes('shoot')) this.actions['shoot'] = this.mixer.clipAction(clip);
                if (name.includes('attack') || name.includes('hit')) this.actions['generic_attack'] = this.mixer.clipAction(clip);
            });

            if (!this.actions['idle']) this.actions['idle'] = this.mixer.clipAction(gltf.animations[0]);
            if (!this.actions['walk']) this.actions['walk'] = this.actions['idle'];
            if (!this.actions['death']) this.actions['death'] = this.actions['idle'];

            // Atribuir 'attack' dependendo do tipo de inimigo
            if (this.aiType === 3) {
                this.actions['attack'] = this.actions['shoot'] || this.actions['generic_attack'] || this.actions['idle'];
            } else {
                this.actions['attack'] = this.actions['punch'] || this.actions['generic_attack'] || this.actions['idle'];
            }

            this.playAnimation('idle');
        }
    }

    playAnimation(name) {
        if (!this.mixer || !this.actions[name]) return;

        const action = this.actions[name];
        if (this.currentAction === action) return;

        if (this.currentAction) {
            this.currentAction.fadeOut(0.2);
        }

        action.reset().fadeIn(0.2).play();
        this.currentAction = action;

        if (name === 'death') {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = true;
        }
    }

    checkCollision(x, z, colliderBoxes) {
        this.colliderSphere.center.set(x, this.container.position.y + this.colliderOffsetY, z);
        for (const box of colliderBoxes) {
            if (box.intersectsSphere(this.colliderSphere)) {
                return true;
            }
        }
        return false;
    }

    // Raio menor só para colisão de movimento (evita ficar preso em cantos)
    checkMovementCollision(x, z, colliderBoxes) {
        const r = Math.max(0.4, this.colliderSphere.radius * 0.55);
        const sphere = new THREE.Sphere(
            new THREE.Vector3(x, this.container.position.y + this.colliderOffsetY, z),
            r
        );
        for (const box of colliderBoxes) {
            if (box.intersectsSphere(sphere)) return true;
        }
        return false;
    }

    hasLineOfSight(playerPos, colliderBoxes) {
        const origin = new THREE.Vector3(this.container.position.x, this.container.position.y + this.colliderOffsetY, this.container.position.z);
        const target = new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z);
        const dir = new THREE.Vector3().subVectors(target, origin);
        const distanceToPlayer = dir.length();
        dir.normalize();

        this.raycaster.set(origin, dir);

        for (const box of colliderBoxes) {
            const intersectionPoint = new THREE.Vector3();
            if (this.raycaster.ray.intersectBox(box, intersectionPoint)) {
                const distToWall = origin.distanceTo(intersectionPoint);
                if (distToWall < distanceToPlayer) {
                    return false;
                }
            }
        }
        return true;
    }

    update(delta, playerPos, colliderBoxes, todosInimigos) {
        if (this.mixer) this.mixer.update(delta);

        if (this.state === 'DEAD') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) {
                    this.container.visible = false;
                }
            }
            return 0;
        }

        if (this.lastPlayerPos.lengthSq() > 0) {
            this.lastPlayerVel.subVectors(playerPos, this.lastPlayerPos).divideScalar(delta);
        }
        this.lastPlayerPos.copy(playerPos);

        // Assumimos que o playerPos é a câmara (que está na cabeça do jogador)
        // O centro do corpo do jogador está ligeiramente abaixo da câmara
        const playerCenterY = playerPos.y - 1.0;
        const dx = playerPos.x - this.container.position.x;
        const dy = playerCenterY - (this.container.position.y + this.colliderOffsetY);
        const dz = playerPos.z - this.container.position.z;
        // Distância 3D real para que voar (eixo Y) afaste o jogador do alcance do inimigo
        const distanceToPlayer = Math.sqrt(dx * dx + dy * dy + dz * dz);

        let targetMovePos = null;
        let lookPos = playerPos;

        switch (this.state) {
            case 'PATROL':
                this.playAnimation('walk');
                lookPos = this.patrolTarget;
                this.patrolTimer -= delta;

                if (this.patrolTimer <= 0) {
                    const angulo = Math.random() * Math.PI * 2;
                    const raio = Math.random() * 5.0;
                    this.patrolTarget.set(
                        this.initialPos.x + Math.cos(angulo) * raio,
                        this.initialPos.y,
                        this.initialPos.z + Math.sin(angulo) * raio
                    );
                    this.patrolTimer = 2.0 + Math.random() * 2.0;
                    this.playAnimation('idle');
                }

                if (this.patrolTimer > 1.0) targetMovePos = this.patrolTarget;

                if (distanceToPlayer < this.aggroRange && this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'CHASE';
                }
                break;

            case 'IDLE':
                this.playAnimation('idle');
                lookPos = playerPos;
                // Não aggro sem linha de visão (porta fechada deve bloquear)
                if (distanceToPlayer < this.aggroRange && this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'CHASE';
                }
                break;

            case 'CHASE':
                this.playAnimation('walk');
                // Só entra em ataque se tiver linha de visão (porta fechada deve impedir)
                if (distanceToPlayer < this.attackRange && this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'ATTACK';
                } else if (distanceToPlayer > this.aggroRange * 2.0) {
                    this.state = this.aiType === 1 ? 'PATROL' : 'IDLE';
                } else {
                    if (this.aiType === 1 || this.aiType === 3) {
                        if (!this.hasLineOfSight(playerPos, colliderBoxes)) {
                            this.patrolTarget.copy(playerPos);
                            this.state = 'PATROL';
                        } else {
                            targetMovePos = playerPos;
                        }
                    } else if (this.aiType === 2) {
                        // Emboscada: se não há LoS, não continua a perseguir eternamente
                        if (!this.hasLineOfSight(playerPos, colliderBoxes)) {
                            this.state = 'IDLE';
                            break;
                        }
                        targetMovePos = new THREE.Vector3().copy(playerPos);
                        const velPrevisao = this.lastPlayerVel.clone();
                        velPrevisao.y = 0;
                        velPrevisao.clampLength(0, 15);
                        targetMovePos.add(velPrevisao.multiplyScalar(0.5));
                        lookPos = targetMovePos;
                    }
                }
                break;

            case 'ATTACK':
                this.playAnimation('attack');
                lookPos = playerPos;
                if (distanceToPlayer > this.attackRange + 0.5) {
                    this.state = 'CHASE';
                } else {
                    // Se perdeu linha de visão, não ataca através de portas/parede
                    if (!this.hasLineOfSight(playerPos, colliderBoxes)) {
                        this.state = 'CHASE';
                        break;
                    }
                    if (this.attackCooldown <= 0) {
                        this.attackCooldown = this.attackCooldownTime;
                        if (this.aiType === 3) {
                            return { type: 'shoot', damage: this.damage };
                        }
                        return this.damage;
                    }
                }
                break;
        }

        const targetLook = new THREE.Vector3(lookPos.x, this.container.position.y, lookPos.z);
        if (targetLook.distanceTo(this.container.position) > 0.1) {
            this.container.lookAt(targetLook);
        }

        if (targetMovePos) {
            const dir = new THREE.Vector3().subVectors(targetMovePos, this.container.position);
            dir.y = 0;

            if (dir.length() > 0.1) {
                dir.normalize();
                const currentSpeed = this.state === 'PATROL' ? this.speed * 0.5 : this.speed;
                const movement = dir.multiplyScalar(currentSpeed * delta);

                const novoX = this.container.position.x + movement.x;
                const novoZ = this.container.position.z + movement.z;

                const movedX = !this.checkMovementCollision(novoX, this.container.position.z, colliderBoxes);
                const movedZ = !this.checkMovementCollision(this.container.position.x, novoZ, colliderBoxes);

                if (movedX) this.container.position.x = novoX;
                if (movedZ) this.container.position.z = novoZ;

                // Se completamente bloqueado, tenta descolagem por ângulos alternativos
                if (!movedX && !movedZ) {
                    for (let a = 0; a < 8; a++) {
                        const ang = (Math.PI * 2 / 8) * a + Math.random() * 0.3;
                        const nx = this.container.position.x + Math.cos(ang) * currentSpeed * delta * 0.4;
                        const nz = this.container.position.z + Math.sin(ang) * currentSpeed * delta * 0.4;
                        if (!this.checkMovementCollision(nx, nz, colliderBoxes)) {
                            this.container.position.x = nx;
                            this.container.position.z = nz;
                            break;
                        }
                    }
                }

                if (todosInimigos) {
                    for (const outro of todosInimigos) {
                        if (outro !== this && outro.state !== 'DEAD') {
                            const dist = this.container.position.distanceTo(outro.container.position);
                            const minCull = 1.2;
                            if (dist < minCull && dist > 0) {
                                const pushDir = new THREE.Vector3().subVectors(this.container.position, outro.container.position);
                                pushDir.y = 0;
                                pushDir.normalize();
                                const pushVec = pushDir.multiplyScalar((minCull - dist) * 0.5);
                                const px = this.container.position.x + pushVec.x;
                                const pz = this.container.position.z + pushVec.z;
                                // Só empurra se não colidir com parede
                                if (!this.checkMovementCollision(px, pz, colliderBoxes)) {
                                    this.container.position.x = px;
                                    this.container.position.z = pz;
                                }
                            }
                        }
                    }
                }
            }
        }

        if (this.attackCooldown > 0) {
            this.attackCooldown -= delta;
        }

        return 0;
    }
}
