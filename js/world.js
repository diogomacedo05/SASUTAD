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
        color: 0x555555,      // Tonalidade cinzenta escura sobre a textura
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

    addWall(room2W, roomHeight, 1, room2X, roomHeight / 2, room2Z + room2D / 2, matWall);
    addWall(1, roomHeight, room2D, room2X - room2W / 2, roomHeight / 2, room2Z, matWall);
    addWall(1, roomHeight, room2D, room2X + room2W / 2, roomHeight / 2, room2Z, matWall);

    addWall((room2W - corridorW) / 2, roomHeight, 1, room2X - corridorW / 2 - (room2W - corridorW) / 4, roomHeight / 2, room2Z - room2D / 2, matWall);
    addWall((room2W - corridorW) / 2, roomHeight, 1, room2X + corridorW / 2 + (room2W - corridorW) / 4, roomHeight / 2, room2Z - room2D / 2, matWall);


    // ----------------------------------------------------
    // NÍVEL 2 (novo bloco longe do original)
    // Mantém as salas originais no mesmo local.
    // ----------------------------------------------------
    const level2W = 80;
    const level2D = 80;
    const level2X = 140;
    const level2Z = 0;

    worldGroup.add(createFloor(level2W, level2D, level2X, 0, level2Z, matFloor));
    worldGroup.add(createCeiling(level2W, level2D, level2X, roomHeight, level2Z, matCeiling));

    addWall(level2W, roomHeight, 1, level2X, roomHeight / 2, level2Z - level2D / 2, matWall);
    addWall(level2W, roomHeight, 1, level2X, roomHeight / 2, level2Z + level2D / 2, matWall);
    addWall(1, roomHeight, level2D, level2X - level2W / 2, roomHeight / 2, level2Z, matWall);
    addWall(1, roomHeight, level2D, level2X + level2W / 2, roomHeight / 2, level2Z, matWall);


    // ----------------------------------------------------
    // OBJETOS DECORATIVOS: PILARES (Construção com Primitivas)
    // ----------------------------------------------------
    // Pilares de pedra na Sala 1 — objeto complexo: CylinderGeometry stacked com topper
    function createPillar(x, z) {
        const group = new THREE.Group();
        const matPillar = new THREE.MeshStandardMaterial({
            map: texWall, // Textura importada de pedra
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
    createPillar( 10, -8);
    createPillar(-10,  8);
    createPillar( 10,  8);

    // ----------------------------------------------------
    // OBJETOS COMPLEXOS (Requisito 1 - Construção com Primitivas)
    // ----------------------------------------------------

    // ----------------------------------------------------
    // OBJETO COMPLEXO 3: TOCHA DE PAREDE (5 primitivas + textura emissiva + PointLight)
    // Demonstra: BoxGeo + CylinderGeo + ConeGeo + TorusGeo + SphereGeo
    //            Material nativo (suporte) + Textura importada (parede) + Emissive (chama)
    // ----------------------------------------------------
    function createWallTorch(x, y, z, rotY) {
        const group = new THREE.Group();

        // 1. Suporte de parede (BoxGeometry — material nativo metálico)
        const matIron = new THREE.MeshStandardMaterial({
            color: 0x3a3a3a,
            metalness: 0.9,
            roughness: 0.3
        });
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.35), matIron);
        bracket.position.set(0, 0, 0.175);
        group.add(bracket);

        // 2. Haste vertical (CylinderGeometry — material nativo)
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), matIron);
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

        // 5. Chama (ConeGeometry — material emissivo, sem textura = material nativo puro)
        const matFlame = new THREE.MeshStandardMaterial({
            color: 0xff6600,
            emissive: new THREE.Color(0xff3300),
            emissiveIntensity: 1.5,
            roughness: 1.0,
            transparent: true,
            opacity: 0.9
        });
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame);
        flame.position.set(0, 0.92, 0.35);
        group.add(flame);

        // 6. Brasa central (SphereGeometry — emissive intenso = efeito de núcleo quente)
        const matEmber = new THREE.MeshStandardMaterial({
            color: 0xffcc00,
            emissive: new THREE.Color(0xffaa00),
            emissiveIntensity: 2.0
        });
        const ember = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), matEmber);
        ember.position.set(0, 0.74, 0.35);
        group.add(ember);

        group.position.set(x, y, z);
        group.rotation.y = rotY;
        scene.add(group);

        // PointLight que simula a luz da tocha
        const torchLight = new THREE.PointLight(0xff8833, 2.0, 12);
        torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
        scene.add(torchLight);
        torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: ember });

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

    // 1. Lança-Mísseis (Usa Materiais Nativos)
    function createWeaponPickup(x, y, z) {
        const group = new THREE.Group();
        const matGunMetal = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8, roughness: 0.3 });
        const matDetails = new THREE.MeshStandardMaterial({ color: 0x8B0000 });

        const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 1.2), matGunMetal);
        group.add(body);

        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.5, 8), matGunMetal);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.z = 0.5;
        group.add(barrel);

        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.2, 8), matDetails);
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.z = 1.25;
        group.add(muzzle);

        group.position.set(x, y, z);
        scene.add(group);
        return group;
    }

    // 2. Caixa de Munições RPG (Crate Clássica)
    function createAmmoCrate(x, y, z) {
        const group = new THREE.Group();
        const crateTex = textureLoader.load('./Images/ammunition.png');
        const crateMat = new THREE.MeshStandardMaterial({ map: crateTex });

        const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), crateMat);
        group.add(body);

        const metalMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9 });
        const edgeGeo = new THREE.BoxGeometry(0.85, 0.1, 0.1);
        for (let i = 0; i < 4; i++) {
            const edge = new THREE.Mesh(edgeGeo, metalMat);
            edge.position.y = (i < 2 ? 0.4 : -0.4);
            edge.position.z = (i % 2 === 0 ? 0.4 : -0.4);
            group.add(edge);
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
    const doorHeight = 4.2;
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
        openY: roomHeight + 2.0,
        animSpeed: 4.0,
        interactDistance: 3.2,
    };
    worldGroup.add(door1);
    colliders.push(door1);

    scene.add(worldGroup);

    return {
        objetosAnimados: [weapon1, ammoRPG, ammoShotgun],
        colliders,
        portas: [door1],
        tetos,       // Para o app.js poder controlar visibilidade no mapa
        torchLights,  // Para o app.js animar o flickering das tochas
        layout: {
            roomHeight,
            room1: { x: room1X, z: room1Z, w: room1W, d: room1D },
            corridor: { x: corridorX, z: corridorZ, w: corridorW, d: corridorD },
            room2: { x: room2X, z: room2Z, w: room2W, d: room2D },
            level2: { x: level2X, z: level2Z, w: level2W, d: level2D },
        }
    };
}
