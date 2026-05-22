/**
 * boss.js — Comportamento e modelo do Boss "O Enterrado" (esqueleto gigante).
 *
 * Exporta a classe `Boss`, instanciada por app.js quando o WorldManager devolve
 * um bossSpawn no mapa 'story'.
 *
 * Máquina de estados:
 *   IDLE   — imóvel; entra em CHASE quando o jogador está a menos de aggroRange.
 *   CHASE  — persegue o jogador em linha reta; clampado dentro dos arenaBounds.
 *   ATTACK — quando dist ≤ attackRange: executa o swing melee com timing de animação.
 *   HIT    — hit stun após levar dano; regressa a CHASE ao fim de hitStunTime.
 *   DEAD   — tomba o container, move colider para longe, timer de remoção visual.
 *
 * Invencibilidade (iframes):
 *   Após cada hit, invincibleTimer = 1.0 s. Durante esse tempo takeDamage() retorna
 *   imediatamente, evitando que rajadas de shotgun apliquem dano em todos os frames.
 *
 * Timing do ataque melee (_attackInProgress / _attackDamageDealt):
 *   playAnimation('attack', once=true) inicia o clip uma única vez.
 *   No loop, verificamos attackAction.time >= clipDur * 0.33 para aplicar o dano
 *   no ponto de impacto da animação (1/3 do clip). _attackDamageDealt impede dano duplo
 *   se o loop corre mais rápido do que a animação avança.
 *   Quando attackAction.time >= clipDur - 0.05, a animação terminou e _attackInProgress
 *   é limpo para permitir o próximo swing.
 */

import * as THREE from 'three';
import { clone as skeletonClone } from 'SkeletonUtils';

