import * as THREE from 'three';

export class Enemy {
    constructor(x, y, z, scene, aiType = 1, speed = 5.0) {
        this.aiType = aiType; // 1: Patrulha+Visão | 2: Emboscada/Flanking
        this.state = aiType === 1 ? 'PATROL' : 'IDLE';
        this.health = 100;
        this.speed = speed;
        this.attackRange = 2.0;
        this.aggroRange = aiType === 1 ? 15.0 : 25.0; // Inimigo 1 vê menos longe
        this.damage = 15;
        this.attackCooldown = 0;
        this.attackCooldownTime = 1.0;

        // Variaveis IA 1 (Patrulha)
        this.patrolTarget = new THREE.Vector3(x, y, z);
        this.patrolTimer = 0;
        this.raycaster = new THREE.Raycaster(); // Para Linha de Visão

        // Variaveis IA 2 (Emboscada)
        this.lastPlayerPos = new THREE.Vector3();
        this.lastPlayerVel = new THREE.Vector3();

        this.container = new THREE.Group();
        this.container.position.set(x, y, z);
        scene.add(this.container);

        this.model = null;

        this.initialPos = new THREE.Vector3(x, y, z);
        this.colliderSphere = new THREE.Sphere(new THREE.Vector3(), 0.6);
    }

    reset() {
        this.container.position.copy(this.initialPos);
        this.container.rotation.set(0, 0, 0); // Repor rotação ao reviver
        this.state = this.aiType === 1 ? 'PATROL' : 'IDLE';
        this.health = 100;
        this.attackCooldown = 0;
        this.deathTimer = 0;
        this.container.visible = true;
    }

    takeDamage(amount) {
        if (this.state === 'DEAD') return;
        
        this.health -= amount;

        // EFEITO VISUAL: Piscar a vermelho
        if (this.model) {
            this.model.traverse((child) => {
                if (child.isMesh && child.material) {
                    // Guarda o emissive original se ainda não estiver guardado
                    if (child.userData.origEmissive === undefined) {
                        child.userData.origEmissive = child.material.emissive ? child.material.emissive.clone() : new THREE.Color(0x000000);
                    }
                    // Pinta a vermelho
                    if (child.material.emissive) {
                        child.material.emissive.setHex(0xff0000);
                    }
                }
            });

            // Passado 150ms, repõe a cor original
            setTimeout(() => {
                if (this.model && this.state !== 'DEAD') { // Se entretanto não morreu e foi apagado
                    this.model.traverse((child) => {
                        if (child.isMesh && child.material && child.userData.origEmissive) {
                            child.material.emissive.copy(child.userData.origEmissive);
                        }
                    });
                }
            }, 150);
        }

        if (this.health <= 0) {
            this.state = 'DEAD';
            this.health = 0;
            this.deathTimer = 8.0; // Desaparecer passados 8 segundos
            // Rodar para o chão (efeito de morte)
            this.container.rotation.x = -Math.PI / 2;
            this.container.position.y = 0.3; // Deitar no chão
            // Esconder o colisor de forma rápida atirando-o para debaixo do mapa
            this.colliderSphere.center.y = -100;

            // Retira o vermelho (fica morto com cor normal)
            if (this.model) {
                this.model.traverse((child) => {
                    if (child.isMesh && child.material && child.userData.origEmissive) {
                        child.material.emissive.copy(child.userData.origEmissive);
                    }
                });
            }
        } else {
            // Se levou um tiro mas sobreviveu, acorda e persegue-nos logo!
            this.state = 'CHASE';
        }
    }

    setModel(mesh) {
        this.model = mesh;
        this.model.position.set(0, 0, 0);
        this.container.add(this.model);
    }

    checkCollision(x, z, colliderBoxes) {
        this.colliderSphere.center.set(x, this.container.position.y + 1.0, z);
        for (const box of colliderBoxes) {
            if (box.intersectsSphere(this.colliderSphere)) {
                return true;
            }
        }
        return false;
    }

