import * as THREE from 'three';
import { TorchBatch } from '../props/torch.js';

/**
 * Constrói o HUB principal (sala inicial Quake-style).
 * Retorna { worldGroup, colliders, torchLights, layout }
 */
export function buildHub(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Hub';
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
    const texFloor = loadRetroTexture('./Images/floor.png', 4, 4);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);

    const matFloor = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });
    const matCorridorWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });

    // --- Helpers ---
    function createWall(w, h, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = false; mesh.receiveShadow = true;
        return mesh;
    }
    function addWall(w, h, d, x, y, z, mat) {
        const wall = createWall(w, h, d, x, y, z, mat);
        worldGroup.add(wall);
        colliders.push(wall);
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
        mesh.position.set(x, y + 0.25, z); // face inferior fica em y+0.125, acima do topo das paredes (evita Z-fighting)
        mesh.receiveShadow = true;
        mesh.userData.isCeiling = true; // snapObjectToFloor ignora tetos (drops não vão para cima do mapa)
        tetos.push(mesh);
        colliders.push(mesh);
        return mesh;
    }
    /** Acumula no batch — InstancedMesh construído em _buildTorches() antes de scene.add. */
    const _torchBatch = new TorchBatch();
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833) {
        _torchBatch.add(x, y, z, rotY, { texWall, lightColor, withLight: true, lightRadius: 12 });
    }

    // --- Layout HUB ---
    const hubW = 80, hubD = 50, hubH = 18;
    const hubX = -150, hubZ = 0;

    worldGroup.add(createFloor(hubW, hubD, hubX, 0, hubZ, matFloor));
    worldGroup.add(createCeiling(hubW, hubD, hubX, hubH, hubZ, matCeiling));

    addWall(hubW, hubH, 1, hubX, hubH / 2, hubZ - hubD / 2, matWall);
    addWall(1, hubH, hubD, hubX + hubW / 2, hubH / 2, hubZ, matWall);
    addWall(1, hubH, hubD, hubX - hubW / 2, hubH / 2, hubZ, matWall);

    // Degraus Spawn
    const spawnZ = hubZ - hubD / 2 + 8;
    worldGroup.add(createFloor(30, 16, hubX, 1, spawnZ, matWall));
    worldGroup.add(createFloor(24, 10, hubX, 2, hubZ - hubD / 2 + 5, matWall));
    addWall(30, 1, 16, hubX, 0.5, spawnZ, matWall);
    addWall(24, 1, 10, hubX, 1.5, hubZ - hubD / 2 + 5, matWall);

    // Fontes / Leões
    const lionZ = spawnZ + 22;
    const matWater = new THREE.MeshStandardMaterial({ color: 0x2244aa, transparent: true, opacity: 0.8 });
    const matLava = new THREE.MeshBasicMaterial({ color: 0xff4400 });
    worldGroup.add(createFloor(10, 10, hubX - 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX - 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX - 25, 2.6, lionZ, matWater));
    worldGroup.add(createFloor(10, 10, hubX + 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX + 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX + 25, 2.6, lionZ, matLava));

    // Caixas de colisão invisíveis para os modelos GLB dos leões.
    // O GLB é carregado de forma assíncrona em app.js (apenas na primeira vez),
    // por isso estas caixas garantem colisão mesmo antes do modelo carregar
    // e em carregamentos subsequentes do Hub (worldGroup é recriado a cada load).
    const _matInvis = new THREE.MeshBasicMaterial({ visible: false });
    const lionCollL = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.0, 3.5), _matInvis);
    lionCollL.position.set(hubX - 25, 4.6, lionZ); // centro y=4.6 → cobre y=2.6–6.6
    worldGroup.add(lionCollL); colliders.push(lionCollL);
    const lionCollR = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.0, 3.5), _matInvis);
    lionCollR.position.set(hubX + 25, 4.6, lionZ);
    worldGroup.add(lionCollR); colliders.push(lionCollR);

    // Parede Sul + abertura para 3 corredores
    const wPart = 11, cw = 12;
    addWall(wPart, hubH, 1, hubX - 34.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX - 11.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX + 11.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX + 34.5, hubH / 2, hubZ + hubD / 2, matWall);

    // Corredores
    const hcD = 16, hcZ = hubZ + hubD / 2 + hcD / 2, corrH = 16;
    addWall(cw, hubH - corrH, 1, hubX - 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX + 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);

    const corridors = [
        { x: hubX - 23, color: 0x33ff33 },
        { x: hubX, color: 0xff3333 },
        { x: hubX + 23, color: 0x3333ff },
    ];
    for (const { x: cx, color } of corridors) {
        worldGroup.add(createFloor(cw, hcD, cx, 0, hcZ, matFloor));
        worldGroup.add(createCeiling(cw, hcD, cx, corrH, hcZ, matCeiling));
        addWall(1, corrH, hcD, cx - cw / 2, corrH / 2, hcZ, matCorridorWall);
        addWall(1, corrH, hcD, cx + cw / 2, corrH / 2, hcZ, matCorridorWall);
        addWall(cw, corrH, 1, cx, corrH / 2, hcZ + hcD / 2, matWall);
        for (const tz of [30]) {
            createWallTorch(cx - cw / 2 + 0.2, 5, tz, Math.PI / 2, color);
            createWallTorch(cx + cw / 2 - 0.2, 5, tz, -Math.PI / 2, color);
        }
    }

    // Tochas Hub
    createWallTorch(hubX - 25, 5.0, hubZ - 29.8, 0);
    createWallTorch(hubX + 25, 5.0, hubZ - 29.8, 0);
    createWallTorch(hubX - 39.8, 5.0, hubZ - 15, Math.PI / 2);
    createWallTorch(hubX - 39.8, 5.0, hubZ + 15, Math.PI / 2);
    createWallTorch(hubX + 39.8, 5.0, hubZ - 15, -Math.PI / 2);
    createWallTorch(hubX + 39.8, 5.0, hubZ + 15, -Math.PI / 2);
    createWallTorch(hubX - 11.5, 5.0, hubZ + 24.8, Math.PI);
    createWallTorch(hubX + 11.5, 5.0, hubZ + 24.8, Math.PI);

    // Constrói InstancedMesh de todas as tochas e adiciona ao worldGroup
    const { instanceGroup: _tIGH, torchLights: _batchLightsH } = _torchBatch.build(scene);
    worldGroup.add(_tIGH);
    torchLights.push(..._batchLightsH);

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        tetos,
        torchLights,
        layout: {
            hub: { x: hubX, z: spawnZ, y: 5 },
            portalZ: hcZ + hcD / 2 - 2,
        }
    };
}
