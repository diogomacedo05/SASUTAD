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

    const matCeiling = new THREE.MeshStandardMaterial({ color: 0x111111 }); // Apenas cor (Material Nativo)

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
    // OBJETOS COMPLEXOS (Requisito 1 - Construção com Primitivas)
    // ----------------------------------------------------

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

    // 2. Caixa de Munições (Mistura Textura Importada + Materiais Nativos)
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

    // Criar os objetos na Sala 1
    const weapon1 = createWeaponPickup(room1X - 3, 1.2, room1Z + 5);
    const ammo1 = createAmmoCrate(room1X + 3, 0.5, room1Z + 5);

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
        objetosAnimados: [weapon1, ammo1],
        colliders,
        portas: [door1],
        tetos // Retornar para o app.js poder controlar
    };
}
