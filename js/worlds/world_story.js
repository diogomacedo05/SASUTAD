import * as THREE from 'three';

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
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833) {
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
        const torchLight = new THREE.PointLight(lightColor, 2.0, 12);
        torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
        scene.add(torchLight);
        torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: ember });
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
        scene.add(group); colliders.push(shaft);
        return group;
    }

    // ---- Layout ----
    const roomHeight = 7;
    const room1W = 40, room1D = 40, room1X = 0, room1Z = 0;
    worldGroup.add(createFloor(room1W, room1D, room1X, 0, room1Z, matFloor));
    worldGroup.add(createCeiling(room1W, room1D, room1X, roomHeight, room1Z, matCeiling));
    addWall(room1W, roomHeight, 1, room1X, roomHeight / 2, room1Z - room1D / 2, matWall);
    addWall(1, roomHeight, room1D, room1X - room1W / 2, roomHeight / 2, room1Z, matWall);
    addWall(1, roomHeight, room1D, room1X + room1W / 2, roomHeight / 2, room1Z, matWall);
    addWall(room1W / 2 - 2, roomHeight, 1, room1X - (room1W / 4 + 1), roomHeight / 2, room1Z + room1D / 2, matWall);
    addWall(room1W / 2 - 2, roomHeight, 1, room1X + (room1W / 4 + 1), roomHeight / 2, room1Z + room1D / 2, matWall);

    createPillar(-10, -8, roomHeight);
    createPillar(10, -8, roomHeight);
    createPillar(-10, 8, roomHeight);
    createPillar(10, 8, roomHeight);

    const corridorW = 6, corridorD = 15;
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
    const floor2H = 6;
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

    // Tochas no 2º andar
    createWallTorch(room3X - room3W / 2 + 0.2, roomHeight + 3.5, room3Z, Math.PI / 2);
    createWallTorch(room3X + room3W / 2 - 0.2, roomHeight + 3.5, room3Z, -Math.PI / 2);

    // --- CORREDOR DO 2º ANDAR → ARENA DO BOSS ---
    const bcD    = 10;
    const bcX    = room3X;
    const bcZn   = room3Z + room3D / 2;       // z onde começa o corredor (=141)
    const bcCZ   = bcZn + bcD / 2;            // centro do corredor (=146)
    const bcEndZ = bcZn + bcD;                // fim do corredor (=151)

    // Piso (plano duplo: teto do espaço abaixo + chão do corredor)
    const bcFloor = new THREE.Mesh(new THREE.PlaneGeometry(bcW, bcD), matCeiling);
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

    // Tocha no corredor
    createWallTorch(bcX - bcW / 2 + 0.2, roomHeight + 3.0, bcCZ, Math.PI / 2);

    // --- ARENA DO BOSS ---
    const baW  = 24, baD = 24;
    const baX  = bcX;
    const baCZ = bcEndZ + baD / 2;            // centro da arena (=163)

    // Piso da arena
    const baFloor = new THREE.Mesh(new THREE.PlaneGeometry(baW, baD), matCeiling);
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

    // Tochas dramáticas na arena (4 cantos)
    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ - baD / 4, Math.PI / 2);
    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ + baD / 4, Math.PI / 2);
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ - baD / 4, -Math.PI / 2);
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ + baD / 4, -Math.PI / 2);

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
        openY:   roomHeight + bossDoorH + bossDoorH / 2 + 0.2,
        animSpeed: 3.0,
        interactDistance: 4.0,
        // Coordenadas para deteção da arena (usadas em app.js para ativar boss)
        arenaCenter: new THREE.Vector3(baX, roomHeight + 1.5, baCZ)
    };
    worldGroup.add(bossDoor);
    colliders.push(bossDoor);

    // Nivel 2
    const level2W = 80, level2D = 80, level2H = 12, level2X = 140, level2Z = 0;
    worldGroup.add(createFloor(level2W, level2D, level2X, 0, level2Z, matFloor));
    worldGroup.add(createCeiling(level2W, level2D, level2X, level2H, level2Z, matCeiling));
    addWall(level2W, level2H, 1, level2X, level2H / 2, level2Z - level2D / 2, matWall);
    addWall(level2W, level2H, 1, level2X, level2H / 2, level2Z + level2D / 2, matWall);
    addWall(1, level2H, level2D, level2X - level2W / 2, level2H / 2, level2Z, matWall);
    addWall(1, level2H, level2D, level2X + level2W / 2, level2H / 2, level2Z, matWall);

    // Tochas
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z - 8, Math.PI / 2);
    createWallTorch(room1X - room1W / 2 + 0.2, 5.0, room1Z + 8, Math.PI / 2);
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z - 8, -Math.PI / 2);
    createWallTorch(room1X + room1W / 2 - 0.2, 5.0, room1Z + 8, -Math.PI / 2);
    createWallTorch(corridorX - corridorW / 2 + 0.2, 5.0, corridorZ, Math.PI / 2);
    createWallTorch(corridorX + corridorW / 2 - 0.2, 5.0, corridorZ, -Math.PI / 2);
    createWallTorch(room2X - room2W / 2 + 0.2, 5.0, room2Z - 5, Math.PI / 2);
    createWallTorch(room2X + room2W / 2 - 0.2, 5.0, room2Z - 5, -Math.PI / 2);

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
        group.position.set(x, y, z); scene.add(group); return group;
    }
    function createAmmoCrate(x, y, z) {
        const group = new THREE.Group();
        const len = 0.42, r = 0.14;
        const matCap = new THREE.MeshBasicMaterial({ color: 0x282828 });
        const matDark = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
        const matGlass = new THREE.MeshStandardMaterial({ color: 0x221100, transparent: true, opacity: 0.30, side: THREE.DoubleSide });
        const matCore = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: new THREE.Color(0xff4400), emissiveIntensity: 8.0 });
        for (const yOff of [r, -r]) {
            const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, len, 12), matCore); core.rotation.x = Math.PI / 2; core.position.y = yOff; group.add(core);
            const shell = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), matGlass); shell.rotation.x = Math.PI / 2; shell.position.y = yOff; group.add(shell);
            for (const ze of [len / 2, -len / 2]) {
                const sign = ze > 0 ? 1 : -1;
                const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.08, 14), matCap); cap.rotation.x = Math.PI / 2; cap.position.set(0, yOff, ze + sign * 0.04); group.add(cap);
                const innerRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.75, 0.018, 8, 16), matDark); innerRing.position.set(0, yOff, ze + sign * 0.09); innerRing.rotation.y = Math.PI / 2; group.add(innerRing);
                const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.38, r * 0.50, 0.04, 10), matDark); nozzle.rotation.x = Math.PI / 2; nozzle.position.set(0, yOff, ze + sign * 0.115); group.add(nozzle);
            }
        }
        group.position.set(x, y, z); scene.add(group); return group;
    }

    // Pickups: lanca-missel no cantinho logo após sair da sala dos inimigos (célula 1,1)
    const weaponCell = cellToWorld(1, 1);
    const weapon1 = createWeaponPickup(weaponCell.x, 1, weaponCell.z);
    const ammoRPG = createAmmoCrate(weaponCell.x, 0.5, weaponCell.z - 2);

    // ammoShotgun: grupo vazio — o visual e definido pelo shotgunshells.glb carregado em app.js
    const ammoShotgunGroup = new THREE.Group();
    ammoShotgunGroup.position.set(room1X + 12, 0.5, room1Z + 5);
    scene.add(ammoShotgunGroup);
    const ammoShotgun = ammoShotgunGroup;

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        portas: [door1, bossDoor],
        elevadores: [elevPlatform],
        bossDoor,
        bossSpawn: new THREE.Vector3(baX, roomHeight + 1, baCZ),
        tetos,
        torchLights,
        objetosAnimados: [weapon1, ammoRPG, ammoShotgun],
        layout: {
            roomHeight,
            room1: { x: room1X, z: room1Z, w: room1W, d: room1D },
            corridor: { x: corridorX, z: corridorZ, w: corridorW, d: corridorD },
            room2: { x: room2X, z: room2Z, w: room2W, d: room2D },
            level2: { x: level2X, z: level2Z, w: level2W, d: level2D },
            sala1Spawn: new THREE.Vector3(room1X, 3, room1Z),
            level2Spawn: new THREE.Vector3(level2X, 3, level2Z),
        }
    };
}
