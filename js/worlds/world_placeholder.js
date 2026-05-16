import * as THREE from 'three';

/**
 * Placeholder para o Nível 3 — sala simples enquanto o nível não está pronto.
 */
export function buildPlaceholder(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Placeholder';
    const colliders  = [];
    const tetos      = [];
    const torchLights = [];

    // --- Materiais ---
    const textureLoader = new THREE.TextureLoader();
    function loadTex(path, rx = 1, ry = 1) {
        const t = textureLoader.load(path);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.magFilter = THREE.NearestFilter;
        return t;
    }

    const matWall    = new THREE.MeshStandardMaterial({ map: loadTex('./Images/wall_stone.png', 2, 2), color: 0x888888 });
    const matFloor   = new THREE.MeshStandardMaterial({ map: loadTex('./Images/floor.png', 3, 3),      color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: loadTex('./Images/wall_stone.png', 2, 2), color: 0x666666, roughness: 1.0, side: THREE.DoubleSide });

    // --- Dimensões da sala ---
    const rW = 16, rD = 16, rH = 8;   // sala 16×16×8
    const spawnX = 0, spawnZ = 0;
    const floorY = 0, ceilY = rH;

    // Helpers
    function addWall(w, h, d, x, y, z, mat) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.receiveShadow = m.castShadow = true;
        worldGroup.add(m); colliders.push(m);
    }
    function addFloor(w, d, x, y, z, mat) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, y, z);
        m.receiveShadow = true;
        worldGroup.add(m); colliders.push(m);
        return m;
    }
    function addCeiling(w, d, x, y, z, mat) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        m.rotation.x = Math.PI / 2;
        m.position.set(x, y, z);
        m.receiveShadow = true;
        m.userData.skipGroundRay = true;
        worldGroup.add(m); colliders.push(m); tetos.push(m);
        return m;
    }

    const hw = rW / 2, hd = rD / 2;
    const wallHalfH = rH / 2;

    // Chão e teto
    addFloor(rW, rD, spawnX, floorY, spawnZ, matFloor);
    addCeiling(rW, rD, spawnX, ceilY, spawnZ, matCeiling);

    // Paredes
    addWall(rW, rH, 0.5, spawnX, wallHalfH, spawnZ - hd,  matWall); // norte
    addWall(rW, rH, 0.5, spawnX, wallHalfH, spawnZ + hd,  matWall); // sul
    addWall(0.5, rH, rD, spawnX - hw, wallHalfH, spawnZ,  matWall); // oeste
    addWall(0.5, rH, rD, spawnX + hw, wallHalfH, spawnZ,  matWall); // este

    // --- Cubo central decorativo ---
    const matCube = new THREE.MeshStandardMaterial({ color: 0x4488ff, emissive: new THREE.Color(0x1133aa), emissiveIntensity: 0.5, roughness: 0.4, metalness: 0.6 });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), matCube);
    cube.position.set(spawnX, 1, spawnZ - 4);
    cube.castShadow = true;
    worldGroup.add(cube);

    // --- Texto "EM BREVE" como sprite ---
    const canvas = document.createElement('canvas');
    canvas.width  = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0)';
    ctx.fillRect(0, 0, 512, 128);
    ctx.font = 'bold 72px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4488ff';
    ctx.fillText('NÍVEL 3 — EM BREVE', 256, 64);
    const spriteTex = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.MeshBasicMaterial({ map: spriteTex, transparent: true, side: THREE.DoubleSide });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), spriteMat);
    sign.position.set(spawnX, 4.5, spawnZ - hd + 0.6);
    worldGroup.add(sign);

    // --- Luz ambiente ---
    const ambLight = new THREE.AmbientLight(0x334466, 1.2);
    worldGroup.add(ambLight);
    const ptLight = new THREE.PointLight(0x4488ff, 2.5, 18);
    ptLight.position.set(spawnX, 5, spawnZ - 4);
    worldGroup.add(ptLight);

    scene.add(worldGroup);

    const layout = {
        spawn: new THREE.Vector3(spawnX, floorY + 3, spawnZ + 4),
    };

    return { worldGroup, colliders, tetos, torchLights, layout,
             objetosAnimados: [], portas: [], elevadores: [] };
}
