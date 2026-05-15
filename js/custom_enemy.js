/**
 * custom_enemy.js — Stone Sentinel
 *
 * Inimigo construído inteiramente a partir de primitivas Three.js.
 * Cumpre o requisito: "Construção de objetos 3D complexos com primitivas básicas,
 * texturizados com materiais nativos e texturas importadas."
 *
 * ── Peças geométricas (22 no total) ─────────────────────────────────────────
 *   ConeGeometry    × 3  → spike da cabeça + 2 espigões dorsais
 *   SphereGeometry  × 5  → cabeça, olho, punho esq., punho dir., orbe energético
 *   CylinderGeometry× 6  → pescoço, torso, pélvis, braço esq., braço dir., pernas ×2
 *   BoxGeometry     × 5  → peito, ombreiras ×2, pés ×2
 *   TorusGeometry   × 2  → anel do olho, anel da cintura
 *
 * ── Materiais ────────────────────────────────────────────────────────────────
 *   matPanel  → MeshStandardMaterial + textura importada (robot_panel.png)
 *               usado em: cabeça, torso, peito, pélvis
 *   matMetal  → MeshStandardMaterial nativo (metal escuro azulado)
 *               usado em: pescoço, braços, punhos, pernas, pés, spike, ombreiras
 *   matAccent → MeshStandardMaterial nativo (amarelo industrial / hazard)
 *               usado em: anel da cintura, anel do olho
 *   matEye    → MeshStandardMaterial nativo emissivo (olho pulsante vermelho)
 *   matOrb    → MeshStandardMaterial nativo emissivo (orbe vermelho orbital)
 *
 * ── Animações complexas ───────────────────────────────────────────────────────
 *   1. Orbe energético orbita em torno do corpo (rotação contínua no eixo Y)
 *   2. Olho pulsa (emissiveIntensity sinusoidal, frequência alta)
 *   3. Corpo oscila levemente em idle (sway suave em Z)
 *   4. Braços balançam agressivamente em CHASE/ATTACK
 *
 * ── Morte ────────────────────────────────────────────────────────────────────
 *   Desmontagem física: cada primitiva voa para fora com velocidade aleatória,
 *   rotação livre e gravidade. Desaparece com fade após 3-4 s.
 *
 * Estende Enemy para reutilizar toda a lógica de IA (PATROL/CHASE/ATTACK/DEAD),
 * colisão e linha de visão. Sobrepõe setModel() e playAnimation() como no-ops
 * para impedir que o GLB do grunt substitua as primitivas.
 */

import * as THREE from 'three';
import { Enemy }  from './enemy.js';

