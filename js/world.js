import * as THREE from 'three';

/**
 * Função para criar a arquitetura de salas inicial usando primitivas básicas.
 * @param {THREE.Scene} scene A cena do Three.js onde as meshes serão agrupadas.
 */
export function buildWorld(scene) {
    // Grupo master para o mundo estático
    const worldGroup = new THREE.Group();
    worldGroup.name = "WorldArchitecture";
    const colliders = [];
    const tetos = []; // Array para guardar os tetos e escondê-los no mapa
    const torchLights = []; // Array para luzes das tochas (animação de flickering)

    // ----------------------------------------------------
    // CARREGAMENTO DE TEXTURAS (Requisito 1 - Texturas Importadas)
    // ----------------------------------------------------
    const textureLoader = new THREE.TextureLoader();

    // Função auxiliar para carregar e configurar texturas (Retro style)
    function loadRetroTexture(path, repeatX = 1, repeatY = 1, offsetX = 0, offsetY = 0) {
        const tex = textureLoader.load(path);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;

        // Se repeat for menor que 1, estamos a recortar um Atlas
        tex.repeat.set(repeatX, repeatY);
        tex.offset.set(offsetX, offsetY);

        // Para o estilo Retro/Quake, desativamos a filtragem linear para ver os pixeis
        tex.magFilter = THREE.NearestFilter;
        return tex;
    }

    // Nota: Se a tua imagem 'floor_metal.png' for uma grelha 3x3:
    // Para a 2ª fila (meio) e 2ª coluna (meio), o offset é 1/3, 1/3
    const texWall = loadRetroTexture('./Images/wall_stone.png', 2, 1);
    // Textura dedicada para pilares (não usar clone antes do load, senão o clone fica sem image)
    const texPillar = loadRetroTexture('./Images/wall_stone.png', 3, 4);
    const texFloor = loadRetroTexture('./Images/floor.png', 4, 4);
    const texDoor = loadRetroTexture('./Images/porta.svg', 1, 1);

    // ----------------------------------------------------
    // MATERIAIS (Requisito 1 - Mistura de Nativos e Texturas)
    // ----------------------------------------------------
    const matFloor = new THREE.MeshStandardMaterial({
        map: texFloor,
        color: 0xffffff // Mudado para branco para veres bem a textura do atlas
    });

    const matWall = new THREE.MeshStandardMaterial({
        map: texWall,
        color: 0xffffff
    });

    // Teto: textura de pedra importada com tonalidade escura (material misto: textura + cor nativa)
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);
    const matCeiling = new THREE.MeshStandardMaterial({
        map: texCeiling,
        color: 0xaaaaaa,      // Tonalidade mais clara para se ver melhor o teto
        roughness: 1.0,
        side: THREE.DoubleSide // Essencial: o PlaneGeometry do teto pode ter a normal para baixo
    });


    const matCorridorWall = new THREE.MeshStandardMaterial({
        map: texWall,
        color: 0xffffff
    });

    const matDoor = new THREE.MeshStandardMaterial({
        map: texDoor,
        color: 0xffffff,
        roughness: 0.8,
        metalness: 0.2
    });

    // Funções auxiliares de construção
    function createWall(w, h, d, x, y, z, material) {
        const geo = new THREE.BoxGeometry(w, h, d);
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        return mesh;
    }

    function addWall(w, h, d, x, y, z, material) {
        const wall = createWall(w, h, d, x, y, z, material);
        worldGroup.add(wall);
        colliders.push(wall);
    }

    function createFloor(w, d, x, y, z, material) {
        const geo = new THREE.PlaneGeometry(w, d);
        const mesh = new THREE.Mesh(geo, material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        return mesh;
    }

    function createCeiling(w, d, x, y, z, material) {
        const geo = new THREE.PlaneGeometry(w, d);
        const mesh = new THREE.Mesh(geo, material);
        mesh.rotation.x = Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        tetos.push(mesh); // Guardar referência
        colliders.push(mesh); // Adicionar colisão ao teto
        return mesh;
    }

    // ----------------------------------------------------
    // SALA 1 (Sala de Spawn) - Foco da T3
    // ----------------------------------------------------
    const room1W = 40;
    const room1D = 40;
    const roomHeight = 7;
    const room1X = 0;
    const room1Z = 0;

    worldGroup.add(createFloor(room1W, room1D, room1X, 0, room1Z, matFloor));
    worldGroup.add(createCeiling(room1W, room1D, room1X, roomHeight, room1Z, matCeiling));

    addWall(room1W, roomHeight, 1, room1X, roomHeight / 2, room1Z - room1D / 2, matWall);
    addWall(1, roomHeight, room1D, room1X - room1W / 2, roomHeight / 2, room1Z, matWall);
    addWall(1, roomHeight, room1D, room1X + room1W / 2, roomHeight / 2, room1Z, matWall);

    addWall(room1W / 2 - 2, roomHeight, 1, room1X - (room1W / 4 + 1), roomHeight / 2, room1Z + room1D / 2, matWall);
    addWall(room1W / 2 - 2, roomHeight, 1, room1X + (room1W / 4 + 1), roomHeight / 2, room1Z + room1D / 2, matWall);


    // ----------------------------------------------------
    // CORREDOR E SALA 2
    // ----------------------------------------------------
    const corridorW = 6;
    const corridorD = 15;
    const corridorX = room1X;
    const corridorZ = room1Z + room1D / 2 + corridorD / 2;

    worldGroup.add(createFloor(corridorW, corridorD, corridorX, 0, corridorZ, matFloor));
    worldGroup.add(createCeiling(corridorW, corridorD, corridorX, roomHeight, corridorZ, matCeiling));

    addWall(1, roomHeight, corridorD, corridorX - corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);
    addWall(1, roomHeight, corridorD, corridorX + corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);

    // Sala 2: dimensões originais (manter no mesmo local de antes)
    const room2W = 30;
    const room2D = 20;
    const room2X = corridorX;
    const room2Z = corridorZ + corridorD / 2 + room2D / 2;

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
    const cell = corridorW;
    const wallT = 1;
    const entryI = 0;
    const entryJ = 0;
    const startX = corridorX;
    const startZ = room2Z + room2D / 2;

    const cells = [];
    const cellSet = new Set();
    function key(i, j) { return `${i},${j}`; }
    function addCell(i, j) {
        const k = key(i, j);
        if (cellSet.has(k)) return;
        cellSet.add(k);
        cells.push({ i, j });
    }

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

    addCell(3, 3);
    addCell(3, 4);
    addCell(1, 1);

    const exitI = 0;
    const exitJ = 11;

    function cellToWorld(i, j) {
        return {
            x: startX + i * cell,
            z: startZ + cell / 2 + j * cell,
        };
    }

    for (const c of cells) {
        const p = cellToWorld(c.i, c.j);
        worldGroup.add(createFloor(cell, cell, p.x, 0, p.z, matFloor));
        worldGroup.add(createCeiling(cell, cell, p.x, roomHeight, p.z, matCeiling));
    }

    for (const c of cells) {
        const p = cellToWorld(c.i, c.j);
        const hasN = cellSet.has(key(c.i, c.j - 1));
        const hasS = cellSet.has(key(c.i, c.j + 1));
        const hasW = cellSet.has(key(c.i - 1, c.j));
        const hasE = cellSet.has(key(c.i + 1, c.j));

        if (!(c.i === entryI && c.j === entryJ) && !hasN) {
            addWall(cell, roomHeight, wallT, p.x, roomHeight / 2, p.z - cell / 2, matCorridorWall);
        }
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

    // Salinha no fim
    const endP = cellToWorld(exitI, exitJ);
    const room3W = 18;
    const room3D = 14;
    const room3X = endP.x;
    const room3Z = endP.z + cell / 2 + room3D / 2;

    worldGroup.add(createFloor(room3W, room3D, room3X, 0, room3Z, matFloor));
    worldGroup.add(createCeiling(room3W, room3D, room3X, roomHeight, room3Z, matCeiling));

    const segW = (room3W - cell) / 2;
    addWall(segW, roomHeight, wallT, room3X - cell / 2 - segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);
    addWall(segW, roomHeight, wallT, room3X + cell / 2 + segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);
    addWall(wallT, roomHeight, room3D, room3X - room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(wallT, roomHeight, room3D, room3X + room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(room3W, roomHeight, wallT, room3X, roomHeight / 2, room3Z + room3D / 2, matWall);


    // ----------------------------------------------------
    // HUB PRINCIPAL (Quake Style Welcome Room)
    // ----------------------------------------------------
    const hubW = 80;
    const hubD = 50; 
    const scale = 1.0; 
    const yPos = 3; // Mais para baixo para ficarem bem visíveis
    const hubH = 18; // Reduzido de 25 para 18 para um aspeto mais claustrofóbico/retro
    const hubX = -150;
    const hubZ = 0;

    worldGroup.add(createFloor(hubW, hubD, hubX, 0, hubZ, matFloor));
    worldGroup.add(createCeiling(hubW, hubD, hubX, hubH, hubZ, matCeiling));

    // Parede Norte (fundo do hub, atrás do jogador)
    addWall(hubW, hubH, 1, hubX, hubH / 2, hubZ - hubD / 2, matWall);
    // Parede Este e Oeste (lados)
    addWall(1, hubH, hubD, hubX + hubW / 2, hubH / 2, hubZ, matWall);
    addWall(1, hubH, hubD, hubX - hubW / 2, hubH / 2, hubZ, matWall);

    // Degraus no Spawn (Norte da sala) - Mais compridos (Alonga)
    const spawnZ = hubZ - hubD / 2 + 8; // z = -25 + 8 = -17
    worldGroup.add(createFloor(30, 16, hubX, 1, spawnZ, matWall)); // Mais largo e comprido
    worldGroup.add(createFloor(24, 10, hubX, 2, hubZ - hubD / 2 + 5, matWall)); 
    addWall(30, 1, 16, hubX, 0.5, spawnZ, matWall);
    addWall(24, 1, 10, hubX, 1.5, hubZ - hubD / 2 + 5, matWall);

    // Fontes mais para a frente para os leões estarem visíveis no ecrã ao nascer
    const lionZ = spawnZ + 22; // z = -17 + 22 = 5

    // Fontes com água/fogo de cada lado do spawn
    const matWater = new THREE.MeshStandardMaterial({ color: 0x2244aa, transparent: true, opacity: 0.8 });
    const matLava = new THREE.MeshBasicMaterial({ color: 0xff4400 });
    
    // Fonte Esquerda (Água)
    worldGroup.add(createFloor(10, 10, hubX - 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX - 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX - 25, 2.6, lionZ, matWater));

    // Fonte Direita (Lava)
    worldGroup.add(createFloor(10, 10, hubX + 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX + 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX + 25, 2.6, lionZ, matLava)); 

    // Parede Sul (frente) - Agora em z=25
    const wPart = 11; 
    const cw = 12;

    addWall(wPart, hubH, 1, hubX - 34.5, hubH / 2, hubZ + hubD / 2, matWall); 
    addWall(wPart, hubH, 1, hubX - 11.5, hubH / 2, hubZ + hubD / 2, matWall); 
    addWall(wPart, hubH, 1, hubX + 11.5, hubH / 2, hubZ + hubD / 2, matWall); 
    addWall(wPart, hubH, 1, hubX + 34.5, hubH / 2, hubZ + hubD / 2, matWall); 

    // Corredores do Hub
    const hcD = 16; 
    const hcZ = hubZ + hubD / 2 + hcD / 2; // 25 + 8 = 33
    const corrH = 16; 

    // Tapar os buracos da parede sul acima dos corredores
    addWall(cw, hubH - corrH, 1, hubX - 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX + 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);

    const matCor1 = new THREE.MeshStandardMaterial({ color: 0x334433, roughness: 0.9 }); // Esmeralda
    const matCor2 = new THREE.MeshStandardMaterial({ color: 0x443333, roughness: 0.9 }); // Carmesim
    const matCor3 = new THREE.MeshStandardMaterial({ color: 0x333344, roughness: 0.9 }); // Azul escuro

    // Corredor Esquerdo (Fácil / Seleção de Níveis) - Verde Esmeralda
    const hlX = hubX - 23;
    worldGroup.add(createFloor(cw, hcD, hlX, 0, hcZ, matFloor));
    worldGroup.add(createCeiling(cw, hcD, hlX, corrH, hcZ, matCeiling));
    addWall(1, corrH, hcD, hlX - cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(1, corrH, hcD, hlX + cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(cw, corrH, 1, hlX, corrH / 2, hcZ + hcD / 2, matWall); // Parede do fundo
    createWallTorch(hlX - cw / 2 + 0.2, 5, 30, Math.PI / 2, 0x33ff33); // Fogo Verde
    createWallTorch(hlX + cw / 2 - 0.2, 5, 30, -Math.PI / 2, 0x33ff33);

    // Corredor Central (Normal / Modo História) - Laranja/Vermelho Carmesim
    const hcX = hubX;
    worldGroup.add(createFloor(cw, hcD, hcX, 0, hcZ, matFloor));
    worldGroup.add(createCeiling(cw, hcD, hcX, corrH, hcZ, matCeiling));
    addWall(1, corrH, hcD, hcX - cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(1, corrH, hcD, hcX + cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(cw, corrH, 1, hcX, corrH / 2, hcZ + hcD / 2, matWall); // Parede do fundo
    createWallTorch(hcX - cw / 2 + 0.2, 5, 30, Math.PI / 2, 0xff3333); // Fogo Vermelho
    createWallTorch(hcX + cw / 2 - 0.2, 5, 30, -Math.PI / 2, 0xff3333);

    // Corredor Direito (Difícil / Modo Infinito) - Azul Escuro
    const hrX = hubX + 23;
    worldGroup.add(createFloor(cw, hcD, hrX, 0, hcZ, matFloor));
    worldGroup.add(createCeiling(cw, hcD, hrX, corrH, hcZ, matCeiling));
    addWall(1, corrH, hcD, hrX - cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(1, corrH, hcD, hrX + cw / 2, corrH / 2, hcZ, matCorridorWall);
    addWall(cw, corrH, 1, hrX, corrH / 2, hcZ + hcD / 2, matWall); // Parede do fundo
    createWallTorch(hrX - cw / 2 + 0.2, 5, 30, Math.PI / 2, 0x3333ff); // Fogo Azul
    createWallTorch(hrX + cw / 2 - 0.2, 5, 30, -Math.PI / 2, 0x3333ff);


    // ----------------------------------------------------
    // NÍVEL 2 (novo bloco longe do original)
    // Mantém as salas originais no mesmo local.
    // ----------------------------------------------------
    const level2W = 80;
    const level2D = 80;
    const level2H = 12;
    const level2X = 140;
    const level2Z = 0;

    worldGroup.add(createFloor(level2W, level2D, level2X, 0, level2Z, matFloor));
    worldGroup.add(createCeiling(level2W, level2D, level2X, level2H, level2Z, matCeiling));

    addWall(level2W, level2H, 1, level2X, level2H / 2, level2Z - level2D / 2, matWall);
    addWall(level2W, level2H, 1, level2X, level2H / 2, level2Z + level2D / 2, matWall);
    addWall(1, level2H, level2D, level2X - level2W / 2, level2H / 2, level2Z, matWall);
    addWall(1, level2H, level2D, level2X + level2W / 2, level2H / 2, level2Z, matWall);

    // ----------------------------------------------------
    // DEATHMATCH ARENA
    // ----------------------------------------------------
    const dmW = 50;
    const dmD = 50;
    const dmX = -250; // Bem afastado
    const dmZ = 0;

    worldGroup.add(createFloor(dmW, dmD, dmX, 0, dmZ, matFloor));
    worldGroup.add(createCeiling(dmW, dmD, dmX, roomHeight, dmZ, matCeiling));

    addWall(dmW, roomHeight, 1, dmX, roomHeight / 2, dmZ - dmD / 2, matWall);
    addWall(dmW, roomHeight, 1, dmX, roomHeight / 2, dmZ + dmD / 2, matWall);
    addWall(1, roomHeight, dmD, dmX - dmW / 2, roomHeight / 2, dmZ, matWall);
    addWall(1, roomHeight, dmD, dmX + dmW / 2, roomHeight / 2, dmZ, matWall);


    // ----------------------------------------------------
    // OBJETOS DECORATIVOS: PILARES (Construção com Primitivas)
    // ----------------------------------------------------
    // Pilares de pedra na Sala 1 — objeto complexo: CylinderGeometry stacked com topper
    // Pilares de pedra na Sala 1 — objeto complexo: CylinderGeometry stacked com topper
    function createPillar(x, z) {
        const group = new THREE.Group();

        const matPillar = new THREE.MeshStandardMaterial({
            map: texPillar,
            roughness: 0.9,
            metalness: 0.0
        });
        const matCapital = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 }); // Material nativo

        // Base (ligeiramente elevada do chão)
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.5, 8), matCapital);
        base.position.y = 0.25;
        group.add(base);

        // Fuste (corpo do pilar) — mais alto, até ao teto
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, roomHeight - 0.6, 8), matPillar);
        shaft.position.y = roomHeight / 2 + 0.1;
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        group.add(shaft);

        // Capitel (topo) — encostado ao teto
        const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.52, 0.55, 8), matCapital);
        capital.position.y = roomHeight - 0.15;
        group.add(capital);

        group.position.set(x, 0, z);
        scene.add(group);
        colliders.push(shaft); // O fuste bloqueia o jogador
        return group;
    }

    // Criar 4 pilares nas extremidades da Sala 1
    createPillar(-10, -8);
    createPillar(10, -8);
    createPillar(-10, 8);
    createPillar(10, 8);

    // ----------------------------------------------------
    // OBJETOS COMPLEXOS (Requisito 1 - Construção com Primitivas)
    // ----------------------------------------------------

    // ----------------------------------------------------
    // OBJETO COMPLEXO 3: TOCHA DE PAREDE (5 primitivas + textura emissiva + PointLight)
    // Demonstra: BoxGeo + CylinderGeo + ConeGeo + TorusGeo + SphereGeo
    //            Material nativo (suporte) + Textura importada (parede) + Emissive (chama)
    // ----------------------------------------------------
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833) {
        const group = new THREE.Group();

        // 1. Suporte preso à parede (BoxGeometry com textura)
        const matSupport = new THREE.MeshStandardMaterial({
            map: texWall, // Textura importada
            color: 0x555555,
            roughness: 0.9
        });
        const support = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.5), matSupport);
        support.position.set(0, 0.2, 0.25);
        group.add(support);

        // 2. Haste de metal (CylinderGeometry — material nativo)
        const matIron = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6), matIron);
        stem.position.set(0, 0.3, 0.35);
        group.add(stem);

        // 3. Recipiente da chama (CylinderGeometry c/ textura wall — material misto)
        const matCup = new THREE.MeshStandardMaterial({
            map: texWall, // Textura importada
            color: 0x4a3010,
            roughness: 0.8
        });
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.18, 8), matCup);
        cup.position.set(0, 0.64, 0.35);
        group.add(cup);

        // 4. Rebordo (TorusGeometry — material nativo)
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 8), matIron);
        rim.position.set(0, 0.73, 0.35);
        rim.rotation.x = Math.PI / 2;
        group.add(rim);

        // 5. Chama (ConeGeometry — material emissivo, com cor dinâmica)
        const matFlame = new THREE.MeshStandardMaterial({
            color: lightColor,
            emissive: new THREE.Color(lightColor),
            emissiveIntensity: 1.5,
            roughness: 1.0,
            transparent: true,
            opacity: 0.9
        });
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame);
        flame.position.set(0, 0.92, 0.35);
        group.add(flame);

        // 6. Brasa central (SphereGeometry — núcleo quente dinâmico)
        const matEmber = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: new THREE.Color(lightColor),
            emissiveIntensity: 2.0
        });
        const ember = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), matEmber);
        ember.position.set(0, 0.74, 0.35);
        group.add(ember);

        group.position.set(x, y, z);
        group.rotation.y = rotY;
        scene.add(group);

        // PointLight que simula a luz da tocha com a nova cor
        const torchLight = new THREE.PointLight(lightColor, 1.2, 8);
        torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
        scene.add(torchLight);
        torchLights.push({ light: torchLight, baseIntensity: 1.2, flameMesh: flame, emberMesh: ember });

        return group;
    }

    // Colocar tochas nas paredes da Sala 1 (y=5.0 para ficarem mais altas na parede)
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z - 8, Math.PI / 2);   // Parede esquerda Norte
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z + 8, Math.PI / 2);   // Parede esquerda Sul
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z - 8, -Math.PI / 2);  // Parede direita Norte
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z + 8, -Math.PI / 2);  // Parede direita Sul
    // Tochas no Corredor
    createWallTorch(corridorX - corridorW / 2 + 0.2, 5.0, corridorZ, Math.PI / 2);
    createWallTorch(corridorX + corridorW / 2 - 0.2, 5.0, corridorZ, -Math.PI / 2);

    // Tochas na Sala 2
    createWallTorch(room2X - room2W / 2 + 0.2, 5.0, room2Z - 5, Math.PI / 2);
    createWallTorch(room2X + room2W / 2 - 0.2, 5.0, room2Z - 5, -Math.PI / 2);
    // Tochas no HUB (Sala inicial)
    createWallTorch(hubX - 25, 5.0, hubZ - 29.8, 0); // Parede Norte (Esq)
    createWallTorch(hubX + 25, 5.0, hubZ - 29.8, 0); // Parede Norte (Dir)
    createWallTorch(hubX - 39.8, 5.0, hubZ - 15, Math.PI / 2); // Parede Oeste (Norte)
    createWallTorch(hubX - 39.8, 5.0, hubZ + 15, Math.PI / 2); // Parede Oeste (Sul)
    createWallTorch(hubX + 39.8, 5.0, hubZ - 15, -Math.PI / 2); // Parede Este (Norte)
    createWallTorch(hubX + 39.8, 5.0, hubZ + 15, -Math.PI / 2); // Parede Este (Sul)
    
    // Tochas na Parede Sul (a parede dos portais) - entre os portais
    createWallTorch(hubX - 11.5, 5.0, hubZ + 24.8, Math.PI); // Entre portal Esquerdo e Central
    createWallTorch(hubX + 11.5, 5.0, hubZ + 24.8, Math.PI); // Entre portal Central e Direito

    // 1. Heavy Plasma Cannon — construído com primitivas
    function createWeaponPickup(x, y, z) {
        const group = new THREE.Group();

        // Paleta de cores simples e visível
        const matBody = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7, roughness: 0.3 });
        const matDark = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.2 });
        const matOrange = new THREE.MeshStandardMaterial({ color: 0xff5500, metalness: 0.3, roughness: 0.5 });
        const matEnergy = new THREE.MeshStandardMaterial({
            color: 0xff8800,
            emissive: new THREE.Color(0xff6600),
            emissiveIntensity: 3.0,
            roughness: 0.0,
            metalness: 0.0,
        });
        const matGlow = new THREE.MeshStandardMaterial({
            color: 0xffaa00,
            emissive: new THREE.Color(0xff5500),
            emissiveIntensity: 2.0,
            transparent: true,
            opacity: 0.7,
        });

        // Corpo principal: tubo octogonal
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 8), matBody);
        body.rotation.x = Math.PI / 2;
        group.add(body);

        // Tampa traseira
        const capBack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.18, 8), matDark);
        capBack.rotation.x = Math.PI / 2;
        capBack.position.z = -0.79;
        group.add(capBack);

        // Calha superior
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 1.2), matDark);
        rail.position.set(0, 0.28, -0.1);
        group.add(rail);

        // Parafusos na calha (laranja)
        for (const pz of [-0.3, 0.3]) {
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 6), matOrange);
            bolt.position.set(0, 0.34, pz);
            group.add(bolt);
        }

        // Punho inferior
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.28), matDark);
        grip.position.set(0, -0.34, -0.2);
        group.add(grip);

        // Painéis laterais laranja
        for (const side of [-1, 1]) {
            const vent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.55), matOrange);
            vent.position.set(side * 0.25, 0.05, 0.1);
            group.add(vent);
        }

        // Anel exterior da boca
        const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.07, 8, 20), matDark);
        muzzleRing.rotation.x = Math.PI / 2;
        muzzleRing.position.z = 0.72;
        group.add(muzzleRing);

        // Anel interno emissivo
        const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 20), matGlow);
        glowRing.rotation.x = Math.PI / 2;
        glowRing.position.z = 0.74;
        group.add(glowRing);

        // Esfera de plasma (nucleo laranja)
        const plasma = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 14), matEnergy);
        plasma.position.z = 0.72;
        group.add(plasma);

        group.position.set(x, y, z);
        scene.add(group);
        return group;
    }

    // 2. Municao Plasma - 2 cilindros colados
    function createAmmoCrate(x, y, z) {
        const group = new THREE.Group();
        const len = 0.42, r = 0.14;
        const matCap = new THREE.MeshBasicMaterial({ color: 0x282828 });
        const matDark = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
        const matGlass = new THREE.MeshStandardMaterial({ color: 0x221100, transparent: true, opacity: 0.30, side: THREE.DoubleSide });
        const matCore = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: new THREE.Color(0xff4400), emissiveIntensity: 8.0 });
        for (const yOff of [r, -r]) {
            // Nucleo emissivo
            const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, len, 12), matCore);
            core.rotation.x = Math.PI / 2; core.position.y = yOff; group.add(core);
            // Casca transparente
            const shell = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), matGlass);
            shell.rotation.x = Math.PI / 2; shell.position.y = yOff; group.add(shell);
            // Detalhes nas pontas
            for (const ze of [len / 2, -len / 2]) {
                const sign = ze > 0 ? 1 : -1;
                // Tampa principal — mais larga e grossa que o corpo
                const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.08, 14), matCap);
                cap.rotation.x = Math.PI / 2; cap.position.set(0, yOff, ze + sign * 0.04); group.add(cap);
                // Anel interior
                const innerRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.75, 0.018, 8, 16), matDark);
                innerRing.position.set(0, yOff, ze + sign * 0.09);
                innerRing.rotation.y = Math.PI / 2; group.add(innerRing);
                // Nozzle
                const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.38, r * 0.50, 0.04, 10), matDark);
                nozzle.rotation.x = Math.PI / 2; nozzle.position.set(0, yOff, ze + sign * 0.115); group.add(nozzle);
            }
        }
        group.position.set(x, y, z);
        scene.add(group);
        return group;
    }

    // 3. Munição Shotgun (Placeholder para o GLB)
    function createShotgunAmmo(x, y, z) {
        const group = new THREE.Group();
        group.position.set(x, y, z);
        scene.add(group);
        return group;
    }

    // Criar os objetos na Sala 1
    const weapon1 = createWeaponPickup(room1X - 3, 1.2, room1Z + 5);
    const ammoRPG = createAmmoCrate(room1X - 3, 0.5, room1Z + 7); // Perto do RPG
    const ammoShotgun = createShotgunAmmo(room1X + 3, 0.5, room1Z + 5); // No outro lado

    // Porta vertical
    const doorWidth = corridorW - 0.25;
    // Porta deve ir do chão ao teto
    const doorHeight = roomHeight;
    const doorDepth = 0.35;
    const doorGeo = new THREE.BoxGeometry(doorWidth, doorHeight, doorDepth);
    const door1 = new THREE.Mesh(doorGeo, matDoor);
    const doorClosedY = doorHeight / 2;
    door1.position.set(corridorX, doorClosedY, corridorZ + 1.5);
    door1.castShadow = true;
    door1.receiveShadow = true;
    door1.userData = {
        isDoor: true,
        isOpen: false,
        closedY: doorClosedY,
        // Quando abre, o fundo da porta deve ficar acima do teto
        openY: roomHeight + doorHeight / 2 + 0.2,
        animSpeed: 4.0,
        interactDistance: 3.2,
    };
    worldGroup.add(door1);
    colliders.push(door1);
    // ----------------------------------------------------
    // PIT ROOM (Sala com Profundidade - Nível 4)
    // ----------------------------------------------------
    const pitW = 100;
    const pitD = 100;
    const pitX = 0;
    const pitZ = 150;
    const pitDepth = -20;
    const pitLedge = 15; // Largura do rebordo superior
    const pitCeilY = 15;
    
    // Teto principal da sala
    worldGroup.add(createCeiling(pitW, pitD, pitX, pitCeilY, pitZ, matCeiling));
    
    // Chão do fundo
    worldGroup.add(createFloor(pitW - pitLedge*2, pitD - pitLedge*2, pitX, pitDepth, pitZ, matFloor));
    
    // 4 Rebordos superiores (y = 0)
    worldGroup.add(createFloor(pitW, pitLedge, pitX, 0, pitZ - pitD/2 + pitLedge/2, matFloor)); // Norte
    worldGroup.add(createFloor(pitW, pitLedge, pitX, 0, pitZ + pitD/2 - pitLedge/2, matFloor)); // Sul
    worldGroup.add(createFloor(pitLedge, pitD - pitLedge*2, pitX - pitW/2 + pitLedge/2, 0, pitZ, matFloor)); // Oeste
    worldGroup.add(createFloor(pitLedge, pitD - pitLedge*2, pitX + pitW/2 - pitLedge/2, 0, pitZ, matFloor)); // Este
    
    const extWallH = pitCeilY - pitDepth;
    const extWallY = pitDepth + extWallH/2;
    
    // Paredes exteriores
    addWall(pitW, extWallH, 1, pitX, extWallY, pitZ - pitD/2, matWall); // Norte
    addWall(pitW, extWallH, 1, pitX, extWallY, pitZ + pitD/2, matWall); // Sul
    addWall(1, extWallH, pitD, pitX - pitW/2, extWallY, pitZ, matWall); // Oeste
    addWall(1, extWallH, pitD, pitX + pitW/2, extWallY, pitZ, matWall); // Este
    
    // Paredes interiores do fosso (do rebordo y=0 até ao fundo y=-20)
    const intWallH = 20;
    const intWallY = pitDepth + intWallH/2;
    addWall(pitW - pitLedge*2, intWallH, 1, pitX, intWallY, pitZ - pitD/2 + pitLedge, matWall);
    addWall(pitW - pitLedge*2, intWallH, 1, pitX, intWallY, pitZ + pitD/2 - pitLedge, matWall);
    addWall(1, intWallH, pitD - pitLedge*2, pitX - pitW/2 + pitLedge, intWallY, pitZ, matWall);
    addWall(1, intWallH, pitD - pitLedge*2, pitX + pitW/2 - pitLedge, intWallY, pitZ, matWall);

    // Plataformas (Degraus) para descer do Sul para o Centro
    for(let i=1; i<=4; i++) {
        const stepY = i * -4;
        const stepZ = (pitZ + pitD/2 - pitLedge) - i * 8; // Avança do sul para o centro
        worldGroup.add(createFloor(20, 8, pitX, stepY, stepZ, matFloor));
        addWall(20, Math.abs(stepY - pitDepth), 8, pitX, pitDepth + Math.abs(stepY - pitDepth)/2, stepZ, matWall);
    }
    
    // Obstáculos no fundo
    addWall(5, 5, 5, pitX - 20, pitDepth + 2.5, pitZ, matWall);
    addWall(5, 5, 5, pitX + 20, pitDepth + 2.5, pitZ, matWall);
    addWall(8, 3, 2, pitX, pitDepth + 1.5, pitZ - 20, matWall);

    scene.add(worldGroup);

    // ----------------------------------------------------
    // OBJETOS COM ANIMAÇÃO CUSTOMIZADA
    // ----------------------------------------------------

    return {
        objetosAnimados: [weapon1, ammoRPG, ammoShotgun],
        colliders,
        portas: [door1],
        tetos,       // Para o app.js poder controlar visibilidade no mapa
        torchLights,  // Para o app.js animar o flickering das tochas
        layout: {
            roomHeight,
            hub: { x: hubX, z: spawnZ, y: 5 }, // Alinhado com as novas escadas
            room1: { x: room1X, z: room1Z, w: room1W, d: room1D },
            corridor: { x: corridorX, z: corridorZ, w: corridorW, d: corridorD },
            room2: { x: room2X, z: room2Z, w: room2W, d: room2D },
            level2: { x: level2X, z: level2Z, w: level2W, d: level2D },
            deathmatch: { x: dmX, z: dmZ, w: dmW, d: dmD },
            pitRoom: { x: pitX, z: pitZ + pitD / 2 - pitLedge / 2, y: 0, w: pitW, d: pitD }, // Ponto de spawn no rebordo sul
        }
    };
}
