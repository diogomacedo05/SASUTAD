/**
 * props/rpg_model.js — Modelo 3D do lança-mísseis sci-fi (construído com primitivas Three.js).
 *
 * ── REQUISITO 1: Construção de objetos 3D com primitivas básicas ─────────────
 *   Utiliza APENAS materiais nativos (MeshStandardMaterial) sem texturas externas.
 *   Todas as geometrias são primitivas Three.js:
 *     CylinderGeometry × 4  → corpo, tampa, anel exterior (boca), parafusos
 *     BoxGeometry      × 3  → calha superior, punho, ventilações laterais
 *     TorusGeometry    × 2  → anel da boca, anel brilhante
 *     SphereGeometry   × 1  → esfera de plasma (emissiva)
 *
 * Usado em dois contextos:
 *   - Pickup no mapa (world_level1.js) — posicionado no mundo
 *   - Modelo de câmara em 1ª pessoa (app.js / deathmatch) — adicionado à câmara
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  COMO ALTERAR PARA APRESENTAÇÃO
 * ─────────────────────────────────────────────────────────────────────────────
 *  COR   → mudar o valor hexadecimal em  color: 0xRRGGBB
 *           Ex: 0x888888 = cinzento | 0xff0000 = vermelho | 0x00ff00 = verde
 *
 *  BRILHO → mudar emissiveIntensity (0 = sem brilho, valores altos = muito brilhante)
 *           e emissive: new THREE.Color(0xRRGGBB) para a cor do brilho
 *
 *  TAMANHO das peças:
 *   CylinderGeometry(raioTopo, raioBase, altura, nrFaces)
 *   BoxGeometry(largura, altura, profundidade)
 *   TorusGeometry(raio, espessura, nrSegmentos, nrFaces)
 *   SphereGeometry(raio, nrLargura, nrAltura)
 *
 *  POSIÇÃO → position.set(x, y, z)   (z positivo = frente do cano)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three';

export function createRPGModel() {
    const g = new THREE.Group();

    // ── MATERIAIS ─────────────────────────────────────────────────────────────
    // Para mudar a cor de cada parte, alterar o valor em color: 0xRRGGBB

    const matBody = new THREE.MeshStandardMaterial({
        color: 0x888888,   // COR DO CORPO PRINCIPAL  ← alterar aqui (cinzento)
        metalness: 0.7,    // quanto brilha como metal (0 = plástico, 1 = espelho)
        roughness: 0.3,    // rugosidade (0 = liso brilhante, 1 = fosco)
    });

    const matDark = new THREE.MeshStandardMaterial({
        color: 0x444444,   // COR DAS PEÇAS ESCURAS (calha, punho, anel)  ← alterar aqui
        metalness: 0.8,
        roughness: 0.2,
    });

    const matOrange = new THREE.MeshStandardMaterial({
        color: 0xff5500,   // COR DOS DETALHES LARANJA (parafusos, ventilação)  ← alterar aqui
        metalness: 0.3,
        roughness: 0.5,
    });

    const matEnergy = new THREE.MeshStandardMaterial({
        color:             0xff8800,                    // cor da esfera de plasma  ← alterar aqui
        emissive:          new THREE.Color(0xff6600),   // cor do brilho emissivo   ← alterar aqui
        emissiveIntensity: 3.0,   // INTENSIDADE DO BRILHO DA ESFERA  ← aumentar/diminuir
        roughness: 0.0,
        metalness: 0.0,
    });

    const matGlow = new THREE.MeshStandardMaterial({
        color:             0xffaa00,                    // cor do anel brilhante    ← alterar aqui
        emissive:          new THREE.Color(0xff5500),   // cor do brilho do anel    ← alterar aqui
        emissiveIntensity: 2.0,   // INTENSIDADE DO BRILHO DO ANEL  ← aumentar/diminuir
        transparent: true,
        opacity: 0.7,   // transparência (0 = invisível, 1 = sólido)
    });

    // ── GEOMETRIAS (TAMANHOS) ─────────────────────────────────────────────────
    // Cada comentário indica qual parâmetro controla o tamanho de cada dimensão

    // CORPO PRINCIPAL — tubo central do lança-mísseis
    // CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(
            0.22,  // raio do topo   ← aumentar = tubo mais largo
            0.22,  // raio da base   ← igual = tubo reto (se diferente = cónico)
            1.4,   // COMPRIMENTO DO CANO  ← alterar para cano mais curto/comprido
            8      // nr de faces (6=hexagonal, 12=mais redondo)
        ),
        matBody
    );
    body.rotation.x = Math.PI / 2; // roda 90° para ficar horizontal (não alterar)
    g.add(body);

    // TAMPA TRASEIRA — cápsula no fim do cano
    // CylinderGeometry(raioTopo, raioBase, altura, nrFaces)
    const capBack = new THREE.Mesh(
        new THREE.CylinderGeometry(
            0.22,  // raio topo
            0.18,  // raio base ← mais pequeno = tampão cónico
            0.18,  // COMPRIMENTO DA TAMPA  ← alterar aqui
            8
        ),
        matDark
    );
    capBack.rotation.x = Math.PI / 2;
    capBack.position.z = -0.79; // POSIÇÃO Z: afastar do corpo = valor mais negativo
    g.add(capBack);

    // CALHA SUPERIOR — trilho por cima do cano
    // BoxGeometry(LARGURA, ALTURA, COMPRIMENTO)
    const rail = new THREE.Mesh(
        new THREE.BoxGeometry(
            0.12,  // LARGURA DA CALHA  ← alterar aqui
            0.10,  // ALTURA DA CALHA   ← alterar aqui
            1.2    // COMPRIMENTO DA CALHA  ← alterar aqui
        ),
        matDark
    );
    rail.position.set(0, 0.28, -0.1); // position.set(X, Y cima/baixo, Z frente/trás)
    g.add(rail);

    // PARAFUSOS LARANJA — dois detalhes cilíndricos na calha
    for (const pz of [-0.3, 0.3]) { // posição Z de cada parafuso (± 0.3)
        const bolt = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.04,  // raio do parafuso  ← aumentar = parafuso mais grosso
                0.04,
                0.12,  // ALTURA DO PARAFUSO  ← alterar aqui
                6
            ),
            matOrange
        );
        bolt.position.set(0, 0.34, pz);
        g.add(bolt);
    }

    // PUNHO / GRIP — pega inferior
    // BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
    const grip = new THREE.Mesh(
        new THREE.BoxGeometry(
            0.18,  // LARGURA DO PUNHO  ← alterar aqui
            0.38,  // ALTURA DO PUNHO   ← alterar aqui (mais alto = punho maior)
            0.28   // PROFUNDIDADE      ← alterar aqui
        ),
        matDark
    );
    grip.position.set(0, -0.34, -0.2); // Y negativo = abaixo do cano
    g.add(grip);

    // VENTILAÇÕES LATERAIS — duas caixas laranja nos lados
    for (const side of [-1, 1]) { // -1 = esquerda, 1 = direita
        const vent = new THREE.Mesh(
            new THREE.BoxGeometry(
                0.06,  // espessura da ventilação
                0.16,  // ALTURA DA VENTILAÇÃO  ← alterar aqui
                0.55   // COMPRIMENTO DA VENTILAÇÃO  ← alterar aqui
            ),
            matOrange
        );
        vent.position.set(side * 0.25, 0.05, 0.1); // side * 0.25 = distância ao centro
        g.add(vent);
    }

    // ANEL DA BOCA DO CANO — torus escuro exterior
    // TorusGeometry(RAIO, espessura, segmentos tubo, segmentos anel)
    const muzzleRing = new THREE.Mesh(
        new THREE.TorusGeometry(
            0.32,  // RAIO DO ANEL EXTERIOR  ← aumentar = boca mais larga
            0.07,  // espessura do anel
            8,
            20
        ),
        matDark
    );
    muzzleRing.rotation.x = Math.PI / 2;
    muzzleRing.position.z = 0.72; // posição Z: ponta do cano
    g.add(muzzleRing);

    // ANEL BRILHANTE — anel laranja/amarelo com transparência
    // TorusGeometry(RAIO, espessura, segmentos tubo, segmentos anel)
    const glowRing = new THREE.Mesh(
        new THREE.TorusGeometry(
            0.22,  // RAIO DO ANEL BRILHANTE  ← alterar aqui
            0.04,  // espessura do anel brilhante
            8,
            20
        ),
        matGlow
    );
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.z = 0.74;
    g.add(glowRing);

    // ESFERA DE PLASMA — orbe energético na ponta
    // SphereGeometry(RAIO, segmentosLargura, segmentosAltura)
    const plasma = new THREE.Mesh(
        new THREE.SphereGeometry(
            0.18,  // RAIO DA ESFERA DE PLASMA  ← aumentar = orbe maior
            14,    // suavidade horizontal (mais = mais redondo)
            14     // suavidade vertical
        ),
        matEnergy
    );
    plasma.position.z = 0.72; // mesma posição Z que os anéis
    g.add(plasma);

    return g;
}
