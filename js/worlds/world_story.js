import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';

/**
 * Constrói a Sala 1 + Corredor + Sala 2 (Modo História - Nível 1).
 * Retorna { worldGroup, colliders, portas, tetos, torchLights, objetosAnimados, layout }
 */
export function buildStoryMap(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'StoryMap';
    const colliders = [];
    const torchLights = [];
    const tetos = [];
    const _propLoader = new GLTFLoader(); // declarado aqui para ser acessível a toda a função

    const textureLoader = new THREE.TextureLoader();
    function loadRetroTexture(path, rx = 1, ry = 1) {
        const tex = textureLoader.load(path);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(rx, ry);
        tex.magFilter = THREE.NearestFilter;
        return tex;
    }

    const texWall = loadRetroTexture('./Images/wall_stone.png', 2, 1);
    // Textura dedicada para pilares (evita clone antes do load -> warning 'no image data found')
    const texPillar = loadRetroTexture('./Images/wall_stone.png', 3, 4);
    const texFloor = loadRetroTexture('./Images/floor.png', 4, 4);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);
    const texDoor = loadRetroTexture('./Images/porta.svg', 1, 1);

    const matFloor = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });
    const matCorridorWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matDoor = new THREE.MeshStandardMaterial({ map: texDoor, color: 0xffffff, roughness: 0.8, metalness: 0.2 });

    function createWall(w, h, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = mesh.castShadow = true;
        return mesh;
    }
    function addWall(w, h, d, x, y, z, mat) {
        const wall = createWall(w, h, d, x, y, z, mat);
        worldGroup.add(wall); colliders.push(wall);
    }
    function createFloor(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        colliders.push(mesh); // Necessário para o raycaster de chão
        return mesh;
    }
    function createCeiling(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), mat);
        mesh.position.set(x, y + 0.125, z); // face inferior fica exatamente em y
        mesh.receiveShadow = true;
        mesh.userData.skipGroundRay = true;
        tetos.push(mesh); colliders.push(mesh);
        return mesh;
    }
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
        const group = new THREE.Group();
        const matSupport = new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 });
        const matIron = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });
        const matCup = new THREE.MeshStandardMaterial({ map: texWall, color: 0x4a3010, roughness: 0.8 });
        const matFlame = new THREE.MeshStandardMaterial({ color: lightColor, emissive: new THREE.Color(lightColor), emissiveIntensity: 1.5, roughness: 1.0, transparent: true, opacity: 0.9 });
        const matEmber = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(lightColor), emissiveIntensity: 2.0 });
        const support = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.5), matSupport); support.position.set(0, 0.2, 0.25); group.add(support);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6), matIron); stem.position.set(0, 0.3, 0.35); group.add(stem);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.18, 8), matCup); cup.position.set(0, 0.64, 0.35); group.add(cup);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 8), matIron); rim.position.set(0, 0.73, 0.35); rim.rotation.x = Math.PI / 2; group.add(rim);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame); flame.position.set(0, 0.92, 0.35); group.add(flame);
        const ember = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), matEmber); ember.position.set(0, 0.74, 0.35); group.add(ember);
        group.position.set(x, y, z); group.rotation.y = rotY; worldGroup.add(group); // Deve estar no worldGroup para ser removido no unload
        if (withLight) {
            const torchLight = new THREE.PointLight(lightColor, 2.0, 8);
            torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
            scene.add(torchLight);
            torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: ember });
        } else {
            // Visual flame/ember animation sem PointLight (economiza GPU)
            torchLights.push({ light: null, baseIntensity: 0, flameMesh: flame, emberMesh: ember });
        }
        return group;
    }
    function createPillar(x, z, roomHeight) {
        const group = new THREE.Group();
        const matPillar = new THREE.MeshStandardMaterial({ map: texPillar, roughness: 0.9 });
        const matCapital = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.5, 8), matCapital); base.position.y = 0.25; group.add(base);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, roomHeight - 0.6, 8), matPillar); shaft.position.y = roomHeight / 2 + 0.1; shaft.castShadow = shaft.receiveShadow = true; group.add(shaft);
        const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.52, 0.55, 8), matCapital); capital.position.y = roomHeight - 0.15; group.add(capital);
        group.position.set(x, 0, z);
        worldGroup.add(group); colliders.push(shaft);
        return group;
    }

    /**
     * Cria um pêndulo/lâmina oscilante — objeto 3D complexo com animação sinusoidal.
     * Estrutura hierárquica: pivotGroup (no teto) → anel + haste + nó + lâmina.
     * Materiais: metálico nativo (haste/anel/nó/gumes) + textura importada (faces planas da lâmina).
     * @param {number} cx      - X do ponto de pivot (teto)
     * @param {number} cz      - Z do ponto de pivot
     * @param {number} rodLen  - comprimento da haste (unidades)
     * @param {number} bladeW  - largura da lâmina (unidades)
     * @param {number} freq    - frequência de oscilação (rad/s)
     * @param {number} phase   - desfasamento inicial (rad) — evita sincronismo entre pêndulos
     */
    function createPendulum(cx, cz, rodLen, bladeW, freq, phase, amplitude = Math.PI / 9) {
        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(cx, roomHeight, cz); // pivot no teto

        // Textura de ferrugem dedicada ao pêndulo
        const texRust = loadRetroTexture('./Images/pendulum_metal_rust.png', 1, 1);
        // Material 1 — haste, anel, nó e flancos da lâmina (ferrugem + metalness)
        const matMetal = new THREE.MeshStandardMaterial({ map: texRust, color: 0xaaaaaa, metalness: 0.75, roughness: 0.55 });
        // Material 2 — gumes da lâmina (nativo, alta reflexão, toque emissivo vermelho)
        const matEdge = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 1.0, roughness: 0.03, emissive: new THREE.Color(0x330000), emissiveIntensity: 0.5 });
        // Material 3 — faces planas da lâmina (mesma ferrugem, repeat ajustado ao tamanho)
        const texRustBlade = loadRetroTexture('./Images/pendulum_metal_rust.png', 2, 1);
        const matFlat = new THREE.MeshStandardMaterial({ map: texRustBlade, color: 0xaaaaaa, metalness: 0.75, roughness: 0.55 });

        // Peça 1 — Anel de fixação ao teto (TorusGeometry)
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.048, 8, 14), matMetal);
        ring.rotation.x = Math.PI / 2;
        pivotGroup.add(ring);

        // Peça 2 — Haste cilíndrica (CylinderGeometry)
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, rodLen, 8), matMetal);
        rod.position.y = -rodLen / 2;
        rod.castShadow = true;
        pivotGroup.add(rod);

        // Peça 3 — Nó de ligação haste/lâmina (CylinderGeometry tronco-cónico)
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.09, 0.24, 8), matMetal);
        knob.position.y = -rodLen;
        pivotGroup.add(knob);

        // Peça 4 — Lâmina (BoxGeometry com 6 materiais distintos)
        //   X+/X- = gumes polidos (matEdge — nativo)
        //   Y+/Y- = faces planas com padrão gravado (matFlat — textura importada)
        //   Z+/Z- = flancos metálicos (matMetal — nativo)
        const blade = new THREE.Mesh(
            new THREE.BoxGeometry(bladeW, 0.07, 0.40),
            [matEdge, matEdge, matFlat, matFlat, matMetal, matMetal]
        );
        blade.position.y = -rodLen - 0.14;
        blade.castShadow = true;
        pivotGroup.add(blade);

        // Picos (ConeGeometry) ao longo da borda inferior da lâmina — apontam para baixo
        // Peça 5+ : aumenta complexidade visual e gameplay (toque = morte imediata)
        const matSpike = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1.0, roughness: 0.015 });
        const nSpikes = 5;
        for (let s = 0; s < nSpikes; s++) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.40, 6), matSpike);
            spike.position.set(
                -bladeW / 2 + (bladeW / (nSpikes - 1)) * s, // distribuídos ao longo da largura
                -rodLen - 0.14 - 0.20,                       // logo abaixo da lâmina
                0
            );
            spike.rotation.z = Math.PI; // apontar para baixo
            spike.castShadow = true;
            pivotGroup.add(spike);
        }

        worldGroup.add(pivotGroup);
        // Guardar freq, phase, amplitude e referência à lâmina para animação e colisão em app.js
        pivotGroup.userData = { freq, phase, amplitude, blade };
        return pivotGroup;
    }

    /**
     * Armadilha de picos no chão — jogador tem de saltar por cima.
     * 20 picos (ConeGeometry) dispostos em grelha 5×4 numa célula do labirinto.
     * Material: metálico nativo (picos) + textura importada (base) + anel decorativo nativo.
     * O dano é detetado em app.js: estaNoChao && dentro da zona → morte imediata.
     */
    function createFloorSpikeTrap(cx, cz) {
        const group = new THREE.Group();

        // Material da base — textura dedicada spike_trap.png
        const texSpikeTrap = loadRetroTexture('./Images/spike_trap.png', 1, 1);
        const matBase = new THREE.MeshStandardMaterial({ map: texSpikeTrap, color: 0xffffff, roughness: 0.85, metalness: 0.3 });
        // Material dos picos — metal nativo ultra-polido
        const matSpike = new THREE.MeshStandardMaterial({ color: 0xc0c0c0, metalness: 0.97, roughness: 0.03 });
        // Material do anel decorativo — metal escuro nativo
        const matRing = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.5, roughness: 0.5 });

        // Base metálica — largura reduzida para não clipar as paredes do corredor
        // (corredor tem 6u mas as paredes têm 1u de espessura: espaço interior = 5u)
        const base = new THREE.Mesh(new THREE.BoxGeometry(cell - 1.3, 0.12, cell - 0.1), matBase);
        base.position.set(cx, 0.06, cz);
        worldGroup.add(base);

        // Grelha de picos: 5 colunas × 4 linhas = 20 picos
        const cols = 5, rows = 4, spikeH = 1.15;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const px = cx - cell / 2 + (cell / (cols + 1)) * (c + 1);
                const pz = cz - cell / 2 + (cell / (rows + 1)) * (r + 1);

                // Pico principal (ConeGeometry — metal nativo)
                const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, spikeH, 6), matSpike);
                spike.position.set(px, spikeH / 2, pz);
                spike.castShadow = true;
                group.add(spike);

                // Anel decorativo na base do pico (TorusGeometry — nativo escuro)
                const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 8), matRing);
                ring.rotation.x = Math.PI / 2;
                ring.position.set(px, 0.13, pz);
                group.add(ring);
            }
        }

        worldGroup.add(group);

        // Zona de dano em XZ — estreitada em X para respeitar as paredes do corredor (interior 5u)
        return {
            minX: cx - cell / 2 + 0.7, maxX: cx + cell / 2 - 0.7,
            minZ: cz - cell / 2 + 0.2, maxZ: cz + cell / 2 - 0.2
        };
    }

    // ---- Layout ----
    const roomHeight = 7;
    const room1W = 40, room1D = 40, room1X = 0, room1Z = 0;
    worldGroup.add(createFloor(room1W, room1D, room1X, 0, room1Z, matFloor));
    worldGroup.add(createCeiling(room1W, room1D, room1X, roomHeight, room1Z, matCeiling));
    addWall(room1W, roomHeight, 1, room1X, roomHeight / 2, room1Z - room1D / 2, matWall);
    addWall(1, roomHeight, room1D, room1X - room1W / 2, roomHeight / 2, room1Z, matWall);
    addWall(1, roomHeight, room1D, room1X + room1W / 2, roomHeight / 2, room1Z, matWall);

    // Declarar corridorW aqui para estar disponível na parede sul (antes estava depois dos pilares — TDZ)
    const corridorW = 6, corridorD = 15;

    // Parede sul de room1: gap = corridorW (6u) para alinhar com o corredor
    // (antes era 4u, o que bloqueava inimigos na entrada do corredor)
    const r1SideW = room1W / 2 - corridorW / 2; // 17u cada segmento
    addWall(r1SideW, roomHeight, 1, room1X - corridorW / 2 - r1SideW / 2, roomHeight / 2, room1Z + room1D / 2, matWall);
    addWall(r1SideW, roomHeight, 1, room1X + corridorW / 2 + r1SideW / 2, roomHeight / 2, room1Z + room1D / 2, matWall);

    createPillar(-10, -8, roomHeight);
    createPillar(10, -8, roomHeight);
    createPillar(-10, 8, roomHeight);
    createPillar(10, 8, roomHeight);

    const corridorX = room1X, corridorZ = room1Z + room1D / 2 + corridorD / 2;
    worldGroup.add(createFloor(corridorW, corridorD, corridorX, 0, corridorZ, matFloor));
    worldGroup.add(createCeiling(corridorW, corridorD, corridorX, roomHeight, corridorZ, matCeiling));
    addWall(1, roomHeight, corridorD, corridorX - corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);
    addWall(1, roomHeight, corridorD, corridorX + corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);

    const room2W = 30, room2D = 20;
    const room2X = corridorX, room2Z = corridorZ + corridorD / 2 + room2D / 2;
    worldGroup.add(createFloor(room2W, room2D, room2X, 0, room2Z, matFloor));
    worldGroup.add(createCeiling(room2W, room2D, room2X, roomHeight, room2Z, matCeiling));
    // Parede Sul (frente) da Sala 2: deixar abertura para um novo corredor após os inimigos
    addWall((room2W - corridorW) / 2, roomHeight, 1,
        room2X - corridorW / 2 - (room2W - corridorW) / 4,
        roomHeight / 2,
        room2Z + room2D / 2,
        matWall
    );
    addWall((room2W - corridorW) / 2, roomHeight, 1,
        room2X + corridorW / 2 + (room2W - corridorW) / 4,
        roomHeight / 2,
        room2Z + room2D / 2,
        matWall
    );
    addWall(1, roomHeight, room2D, room2X - room2W / 2, roomHeight / 2, room2Z, matWall);
    addWall(1, roomHeight, room2D, room2X + room2W / 2, roomHeight / 2, room2Z, matWall);
    addWall((room2W - corridorW) / 2, roomHeight, 1, room2X - corridorW / 2 - (room2W - corridorW) / 4, roomHeight / 2, room2Z - room2D / 2, matWall);
    addWall((room2W - corridorW) / 2, roomHeight, 1, room2X + corridorW / 2 + (room2W - corridorW) / 4, roomHeight / 2, room2Z - room2D / 2, matWall);

    // --- LABIRINTO (corredor com curvas) APÓS A SALA 2 ---
    // Grid simples: cada célula é um quadrado corridorW x corridorW.
    // Paredes são colocadas automaticamente nas bordas sem vizinho.
    const cell = corridorW;
    const wallT = 1;
    const entryI = 0;
    const entryJ = 0;
    const startX = corridorX;
    const startZ = room2Z + room2D / 2; // borda sul da Sala 2

    const cells = [];
    const cellSet = new Set();
    function key(i, j) { return `${i},${j}`; }
    function addCell(i, j) {
        const k = key(i, j);
        if (cellSet.has(k)) return;
        cellSet.add(k);
        cells.push({ i, j });
    }

    // Caminho principal (zig-zag) — longo o suficiente para sentir “labirinto”
    // Começa logo após a abertura da Sala 2.
    addCell(0, 0);
    addCell(0, 1);
    addCell(0, 2);
    addCell(0, 3);
    addCell(1, 3);
    addCell(2, 3);
    addCell(2, 4);
    addCell(2, 5);
    addCell(1, 5);
    addCell(0, 5);
    addCell(0, 6);
    addCell(0, 7);
    addCell(1, 7);
    addCell(2, 7);
    addCell(2, 8);
    addCell(2, 9);
    addCell(1, 9);
    addCell(0, 9);
    addCell(0, 10);
    addCell(0, 11);

    // Pequenos becos sem saída (para dar sensação de labirinto)
    addCell(3, 3);
    addCell(3, 4);
    addCell(1, 1);

    // Saída para a salinha: última célula do caminho principal
    const exitI = 0;
    const exitJ = 11;

    function cellToWorld(i, j) {
        return {
            x: startX + i * cell,
            z: startZ + cell / 2 + j * cell,
        };
    }

    // Piso e teto de cada célula do labirinto
    for (const c of cells) {
        const p = cellToWorld(c.i, c.j);
        worldGroup.add(createFloor(cell, cell, p.x, 0, p.z, matFloor));
        worldGroup.add(createCeiling(cell, cell, p.x, roomHeight, p.z, matCeiling));
    }

    // Paredes por borda (se não houver vizinho)
    for (const c of cells) {
        const p = cellToWorld(c.i, c.j);
        const hasN = cellSet.has(key(c.i, c.j - 1));
        const hasS = cellSet.has(key(c.i, c.j + 1));
        const hasW = cellSet.has(key(c.i - 1, c.j));
        const hasE = cellSet.has(key(c.i + 1, c.j));

        // Norte (entrada): deixa aberto para ligar à Sala 2
        if (!(c.i === entryI && c.j === entryJ) && !hasN) {
            addWall(cell, roomHeight, wallT, p.x, roomHeight / 2, p.z - cell / 2, matCorridorWall);
        }
        // Sul (saída): deixa aberto para ligar à salinha
        if (!(c.i === exitI && c.j === exitJ) && !hasS) {
            addWall(cell, roomHeight, wallT, p.x, roomHeight / 2, p.z + cell / 2, matCorridorWall);
        }
        if (!hasW) {
            addWall(wallT, roomHeight, cell, p.x - cell / 2, roomHeight / 2, p.z, matCorridorWall);
        }
        if (!hasE) {
            addWall(wallT, roomHeight, cell, p.x + cell / 2, roomHeight / 2, p.z, matCorridorWall);
        }
    }

    // Armadilha 1 — Pêndulo na célula (0,1): balanço frente/trás, jogador tem de esperar
    const pendulums = [];
    const cp1 = cellToWorld(0, 1);
    pendulums.push(createPendulum(cp1.x, cp1.z, roomHeight - 2.5, 4.2, 1.4, 0.0, Math.PI / 2.8));

    // Armadilha 2 — Picos no chão na célula (0,6): jogador tem de saltar por cima
    const spikeTrapZones = [];
    const cp6 = cellToWorld(0, 6);
    spikeTrapZones.push(createFloorSpikeTrap(cp6.x, cp6.z));

    // --- SALINHA NO FIM DO LABIRINTO + ELEVADOR + 2º ANDAR ---
    const endP = cellToWorld(exitI, exitJ);
    const room3W = 18;
    const room3D = 14;
    const room3X = endP.x;
    const room3Z = endP.z + cell / 2 + room3D / 2;

    worldGroup.add(createFloor(room3W, room3D, room3X, 0, room3Z, matFloor));

    // Parede Norte (entrada): laterais deixando abertura do corredor
    const segW = (room3W - cell) / 2;
    addWall(segW, roomHeight, wallT, room3X - cell / 2 - segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);
    addWall(segW, roomHeight, wallT, room3X + cell / 2 + segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);

    // Paredes laterais e fundo
    addWall(wallT, roomHeight, room3D, room3X - room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(wallT, roomHeight, room3D, room3X + room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(room3W, roomHeight, wallT, room3X, roomHeight / 2, room3Z + room3D / 2, matWall);

    // Elevador centrado no fundo da salinha
    const elevX = room3X;
    const elevZ = room3Z + 2;     // 2 unidades para o fundo (dentro da salinha)
    const elevPlatformSize = 5;
    const elevGroundY = 0.15;
    const elevTopY = roomHeight + 0.15;
    const shaftR = 3;             // metade do shaft (6×6)

    // Teto da salinha em 4 painéis (buraco 6×6 para o shaft do elevador)
    // Estes painéis servem também como piso do 2º andar (DoubleSide + collider)
    const shaftNorthZ = elevZ - shaftR; // 133
    const shaftSouthZ = elevZ + shaftR; // 139
    const room3North = room3Z - room3D / 2; // 127
    const room3South = room3Z + room3D / 2; // 141
    const panNorth = shaftNorthZ - room3North; // 6
    const panSouth = room3South - shaftSouthZ; // 2
    const panSide = (room3W - shaftR * 2) / 2; // 6

    function addDualPanel(w, d, x, y, z) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), matCeiling);
        m.rotation.x = -Math.PI / 2; // face para cima (andável) e DoubleSide visível de baixo
        m.position.set(x, y, z);
        m.receiveShadow = true;
        worldGroup.add(m);
        colliders.push(m); // terra para jogador no 2º andar, ignorado por quem está no 1º (y=7 está acima)
    }

    addDualPanel(panSide, room3D, room3X - shaftR - panSide / 2, roomHeight, room3Z); // oeste
    addDualPanel(panSide, room3D, room3X + shaftR + panSide / 2, roomHeight, room3Z); // este
    addDualPanel(shaftR * 2, panNorth, room3X, roomHeight, room3North + panNorth / 2); // norte
    if (panSouth > 0) addDualPanel(shaftR * 2, panSouth, room3X, roomHeight, shaftSouthZ + panSouth / 2); // sul

    // Plataforma do elevador
    const matElev = new THREE.MeshStandardMaterial({ color: 0x445566, metalness: 0.8, roughness: 0.3 });
    const matElevStripe = new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: new THREE.Color(0xff8800), emissiveIntensity: 1.0 });

    const elevPlatform = new THREE.Mesh(
        new THREE.BoxGeometry(elevPlatformSize, 0.3, elevPlatformSize),
        matElev
    );
    elevPlatform.position.set(elevX, elevGroundY, elevZ);
    elevPlatform.castShadow = true;
    elevPlatform.receiveShadow = true;
    elevPlatform.userData = {
        isElevator: true,
        isUp: false,
        groundY: elevGroundY,
        topY: elevTopY,
        animSpeed: 1.5,
        interactDistance: 3.5
    };
    worldGroup.add(elevPlatform);
    colliders.push(elevPlatform);

    // Riscas amarelas na plataforma
    for (const sz of [-1.5, 0, 1.5]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(elevPlatformSize, 0.01, 0.25), matElevStripe);
        stripe.position.set(0, 0.16, sz);
        elevPlatform.add(stripe);
    }

    // Botão luminoso na parede oeste da salinha
    const matBtn = new THREE.MeshStandardMaterial({ color: 0x00ee44, emissive: new THREE.Color(0x00cc33), emissiveIntensity: 2.5 });
    const btnMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.15), matBtn);
    btnMesh.position.set(room3X - room3W / 2 + 0.15, 1.5, elevZ);
    worldGroup.add(btnMesh);

    // Luz azul no shaft
    const elevLight = new THREE.PointLight(0x4488ff, 1.5, 12);
    elevLight.position.set(elevX, 4, elevZ);
    worldGroup.add(elevLight);

    // --- 2º ANDAR (acima da salinha) ---
    const floor2H = 11;
    const floor2CeilY = roomHeight + floor2H;
    const f2wallCY = roomHeight + floor2H / 2;

    worldGroup.add(createCeiling(room3W, room3D, room3X, floor2CeilY, room3Z, matCeiling));

    // Paredes do 2º andar — parede sul tem abertura para o corredor do boss (largura bcW=6)
    const bcW = 6;
    addWall(room3W, floor2H, 1, room3X, f2wallCY, room3Z - room3D / 2, matWall); // norte
    addWall((room3W - bcW) / 2, floor2H, 1,
        room3X - bcW / 2 - (room3W - bcW) / 4, f2wallCY, room3Z + room3D / 2, matWall); // sul-oeste
    addWall((room3W - bcW) / 2, floor2H, 1,
        room3X + bcW / 2 + (room3W - bcW) / 4, f2wallCY, room3Z + room3D / 2, matWall); // sul-este
    addWall(1, floor2H, room3D, room3X - room3W / 2, f2wallCY, room3Z, matWall); // oeste
    addWall(1, floor2H, room3D, room3X + room3W / 2, f2wallCY, room3Z, matWall); // este

    // Tochas no 2º andar (1 com luz, 1 só visual)
    createWallTorch(room3X - room3W / 2 + 0.2, roomHeight + 3.5, room3Z, Math.PI / 2);
    createWallTorch(room3X + room3W / 2 - 0.2, roomHeight + 3.5, room3Z, -Math.PI / 2, 0xff8833, false);

    // --- CORREDOR DO 2º ANDAR → ARENA DO BOSS ---
    const bcD = 10;
    const bcX = room3X;
    const bcZn = room3Z + room3D / 2;       // z onde começa o corredor (=141)
    const bcCZ = bcZn + bcD / 2;            // centro do corredor (=146)
    const bcEndZ = bcZn + bcD;                // fim do corredor (=151)

    // Piso do corredor do boss — usa matFloor (textura de chão) para não parecer uma slab de teto
    const bcFloor = new THREE.Mesh(new THREE.PlaneGeometry(bcW, bcD), matFloor);
    bcFloor.rotation.x = -Math.PI / 2;
    bcFloor.position.set(bcX, roomHeight, bcCZ);
    bcFloor.receiveShadow = true;
    worldGroup.add(bcFloor);
    colliders.push(bcFloor);

    worldGroup.add(createCeiling(bcW, bcD, bcX, roomHeight + floor2H, bcCZ, matCeiling));
    addWall(1, floor2H, bcD, bcX - bcW / 2, f2wallCY, bcCZ, matWall); // parede oeste
    addWall(1, floor2H, bcD, bcX + bcW / 2, f2wallCY, bcCZ, matWall); // parede este
    // Parede norte do corredor já é a parede sul da sala (com abertura) — nada a adicionar
    // Parede sul do corredor será a entrada da arena (com porta do boss)

    // Tocha no corredor (com luz)
    createWallTorch(bcX - bcW / 2 + 0.2, roomHeight + 3.0, bcCZ, Math.PI / 2, 0xff8833, true);

    // --- ARENA DO BOSS ---
    const baW = 54, baD = 54;
    const baX = bcX;
    const baCZ = bcEndZ + baD / 2;            // centro da arena (=163)

    // Piso da arena do boss — textura de terra
    const texTerra = loadRetroTexture('./Images/terra.png', 6, 6);
    const matTerra = new THREE.MeshStandardMaterial({ map: texTerra, roughness: 0.95, metalness: 0.0 });
    const baFloor = new THREE.Mesh(new THREE.PlaneGeometry(baW, baD), matTerra);
    baFloor.rotation.x = -Math.PI / 2;
    baFloor.position.set(baX, roomHeight, baCZ);
    baFloor.receiveShadow = true;
    worldGroup.add(baFloor);
    colliders.push(baFloor);

    worldGroup.add(createCeiling(baW, baD, baX, roomHeight + floor2H, baCZ, matCeiling));

    // Parede norte da arena — abertura de bcW para o corredor
    addWall((baW - bcW) / 2, floor2H, 1,
        baX - bcW / 2 - (baW - bcW) / 4, f2wallCY, bcEndZ, matWall);
    addWall((baW - bcW) / 2, floor2H, 1,
        baX + bcW / 2 + (baW - bcW) / 4, f2wallCY, bcEndZ, matWall);
    // Outras 3 paredes fechadas
    addWall(baW, floor2H, 1, baX, f2wallCY, baCZ + baD / 2, matWall); // sul
    addWall(1, floor2H, baD, baX - baW / 2, f2wallCY, baCZ, matWall); // oeste
    addWall(1, floor2H, baD, baX + baW / 2, f2wallCY, baCZ, matWall); // este

    // Tochas na arena do boss — cor VERMELHA para diferenciar visualmente do deathmatch (azul)
    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ - baD / 4, Math.PI / 2, 0xdd1100);        // oeste-norte — vermelho com luz
    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ + baD / 4, Math.PI / 2, 0xdd1100, false); // oeste-sul   — vermelho sem luz
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ - baD / 4, -Math.PI / 2, 0xdd1100, false); // este-norte  — vermelho sem luz
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ + baD / 4, -Math.PI / 2, 0xdd1100);        // este-sul    — vermelho com luz

    // Luz ambiente vermelha — atmosfera sombria de boss, diferente do azul do deathmatch
    const bossAtmLight = new THREE.PointLight(0x550000, 1.8, 60);
    bossAtmLight.position.set(baX, roomHeight + 4, baCZ);
    scene.add(bossAtmLight);
    torchLights.push({ light: bossAtmLight, baseIntensity: 1.8, flameMesh: null, emberMesh: null });

    // Porta do boss (na entrada da arena, ao nível do 2º andar)
    const bossDoorH = floor2H;
    const bossDoor = new THREE.Mesh(
        new THREE.BoxGeometry(bcW - 0.25, bossDoorH, 0.35),
        matDoor
    );
    bossDoor.position.set(bcX, roomHeight + bossDoorH / 2, bcEndZ);
    bossDoor.castShadow = bossDoor.receiveShadow = true;
    bossDoor.userData = {
        isDoor: true,
        isBossDoor: true,
        isOpen: false,
        closedY: roomHeight + bossDoorH / 2,
        openY: roomHeight + bossDoorH + bossDoorH / 2 + 0.2,
        animSpeed: 3.0,
        interactDistance: 4.0,
        // Coordenadas para deteção da arena (usadas em app.js para ativar boss)
        arenaCenter: new THREE.Vector3(baX, roomHeight + 1.5, baCZ)
    };
    worldGroup.add(bossDoor);
    colliders.push(bossDoor);

    // ── NÍVEL 2 — ARENA QUAKE ────────────────────────────────────────────────────
    // Arena compacta estilo Quake: pit de lava central, pilares, plataformas elevadas.
    // Parede norte: gap de stairW para escadaria secreta subterrânea.
    // Parede sul: gap de spawnGapW para ligar à sala de spawn inicial do jogador.
    const l2W = 48, l2D = 48, l2H = 10;
    const l2X = 140, l2Z = 0;

    // Constantes da escadaria (declaradas aqui para reutilizar nos cálculos das paredes)
    const stairW = 6;   // largura da entrada/escadaria secreta
    const stairX = l2X; // centro X da escadaria (centrada no nível 2)
    const numSteps = 4;
    const stepD = 3;   // profundidade de cada degrau (horizontal)
    const stepH = 2;   // altura de cada degrau (vertical)
    const stairHW = stairW / 2;
    const stairTotalD = stepD * numSteps;  // 12u total
    const secFloorY = -(stepH * numSteps); // y=-8 (chão da sala subterrânea)

    // Sala de spawn inicial: câmara pequena a sul da arena
    // O jogador começa aqui, separado dos inimigos, e avança para a arena
    const spawnGapW = 4;   // largura da abertura sul (liga spawn room → arena)
    const spRoomW = 10;  // largura da sala de spawn
    const spRoomD = 10;  // profundidade da sala de spawn
    const spRoomX = l2X;
    const spRoomZ = l2Z + l2D / 2 + spRoomD / 2; // centro: sul da arena

    // Chão e teto da arena
    worldGroup.add(createFloor(l2W, l2D, l2X, 0, l2Z, matFloor));
    worldGroup.add(createCeiling(l2W, l2D, l2X, l2H, l2Z, matCeiling));

    // ── Porta-chave do nível 2 ────────────────────────────────────────────────────
    // A parede norte tem um gap de 4u ao centro para a porta-chave.
    // A porta desliza para cima quando o jogador usa a chave (rust_key_level2.glb).
    const keyDoorW = 4;
    const northWallZ = l2Z - l2D / 2; // z = -24

    // Paredes da arena:
    //   Norte — DIVIDIDA: dois segmentos com gap para a porta-chave
    //   Sul   — gap de spawnGapW centrado em l2X (abertura para sala de spawn)
    const northSegW = (l2W - keyDoorW) / 2; // 22u cada lado
    addWall(northSegW, l2H, 1,
        l2X - keyDoorW / 2 - northSegW / 2, l2H / 2, northWallZ, matWall); // norte-oeste
    addWall(northSegW, l2H, 1,
        l2X + keyDoorW / 2 + northSegW / 2, l2H / 2, northWallZ, matWall); // norte-este

    // Porta-chave — material metálico escuro com fresta emissiva laranja
    const matKeyDoor = new THREE.MeshStandardMaterial({
        color: 0x2a1800, metalness: 0.88, roughness: 0.25,
        emissive: new THREE.Color(0x5a2500), emissiveIntensity: 0.5
    });
    const keyDoor = new THREE.Mesh(
        new THREE.BoxGeometry(keyDoorW, l2H, 0.45), matKeyDoor
    );
    keyDoor.position.set(l2X, l2H / 2, northWallZ);
    keyDoor.castShadow = keyDoor.receiveShadow = true;
    keyDoor.userData = {
        isOpen: false,
        openY: l2H * 1.8,   // desliza para acima da parede
        closedY: l2H / 2,
        animSpeed: 3,
        locked: true,        // só abre com a chave — não responde ao E
        doorType: 'key',
    };
    worldGroup.add(keyDoor);
    colliders.push(keyDoor);
    addWall((l2W - spawnGapW) / 2, l2H, 1,
        l2X - spawnGapW / 2 - (l2W - spawnGapW) / 4, l2H / 2, l2Z + l2D / 2, matWall); // sul-oeste
    addWall((l2W - spawnGapW) / 2, l2H, 1,
        l2X + spawnGapW / 2 + (l2W - spawnGapW) / 4, l2H / 2, l2Z + l2D / 2, matWall); // sul-este
    addWall(1, l2H, l2D, l2X - l2W / 2, l2H / 2, l2Z, matWall); // oeste
    addWall(1, l2H, l2D, l2X + l2W / 2, l2H / 2, l2Z, matWall); // este

    // Sala de spawn: paredes oeste, este, sul + chão + teto
    // A parede norte já existe (sul da arena, com gap de spawnGapW)
    worldGroup.add(createFloor(spRoomW, spRoomD, spRoomX, 0, spRoomZ, matFloor));
    worldGroup.add(createCeiling(spRoomW, spRoomD, spRoomX, l2H, spRoomZ, matCeiling));
    addWall(0.5, l2H, spRoomD, spRoomX - spRoomW / 2, l2H / 2, spRoomZ, matWall); // oeste
    addWall(0.5, l2H, spRoomD, spRoomX + spRoomW / 2, l2H / 2, spRoomZ, matWall); // este
    addWall(spRoomW, l2H, 0.5, spRoomX, l2H / 2, spRoomZ + spRoomD / 2, matWall); // sul (fundo)
    // Tocha de orientação dentro da sala de spawn (sem PointLight — arenaLight cobre)
    createWallTorch(spRoomX, 5.0, spRoomZ + spRoomD / 2 - 0.2, Math.PI, 0xff2200, false);

    // Hitbox invisível sobre a tocha da spawn room — detetada por raycast de disparo
    // Quando o jogador dispara nela, é teleportado para a sala backrooms subterrânea.
    const torchTriggerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 2.5, 1.5),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    torchTriggerMesh.position.set(spRoomX, 5.0, spRoomZ + spRoomD / 2 - 0.4);
    worldGroup.add(torchTriggerMesh); // NÃO adicionado a colliders — só para raycast dedicado

    // Plataformas de canto — encostadas às paredes da arena (±18 do centro em vez de ±17)
    // Inimigos ficam em cima e disparam de cima para baixo sobre o jogador
    // Textura dedicada para as faces visíveis das plataformas
    const texPlatWall = loadRetroTexture('./Images/muroennimigosadisparar.png', 2, 1);
    const matPlatform = new THREE.MeshStandardMaterial({
        map: texPlatWall, color: 0xffffff, roughness: 0.85, metalness: 0.1
    });
    const cPlatW = 12, cPlatD = 12, cPlatH = 3;
    for (const [px, pz] of [
        [l2X - 18, l2Z - 18],  // noroeste — encostado às paredes oeste e norte
        [l2X + 18, l2Z - 18],  // nordeste — encostado às paredes este e norte
        [l2X - 18, l2Z + 18],  // sudoeste — encostado às paredes oeste e sul
        [l2X + 18, l2Z + 18],  // sudeste — encostado às paredes este e sul
    ]) {
        // Plano de chão ligeiramente acima (cPlatH + 0.01) para evitar z-fighting
        // com a face superior do box (que está exatamente em y=cPlatH)
        const ps = createFloor(cPlatW, cPlatD, px, cPlatH + 0.01, pz, matFloor);
        worldGroup.add(ps); colliders.push(ps);
        const pb = new THREE.Mesh(new THREE.BoxGeometry(cPlatW, cPlatH, cPlatD), matPlatform);
        pb.position.set(px, cPlatH / 2, pz);
        pb.castShadow = pb.receiveShadow = true;
        worldGroup.add(pb); colliders.push(pb);
    }

    // ── SALA DE EXTENSÃO — PARKOUR DE LAVA ────────────────────────────────────────
    // Acedida após apanhar a chave e abrir a porta norte da arena.
    // Sem inimigos — chão de lava animado com plataformas de pedra para atravessar.
    const extD = 60;  // Expandido de 40 para 60 — corredor muito mais longo
    const extZ = northWallZ - extD / 2;   // centro z = -54
    const extN = northWallZ - extD;       // parede norte z = -84

    // Textura de lava (UV scrolled in app.js game loop)
    const texLava = textureLoader.load('./Images/floor_lava.png');
    texLava.wrapS = texLava.wrapT = THREE.RepeatWrapping;
    texLava.repeat.set(8, 8);
    texLava.magFilter = THREE.NearestFilter;
    const matLava = new THREE.MeshStandardMaterial({
        map: texLava,
        color: 0xffffff,
        emissive: new THREE.Color(0xff2200),
        emissiveIntensity: 0.45,
        roughness: 0.8,
        metalness: 0.0,
    });

    // Paredes oeste e este da extensão (full depth)
    addWall(1, l2H, extD, l2X - l2W / 2, l2H / 2, extZ, matWall); // oeste
    addWall(1, l2H, extD, l2X + l2W / 2, l2H / 2, extZ, matWall); // este

    // Parede norte da extensão — dividida com passagem central para a salinha
    const extPassW = 5;
    const extSegW = (l2W - extPassW) / 2; // ≈21.5u cada segmento
    addWall(extSegW, l2H, 1, l2X - extPassW / 2 - extSegW / 2, l2H / 2, extN, matWall); // esq
    addWall(extSegW, l2H, 1, l2X + extPassW / 2 + extSegW / 2, l2H / 2, extN, matWall); // dir

    // Teto da extensão
    worldGroup.add(createCeiling(l2W, extD, l2X, l2H, extZ, matCeiling));

    // Plataforma de entrada — fina pedra na entrada da porta-chave (keyDoorW=4, 2.5u fundo)
    const entryPadMesh = new THREE.Mesh(
        new THREE.BoxGeometry(keyDoorW, 0.15, 2.5),
        new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff })
    );
    entryPadMesh.position.set(l2X, 0.075, northWallZ - 1.25);
    entryPadMesh.receiveShadow = true;
    worldGroup.add(entryPadMesh); colliders.push(entryPadMesh);

    // Chão de lava — plano visual com tag isLava (dano em app.js via zona+altura)
    const lavaFloorMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(l2W, extD + 0.5),
        matLava
    );
    lavaFloorMesh.rotation.x = -Math.PI / 2;
    lavaFloorMesh.position.set(l2X, 0.02, extZ - 0.25);
    lavaFloorMesh.receiveShadow = true;
    lavaFloorMesh.userData.isLava = true;
    worldGroup.add(lavaFloorMesh);
    colliders.push(lavaFloorMesh); // necessário para o raycast de chão

    // ── Plataformas de parkour (pedra, em colliders, disposição em zig-zag) ──────
    const matStonePlat = new THREE.MeshStandardMaterial({
        map: texFloor, color: 0x888888, roughness: 0.95, metalness: 0.0
    });
    const pW = 4, pD = 3, pH = 1.2; // dimensões de cada plataforma
    for (const [px, pz] of [
        [l2X - 9, northWallZ - 5.0],   // P1 esquerda
        [l2X + 9, northWallZ - 9.5],   // P2 direita
        [l2X - 2, northWallZ - 14.0],   // P3 centro
        [l2X + 13, northWallZ - 17.5],   // P4 direita
        [l2X - 12, northWallZ - 21.0],   // P5 esquerda
        [l2X + 7, northWallZ - 25.0],   // P6 direita
        [l2X - 10, northWallZ - 29.5],   // P7 esquerda
        [l2X + 3, northWallZ - 33.5],   // P8 centro
        [l2X + 14, northWallZ - 37.5],   // P9 direita
        [l2X - 8, northWallZ - 41.5],   // P10 esquerda
        [l2X + 6, northWallZ - 45.5],   // P11 direita (nova)
        [l2X - 11, northWallZ - 49.5],   // P12 esquerda (nova)
        [l2X + 2, northWallZ - 53.5],   // P13 centro (nova)
        [l2X + 13, northWallZ - 57.5],   // P14 direita (nova)
    ]) {
        const pb = new THREE.Mesh(new THREE.BoxGeometry(pW, pH, pD), matStonePlat);
        pb.position.set(px, pH / 2, pz);
        pb.castShadow = pb.receiveShadow = true;
        worldGroup.add(pb); colliders.push(pb);
        // Plano de topo — o raycast de chão intersecta este plano para o jogador parar
        const pt = createFloor(pW, pD, px, pH + 0.01, pz, matFloor);
        worldGroup.add(pt); colliders.push(pt);
    }

    // ── Plataformas nas paredes laterais com pacote de vida ──────────────────────
    // 2 plataformas: uma na parede oeste, outra na parede este — elevadas e visíveis.
    // O jogador tem de saltar para lá para apanhar o kit de vida.
    const wallPlatW = 5, wallPlatD = 4, wallPlatH = 2.5; // mais elevadas que as normais
    const matWallPlat = new THREE.MeshStandardMaterial({
        map: texFloor, color: 0x777777, roughness: 0.9, metalness: 0.0
    });

    // Posições das plataformas de parede: a ~1/3 e ~2/3 do corredor
    const lavaHealthPickups = [];
    for (const [wpX, wpZ] of [
        [l2X - l2W / 2 + wallPlatW / 2 + 0.6, northWallZ - 22.0],  // parede oeste — 1/3
        [l2X + l2W / 2 - wallPlatW / 2 - 0.6, northWallZ - 46.0],  // parede este — 2/3
    ]) {
        // Bloco da plataforma (encostado à parede)
        const wpb = new THREE.Mesh(new THREE.BoxGeometry(wallPlatW, wallPlatH, wallPlatD), matWallPlat);
        wpb.position.set(wpX, wallPlatH / 2, wpZ);
        wpb.castShadow = wpb.receiveShadow = true;
        worldGroup.add(wpb); colliders.push(wpb);
        // Topo da plataforma (collider de chão para o jogador aterrar)
        const wpt = createFloor(wallPlatW, wallPlatD, wpX, wallPlatH + 0.01, wpZ, matFloor);
        worldGroup.add(wpt); colliders.push(wpt);

        // Brilho verde na borda da plataforma — indica item de cura
        const edgeMat = new THREE.MeshStandardMaterial({
            color: 0x00cc44, emissive: new THREE.Color(0x00aa22), emissiveIntensity: 1.2
        });
        const edgeGlow = new THREE.Mesh(new THREE.BoxGeometry(wallPlatW + 0.1, 0.08, wallPlatD + 0.1), edgeMat);
        edgeGlow.position.set(wpX, wallPlatH + 0.04, wpZ);
        worldGroup.add(edgeGlow);

        // Placeholder visível imediato (substituído pelo GLB assim que carregar)
        const placeholder = new THREE.Group();
        placeholder.position.set(wpX, wallPlatH + 0.05, wpZ);
        worldGroup.add(placeholder);
        const pickupEntry = { mesh: placeholder, active: true, respawnTimer: 0 };
        lavaHealthPickups.push(pickupEntry);

        // Carregar o medical_container.glb (mesmo modelo que os medkits do jogo)
        const _wpX = wpX, _wpZ = wpZ;
        _propLoader.load('./ObjetosExportados/medical_container.glb', (gltf) => {
            const mk = gltf.scene;
            mk.updateMatrixWorld(true);
            const mkBox  = new THREE.Box3().setFromObject(mk);
            const mkSize = mkBox.getSize(new THREE.Vector3());
            // Escalar para ~0.6u de altura (igual ao medkit do jogo)
            const mkScale = (mkSize.y > 0.001) ? (0.6 / mkSize.y) : 1.0;
            mk.scale.setScalar(mkScale);
            mk.updateMatrixWorld(true);
            const mkBox2 = new THREE.Box3().setFromObject(mk);
            // Assentar no topo da plataforma
            mk.position.set(_wpX, wallPlatH - mkBox2.min.y + 0.05, _wpZ);
            mk.traverse(child => {
                if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                    child.frustumCulled = false;
                }
            });
            worldGroup.add(mk);
            worldGroup.remove(placeholder); // remover placeholder
            pickupEntry.mesh = mk;          // actualizar referência
        }, undefined, err => console.warn('[world_story] medical_container.glb (lava platform):', err));

        // Luz verde suave sobre o kit de vida
        const hpLight = new THREE.PointLight(0x00ff44, 1.2, 7);
        hpLight.position.set(wpX, wallPlatH + 2, wpZ);
        scene.add(hpLight);
        torchLights.push({ light: hpLight, baseIntensity: 1.2, flameMesh: null, emberMesh: null });
    }

    // Plataforma de saída — mesmo padrão da entrada, junto à parede norte
    const exitPadMesh = new THREE.Mesh(
        new THREE.BoxGeometry(extPassW, 0.15, 2.5),
        new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff })
    );
    exitPadMesh.position.set(l2X, 0.075, extN + 1.25);
    exitPadMesh.receiveShadow = true;
    worldGroup.add(exitPadMesh); colliders.push(exitPadMesh);

    // ── Géiseres de lava (cilindros animados em app.js) ──────────────────────────
    const matGeyser = new THREE.MeshStandardMaterial({
        color: 0xff6600, emissive: new THREE.Color(0xff3300), emissiveIntensity: 1.0,
        roughness: 0.5, metalness: 0.0, transparent: true, opacity: 0.85
    });
    const lavaGeysers = [];
    for (const [gx, gz, gPhase, gSpeed] of [
        [l2X + 6, northWallZ - 4.5, 0.0, 0.65],
        [l2X - 16, northWallZ - 8.5, 2.1, 0.55],
        [l2X + 17, northWallZ - 13.5, 4.2, 0.70],
        [l2X - 4, northWallZ - 17.5, 1.0, 0.60],
        [l2X + 5, northWallZ - 22.0, 3.3, 0.75],
        [l2X - 12, northWallZ - 26.0, 1.4, 0.68],
        [l2X + 10, northWallZ - 30.5, 5.0, 0.62],
        [l2X - 8, northWallZ - 35.0, 2.8, 0.70],
        [l2X + 15, northWallZ - 39.0, 4.1, 0.58],
        [l2X - 1, northWallZ - 43.0, 0.9, 0.72],
        [l2X + 7, northWallZ - 47.0, 3.6, 0.64],  // Geyser novo
        [l2X - 14, northWallZ - 51.0, 1.7, 0.69],  // Geyser novo
        [l2X + 3, northWallZ - 55.0, 5.2, 0.61],  // Geyser novo
        [l2X - 19, northWallZ - 58.5, 2.3, 0.73],  // Geyser novo (perto da parede)
    ]) {
        const gm = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.50, 1, 8),
            matGeyser.clone()
        );
        gm.position.set(gx, 0.5, gz);
        gm.scale.y = 0.02;
        worldGroup.add(gm);
        lavaGeysers.push({ mesh: gm, phase: gPhase, speed: gSpeed, baseY: 0.0 });
    }

    // Tochas nas paredes oeste/este (atmosfera de lava — mais tochas para o corredor mais longo)
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 10, Math.PI / 2, 0xff4400, true);
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, northWallZ - 20, -Math.PI / 2, 0xff4400, true);
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 32, Math.PI / 2, 0xff4400, false);
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, northWallZ - 44, -Math.PI / 2, 0xff4400, false);
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 56, Math.PI / 2, 0xff4400, true);
    // Nota: northWallZ-68 = z=-92 fica além da parede norte da extensão (extN=-84) — tocha removida para não flutuar

    // Luzes de lava — 2 PointLights para cobrir as 60u de profundidade
    const lavaLight1 = new THREE.PointLight(0xff3300, 3.5, 40);
    lavaLight1.position.set(l2X, 2.5, northWallZ - 18);
    scene.add(lavaLight1);
    torchLights.push({ light: lavaLight1, baseIntensity: 3.5, flameMesh: null, emberMesh: null });

    const lavaLight2 = new THREE.PointLight(0xff3300, 3.0, 38);
    lavaLight2.position.set(l2X, 2.5, northWallZ - 48);
    scene.add(lavaLight2);
    torchLights.push({ light: lavaLight2, baseIntensity: 3.0, flameMesh: null, emberMesh: null });

    // ── SALINHA DE RECOMPENSA (EXPANDIDA) ────────────────────────────────────────
    // Sala mais larga a norte da lava, com cela de prisão no canto nordeste
    // e escadaria a norte que sobe para a Sala do Boss.
    const srW = 36, srD = 25;
    const srX = l2X;
    const srZ = extN - srD / 2;   // centro z = -60.5
    const srN = extN - srD;       // parede norte z = -73

    // Abertura central na parede norte para a escadaria
    const stairOpenW = 8;
    const srSideW = (srW - stairOpenW) / 2;  // 14u cada segmento

    // Paredes oeste e este (comprimento total da salinha)
    addWall(1, l2H, srD, srX - srW / 2, l2H / 2, srZ, matWall);
    addWall(1, l2H, srD, srX + srW / 2, l2H / 2, srZ, matWall);
    // Parede norte: dois segmentos com gap central para a escadaria
    addWall(srSideW, l2H, 1, srX - stairOpenW / 2 - srSideW / 2, l2H / 2, srN, matWall);
    addWall(srSideW, l2H, 1, srX + stairOpenW / 2 + srSideW / 2, l2H / 2, srN, matWall);
    // Fecho do gap acima da abertura da escadaria (y=10 → teto do corredor y=20)
    // totalStairH=6, stairCeilY=20 — valores fixos calculados da escadaria abaixo
    addWall(stairOpenW, 10, 1, srX, 15, srN, matWall);

    // Chão e teto da salinha
    worldGroup.add(createFloor(srW, srD, srX, 0, srZ, matFloor));
    worldGroup.add(createCeiling(srW, srD, srX, l2H, srZ, matCeiling));

    // Tochas na parede norte (tom quente — respiro após a lava)
    createWallTorch(srX - 13, 5.5, srN + 0.2, 0, 0xffbb55, true);
    createWallTorch(srX + 13, 5.5, srN + 0.2, 0, 0xffbb55, false);
    const srLight = new THREE.PointLight(0xffcc66, 2.8, 35);
    srLight.position.set(srX, 5, srZ);
    scene.add(srLight);
    torchLights.push({ light: srLight, baseIntensity: 2.8, flameMesh: null, emberMesh: null });

    // ── CELA DE PRISÃO (canto nordeste da salinha) ────────────────────────────
    // Separada por uma parede de bloco a oeste e com grades (GLB) na face sul.
    const cellX = srX + srW / 2;            // parede este real da salinha (x=158)
    const cellWallX = srX + srW / 2 - 7;   // parede de separação oeste da cela (x=151)
    const cellZS = srN + 9;                  // face sul da cela (z=-64), visível da sala
    const cellZN = srN;                      // face norte = parede norte da salinha (z=-73)
    const cellDepth = cellZS - cellZN;       // 9u

    // Parede vertical que separa a cela do resto da salinha
    addWall(1, l2H, cellDepth, cellWallX, l2H / 2, (cellZN + cellZS) / 2, matWall);

    // Grades de prisão — loader dedicado com correção de bbox nos 3 eixos.
    // rotation.y = Math.PI/2 corrige a orientação "de lado" (modelo exportado com eixo Z como largura).
    {
        const barsTargetX = cellWallX + (cellX - cellWallX) / 2; // ≈ 154 (centro da cela)
        const barsTargetZ = cellZS;
        const barsScale   = 2.0;

        // Colisão invisível síncrona — garante que o inimigo não sai da cela
        // mesmo antes do GLB terminar de carregar.
        const barsCollider = new THREE.Mesh(
            new THREE.BoxGeometry(cellX - cellWallX, l2H, 0.4),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        barsCollider.position.set(barsTargetX, l2H / 2, barsTargetZ);
        worldGroup.add(barsCollider); colliders.push(barsCollider);

        _propLoader.load('./ObjetosExportados/dungeonprison_bars__door.glb', (gltf) => {
            const bars = gltf.scene;
            bars.scale.setScalar(barsScale);
            // Rodar 90° em Y: o modelo tem a largura ao longo de Z → fica paralelo ao eixo X
            bars.rotation.y = Math.PI / 2;
            bars.updateMatrixWorld(true);
            let bbox = new THREE.Box3().setFromObject(bars);
            const bboxSize = bbox.getSize(new THREE.Vector3());

            // Auto-escalar em Z (que após rotação vira largura em X) para preencher a cela
            // Usamos -1u de margem (0.5u de cada lado) para as grades não penetrarem as paredes
            const targetWidth = cellX - cellWallX - 1.0; // 6u (7u - 1u de folga)
            if (bboxSize.x > 0) {
                bars.scale.z *= targetWidth / bboxSize.x;
                bars.updateMatrixWorld(true);
                bbox = new THREE.Box3().setFromObject(bars); // recompute após scale
            }

            const center = new THREE.Vector3();
            bbox.getCenter(center);
            // Centrar em X e Z, assentar o fundo no chão (Y)
            bars.position.set(
                barsTargetX - center.x,
                -bbox.min.y,
                barsTargetZ - center.z
            );
            bars.traverse(child => {
                if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                    child.frustumCulled = false;
                }
            });
            worldGroup.add(bars);

            // Preencher o espaço vazio acima das grades até ao teto
            const barsWorldH = bbox.max.y - bbox.min.y;
            const gapH = l2H - barsWorldH;
            if (gapH > 0.05) {
                const gapMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(targetWidth + 1.0, gapH, 0.4),
                    matWall
                );
                gapMesh.position.set(barsTargetX, barsWorldH + gapH / 2, barsTargetZ);
                gapMesh.castShadow = gapMesh.receiveShadow = true;
                worldGroup.add(gapMesh);
                colliders.push(gapMesh);
            }
        }, undefined, err => console.warn('[world_story] dungeonprison_bars__door.glb:', err));
    }

    // ── ESCADARIA (salinha y=0 → sala do boss y=6) ────────────────────────────
    // 6 degraus: cada um 2u fundo, 1u altura → 12u total horizontal, 6u vertical.
    const stairStepH = 1;
    const stairStepD = 2;
    const numStairSteps = 6;
    const totalStairD = numStairSteps * stairStepD;  // 12u
    const totalStairH = numStairSteps * stairStepH;  // 6u (chão do boss room em y=6)
    const stairStartZ = srN;                          // z=-73

    const matStair = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xdddddd, roughness: 0.85 });
    for (let si = 0; si < numStairSteps; si++) {
        const sh = (si + 1) * stairStepH;          // altura acumulada do degrau
        const stepZ = stairStartZ - si * stairStepD - stairStepD / 2;

        // Colisão: pirâmide invisível — suporta o jogador em qualquer ponto da subida
        const stepCol = new THREE.Mesh(
            new THREE.BoxGeometry(stairOpenW, sh, stairStepD),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        stepCol.position.set(srX, sh / 2, stepZ);
        worldGroup.add(stepCol); colliders.push(stepCol);

        // Visual: slab de altura fixa (stairStepH) — sem esticamento de textura
        const step = new THREE.Mesh(
            new THREE.BoxGeometry(stairOpenW, stairStepH, stairStepD),
            matStair
        );
        step.position.set(srX, sh - stairStepH / 2, stepZ);
        step.receiveShadow = true;
        worldGroup.add(step);
    }

    // Paredes laterais da escadaria (contêm o jogador e estendem-se até ao teto do boss room)
    const stairwallH = totalStairH + 14 + 1;   // cobre desde y=0 até ao teto do boss room
    const stairwallZc = stairStartZ - totalStairD / 2; // centro z
    addWall(1, stairwallH, totalStairD, srX - stairOpenW / 2, stairwallH / 2, stairwallZc, matWall);
    addWall(1, stairwallH, totalStairD, srX + stairOpenW / 2, stairwallH / 2, stairwallZc, matWall);

    // Tochas nas paredes laterais da escadaria para iluminar os degraus
    createWallTorch(srX - stairOpenW / 2 + 0.2, 4.0, stairStartZ - 3, Math.PI / 2, 0xffcc55, true);
    createWallTorch(srX + stairOpenW / 2 - 0.2, 4.0, stairStartZ - 9, -Math.PI / 2, 0xffcc55, true);

    // Teto do corredor da escadaria — elevado ao mesmo nível do boss room (y=20)
    // para o jogador conseguir ver a porta do boss na totalidade ao subir as escadas.
    // (bossFloorY=6 + bossRoomH=14 = 20)
    const stairCeilY = totalStairH + 14; // = 20, alinhado com o teto do boss room
    worldGroup.add(createCeiling(stairOpenW, totalStairD, srX, stairCeilY, stairwallZc, matCeiling));

    // ── SALA DO BOSS ──────────────────────────────────────────────────────────
    // Grande sala elevada (y=6) acessível pelo topo da escadaria.
    // Preparada para receber boss + inimigos de suporte.
    const bossRoomW = 60;
    const bossRoomD = 60;
    const bossRoomH = 14;               // teto alto (14u)
    const bossFloorY = totalStairH;      // y = 6
    const bossCeilY = bossFloorY + bossRoomH; // y = 20
    const bossRoomZS = stairStartZ - totalStairD;        // z=-85 (lado sul / entrada)
    const bossRoomZc = bossRoomZS - bossRoomD / 2;       // z=-115 (centro)
    const bossRoomZN = bossRoomZS - bossRoomD;           // z=-145 (parede norte)
    const bossWallCY = bossFloorY + bossRoomH / 2;       // y=13 (centro Y das paredes)

    // Chão (PlaneGeometry — collider de chão)
    worldGroup.add(createFloor(bossRoomW, bossRoomD, srX, bossFloorY, bossRoomZc, matFloor));

    // Teto (BoxGeometry — skipGroundRay já definido em createCeiling)
    worldGroup.add(createCeiling(bossRoomW, bossRoomD, srX, bossCeilY, bossRoomZc, matCeiling));

    // Paredes norte, oeste e este (sólidas)
    addWall(bossRoomW, bossRoomH, 1, srX, bossWallCY, bossRoomZN, matWall);
    addWall(1, bossRoomH, bossRoomD, srX - bossRoomW / 2, bossWallCY, bossRoomZc, matWall);
    addWall(1, bossRoomH, bossRoomD, srX + bossRoomW / 2, bossWallCY, bossRoomZc, matWall);

    // Parede sul: dois segmentos com abertura de stairOpenW para a escadaria
    const bsSideW = (bossRoomW - stairOpenW) / 2;
    addWall(bsSideW, bossRoomH, 1, srX - stairOpenW / 2 - bsSideW / 2, bossWallCY, bossRoomZS, matWall);
    addWall(bsSideW, bossRoomH, 1, srX + stairOpenW / 2 + bsSideW / 2, bossWallCY, bossRoomZS, matWall);

    // Fecho do void abaixo do chão do boss na entrada da escadaria (y=0 → bossFloorY=6)
    // Sem estas paredes, olhando da salinha vê-se o mundo escuro por baixo do chão do boss.
    addWall(bsSideW, bossFloorY, 1, srX - stairOpenW / 2 - bsSideW / 2, bossFloorY / 2, bossRoomZS, matWall);
    addWall(bsSideW, bossFloorY, 1, srX + stairOpenW / 2 + bsSideW / 2, bossFloorY / 2, bossRoomZS, matWall);

    // Pilares de cobertura (4 pilares interiores — cover para o boss fight)
    for (const [px, pz] of [
        [srX - 20, bossRoomZS - 12],
        [srX + 20, bossRoomZS - 12],
        [srX - 20, bossRoomZN + 12],
        [srX + 20, bossRoomZN + 12],
    ]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(3, bossRoomH, 3), matWall);
        pillar.position.set(px, bossWallCY, pz);
        worldGroup.add(pillar); colliders.push(pillar);
    }

    // ── PORTA DO BOSS ROBOT (entrada sul da sala do boss) ────────────────────────
    // Ocupa o gap de stairOpenW=8u no centro da parede sul.
    // Comportamento igual à bossDoor do nível 1: abre automaticamente quando o jogador
    // se aproxima, fecha e tranca após 2.5 s ao entrar na arena.
    const bossRobotDoorH = bossRoomH;   // 14u — altura total da sala
    const bossRobotDoor = new THREE.Mesh(
        new THREE.BoxGeometry(stairOpenW - 0.25, bossRobotDoorH, 0.35),
        matDoor
    );
    bossRobotDoor.position.set(srX, bossFloorY + bossRobotDoorH / 2, bossRoomZS);
    bossRobotDoor.castShadow = bossRobotDoor.receiveShadow = true;
    bossRobotDoor.userData = {
        isDoor: false,          // não é interativa manualmente
        isBossRobotDoor: true,
        isOpen: false,
        locked: false,
        closedY: bossFloorY + bossRobotDoorH / 2,               // y=13
        openY:   bossFloorY + bossRobotDoorH + bossRobotDoorH / 2 + 0.2, // y=27.2
        animSpeed: 3.0,
        // Centro da arena para deteção de entrada do jogador em app.js
        arenaCenter: new THREE.Vector3(srX, bossFloorY + 1, bossRoomZc),
    };
    worldGroup.add(bossRobotDoor); colliders.push(bossRobotDoor);

    // Iluminação do boss room (dramática: vermelho + roxo)
    const bossLight1 = new THREE.PointLight(0xff1100, 4.5, 40);
    bossLight1.position.set(srX, bossFloorY + 9, bossRoomZc);
    scene.add(bossLight1);
    torchLights.push({ light: bossLight1, baseIntensity: 4.5, flameMesh: null, emberMesh: null });

    const bossLight2 = new THREE.PointLight(0x5500cc, 2.5, 45);
    bossLight2.position.set(srX, bossFloorY + 10, bossRoomZN + 8);
    scene.add(bossLight2);
    torchLights.push({ light: bossLight2, baseIntensity: 2.5, flameMesh: null, emberMesh: null });

    // Tochas nas paredes do boss room
    createWallTorch(srX - bossRoomW / 2 + 0.2, bossFloorY + 5.0, bossRoomZc - 15, Math.PI / 2, 0xff3300, true);
    createWallTorch(srX + bossRoomW / 2 - 0.2, bossFloorY + 5.0, bossRoomZc - 15, -Math.PI / 2, 0xff3300, false);
    createWallTorch(srX - bossRoomW / 2 + 0.2, bossFloorY + 5.0, bossRoomZc + 15, Math.PI / 2, 0xff3300, false);
    createWallTorch(srX + bossRoomW / 2 - 0.2, bossFloorY + 5.0, bossRoomZc + 15, -Math.PI / 2, 0xff3300, true);

    // Luz central neutra da arena
    const arenaLight = new THREE.PointLight(0xffddaa, 2.0, 18);
    arenaLight.position.set(l2X, 6, l2Z);
    scene.add(arenaLight);
    torchLights.push({ light: arenaLight, baseIntensity: 2.0, flameMesh: null, emberMesh: null });

    // 4 tochas nas 4 paredes da arena (só 2 com PointLight para manter FPS)
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, l2Z, Math.PI / 2, 0xff6600, true);  // oeste — com luz
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, l2Z, -Math.PI / 2, 0xff6600, false); // este — sem luz
    // (tocha norte removida — zona da porta de chave)
    createWallTorch(l2X - l2W / 4, 5.0, l2Z + l2D / 2 - 0.2, Math.PI, 0xff6600, true);   // sul-oeste — parede sólida, com luz
    createWallTorch(l2X + l2W / 4, 5.0, l2Z + l2D / 2 - 0.2, Math.PI, 0xff6600, false);  // sul-este  — parede sólida, sem luz

    // ── ESCADARIA SECRETA — dentro da arena, no canto norte ──────────────────────────
    // As escadas estão DENTRO da arena (visíveis como um poço no chão junto à parede norte).
    // Começam a 6u da parede norte (z=-18) e descem até y=-8 passando por baixo da parede.
    // A parede norte (y=0..l2H) não bloqueia a passagem underground (y<0) — é livre.
    //
    // Layout:
    //   stairZ0 = -18  (abertura do poço dentro da arena)
    //   stairZ_end = stairZ0 - stairTotalD = -30  (fundo das escadas)
    //   underground room: z=-30 até z=-52, y=-8, forma de L com ala a este
    //
    // (stairW/stairX/stairHW/numSteps/stepD/stepH/stairTotalD/secFloorY declarados acima)

    // stairZ0 e mainZ0 apenas para calcular a posição da sala secreta
    const stairZ0 = l2Z - l2D / 2 + 6;  // z=-18 (referência de cálculo)
    // A escadaria física foi removida — a entrada nas backrooms é exclusivamente
    // via disparo na tocha da sala de spawn (torch trigger).
    // Variáveis mantidas para o capWall e posicionamento do GLB:
    const pitH = Math.abs(secFloorY);   // 8u
    const pitCY = secFloorY + pitH / 2;  // y=-4

    // ── SALA SECRETA — backrooms_vr_room_baked.glb ────────────────────────────────────
    const secH = 5;
    const secHalf = secH / 2;

    const mainZ0 = stairZ0 - stairTotalD; // z=-30: ponto de referência (fundo onde estava a escadaria)

    // Parede invisível de fecho — impede acesso visual ao void abaixo da arena norte
    {
        const capWall = new THREE.Mesh(
            new THREE.BoxGeometry(l2W, pitH + 2, 0.5),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        capWall.position.set(stairX, pitCY, mainZ0 - 0.3);
        worldGroup.add(capWall); colliders.push(capWall);
    }

    // GLB posicionado 200u a norte do fecho do poço — muito afastado para não sobrepor
    const glbZ = mainZ0 - 200;  // z=-230 (bem longe)
    // Portal de regresso: fica a 10u a sul do centro do GLB (dentro dos corredores)
    const mainZ1 = glbZ + 10;    // z=-220: portal suficientemente dentro do GLB

    // Colider invisível de chão — cobre a área das backrooms (escala 2.5×)
    const secFloorBox = new THREE.Mesh(
        new THREE.BoxGeometry(350, 0.3, 350),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    secFloorBox.position.set(stairX, secFloorY - 0.15, glbZ - 40);
    worldGroup.add(secFloorBox); colliders.push(secFloorBox);

    // Paredes invisíveis de contenção das backrooms (underground only).
    // IMPORTANTE: a altura cobre apenas a zona subterrânea (y = secFloorY a y ≈ 0)
    // para NÃO bloquear o jogador à superfície (y=3) — nomeadamente na salinha e boss room.
    // A parede Sul é colocada a z = glbZ + 50 = -80, entre a boss room (z=-85) e as backrooms,
    // longe da salinha (z=-48 a z=-73) para evitar bloqueio ao nível da superfície.
    const brWallH = Math.abs(secFloorY) + 1;   // 9u: y=-8 até y=1 (só underground)
    const brWallCY = secFloorY + brWallH / 2;   // centro y = -3.5
    const brWallMat = new THREE.MeshBasicMaterial({ visible: false });
    // Limites adequados para escala 2.5×:
    const brWestX = stairX - 150;      // x=-10 (expandido)
    const brEastX = stairX + 150;      // x=290 (expandido)
    const brNorthZ = glbZ - 140;        // z=-370 (bem a norte)
    const brSouthZ = glbZ + 50;         // z=-180 (espaço entre boss room e backrooms)
    const brLenX = brEastX - brWestX; // 300u
    const brLenZ = Math.abs(brNorthZ - brSouthZ); // 190u
    for (const [wx, wz, ww, wd] of [
        [brWestX, (brNorthZ + brSouthZ) / 2, 1, brLenZ],  // oeste
        [brEastX, (brNorthZ + brSouthZ) / 2, 1, brLenZ],  // este
        [(brWestX + brEastX) / 2, brNorthZ, brLenX, 1],       // norte
        [(brWestX + brEastX) / 2, brSouthZ, brLenX, 1],       // sul (z=-80)
    ]) {
        const bw = new THREE.Mesh(new THREE.BoxGeometry(ww, brWallH, wd), brWallMat);
        bw.position.set(wx, brWallCY, wz);
        worldGroup.add(bw); colliders.push(bw);
    }

    // Carregar o GLB das backrooms — escala 2.5× para tamanho adequado e acessível
    _propLoader.load('./ObjetosExportados/original_backrooms.glb', (gltf) => {
        const room = gltf.scene;
        room.scale.set(2.5, 2.5, 2.5);
        room.updateMatrixWorld(true);
        const bbox = new THREE.Box3().setFromObject(room);
        const yCorr = -bbox.min.y;
        room.position.set(stairX, secFloorY + yCorr, glbZ);
        room.traverse(child => {
            if (child.isMesh) {
                child.frustumCulled = false;
                child.castShadow = false;
                child.receiveShadow = false;
            }
        });
        worldGroup.add(room);
        console.log('[world_story] backrooms GLB | tamanho (2.5×):', bbox.getSize(new THREE.Vector3()));
    }, undefined, err => console.warn('[world_story] original_backrooms.glb:', err));

    // Portal de regresso — visível dos dois lados, com luz azul para se destacar
    // Altura reduzida (3u) e fundo alinhado ao chão (secFloorY) para caber nos corredores
    const portalH = 3.2;   // altura do portal (menor que secH=5 para caber no corredor)
    const portalCY = secFloorY + portalH / 2 + 0.05; // centro y: fundo no chão
    const matReturn = new THREE.MeshStandardMaterial({
        color: 0x0088ff,
        emissive: new THREE.Color(0x0044ff),
        emissiveIntensity: 3.0,
        side: THREE.DoubleSide,
    });
    const returnMark = new THREE.Mesh(new THREE.PlaneGeometry(4, portalH), matReturn);
    returnMark.position.set(stairX, portalCY, mainZ1);
    worldGroup.add(returnMark);

    // Luz azul junto ao portal
    const portalLight = new THREE.PointLight(0x2255ff, 4.0, 20);
    portalLight.position.set(stairX, secFloorY + 2, mainZ1 + 1);
    scene.add(portalLight);

    const returnTriggerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(4, portalH + 1, 2.0),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    returnTriggerMesh.position.set(stairX, portalCY, mainZ1 + 0.5);
    worldGroup.add(returnTriggerMesh);

    // Tochas do nível 1 (4 com PointLight, 4 só visuais — reduz PointLights de 8 para 4)
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z - 8, Math.PI / 2);
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z + 8, Math.PI / 2, 0xff8833, false);
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z - 8, -Math.PI / 2, 0xff8833, false);
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z + 8, -Math.PI / 2);
    createWallTorch(corridorX - corridorW / 2 + 0.2, 5.0, corridorZ, Math.PI / 2, 0xff8833, false);
    createWallTorch(corridorX + corridorW / 2 - 0.2, 5.0, corridorZ, -Math.PI / 2, 0xff8833, false);
    createWallTorch(room2X - room2W / 2 + 0.2, 5.0, room2Z - 5, Math.PI / 2);
    createWallTorch(room2X + room2W / 2 - 0.2, 5.0, room2Z - 5, -Math.PI / 2, 0xff8833, false);

    // Porta
    const doorWidth = corridorW - 0.25;
    // Porta deve ir do chão ao teto
    const doorHeight = roomHeight;
    const door1 = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, doorHeight, 0.35), matDoor);
    door1.position.set(corridorX, doorHeight / 2, corridorZ + 1.5);
    door1.castShadow = door1.receiveShadow = true;
    door1.userData = {
        isDoor: true,
        isOpen: false,
        closedY: doorHeight / 2,
        // Quando abre, o fundo da porta deve ficar acima do teto
        openY: roomHeight + doorHeight / 2 + 0.2,
        animSpeed: 4.0,
        interactDistance: 3.2
    };
    worldGroup.add(door1); colliders.push(door1);

    // Arma e munição
    function createWeaponPickup(x, y, z) {
        const group = new THREE.Group();
        const matBody = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7, roughness: 0.3 });
        const matDark = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.2 });
        const matOrange = new THREE.MeshStandardMaterial({ color: 0xff5500, metalness: 0.3, roughness: 0.5 });
        const matEnergy = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: new THREE.Color(0xff6600), emissiveIntensity: 3.0, roughness: 0.0, metalness: 0.0 });
        const matGlow = new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: new THREE.Color(0xff5500), emissiveIntensity: 2.0, transparent: true, opacity: 0.7 });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 8), matBody); body.rotation.x = Math.PI / 2; group.add(body);
        const capBack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.18, 8), matDark); capBack.rotation.x = Math.PI / 2; capBack.position.z = -0.79; group.add(capBack);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 1.2), matDark); rail.position.set(0, 0.28, -0.1); group.add(rail);
        for (const pz of [-0.3, 0.3]) { const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 6), matOrange); bolt.position.set(0, 0.34, pz); group.add(bolt); }
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.28), matDark); grip.position.set(0, -0.34, -0.2); group.add(grip);
        for (const side of [-1, 1]) { const vent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.55), matOrange); vent.position.set(side * 0.25, 0.05, 0.1); group.add(vent); }
        const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.07, 8, 20), matDark); muzzleRing.rotation.x = Math.PI / 2; muzzleRing.position.z = 0.72; group.add(muzzleRing);
        const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 20), matGlow); glowRing.rotation.x = Math.PI / 2; glowRing.position.z = 0.74; group.add(glowRing);
        const plasma = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 14), matEnergy); plasma.position.z = 0.72; group.add(plasma);
        group.position.set(x, y, z); worldGroup.add(group); return group;
    }
    /**
     * Munição do lança-mísseis — aspeto de foguete pequeno para se distinguir
     * claramente da célula de energia do blaster (cúbica, ciano).
     * Corpo: cilindro verde-escuro; nariz: cone vermelho; aletas: 3 triângulos.
     */
    function createAmmoCrate(x, y, z) {
        const group = new THREE.Group();
        const matBody  = new THREE.MeshStandardMaterial({ color: 0x3a5f1a, roughness: 0.6, metalness: 0.4 });
        const matNose  = new THREE.MeshStandardMaterial({ color: 0xcc2200, emissive: 0x661100, emissiveIntensity: 0.6 });
        const matFin   = new THREE.MeshStandardMaterial({ color: 0x1e3a0a, roughness: 0.8 });
        const matNozzle= new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.2 });

        // Corpo principal do foguete (vertical, Y para cima)
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.45, 10), matBody);
        body.position.y = 0; group.add(body);

        // Cone do nariz (vermelho, no topo)
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 10), matNose);
        nose.position.y = 0.30; group.add(nose);

        // Bocal de saída (escuro, na base)
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.06, 8), matNozzle);
        nozzle.position.y = -0.255; group.add(nozzle);

        // 3 aletas pequenas igualmente espaçadas
        for (let i = 0; i < 3; i++) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.10, 0.08), matFin);
            const angle = (i / 3) * Math.PI * 2;
            fin.position.set(Math.cos(angle) * 0.07, -0.17, Math.sin(angle) * 0.07);
            fin.rotation.y = -angle;
            group.add(fin);
        }

        group.position.set(x, y, z); worldGroup.add(group); return group;
    }

    // Pickups: lanca-missel no cantinho logo após sair da sala dos inimigos (célula 1,1)
    const weaponCell = cellToWorld(1, 1);
    const weapon1 = createWeaponPickup(weaponCell.x, 1, weaponCell.z);
    const ammoRPG = createAmmoCrate(weaponCell.x, 0.5, weaponCell.z - 2);

    // ammoShotgun: grupo vazio — o visual e definido pelo shotgunshells.glb carregado em app.js
    const ammoShotgunGroup = new THREE.Group();
    ammoShotgunGroup.position.set(room1X + 12, 0.5, room1Z + 5);
    worldGroup.add(ammoShotgunGroup);
    const ammoShotgun = ammoShotgunGroup;

    // ── Props decorativos GLB ─────────────────────────────────────────────────────
    // Carregados de forma assíncrona e adicionados ao worldGroup para serem destruídos
    // automaticamente quando o mapa é descarregado pelo WorldManager.
    // Não têm colliders — são puramente decorativos.
    // (_propLoader declarado no topo de buildStoryMap)

    /**
     * Carrega um GLB e coloca clones nas posições indicadas.
     * @param {string} path - caminho relativo ao ficheiro GLB
     * @param {Array<[x, y, z, rotY?]>} positions - posições e rotação Y (opcional) de cada clone
     * @param {number} [scale=1] - escala uniforme
     */
    function loadDecorProp(path, positions, scale = 1.0) {
        _propLoader.load(path, (gltf) => {
            // Calcular bounding box do modelo original para saber a sua altura real
            // e ajustar o Y para que fique assente no chão independentemente da origem do GLB.
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const modelHeight = (bbox.max.y - bbox.min.y) * scale;
            const yCorrection = -bbox.min.y * scale; // eleva para que o fundo fique em y=0

            console.log(`[world_story] ${path} carregado | escala:${scale} | altura:${modelHeight.toFixed(2)}`);

            for (const [px, py, pz, rotY = 0] of positions) {
                const clone = gltf.scene.clone(true);
                clone.scale.setScalar(scale);
                clone.position.set(px, py + yCorrection, pz);
                clone.rotation.y = rotY;
                clone.traverse(child => {
                    if (child.isMesh) {
                        child.castShadow = true;
                        child.receiveShadow = true;
                        child.frustumCulled = false;
                    }
                });
                worldGroup.add(clone);
            }
        }, undefined,
            (err) => console.warn(`[world_story] Não foi possível carregar ${path}:`, err));
    }

    // ── DECORAÇÃO ─────────────────────────────────────────────────────────────────
    // loadCeilingProp  — pendurado do tecto (topo do modelo fica em py)
    // loadBreakableCrate — caixa quebrável com hitbox exportada em breakableCrates[]

    function loadCeilingProp(path, positions, scale = 1.0) {
        _propLoader.load(path, (gltf) => {
            gltf.scene.scale.setScalar(scale);
            gltf.scene.updateMatrixWorld(true);
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const yCorrection = -bbox.max.y; // topo do modelo em y=0 -> somado a py
            for (const [px, py, pz, rotY = 0] of positions) {
                const clone = gltf.scene.clone(true);
                clone.scale.setScalar(scale);
                clone.position.set(px, py + yCorrection, pz);
                clone.rotation.y = rotY;
                clone.traverse(child => {
                    if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; child.frustumCulled = false; }
                });
                worldGroup.add(clone);
            }
        }, undefined, err => console.warn(`[world_story] ${path}:`, err));
    }

    // Caixas quebráveis — um load, N clones; hitbox imediato em colliders[].
    const breakableCrates = [];
    function loadBreakableCrate(positions, scale = 0.85) {
        const entries = [];
        for (const [px, py, pz, rotY = 0] of positions) {
            const HW = 0.7;
            const hitbox = new THREE.Mesh(
                new THREE.BoxGeometry(HW * 2, HW * 2, HW * 2),
                new THREE.MeshBasicMaterial({ visible: false })
            );
            hitbox.position.set(px, py + HW, pz);
            hitbox.userData.isBreakableCrate = true;
            hitbox.userData.broken = false;
            worldGroup.add(hitbox);
            colliders.push(hitbox);
            const entry = { hitbox, mesh: null, broken: false, px, py, pz, rotY };
            hitbox.userData.crateEntry = entry;
            breakableCrates.push(entry);
            entries.push(entry);
        }
        _propLoader.load('./ObjetosExportados/psx_style_low_poly_crate_1.glb', (gltf) => {
            gltf.scene.scale.setScalar(scale);
            gltf.scene.updateMatrixWorld(true);
            const bbox0 = new THREE.Box3().setFromObject(gltf.scene);
            const sz   = bbox0.getSize(new THREE.Vector3());
            const yOff = -bbox0.min.y;
            for (const entry of entries) {
                const mesh = gltf.scene.clone(true);
                mesh.scale.setScalar(scale);
                mesh.position.set(entry.px, entry.py + yOff, entry.pz);
                mesh.rotation.y = entry.rotY;
                mesh.traverse(c => {
                    if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.frustumCulled = false; }
                });
                worldGroup.add(mesh);
                entry.mesh = mesh;
                // Ajustar hitbox ao tamanho real do GLB
                entry.hitbox.geometry.dispose();
                entry.hitbox.geometry = new THREE.BoxGeometry(sz.x, sz.y, sz.z);
                entry.hitbox.position.set(entry.px, entry.py + sz.y / 2, entry.pz);
            }
        }, undefined, err => console.warn('[world_story] psx_crate:', err));
    }

    // ── 1ª Sala: Arena ────────────────────────────────────────────────────────────
    // Plataformas cPlatW=12, cPlatD=12, cPlatH=3 centradas em l2X±18, l2Z±18.
    // Canto exterior de cada plataforma = centro ± (cPlatW/2 - 1.5) = ±22.5 do l2X/l2Z.
    // Sniper fica no CENTRO → caixa vai para o canto EXTERIOR (contra as paredes da arena).
    const pco = 18 + cPlatW / 2 - 1.5; // platCornerOffset = 22.5
    loadBreakableCrate([
        [l2X - pco, cPlatH, l2Z - pco, 0],            // canto NW — contra parede oeste+norte
        [l2X + pco, cPlatH, l2Z - pco, Math.PI / 2],  // canto NE — contra parede este+norte
        [l2X - pco, cPlatH, l2Z + pco, -Math.PI / 2], // canto SW — contra parede oeste+sul
        [l2X + pco, cPlatH, l2Z + pco, Math.PI],      // canto SE — contra parede este+sul
    ], 0.85);

    // Gaiolas de esqueleto penduradas do tecto — paredes laterais e sul da arena
    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [l2X - l2W / 2 + 2, l2H, l2Z,              Math.PI / 2],
        [l2X + l2W / 2 - 2, l2H, l2Z,             -Math.PI / 2],
        [l2X,               l2H, l2Z + l2D / 2 - 1.5, 0],
    ], 1.3);

    // ── 3ª Sala: Salinha de Recompensa ────────────────────────────────────────────
    // extN=-84 = parede sul (entrada da lava). srN=-109 = parede norte.
    // Cela nordeste (x=151..158, z=-109..-100) — não colocar nada lá.

    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [srX - srW / 2 + 2, l2H, srZ,      Math.PI / 2],     // afastado da parede oeste
        [srX,               l2H, srN + 6,   0],              // afastado da parede/escadaria
        [srX - 10,          l2H, extN - 4,  0],
    ], 1.3);

    loadBreakableCrate([
        [srX - srW / 2 + 1.5, 0, srN + 2.5, 0],            // canto NW
        [srX - srW / 2 + 1.5, 0, srZ,        Math.PI / 3], // meio parede oeste
        [srX - srW / 2 + 1.5, 0, extN - 4.5, Math.PI * 0.7], // canto SW (dentro da sala)
    ], 0.85);

    // Caveira — na salinha do elevador
    loadDecorProp('./ObjetosExportados/skull.glb', [
        [room3X + room3W / 2 - 1.5, 0, room3Z - 3.0, Math.PI / 2],
    ], 0.4);

    // Lápide do boss 1 (O Enterrado) — parede sul da arena (entrada), virada para o interior
    loadDecorProp('./ObjetosExportados/ps1_gravestone.glb', [
        [baX, roomHeight, baCZ + 22, Math.PI],
    ], 5.0);

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        portas: [door1, bossDoor, keyDoor, bossRobotDoor],
        elevadores: [elevPlatform],
        bossDoor,
        bossRobotDoor,   // porta da arena do robot (boss nível 2)
        bossSpawn: new THREE.Vector3(baX, roomHeight, baCZ),
        // Spawn do robot: dentro da sala (perto da parede norte, fora do alcance visual inicial)
        bossRobotSpawn: new THREE.Vector3(srX, bossFloorY, bossRoomZN + 10),  // z=-135
        tetos,
        torchLights,
        objetosAnimados: [weapon1, ammoRPG, ammoShotgun],
        layout: {
            roomHeight,
            room1: { x: room1X, z: room1Z, w: room1W, d: room1D },
            corridor: { x: corridorX, z: corridorZ, w: corridorW, d: corridorD },
            room2: { x: room2X, z: room2Z, w: room2W, d: room2D },
            level2: { x: l2X, z: l2Z, w: l2W, d: l2D },
            sala1Spawn: new THREE.Vector3(room1X, 3, room1Z),
            level2Spawn: new THREE.Vector3(l2X, 3, l2Z),
            // Jogador começa aqui (sala de spawn), não no centro da arena
            level2PlayerSpawn: new THREE.Vector3(spRoomX, 3, spRoomZ),
            returnTrigger: returnTriggerMesh,
            returnSpawn: new THREE.Vector3(l2X, 3, l2Z + 5),
            torchTrigger: torchTriggerMesh,
            backroomsSpawn: new THREE.Vector3(stairX, secFloorY + 3, glbZ),  // dentro da sala (3u acima do chão)
            bossRoomSpawn: new THREE.Vector3(srX, bossFloorY + 3, bossRoomZc), // centro da sala do boss
            // Limites de arena do robot (usados em app.js para impedir fuga)
            bossRobotArenaBounds: {
                minX: srX - bossRoomW / 2 + 2,   // 112
                maxX: srX + bossRoomW / 2 - 2,   // 168
                minZ: bossRoomZN + 2,              // -143
                maxZ: bossRoomZS - 2,              // -87
            },
            pendulums,
            spikeTrapZones,
            keyDoor,   // referência à porta-chave — app.js abre quando chave é apanhada
            // Lava parkour — dados para animação e dano em app.js
            lavaTexture: texLava,   // textura para UV scroll (cria efeito de lava a fluir)
            lavaGeysers,   // array de { mesh, phase, speed, baseY } para animar em app.js
            lavaHealthPickups,  // array de { mesh, active, respawnTimer } — kits de vida nas plataformas de parede
            breakableCrates,    // array de { hitbox, mesh, broken } — caixas quebráveis
            lavaZone: {    // zona de dano: zMin..zMax excluindo entrada e saída do parkour
                // extN=-84, exitPad centra em -82.75
                // zMin = extN+3.5 → exclui o exitPad e última plataforma da zona de dano
                zMin: extN + 3.5,
                zMax: northWallZ - 2.0,
            },
        }
    };
}