// O Boss não herda de Enemy para evitar conflitos de física/colisão — é uma classe independente
export class Boss {
    constructor(x, y, z, scene) {
        this.health    = 450;
        this.maxHealth = 450;
        this.speed     = 8.0;
        this.damage    = 25;
        this.scene     = scene;

        // Ranges
        this.attackRange = 5.5;  // distância XZ para atacar
        this.aggroRange  = 120.0;

        // Cooldowns
        this.attackCooldownTime = 0.3;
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

        // Colisão — cilindro vertical (corpo todo, pés → cabeça)
        this.colliderSphere  = new THREE.Sphere(new THREE.Vector3(), 1.4); // mantido para RPG legacy
        this.colliderOffsetY = 3.0;   // fallback centro (não usado no cilindro)
        this.cylRadius = 1.4;   // raio lateral
        this.cylBottom = 0.1;   // offset dos pés (relativo a container.position.y)
        this.cylTop    = 5.8;   // offset do topo da cabeça

        // Temporizador de morte
        this.deathTimer = 0;

        // ── Timing do ataque melee ────────────────────────────────────────────────
        // _attackInProgress: true enquanto o clip 'attack' está a correr.
        //   Impede que playAnimation() interrompa o swing com outra animação.
        // _attackDamageDealt: true logo que o dano é aplicado no swing atual.
        //   Garante que o dano só é aplicado uma vez por swing, mesmo que o loop
        //   detete attackAction.time >= clipDur*0.33 em múltiplos frames consecutivos.
        this._attackDamageDealt = false;
        this._attackInProgress  = false;

        // ── Animação de fase crítica (hit2) ───────────────────────────────────────
        // 'lesha_hitted_2' toca exatamente uma vez quando o boss cruza 50% de HP.
        // _hit2Used garante que só acontece nessa transição e nunca mais.
        this._hit2Used = false;

        // ── Invencibilidade (iframes) ─────────────────────────────────────────────
        // Após levar dano, o boss fica invencível por 1 s (invincibleTimer faz contagem).
        // Sem este mecanismo, uma rajada de shotgun aplicaria dano em todos os ~10 chumbo
        // dentro de um único frame, matando o boss instantaneamente.
        this.invincibleTime  = 1.0;
        this.invincibleTimer = 0;

        // ── Limites da arena ──────────────────────────────────────────────────────
        // Definidos por app.js quando o boss é ativado (baseados em bossSpawnPos ± 16 u).
        // Impedem o boss de sair da arena em perseguição (ex.: se o jogador usar noclip
        // para sair e o boss tentasse seguir pela porta trancada).
        this.arenaBounds = null;  // { minX, maxX, minZ, maxZ }

        // Fica inativo (e invisível) até o jogador entrar na arena — controlado por app.js
        this.isActive = false;

        // Y do chão da arena; forçado em cada update() para ancorar o boss ao pavimento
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

        // Cilindro ajustado ao modelo a escala 2.0
        this.colliderSphere.radius = 1.4;   // fallback (não usado no cilindro)
        this.cylRadius = 1.4;
        this.cylBottom = 0.1;
        this.cylTop    = 5.8;

        // ── Animações — mapeadas pelos nomes do modelo ─────────────────────────
        if (gltf.animations?.length > 0) {
            this.mixer = new THREE.AnimationMixer(this.model);

            gltf.animations.forEach(clip => {
                const n = clip.name.toLowerCase().trim();
                // Idle
                if (n === 'idle' || n.startsWith('idle'))
                    this.actions['idle'] = this.mixer.clipAction(clip);
                // Caminhar — nome exato do GLB
                if (n === 'lesha_walk')
                    this.actions['walk'] = this.mixer.clipAction(clip);
                // Ataque normal — nome exato do GLB
                if (n === 'lesha_attack_1')
                    this.actions['attack'] = this.mixer.clipAction(clip);
                // Dano por shotgun / genérico — aceita variantes com e sem underscore
                if (n === 'lesha_hitted_1' || n === 'lesha_hitted1' || n === 'hitted1' || n === 'lesha_hit1')
                    this.actions['hit1'] = this.mixer.clipAction(clip);
                // Dano por míssil/explosão — aceita variantes com e sem underscore
                if (n === 'lesha_hitted_2' || n === 'lesha_hitted2' || n === 'hitted2')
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
    /**
     * Transita suavemente para a animação `name` com crossfade de 0.15 s.
     * @param {string} name - chave em this.actions ('idle'|'walk'|'attack'|'hit1'|'hit2'|'death')
     * @param {boolean} [once=false] - se true, o clip corre uma única vez (LoopOnce) sem congelar
     */
    playAnimation(name, once = false) {
        if (!this.mixer || !this.actions[name]) return;
        // Enquanto um swing está em curso, nenhuma outra animação pode interrompê-lo.
        // Caso contrário, um hit durante o swing faria o boss "saltitar" para hit1/hit2.
        if (this._attackInProgress && name !== 'attack') return;
        const action = this.actions[name];
        if (this.currentAction === action && !once) return;
        if (this.currentAction) this.currentAction.fadeOut(0.15);
        action.reset().fadeIn(0.15).play();
        this.currentAction = action;
        if (once) {
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = false;  // não congela no último frame
        }
    }

    // ── Dano ─────────────────────────────────────────────────────────────────────
    /**
     * Aplica dano ao boss.
     * Retorna imediatamente se o boss estiver morto ou em período de invencibilidade.
     * Ao cruzar 50% de HP pela primeira vez, toca a animação hit2 (fase crítica).
     * @param {number} amount - pontos de dano a aplicar
     * @param {'shotgun'|'rpg'|'generic'} [weaponType='generic'] - tipo de arma (reservado para extensões futuras)
     */
    takeDamage(amount, weaponType = 'generic') {
        if (this.state === 'DEAD') return;
        // Iframes: ignorar dano se o timer de invencibilidade ainda estiver ativo
        if (this.invincibleTimer > 0) return;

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

        // Flash vermelho — verificar tipo antes de aceder a .emissive
        // (MeshBasicMaterial não tem emissive; o getter dispara warning no Three.js)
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

        // Iniciar invencibilidade temporária
        this.invincibleTimer = this.invincibleTime;

        // Selecionar animação de dano:
        //   hit2 — toca UMA SÓ VEZ quando o boss cruza abaixo de 50% HP (fase crítica)
        //   hit1 — todos os outros hits
        // _hit2Used é marcado imediatamente para garantir que cruzouMetade só seja true
        // num único frame, mesmo que vários projéteis acertem no mesmo instante.
        const cruzouMetade = !this._hit2Used && this.health <= this.maxHealth * 0.5;
        if (cruzouMetade) {
            this._hit2Used = true;
            // Entrar em fase 2 — boss fica mais rápido, agressivo e causa mais dano
            this.speed              = 12.0;
            this.attackCooldownTime = 0.2;
            this.invincibleTime     = 0.6;
            this.attackRange        = 7.0;
            this.damage             = 40;
        }
        const hitAnim = cruzouMetade ? 'hit2' : 'hit1';
        this.state       = 'HIT';
        this.hitStunTimer = this.hitStunTime;
        this.playAnimation(hitAnim, true);
        if (cruzouMetade) return 'phase2';
    }

    // ── Update ────────────────────────────────────────────────────────────────────
    /**
     * Executa a lógica de IA e física do boss para o frame atual.
     * Chamado a cada frame por app.js enquanto o boss não está DEAD.
     *
     * @param {number} delta - tempo decorrido desde o último frame (s)
     * @param {THREE.Vector3} playerPos - posição da câmara do jogador
     * @param {THREE.Box3[]} _colliderBoxes - coliders do mapa (não usados atualmente; reservado)
     * @returns {null | {type:'melee', damage:number} | {type:'projectile', damage:number}}
     *   null     — sem evento de combate neste frame
     *   melee    — swing iniciado; app.js aplica dano se o jogador estiver no arco
     *   projectile — boss quer disparar; app.js cria o projétil
     */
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

        // Ancorar o boss ao chão da arena — sem gravidade própria, forçamos Y diretamente.
        // Isto elimina qualquer deslocamento vertical acidental (ex.: modelo com origem fora do chão).
        this.container.position.y = this.floorY;

        // Distância horizontal (XZ) ao jogador — ignora Y completamente
        const dx   = playerPos.x - this.container.position.x;
        const dz   = playerPos.z - this.container.position.z;
        const dist = Math.hypot(dx, dz);

        // Cooldowns
        if (this.attackCooldown  > 0) this.attackCooldown  -= delta;
        if (this.invincibleTimer > 0) this.invincibleTimer -= delta;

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

            // ① Iniciar novo swing quando o cooldown terminou e não há swing em curso
            if (this.attackCooldown <= 0 && !this._attackInProgress) {
                this._attackInProgress  = true;
                this._attackDamageDealt = false;
                this.attackCooldown = this.attackCooldownTime;
                // Swing 1.5× mais rápido que a animação original
                if (this.actions['attack']) this.actions['attack'].timeScale = 1.5;
                this.playAnimation('attack', true); // LoopOnce, sem congelar no último frame
            }

            // ② Monitorizar progresso da animação para aplicar dano no momento certo
            if (this._attackInProgress) {
                const attackAction = this.actions['attack'];
                if (attackAction) {
                    // clipDur: duração do clip (getter público preferido; _clip é interno ao Three.js)
                    const clipDur = attackAction.getClip?.()?.duration
                                 ?? attackAction._clip?.duration
                                 ?? 1.0;

                    // Aplicar dano aos 33% do clip (momento visual de impacto da espada)
                    // _attackDamageDealt garante que só acontece uma vez por swing
                    if (!this._attackDamageDealt && attackAction.time >= clipDur * 0.33) {
                        this._attackDamageDealt = true;
                        return { type: 'melee', damage: this.damage };
                    }

                    // A 5 ms do fim do clip, considerar o swing terminado
                    // (margem de 0.05 s evita que o loop nunca atinja exatamente clipDur)
                    if (attackAction.time >= clipDur - 0.05) {
                        this._attackInProgress = false;
                        attackAction.stop(); // parar explicitamente para fadeIn do idle funcionar
                        this.currentAction = null;
                    }
                }
            } else if (this.attackCooldown > 0) {
                // Entre swings (cooldown ativo): mostrar idle enquanto aguarda
                this.playAnimation('idle');
            }

            return null;
        }

        // Saiu do alcance de ataque durante um swing — deixar o swing terminar antes de perseguir.
        // Sem isto, se o jogador recuar rapidamente, _attackInProgress é forçado a false
        // e a animação fica "presa" a meio sem nunca aplicar dano.
        if (this._attackInProgress) {
            const attackAction = this.actions['attack'];
            if (attackAction) {
                const clipDur = attackAction.getClip?.()?.duration ?? attackAction._clip?.duration ?? 1.0;
                if (!this._attackDamageDealt && attackAction.time >= clipDur * 0.33) {
                    this._attackDamageDealt = true;
                    return { type: 'melee', damage: this.damage };
                }
                if (attackAction.time >= clipDur - 0.05) {
                    this._attackInProgress = false;
                    attackAction.stop();
                    this.currentAction = null;
                }
            }
            return null; // Manter posição até o swing acabar
        }

        // ── PERSEGUIÇÃO ──────────────────────────────────────────────────────────
        this.state = 'CHASE';
        this.playAnimation('walk');

        // Movimento em linha reta
        if (dist > 0.1) {
            this.container.position.x += (dx / dist) * this.speed * delta;
            this.container.position.z += (dz / dist) * this.speed * delta;
        }

        // Clamp dentro dos limites da arena para evitar o exploit de noclip:
        // se o jogador sair da arena e o boss tentar seguir, o boss ficaria
        // preso na porta (já que a porta está trancada para o boss).
        // Os bounds garantem que o boss permanece sempre dentro da sala.
        if (this.arenaBounds) {
            this.container.position.x = THREE.MathUtils.clamp(
                this.container.position.x, this.arenaBounds.minX, this.arenaBounds.maxX
            );
            this.container.position.z = THREE.MathUtils.clamp(
                this.container.position.z, this.arenaBounds.minZ, this.arenaBounds.maxZ
            );
        }

        return null;
    }

    /**
     * Roda o container horizontalmente para apontar ao jogador.
     * O Y do target é fixado ao Y do container para evitar inclinações verticais
     * (o boss não deve inclinar a cabeça para cima ou para baixo).
     * O teste de distância > 0.1 evita NaN em lookAt quando o boss coincide com o alvo.
     * @param {THREE.Vector3} playerPos
     */
    _lookAt(playerPos) {
        const target = new THREE.Vector3(playerPos.x, this.container.position.y, playerPos.z);
        if (target.distanceTo(this.container.position) > 0.1) {
            this.container.lookAt(target);
        }
    }
}