    // IA 1: Verifica se há paredes entre o inimigo e o jogador
    hasLineOfSight(playerPos, colliderBoxes) {
        const origin = new THREE.Vector3(this.container.position.x, this.container.position.y + 1.0, this.container.position.z);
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
                    return false; // Parede bateu primeiro!
                }
            }
        }
        return true; // Caminho limpo
    }

    update(delta, playerPos, colliderBoxes, todosInimigos) {
        if (this.state === 'DEAD') {
            if (this.deathTimer > 0) {
                this.deathTimer -= delta;
                if (this.deathTimer <= 0) {
                    this.container.visible = false;
                }
            }
            return 0;
        }

        // Calcular a velocidade do jogador (para IA 2 usá-la na previsão)
        if (this.lastPlayerPos.lengthSq() > 0) {
            this.lastPlayerVel.subVectors(playerPos, this.lastPlayerPos).divideScalar(delta);
        }
        this.lastPlayerPos.copy(playerPos);

        const dx = playerPos.x - this.container.position.x;
        const dz = playerPos.z - this.container.position.z;
        const distanceToPlayer = Math.hypot(dx, dz);

        let targetMovePos = null; // Para onde ele vai andar
        let lookPos = playerPos;  // Para onde ele vai olhar

        switch (this.state) {
            case 'PATROL':
                lookPos = this.patrolTarget;
                this.patrolTimer -= delta;

                if (this.patrolTimer <= 0) {
                    // Escolhe ponto aleatório num raio de 5 à volta do ponto inicial
                    const angulo = Math.random() * Math.PI * 2;
                    const raio = Math.random() * 5.0;
                    this.patrolTarget.set(
                        this.initialPos.x + Math.cos(angulo) * raio,
                        this.initialPos.y,
                        this.initialPos.z + Math.sin(angulo) * raio
                    );
                    this.patrolTimer = 2.0 + Math.random() * 2.0; // Pára durante 2 a 4 segs
                }

                targetMovePos = this.patrolTarget;

                // Só te persegue se te VIR diretamente sem paredes à frente
                if (distanceToPlayer < this.aggroRange && this.hasLineOfSight(playerPos, colliderBoxes)) {
                    this.state = 'CHASE';
                }
                break;

            case 'IDLE':
                // Inimigo 2 usa Idle, salta para Chase mal chegas perto (sem usar Raycast)
                lookPos = playerPos;
                if (distanceToPlayer < this.aggroRange) {
                    this.state = 'CHASE';
                }
                break;

            case 'CHASE':
                if (distanceToPlayer < this.attackRange) {
                    this.state = 'ATTACK';
                } else if (distanceToPlayer > this.aggroRange * 2.0) {
                    this.state = this.aiType === 1 ? 'PATROL' : 'IDLE'; // Perdeu o interesse
                } else {
                    if (this.aiType === 1) {
                        // O inimigo "Visão" tenta não perder contacto visual
                        if (!this.hasLineOfSight(playerPos, colliderBoxes)) {
                            // Deixou de te ver. Vai para onde te viu pela última vez
                            this.patrolTarget.copy(playerPos);
                            this.state = 'PATROL'; 
                        } else {
                            targetMovePos = playerPos;
                        }
                    } else if (this.aiType === 2) {
                        // IA 2 "Emboscada": Projetar a posição do jogador!
                        targetMovePos = new THREE.Vector3().copy(playerPos);
                        const velPrevisao = this.lastPlayerVel.clone();
                        velPrevisao.y = 0; 
                        velPrevisao.clampLength(0, 15); // Limitar para não prever tiros para fora do mapa
                        // Prevê onde vais estar daqui a 0.5s e corre para lá para te intersetar
                        targetMovePos.add(velPrevisao.multiplyScalar(0.5)); 
                        lookPos = targetMovePos; 
                    }
                }
                break;

            case 'ATTACK':
                lookPos = playerPos;
                if (distanceToPlayer > this.attackRange + 0.5) {
                    this.state = 'CHASE';
                } else {
                    if (this.attackCooldown <= 0) {
                        this.attackCooldown = this.attackCooldownTime;
                        return this.damage; 
                    }
                }
                break;
        }

        // --- APLICAR ROTAÇÃO ---
        const targetLook = new THREE.Vector3(lookPos.x, this.container.position.y, lookPos.z);
        if (targetLook.distanceTo(this.container.position) > 0.1) {
            this.container.lookAt(targetLook);
        }

        // --- APLICAR MOVIMENTO E COLISÕES ---
        if (targetMovePos) {
            const dir = new THREE.Vector3().subVectors(targetMovePos, this.container.position);
            dir.y = 0;

            if (dir.length() > 0.1) {
                dir.normalize();
                
                // Se estiver a patrulhar, anda a metade da velocidade normal
                const currentSpeed = this.state === 'PATROL' ? this.speed * 0.5 : this.speed;
                const movement = dir.multiplyScalar(currentSpeed * delta);
                
                const novoX = this.container.position.x + movement.x;
                const novoZ = this.container.position.z + movement.z;

                if (!this.checkCollision(novoX, this.container.position.z, colliderBoxes)) {
                    this.container.position.x = novoX;
                }
                if (!this.checkCollision(this.container.position.x, novoZ, colliderBoxes)) {
                    this.container.position.z = novoZ;
                }

                // Evitar sobreposição com outros inimigos (Separation)
                if (todosInimigos) {
                    for (const outro of todosInimigos) {
                        if (outro !== this && outro.state !== 'DEAD') {
                            const dist = this.container.position.distanceTo(outro.container.position);
                            const minCull = 1.2; 
                            if (dist < minCull && dist > 0) {
                                const pushDir = new THREE.Vector3().subVectors(this.container.position, outro.container.position);
                                pushDir.y = 0;
                                pushDir.normalize();
                                this.container.position.add(pushDir.multiplyScalar((minCull - dist) * 0.5));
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