export class StoneSentinel extends Enemy {
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {THREE.Scene} scene
     * @param {1|2|3} aiType
     * @param {number} speed
     */
    constructor(x, y, z, scene, aiType = 1, speed = 3.8) {
        super(x, y, z, scene, aiType, speed);
        this._scene    = scene;
        this._animTime = 0;
        this._spawnY   = y;
        this.health    = 200;          // mais resistente que o grunt base (100)
        this.deathTimer = 0;

        // Flags de desmontagem
        // _wasKilled: só verdadeiro quando a morte foi por dano — impede que o
        // estado inicial DEAD (inimigos dormentes noutros níveis) dispare a explosão.
        this._wasKilled  = false;
        this._exploded   = false;
        this._looseParts = [];

        this._buildModel();
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  CONSTRUÇÃO DO MODELO EM PRIMITIVAS
    // ────────────────────────────────────────────────────────────────────────────
    _buildModel() {
        // ── Textura importada ──────────────────────────────────────────────────
        const texPanel = new THREE.TextureLoader().load('./Images/robot_panel.png');
        texPanel.wrapS = texPanel.wrapT = THREE.RepeatWrapping;
        texPanel.repeat.set(1, 1);
        texPanel.magFilter = THREE.NearestFilter;

        // ── Materiais ──────────────────────────────────────────────────────────
        const matPanel = new THREE.MeshStandardMaterial({      // textura importada
            map: texPanel, color: 0xcccccc, roughness: 0.75, metalness: 0.45
        });
        const matMetal = new THREE.MeshStandardMaterial({      // nativo metal escuro
            color: 0x1e2030, metalness: 0.92, roughness: 0.15
        });
        const matAccent = new THREE.MeshStandardMaterial({     // nativo amarelo industrial
            color: 0xc8880a, metalness: 0.35, roughness: 0.55,
            emissive: new THREE.Color(0x3a2000), emissiveIntensity: 0.5
        });
        this._matEye = new THREE.MeshStandardMaterial({        // nativo emissivo (animado)
            color: 0xff0000,
            emissive: new THREE.Color(0xff0000), emissiveIntensity: 3.0,
            roughness: 0.05
        });
        this._matOrb = new THREE.MeshStandardMaterial({        // nativo emissivo (animado)
            color: 0xcc0000,
            emissive: new THREE.Color(0xbb0000), emissiveIntensity: 1.8,
            roughness: 0.05
        });

        const root = new THREE.Group();

        // ── 1. Spike da cabeça (ConeGeometry — nativo metal) ──────────────────
        const headSpike = new THREE.Mesh(
            new THREE.ConeGeometry(0.07, 0.42, 6), matMetal);
        headSpike.position.set(0, 2.6, 0);
        root.add(headSpike);

        // ── 2. Cabeça (SphereGeometry — textura importada) ────────────────────
        const head = new THREE.Mesh(
            new THREE.SphereGeometry(0.43, 10, 8), matPanel);
        head.position.set(0, 2.05, 0);
        root.add(head);

        // ── 3. Anel do olho (TorusGeometry — nativo accent) ───────────────────
        const eyeRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.16, 0.045, 6, 10), matAccent);
        eyeRing.position.set(0, 2.05, 0.41);
        eyeRing.rotation.x = Math.PI / 2;
        root.add(eyeRing);

