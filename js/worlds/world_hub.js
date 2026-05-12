import * as THREE from 'three';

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

    const texWall  = loadRetroTexture('./Images/wall_stone.png', 2, 1);
    const texFloor = loadRetroTexture('./Images/floor.png', 4, 4);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);

    const matFloor = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall  = new THREE.MeshStandardMaterial({ map: texWall,  color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });
    const matCorridorWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });

    // --- Helpers ---
    function createWall(w, h, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = mesh.castShadow = true;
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
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        mesh.userData.skipGroundRay = true; // Impede o raycaster de chão de bater no teto
        tetos.push(mesh);
        colliders.push(mesh);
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

        group.position.set(x, y, z);
        group.rotation.y = rotY;
        worldGroup.add(group); // Deve estar no worldGroup para ser removido no unload

        const torchLight = new THREE.PointLight(lightColor, 2.0, 12);
        torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
        scene.add(torchLight);
        torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: ember });
        return group;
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

    // Fontes
    const lionZ = spawnZ + 22;
    const matWater = new THREE.MeshStandardMaterial({ color: 0x2244aa, transparent: true, opacity: 0.8 });
    const matLava  = new THREE.MeshBasicMaterial({ color: 0xff4400 });
    worldGroup.add(createFloor(10, 10, hubX - 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX - 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX - 25, 2.6, lionZ, matWater));
    worldGroup.add(createFloor(10, 10, hubX + 25, 2.5, lionZ, matWall));
    addWall(10, 3, 10, hubX + 25, 1.5, lionZ, matWall);
    worldGroup.add(createFloor(8, 8, hubX + 25, 2.6, lionZ, matLava));

    // Parede Sul + abertura para 3 corredores
    const wPart = 11, cw = 12;
    addWall(wPart, hubH, 1, hubX - 34.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX - 11.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX + 11.5, hubH / 2, hubZ + hubD / 2, matWall);
    addWall(wPart, hubH, 1, hubX + 34.5, hubH / 2, hubZ + hubD / 2, matWall);

    // Corredores
    const hcD = 16, hcZ = hubZ + hubD / 2 + hcD / 2, corrH = 16;
    addWall(cw, hubH - corrH, 1, hubX - 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX,      corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);
    addWall(cw, hubH - corrH, 1, hubX + 23, corrH + (hubH - corrH) / 2, hubZ + hubD / 2, matWall);

    const corridors = [
        { x: hubX - 23, color: 0x33ff33 },
        { x: hubX,      color: 0xff3333 },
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
