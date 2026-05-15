import * as THREE from 'three';

/**
 * Constrói a Deathmatch Arena.
 */
export function buildDeathmatch(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Deathmatch';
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

    const texWall    = loadRetroTexture('./Images/wall_stone.png', 2, 1);
    const texFloor   = loadRetroTexture('./Images/floor.png', 4, 4);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);

    const matFloor   = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall    = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });

    function addWall(w, h, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = mesh.castShadow = true;
        worldGroup.add(mesh); colliders.push(mesh);
    }
    function createFloor(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); mesh.receiveShadow = true;
        colliders.push(mesh); // Necessário para o raycaster de chão
        return mesh;
    }
    function createCeiling(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); mesh.receiveShadow = true;
        mesh.userData.skipGroundRay = true;
        tetos.push(mesh); colliders.push(mesh); return mesh;
    }
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833) {
        const group = new THREE.Group();
        const matSupport = new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 });
        const matIron    = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });
        const matCup     = new THREE.MeshStandardMaterial({ map: texWall, color: 0x4a3010, roughness: 0.8 });
        const matFlame   = new THREE.MeshStandardMaterial({ color: lightColor, emissive: new THREE.Color(lightColor), emissiveIntensity: 1.5, roughness: 1.0, transparent: true, opacity: 0.9 });
        const matEmber   = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(lightColor), emissiveIntensity: 2.0 });
        const support = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.5), matSupport); support.position.set(0, 0.2, 0.25); group.add(support);
        const stem    = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6), matIron); stem.position.set(0, 0.3, 0.35); group.add(stem);
        const cup     = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.18, 8), matCup); cup.position.set(0, 0.64, 0.35); group.add(cup);
        const rim     = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 8), matIron); rim.position.set(0, 0.73, 0.35); rim.rotation.x = Math.PI / 2; group.add(rim);
        const flame   = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame); flame.position.set(0, 0.92, 0.35); group.add(flame);
        const ember   = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), matEmber); ember.position.set(0, 0.74, 0.35); group.add(ember);
        group.position.set(x, y, z); group.rotation.y = rotY; worldGroup.add(group); // Deve estar no worldGroup para ser removido no unload
        const torchLight = new THREE.PointLight(lightColor, 2.0, 12);
        torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
        scene.add(torchLight);
        torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: ember });
        return group;
    }

    // Deathmatch Arena — posicionada em x=0, z=0 no seu próprio mapa
    const dmW = 60, dmD = 60, dmH = 10;
    const dmX = 0, dmZ = 0;

    worldGroup.add(createFloor(dmW, dmD, dmX, 0, dmZ, matFloor));
    worldGroup.add(createCeiling(dmW, dmD, dmX, dmH, dmZ, matCeiling));
    addWall(dmW, dmH, 1, dmX, dmH / 2, dmZ - dmD / 2, matWall);
    addWall(dmW, dmH, 1, dmX, dmH / 2, dmZ + dmD / 2, matWall);
    addWall(1, dmH, dmD, dmX - dmW / 2, dmH / 2, dmZ, matWall);
    addWall(1, dmH, dmD, dmX + dmW / 2, dmH / 2, dmZ, matWall);

    // Obstáculos centrais
    addWall(4, 5, 4, dmX - 10, 2.5, dmZ - 10, matWall);
    addWall(4, 5, 4, dmX + 10, 2.5, dmZ - 10, matWall);
    addWall(4, 5, 4, dmX - 10, 2.5, dmZ + 10, matWall);
    addWall(4, 5, 4, dmX + 10, 2.5, dmZ + 10, matWall);
    addWall(6, 3, 6, dmX, 1.5, dmZ, matWall); // Bloco central

    // Tochas azuis para dar ambiente de arena
    createWallTorch(dmX - dmW / 2 + 0.2, 5, dmZ - 15, Math.PI / 2, 0x3333ff);
    createWallTorch(dmX - dmW / 2 + 0.2, 5, dmZ + 15, Math.PI / 2, 0x3333ff);
    createWallTorch(dmX + dmW / 2 - 0.2, 5, dmZ - 15, -Math.PI / 2, 0x3333ff);
    createWallTorch(dmX + dmW / 2 - 0.2, 5, dmZ + 15, -Math.PI / 2, 0x3333ff);
    createWallTorch(dmX - 10, 5, dmZ - dmD / 2 + 0.2, 0, 0x3333ff);
    createWallTorch(dmX + 10, 5, dmZ - dmD / 2 + 0.2, 0, 0x3333ff);
    createWallTorch(dmX - 10, 5, dmZ + dmD / 2 - 0.2, Math.PI, 0x3333ff);
    createWallTorch(dmX + 10, 5, dmZ + dmD / 2 - 0.2, Math.PI, 0x3333ff);

    // Luz ambiente azul central — reforça identidade visual do deathmatch vs boss arena (vermelha)
    const dmAmbientLight = new THREE.PointLight(0x001166, 2.0, 80);
    dmAmbientLight.position.set(dmX, dmH / 2, dmZ);
    scene.add(dmAmbientLight);
    torchLights.push({ light: dmAmbientLight, baseIntensity: 2.0, flameMesh: null, emberMesh: null });

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        tetos,
        torchLights,
        portas: [],
        objetosAnimados: [],
        layout: {
            spawn: new THREE.Vector3(dmX, 3, dmZ - dmD / 2 + 5),
        }
    };
}