        // ── 4. Olho (SphereGeometry — nativo emissivo, animado) ───────────────
        const eye = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 8, 8), this._matEye);
        eye.position.set(0, 2.05, 0.52);
        root.add(eye);

        // ── 5-6. Espigões dorsais (ConeGeometry × 2 — nativo metal) ──────────
        const spikeL = new THREE.Mesh(
            new THREE.ConeGeometry(0.055, 0.32, 5), matMetal);
        spikeL.position.set(-0.22, 1.92, -0.44);
        spikeL.rotation.x =  Math.PI * 0.55;
        spikeL.rotation.z =  0.18;
        root.add(spikeL);

        const spikeR = new THREE.Mesh(
            new THREE.ConeGeometry(0.055, 0.32, 5), matMetal);
        spikeR.position.set( 0.22, 1.92, -0.44);
        spikeR.rotation.x =  Math.PI * 0.55;
        spikeR.rotation.z = -0.18;
        root.add(spikeR);

        // ── 7. Pescoço (CylinderGeometry — nativo metal) ──────────────────────
        const neck = new THREE.Mesh(
            new THREE.CylinderGeometry(0.13, 0.19, 0.26, 8), matMetal);
        neck.position.set(0, 1.65, 0);
        root.add(neck);

        // ── 8. Torso (CylinderGeometry — textura importada) ───────────────────
        const torso = new THREE.Mesh(
            new THREE.CylinderGeometry(0.39, 0.46, 0.78, 10), matPanel);
        torso.position.set(0, 1.14, 0);
        root.add(torso);

        // ── 9. Peito (BoxGeometry — textura importada) ────────────────────────
        const chest = new THREE.Mesh(
            new THREE.BoxGeometry(0.54, 0.40, 0.16), matPanel);
        chest.position.set(0, 1.20, 0.45);
        root.add(chest);

        // ── 10-11. Ombreiras (BoxGeometry × 2 — nativo metal) ─────────────────
        const shldL = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.15, 0.30), matMetal);
        shldL.position.set(-0.52, 1.48, 0);
        shldL.rotation.z =  0.22;
        root.add(shldL);

        const shldR = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.15, 0.30), matMetal);
        shldR.position.set( 0.52, 1.48, 0);
        shldR.rotation.z = -0.22;
        root.add(shldR);

        // ── 12-13. Braços (CylinderGeometry × 2, em pivots para animação) ─────
        this._armLPivot = new THREE.Group();
        this._armLPivot.position.set(-0.46, 1.32, 0);
        const armL = new THREE.Mesh(
            new THREE.CylinderGeometry(0.09, 0.11, 0.72, 7), matMetal);
        armL.position.set(-0.20, -0.33, 0);
        armL.rotation.z = 0.30;
        this._armLPivot.add(armL);
        root.add(this._armLPivot);

        this._armRPivot = new THREE.Group();
        this._armRPivot.position.set( 0.46, 1.32, 0);
        const armR = new THREE.Mesh(
            new THREE.CylinderGeometry(0.09, 0.11, 0.72, 7), matMetal);
        armR.position.set( 0.20, -0.33, 0);
        armR.rotation.z = -0.30;
        this._armRPivot.add(armR);
        root.add(this._armRPivot);

        // ── 14-15. Punhos (SphereGeometry × 2 — nativo metal) ─────────────────
        const fistL = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 7, 7), matMetal);
        fistL.position.set(-0.64, 0.79, 0);
        root.add(fistL);

        const fistR = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 7, 7), matMetal);
        fistR.position.set( 0.64, 0.79, 0);
        root.add(fistR);

        // ── 16. Anel da cintura (TorusGeometry — nativo accent) ───────────────
        const waist = new THREE.Mesh(
            new THREE.TorusGeometry(0.45, 0.07, 8, 14), matAccent);
        waist.rotation.x = Math.PI / 2;
        waist.position.set(0, 0.73, 0);
        root.add(waist);

        // ── 17. Pélvis (CylinderGeometry — textura importada) ─────────────────
        const pelvis = new THREE.Mesh(
            new THREE.CylinderGeometry(0.33, 0.25, 0.40, 8), matPanel);
        pelvis.position.set(0, 0.43, 0);
        root.add(pelvis);

        // ── 18-19. Pernas (CylinderGeometry × 2 — nativo metal) ──────────────
        const legL = new THREE.Mesh(
            new THREE.CylinderGeometry(0.10, 0.09, 0.56, 7), matMetal);
        legL.position.set(-0.20, 0.02, 0);
        root.add(legL);

        const legR = new THREE.Mesh(
            new THREE.CylinderGeometry(0.10, 0.09, 0.56, 7), matMetal);
        legR.position.set( 0.20, 0.02, 0);
        root.add(legR);

        // ── 20-21. Pés (BoxGeometry × 2 — nativo metal) ───────────────────────
        const footL = new THREE.Mesh(
            new THREE.BoxGeometry(0.22, 0.13, 0.33), matMetal);
        footL.position.set(-0.20, -0.29, 0.07);
        root.add(footL);

        const footR = new THREE.Mesh(
            new THREE.BoxGeometry(0.22, 0.13, 0.33), matMetal);
        footR.position.set( 0.20, -0.29, 0.07);
        root.add(footR);

        // ── 22. Orbe energético (SphereGeometry — nativo emissivo, orbital) ───
        this._orbGroup = new THREE.Group();
        this._orbGroup.position.set(0, 0.76, 0);
        const orb = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 9, 9), this._matOrb);
        orb.position.set(0.56, 0, 0);
        this._orbGroup.add(orb);
        root.add(this._orbGroup);

        // ── Sombras e frustum culling ──────────────────────────────────────────
        root.traverse(child => {
            if (child.isMesh) {
                child.castShadow    = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
            }
        });

        this.model = root;
        this.container.add(root);

        // Hitbox correcta — setModel() é no-op portanto temos de definir manualmente
        // (a classe base deixa radius=0.6 e offsetY=1.0 que são demasiado pequenos)
        this.colliderSphere.radius = 0.85;
        this.colliderOffsetY       = 1.25;
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  NO-OPS — impede que o GLB do grunt sobrescreva as primitivas
    // ────────────────────────────────────────────────────────────────────────────
    setModel(_gltf)              { /* primitivas já construídas — ignorar GLB */ }
    playAnimation(_name, _once)  { /* sem AnimationMixer — animação manual */   }

    // ────────────────────────────────────────────────────────────────────────────
    //  OVERRIDE takeDamage
    //  ► Não chama super.takeDamage() — evita:
    //    1. O flash vermelho (incompatível com o estilo robot)
    //    2. container.rotation.x = -PI/2 (cair de lado — usamos explosão)
    //  ► Replica apenas a lógica essencial de HP / estado / colisão.
    // ────────────────────────────────────────────────────────────────────────────
    takeDamage(amount) {
        if (this.state === 'DEAD') return;

        this.health -= amount;

        // Flash vermelho — afeta corpo/metal/accent mas NÃO o olho nem o orbe
        // (esses já são vermelhos e emissivos — não faz sentido alterá-los)
        if (this.model) {
            this.model.traverse(child => {
                if (!child.isMesh || !child.material) return;
                if (child.material === this._matEye || child.material === this._matOrb) return;
                if (child.userData._origColor === undefined) {
                    child.userData._origColor = child.material.color.clone();
                }
                child.material.color.setHex(0xff2222);
            });
            setTimeout(() => {
                if (!this.model || this.state === 'DEAD') return;
                this.model.traverse(child => {
                    if (!child.isMesh || !child.material) return;
                    if (child.userData._origColor) {
                        child.material.color.copy(child.userData._origColor);
                    }
                });
            }, 120);
        }

        if (this.health <= 0) {
            this.health  = 0;
            this.state   = 'DEAD';
            this.deathTimer = 8.0;                    // compatibilidade com base class
            this.colliderSphere.center.y = -100;      // desligar hitbox
            this._wasKilled = true;                   // autorizar explosão no update
        } else {
            this.state = 'CHASE';
        }
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  EXPLOSÃO DE MORTE — cada peça voa para fora com física
    // ────────────────────────────────────────────────────────────────────────────
    _explode() {
        if (this._exploded || !this.model) return;
        this._exploded = true;

        // Forçar actualização das matrizes mundo antes de decompor
        this.container.updateMatrixWorld(true);

        // Centro de massa (altura ~1 m sobre o chão)
        const center = new THREE.Vector3();
        this.container.getWorldPosition(center);
        center.y += 1.0;

        const wPos   = new THREE.Vector3();
        const wQuat  = new THREE.Quaternion();
        const wScale = new THREE.Vector3();

        // Clonar lista antes de remover (iteração segura)
        const children = [...this.model.children];

        for (const child of children) {
            child.matrixWorld.decompose(wPos, wQuat, wScale);

            // Desligar do root, fixar no mundo
            this.model.remove(child);
            this._scene.add(child);
            child.position.copy(wPos);
            child.quaternion.copy(wQuat);
            child.scale.copy(wScale);

            // Direcção centrífuga
            const dir = new THREE.Vector3().subVectors(wPos, center);
            if (dir.lengthSq() < 0.001) {
                dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
            }
            dir.normalize();

            const spd = 3.0 + Math.random() * 5.5;
            const vel = dir.clone().multiplyScalar(spd);
            vel.y += 2.5 + Math.random() * 4.5;

            const angVel = new THREE.Vector3(
                (Math.random() - 0.5) * 12,
                (Math.random() - 0.5) * 12,
                (Math.random() - 0.5) * 12
            );

            this._looseParts.push({
                obj:     child,
                vel,
                angVel,
                life:    3.0 + Math.random() * 1.0,
            });
        }

        // Esconder container vazio
        this.container.visible = false;
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  UPDATE — animações manuais + IA da classe base
    // ────────────────────────────────────────────────────────────────────────────
    update(delta, playerPos, colliderBoxes, allEnemies) {

        // ── Estado DEAD ────────────────────────────────────────────────────────
        if (this.state === 'DEAD') {
            // Só explode se foi realmente morto por dano (não se estava dormente)
            if (!this._exploded && this._wasKilled) this._explode();

            // Animar peças soltas
            const G = 14.0;
            for (let i = this._looseParts.length - 1; i >= 0; i--) {
                const p = this._looseParts[i];
                p.life -= delta;

                if (p.life <= 0) {
                    this._scene.remove(p.obj);
                    this._looseParts.splice(i, 1);
                    continue;
                }

                // Gravidade
                p.vel.y -= G * delta;

                // Chão
                if (p.obj.position.y < 0.05) {
                    p.obj.position.y = 0.05;
                    if (p.vel.y < 0) {
                        p.vel.y *= -0.12;
                        p.vel.x *= 0.70;
                        p.vel.z *= 0.70;
                    }
                }

                p.obj.position.addScaledVector(p.vel, delta);
                p.obj.rotation.x += p.angVel.x * delta;
                p.obj.rotation.y += p.angVel.y * delta;
                p.obj.rotation.z += p.angVel.z * delta;

                // Fade nos últimos 0.8 s
                if (p.life < 0.8) {
                    const fade = p.life / 0.8;
                    p.obj.traverse(c => {
                        if (!c.isMesh) return;
                        const mats = Array.isArray(c.material) ? c.material : [c.material];
                        mats.forEach(m => { m.transparent = true; m.opacity = fade; });
                    });
                }
            }

            return 0; // IMPORTANTE: nunca retornar null — typeof null === 'object' em JS
        }

        // ── Animações ativas ──────────────────────────────────────────────────
        this._animTime += delta;
        const t = this._animTime;

        // Animação 1 — Olho pulsante
        if (this._matEye) {
            this._matEye.emissiveIntensity = 2.5 + Math.sin(t * 5.8) * 0.9;
        }

        // Animação 2 — Orbe orbital + pulse
        if (this._orbGroup) {
            this._orbGroup.rotation.y     += delta * 2.8;
            this._matOrb.emissiveIntensity = 1.4 + Math.sin(t * 3.2) * 0.55;
        }

        // Animação 3 — Corpo oscila em idle
        if (this.model && (this.state === 'PATROL' || this.state === 'IDLE')) {
            this.model.rotation.z = Math.sin(t * 1.15) * 0.035;
        } else if (this.model) {
            this.model.rotation.z = 0;
        }

        // Animação 4 — Braços balançam
        if (this._armLPivot && this._armRPivot) {
            const freq  = (this.state === 'CHASE' || this.state === 'ATTACK') ? 6.5 : 1.5;
            const amp   = (this.state === 'CHASE' || this.state === 'ATTACK') ? 0.45 : 0.08;
            const swing = Math.sin(t * freq) * amp;
            this._armLPivot.rotation.x =  swing;
            this._armRPivot.rotation.x = -swing;
        }

        // Delegar IA, colisão e disparos à classe base
        return super.update(delta, playerPos, colliderBoxes, allEnemies);
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  OVERRIDE reset — repor estado após eventual respawn
    // ────────────────────────────────────────────────────────────────────────────
    reset() {
        // Limpar peças soltas ainda na cena
        for (const p of this._looseParts) this._scene.remove(p.obj);
        this._looseParts = [];
        this._exploded   = false;
        this._wasKilled  = false;

        // Reconstruir modelo (as peças foram removidas do root durante a explosão)
        if (this.model) {
            this.container.remove(this.model);
            this.model = null;
        }
        this._buildModel();

        super.reset();             // repõe posição, visibilidade, estado, health=100
        this.health = 200;         // repor HP customizado (super.reset() volta a 100)
        this.container.scale.setScalar(1);
        if (this.model) this.model.rotation.z = 0;
    }
}
