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

    // ----------------------------------------------------
    // MATERIAIS BÁSICOS (Placeholders temporários para a T2)
    // ----------------------------------------------------
    const matFloor = new THREE.MeshStandardMaterial({ color: 0x444444 }); // Cinza escuro
    const matWall = new THREE.MeshStandardMaterial({ color: 0x8B0000 });  // Vermelho sangue escuro ("Retro Quake vibe")
    const matCeiling = new THREE.MeshStandardMaterial({ color: 0x111111 });// Quase preto
    const matCorridorWall = new THREE.MeshStandardMaterial({ color: 0x554433 }); // Castanho sujo
    const matDoor = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.9, metalness: 0.1 });

    // Utilizando a classe genérica de paredes que ajudará na manutenção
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
        mesh.rotation.x = -Math.PI / 2; // deitar no chão
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        return mesh;
    }

    function createCeiling(w, d, x, y, z, material) {
        const geo = new THREE.PlaneGeometry(w, d);
        const mesh = new THREE.Mesh(geo, material);
        mesh.rotation.x = Math.PI / 2; // virado para baixo
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        return mesh;
    }

    // ----------------------------------------------------
    // SALA 1 (Sala de Spawn)
    // ----------------------------------------------------
    const room1W = 20;
    const room1D = 20;
    const roomHeight = 6;
    const room1X = 0;
    const room1Z = 0;

    // Chão e Teto Sala 1
    worldGroup.add(createFloor(room1W, room1D, room1X, 0, room1Z, matFloor));
    worldGroup.add(createCeiling(room1W, room1D, room1X, roomHeight, room1Z, matCeiling));

    // Paredes Sala 1
    // Parede Traseira
    addWall(room1W, roomHeight, 1, room1X, roomHeight/2, room1Z - room1D/2, matWall);
    // Parede Esquerda
    addWall(1, roomHeight, room1D, room1X - room1W/2, roomHeight/2, room1Z, matWall);
    // Parede Direita
    addWall(1, roomHeight, room1D, room1X + room1W/2, roomHeight/2, room1Z, matWall);
    // Parede Frontal (com uma abertura no meio para o corredor)
    // Parte esquerda da parede frontal
    addWall(room1W/2 - 2, roomHeight, 1, room1X - (room1W/4 + 1), roomHeight/2, room1Z + room1D/2, matWall);
    // Parte direita da parede frontal
    addWall(room1W/2 - 2, roomHeight, 1, room1X + (room1W/4 + 1), roomHeight/2, room1Z + room1D/2, matWall);


    // ----------------------------------------------------
    // CORREDOR (ligando Sala 1 a Sala 2)
    // ----------------------------------------------------
    const corridorW = 4; // Largura do corredor (tem de bater certo com a abertura acima "4" -> +-2)
    const corridorD = 15;
    const corridorX = room1X; // Centrado
    const corridorZ = room1Z + room1D/2 + corridorD/2; // Ao lado da parede frontal

    worldGroup.add(createFloor(corridorW, corridorD, corridorX, 0, corridorZ, matFloor));
    worldGroup.add(createCeiling(corridorW, corridorD, corridorX, roomHeight, corridorZ, matCeiling));

    // Parede Esquerda do Corredor
    addWall(1, roomHeight, corridorD, corridorX - corridorW/2, roomHeight/2, corridorZ, matCorridorWall);
    // Parede Direita do Corredor
    addWall(1, roomHeight, corridorD, corridorX + corridorW/2, roomHeight/2, corridorZ, matCorridorWall);


    // ----------------------------------------------------
    // SALA 2 (Exploração)
    // ----------------------------------------------------
    const room2W = 30;
    const room2D = 20;
    const room2X = corridorX;
    const room2Z = corridorZ + corridorD/2 + room2D/2;

    worldGroup.add(createFloor(room2W, room2D, room2X, 0, room2Z, matFloor));
    worldGroup.add(createCeiling(room2W, room2D, room2X, roomHeight, room2Z, matCeiling));

    // Parede Frontal (Fim da Sala 2)
    addWall(room2W, roomHeight, 1, room2X, roomHeight/2, room2Z + room2D/2, matWall);
    // Parede Esquerda
    addWall(1, roomHeight, room2D, room2X - room2W/2, roomHeight/2, room2Z, matWall);
    // Parede Direita
    addWall(1, roomHeight, room2D, room2X + room2W/2, roomHeight/2, room2Z, matWall);
    
    // Parede Traseira da Sala 2 (com abertura para o corredor de trás)
    addWall((room2W - corridorW)/2, roomHeight, 1, room2X - corridorW/2 - (room2W - corridorW)/4, roomHeight/2, room2Z - room2D/2, matWall);
    addWall((room2W - corridorW)/2, roomHeight, 1, room2X + corridorW/2 + (room2W - corridorW)/4, roomHeight/2, room2Z - room2D/2, matWall);


    // ----------------------------------------------------
    // OBJETOS INTERATIVOS / PLACEHOLDERS
    // ----------------------------------------------------
    // Pilar ou obstáculo no meio da Sala 2
    const pillarGeo = new THREE.CylinderGeometry(1, 1, roomHeight, 16);
    const matPillar = new THREE.MeshStandardMaterial({ color: 0x555555 });
    const pillar1 = new THREE.Mesh(pillarGeo, matPillar);
    pillar1.position.set(room2X, roomHeight/2, room2Z);
    worldGroup.add(pillar1);
    colliders.push(pillar1);

    // Porta vertical no corredor (abre para cima ao interagir)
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


    // Adicionar tudo à cena
    scene.add(worldGroup);

    // Retorna objetos animados + colliders para colisão Box3 com sliding
    return { objetosAnimados: [], colliders, portas: [door1] };
}
