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
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  COMO ALTERAR PARA APRESENTAÇÃO
 * ─────────────────────────────────────────────────────────────────────────────
 *  COR   → mudar o valor hexadecimal em  color: 0xRRGGBB
 *           Ex: 0x1e2030 = azul escuro | 0xc8880a = amarelo | 0xff0000 = vermelho
 *
 *  BRILHO → emissiveIntensity (0 = sem brilho, 3+ = muito brilhante)
 *           emissive: new THREE.Color(0xRRGGBB) define a cor do brilho
 *
 *  TAMANHO das peças:
 *   ConeGeometry(raio, ALTURA, nrFaces)
 *   SphereGeometry(RAIO, segLargura, segAltura)
 *   CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
 *   BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
 *   TorusGeometry(RAIO, espessura, segTubo, segAnel)
 *
 *  POSIÇÃO → position.set(x, y, z)   (y positivo = mais alto; z positivo = à frente)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three';
import { Enemy } from './enemy.js';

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
        this._scene = scene;
        this._animTime = 0;
        this._spawnY = y;
        this.health = 110;          // mais resistente que o grunt base (100)
        this.deathTimer = 0;

        // Flags de desmontagem
        // _wasKilled: só verdadeiro quando a morte foi por dano — impede que o
        // estado inicial DEAD (inimigos dormentes noutros níveis) dispare a explosão.
        this._wasKilled = false;
        this._exploded = false;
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

        // ── MATERIAIS ─────────────────────────────────────────────────────────
        // Para mudar a cor de cada parte, alterar o valor em color: 0xRRGGBB

        const matPanel = new THREE.MeshStandardMaterial({
            map:       texPanel,   // textura do painel robótico (robot_panel.png)
            color:     0xcccccc,   // COR DA TEXTURA (tinte sobre a imagem)  ← alterar aqui (0xffffff = textura natural)
            roughness: 0.75,       // rugosidade (0 = liso brilhante, 1 = fosco)
            metalness: 0.45,       // quanto brilha como metal (0 = plástico, 1 = espelho)
        });
        // matPanel usado em: cabeça, torso, peito, pélvis

        const matMetal = new THREE.MeshStandardMaterial({
            color:     0x1e2030,   // COR DO METAL (azulado escuro)  ← alterar aqui
            metalness: 0.92,       // 0 = plástico, 1 = espelho metálico
            roughness: 0.15,       // 0 = liso brilhante, 1 = fosco
        });
        // matMetal usado em: pescoço, braços, punhos, pernas, pés, spikes, ombreiras

        const matAccent = new THREE.MeshStandardMaterial({
            color:             0xc8880a,                    // COR DO ACENTO AMARELO  ← alterar aqui
            metalness:         0.35,
            roughness:         0.55,
            emissive:          new THREE.Color(0x3a2000),   // cor do brilho suave  ← alterar aqui
            emissiveIntensity: 0.5,   // INTENSIDADE DO BRILHO DO ACENTO  ← aumentar/diminuir
        });
        // matAccent usado em: anel do olho, anel da cintura

        this._matEye = new THREE.MeshStandardMaterial({
            color:             0xff0000,                    // COR DO OLHO  ← alterar aqui (vermelho)
            emissive:          new THREE.Color(0xff0000),   // COR DO BRILHO DO OLHO  ← alterar aqui
            emissiveIntensity: 3.0,   // INTENSIDADE DO BRILHO DO OLHO  ← aumentar/diminuir
            roughness:         0.05,
        });
        // _matEye pulsa automaticamente (emissiveIntensity varia com sin() em update())

        this._matOrb = new THREE.MeshStandardMaterial({
            color:             0xcc0000,                    // COR DO ORBE ORBITAL  ← alterar aqui
            emissive:          new THREE.Color(0xbb0000),   // COR DO BRILHO DO ORBE  ← alterar aqui
            emissiveIntensity: 1.8,   // INTENSIDADE DO BRILHO DO ORBE  ← aumentar/diminuir
            roughness:         0.05,
        });
        // _matOrb pulsa e orbita em torno do corpo (rotação contínua em update())

        const root = new THREE.Group();

        // ── GEOMETRIAS (TAMANHOS) ─────────────────────────────────────────────
        // Cada comentário indica qual parâmetro controla o tamanho de cada dimensão

        // ── 1. Spike da cabeça (ConeGeometry — metal) ─────────────────────────
        // ConeGeometry(raio, ALTURA, nrFaces)
        const headSpike = new THREE.Mesh(
            new THREE.ConeGeometry(
                0.07,  // raio da base do cone  ← aumentar = spike mais grosso
                0.42,  // ALTURA DO SPIKE  ← alterar aqui
                6      // nr de faces (4=pirâmide, 6=hexagonal, 12=mais redondo)
            ), matMetal);
        headSpike.position.set(0, 2.6, 0);  // Y=2.6 = topo da cabeça
        root.add(headSpike);

        // ── 2. Cabeça (SphereGeometry — textura importada) ────────────────────
        // SphereGeometry(RAIO, segLargura, segAltura)
        const head = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.43,  // RAIO DA CABEÇA  ← aumentar = cabeça maior
                10,    // segmentos horizontais (mais = esfera mais redonda)
                8      // segmentos verticais
            ), matPanel);
        head.position.set(0, 2.05, 0);  // Y=2.05 = altura da cabeça
        root.add(head);

        // ── 3. Anel do olho (TorusGeometry — accent amarelo) ──────────────────
        // TorusGeometry(RAIO, espessura, segTubo, segAnel)
        const eyeRing = new THREE.Mesh(
            new THREE.TorusGeometry(
                0.16,   // RAIO DO ANEL DO OLHO  ← aumentar = anel maior
                0.045,  // espessura do anel  ← aumentar = anel mais grosso
                6,
                10
            ), matAccent);
        eyeRing.position.set(0, 2.05, 0.41);  // Z=0.41 = colado à frente da cabeça
        eyeRing.rotation.x = Math.PI / 2;     // roda para ficar vertical (na frente da cabeça)
        root.add(eyeRing);

        // ── 4. Olho (SphereGeometry — emissivo vermelho, animado) ─────────────
        const eye = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.13,  // RAIO DO OLHO  ← aumentar = olho maior
                8, 8
            ), this._matEye);
        eye.position.set(0, 2.05, 0.52);  // Z=0.52 = à frente do anel do olho
        root.add(eye);

        // ── 5-6. Espigões dorsais (ConeGeometry × 2 — metal) ─────────────────
        const spikeL = new THREE.Mesh(
            new THREE.ConeGeometry(
                0.055,  // raio dos espigões  ← alterar aqui
                0.32,   // ALTURA DOS ESPIGÕES DORSAIS  ← alterar aqui
                5
            ), matMetal);
        spikeL.position.set(-0.22, 1.92, -0.44);  // esquerdo, atrás da cabeça
        spikeL.rotation.x = Math.PI * 0.55;
        spikeL.rotation.z = 0.18;
        root.add(spikeL);

        const spikeR = new THREE.Mesh(
            new THREE.ConeGeometry(0.055, 0.32, 5), matMetal);
        spikeR.position.set(0.22, 1.92, -0.44);   // direito, atrás da cabeça
        spikeR.rotation.x = Math.PI * 0.55;
        spikeR.rotation.z = -0.18;
        root.add(spikeR);

        // ── 7. Pescoço (CylinderGeometry — metal) ─────────────────────────────
        // CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
        const neck = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.13,  // raio do topo (junto à cabeça)
                0.19,  // raio da base (mais largo → pescoço cónico)  ← alterar aqui
                0.26,  // ALTURA DO PESCOÇO  ← alterar aqui
                8
            ), matMetal);
        neck.position.set(0, 1.65, 0);
        root.add(neck);

        // ── 8. Torso (CylinderGeometry — textura importada) ───────────────────
        const torso = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.39,  // raio do topo do torso  ← alterar aqui
                0.46,  // raio da base (mais largo = torso em V invertido)  ← alterar aqui
                0.78,  // ALTURA DO TORSO  ← alterar aqui (mais alto = corpo mais comprido)
                10     // nr de faces (mais = torso mais redondo)
            ), matPanel);
        torso.position.set(0, 1.14, 0);
        root.add(torso);

        // ── 9. Peito (BoxGeometry — textura importada) ────────────────────────
        // BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
        const chest = new THREE.Mesh(
            new THREE.BoxGeometry(
                0.54,  // LARGURA DO PEITO  ← alterar aqui
                0.40,  // ALTURA DO PEITO   ← alterar aqui
                0.16   // espessura da placa de peito  ← alterar aqui
            ), matPanel);
        chest.position.set(0, 1.20, 0.45);  // Z=0.45 = colado à frente do torso
        root.add(chest);

        // ── 10-11. Ombreiras (BoxGeometry × 2 — metal) ────────────────────────
        const shldL = new THREE.Mesh(
            new THREE.BoxGeometry(
                0.24,  // LARGURA DA OMBREIRA  ← alterar aqui
                0.15,  // ALTURA DA OMBREIRA   ← alterar aqui
                0.30   // PROFUNDIDADE DA OMBREIRA  ← alterar aqui
            ), matMetal);
        shldL.position.set(-0.52, 1.48, 0);  // X negativo = ombro esquerdo
        shldL.rotation.z = 0.22;
        root.add(shldL);

        const shldR = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.15, 0.30), matMetal);
        shldR.position.set(0.52, 1.48, 0);   // X positivo = ombro direito
        shldR.rotation.z = -0.22;
        root.add(shldR);

        // ── 12-13. Braços (CylinderGeometry × 2, em pivots para animação) ─────
        this._armLPivot = new THREE.Group();
        this._armLPivot.position.set(-0.46, 1.32, 0);
        const armL = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.09,  // raio do topo do braço
                0.11,  // raio da base (ligeiramente mais largo)
                0.72,  // COMPRIMENTO DO BRAÇO  ← alterar aqui
                7
            ), matMetal);
        armL.position.set(-0.20, -0.33, 0);
        armL.rotation.z = 0.30;
        this._armLPivot.add(armL);
        root.add(this._armLPivot);

        this._armRPivot = new THREE.Group();
        this._armRPivot.position.set(0.46, 1.32, 0);
        const armR = new THREE.Mesh(
            new THREE.CylinderGeometry(0.09, 0.11, 0.72, 7), matMetal);
        armR.position.set(0.20, -0.33, 0);
        armR.rotation.z = -0.30;
        this._armRPivot.add(armR);
        root.add(this._armRPivot);

        // ── 14-15. Punhos (SphereGeometry × 2 — metal) ────────────────────────
        const fistL = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.14,  // RAIO DOS PUNHOS  ← aumentar = punhos maiores
                7, 7
            ), matMetal);
        fistL.position.set(-0.64, 0.79, 0);  // X negativo = punho esquerdo
        root.add(fistL);

        const fistR = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 7, 7), matMetal);
        fistR.position.set(0.64, 0.79, 0);   // X positivo = punho direito
        root.add(fistR);

        // ── 16. Anel da cintura (TorusGeometry — accent amarelo) ──────────────
        // TorusGeometry(RAIO, espessura, segTubo, segAnel)
        const waist = new THREE.Mesh(
            new THREE.TorusGeometry(
                0.45,  // RAIO DO ANEL DA CINTURA  ← aumentar = cintura mais larga
                0.07,  // espessura do anel  ← aumentar = anel mais grosso
                8,
                14
            ), matAccent);
        waist.rotation.x = Math.PI / 2;  // roda 90° para ficar horizontal
        waist.position.set(0, 0.73, 0);
        root.add(waist);

        // ── 17. Pélvis (CylinderGeometry — textura importada) ─────────────────
        const pelvis = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.33,  // raio do topo (junto ao torso)
                0.25,  // raio da base (mais estreito = pélvis cónica)  ← alterar aqui
                0.40,  // ALTURA DA PÉLVIS  ← alterar aqui
                8
            ), matPanel);
        pelvis.position.set(0, 0.43, 0);
        root.add(pelvis);

        // ── 18-19. Pernas (CylinderGeometry × 2 — metal) ─────────────────────
        const legL = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.10,  // raio do topo da perna
                0.09,  // raio da base (ligeiramente mais estreito)
                0.56,  // COMPRIMENTO DAS PERNAS  ← alterar aqui
                7
            ), matMetal);
        legL.position.set(-0.20, 0.02, 0);  // X negativo = perna esquerda
        root.add(legL);

        const legR = new THREE.Mesh(
            new THREE.CylinderGeometry(0.10, 0.09, 0.56, 7), matMetal);
        legR.position.set(0.20, 0.02, 0);   // X positivo = perna direita
        root.add(legR);

        // ── 20-21. Pés (BoxGeometry × 2 — metal) ─────────────────────────────
        const footL = new THREE.Mesh(
            new THREE.BoxGeometry(
                0.22,  // LARGURA DO PÉ  ← alterar aqui
                0.13,  // ALTURA DO PÉ   ← alterar aqui
                0.33   // COMPRIMENTO DO PÉ  ← alterar aqui (mais longo = pé maior)
            ), matMetal);
        footL.position.set(-0.20, -0.29, 0.07);  // X negativo = pé esquerdo
        root.add(footL);

        const footR = new THREE.Mesh(
            new THREE.BoxGeometry(0.22, 0.13, 0.33), matMetal);
        footR.position.set(0.20, -0.29, 0.07);   // X positivo = pé direito
        root.add(footR);

        // ── 22. Orbe energético (SphereGeometry — emissivo vermelho, orbital) ─
        this._orbGroup = new THREE.Group();
        this._orbGroup.position.set(0, 0.76, 0);  // Y=0.76 = altura da cintura
        const orb = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.13,  // RAIO DO ORBE  ← aumentar = orbe maior
                9, 9   // suavidade (mais = esfera mais redonda)
            ), this._matOrb);
        orb.position.set(0.56, 0, 0);  // offset lateral — orbita ao rodar o grupo pai
        this._orbGroup.add(orb);
        root.add(this._orbGroup);

        // ── Sombras e frustum culling ──────────────────────────────────────────
        root.traverse(child => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
            }
        });

        this.model = root;
        this.container.add(root);

        // Hitbox do corpo completo: pés (y≈-0.3) até cabeça (y≈2.05).
        // offsetY=1.35 centra a esfera no torso; radius=1.1 cobre cabeça + tronco + ombros.
        this.colliderSphere.radius = 1.1;
        this.colliderOffsetY = 1.35;
    }

    // ────────────────────────────────────────────────────────────────────────────
    //  NO-OPS — impede que o GLB do grunt sobrescreva as primitivas
    // ────────────────────────────────────────────────────────────────────────────
    setModel(_gltf) { /* primitivas já construídas — ignorar GLB */ }
    playAnimation(_name, _once) { /* sem AnimationMixer — animação manual */ }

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
            this.health = 0;
            this.state = 'DEAD';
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

        const wPos = new THREE.Vector3();
        const wQuat = new THREE.Quaternion();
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
                obj: child,
                vel,
                angVel,
                life: 3.0 + Math.random() * 1.0,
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
            this._orbGroup.rotation.y += delta * 2.8;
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
            const freq = (this.state === 'CHASE' || this.state === 'ATTACK') ? 6.5 : 1.5;
            const amp = (this.state === 'CHASE' || this.state === 'ATTACK') ? 0.45 : 0.08;
            const swing = Math.sin(t * freq) * amp;
            this._armLPivot.rotation.x = swing;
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
        this._exploded = false;
        this._wasKilled = false;

        // Reconstruir modelo (as peças foram removidas do root durante a explosão)
        if (this.model) {
            this.container.remove(this.model);
            this.model = null;
        }
        this._buildModel();

        super.reset();             // repõe posição, visibilidade, estado, health=100
        this.health = 110;         // repor HP customizado (super.reset() volta a 100)
        this.container.scale.setScalar(1);
        if (this.model) this.model.rotation.z = 0;
    }
}
