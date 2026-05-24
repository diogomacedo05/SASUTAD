import * as THREE from 'three';
import { TorchBatch } from '../props/torch.js';

/**
 * Constrói a Deathmatch Arena — versão expandida com lava, plataformas e cobertura.
 *
 * Arena 80×80 centrada em (0,0). Teto a y=12.
 * Cantos com poços de lava (12×12). Plataforma elevada central (y=3).
 * Paredes com nichos de cobertura. Spawn points nas arestas.
 *
 * Exporta layout.lavaDMCorners para deteção de dano em app.js.
 */
export function buildDeathmatch(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Deathmatch';
    const colliders  = [];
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
    const texFloor   = loadRetroTexture('./Images/floor.png',      5, 5);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 3, 3);
    const texLava    = loadRetroTexture('./Images/floor_lava.png', 4, 4);

    const matFloor   = new THREE.MeshStandardMaterial({ map: texFloor,   color: 0xffffff });
    const matWall    = new THREE.MeshStandardMaterial({ map: texWall,    color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });
    const matLava    = new THREE.MeshStandardMaterial({
        map: texLava, color: 0xffffff,
        emissive: new THREE.Color(0xff2200), emissiveIntensity: 0.8,
        roughness: 0.8, metalness: 0.0
    });
    // Material para plataformas elevadas (diferencia do chão principal)
    const matPlatform = new THREE.MeshStandardMaterial({ map: texWall, color: 0x888888, roughness: 0.7 });

    function addWall(w, h, d, x, y, z, mat = matWall) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = mesh.castShadow = true;
        worldGroup.add(mesh); colliders.push(mesh);
    }
    function createFloor(w, d, x, y, z, mat = matFloor) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        colliders.push(mesh);
        return mesh;
    }
    function createCeiling(w, d, x, y, z, mat = matCeiling) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), mat);
        mesh.position.set(x, y + 0.125, z); // face inferior fica exatamente em y
        mesh.receiveShadow = true;
        mesh.userData.isCeiling = true;
        tetos.push(mesh); colliders.push(mesh);
        return mesh;
    }
    /** Acumula no batch — InstancedMesh construído em _buildTorches() antes de scene.add. */
    const _torchBatch = new TorchBatch();
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
        _torchBatch.add(x, y, z, rotY, { texWall, lightColor, withLight, lightRadius: 14 });
    }

    // ── DIMENSÕES ────────────────────────────────────────────────────────────────
    const dmW = 80, dmD = 80, dmH = 12;
    const dmX = 0,  dmZ = 0;
    const HW = dmW / 2;   // 40
    const HD = dmD / 2;   // 40

    // Tamanho do canto de lava (quadrado em cada canto do chão)
    const lavaC = 12; // 12×12 por canto

    // ── CHÃO — zona central + 4 tiras que preenchem sem os cantos de lava ────────
    // Faixa central: toda a largura, zona central em Z (sem os cantos)
    worldGroup.add(createFloor(dmW, dmD - lavaC * 2, dmX, 0, dmZ));            // centro vertical
    worldGroup.add(createFloor(dmW - lavaC * 2, lavaC, dmX, 0, dmZ - HD + lavaC / 2)); // norte centro
    worldGroup.add(createFloor(dmW - lavaC * 2, lavaC, dmX, 0, dmZ + HD - lavaC / 2)); // sul  centro

    // ── LAVA NOS 4 CANTOS ─────────────────────────────────────────────────────────
    const lavaOffX = HW - lavaC / 2;   // ±34
    const lavaOffZ = HD - lavaC / 2;   // ±34
    for (const [sx, sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const lp = new THREE.Mesh(new THREE.PlaneGeometry(lavaC, lavaC), matLava);
        lp.rotation.x = -Math.PI / 2;
        lp.position.set(sx * lavaOffX, 0.01, sz * lavaOffZ);
        worldGroup.add(lp);
    }
    // Bordas de contenção dos poços de lava (pequenas paredes internas 0.3u altas)
    for (const [sx, sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const cx = sx * lavaOffX;
        const cz = sz * lavaOffZ;
        // Borda interior (voltada para o centro)
        addWall(lavaC, 0.35, 0.3, cx, 0.175, cz + (-sz) * (lavaC / 2 + 0.15));
        addWall(0.3, 0.35, lavaC, cx + (-sx) * (lavaC / 2 + 0.15), 0.175, cz);
    }

    // ── TETO ────────────────────────────────────────────────────────────────────
    worldGroup.add(createCeiling(dmW, dmD, dmX, dmH, dmZ));

    // ── PAREDES EXTERIORES ────────────────────────────────────────────────────────
    addWall(dmW, dmH, 1, dmX, dmH / 2, dmZ - HD); // norte
    addWall(dmW, dmH, 1, dmX, dmH / 2, dmZ + HD); // sul
    addWall(1, dmH, dmD, dmX - HW, dmH / 2, dmZ); // oeste
    addWall(1, dmH, dmD, dmX + HW, dmH / 2, dmZ); // este

    // ── PLATAFORMA CENTRAL ELEVADA (y=0→3, 16×16) ────────────────────────────────
    const platW = 16, platD = 16, platH = 3;
    // Corpo sólido da plataforma (caixa)
    addWall(platW, platH, platD, dmX, platH / 2, dmZ, matPlatform);
    // Superfície caminhável (plano ligeiramente acima do topo da caixa para evitar z-fighting)
    worldGroup.add(createFloor(platW, platD, dmX, platH + 0.01, dmZ, matPlatform));
    // Rampa de acesso (4 lados — rampa pelo norte)
    for (const [rx, rz, rw, rd, ry_ang] of [
        [dmX,       dmZ - platD / 2 - 1.5, platW, 3, -Math.PI / 6],  // norte
        [dmX,       dmZ + platD / 2 + 1.5, platW, 3,  Math.PI / 6],  // sul
        [dmX - platW / 2 - 1.5, dmZ, 3, platD,  0],                  // oeste (usa ry_ang como info)
        [dmX + platW / 2 + 1.5, dmZ, 3, platD,  0],                  // este
    ]) {
        // Simples slab inclinado como rampa (sólido para subir)
        const rampGeom = new THREE.BoxGeometry(rw, 0.3, rd);
        const ramp = new THREE.Mesh(rampGeom, matPlatform);
        ramp.position.set(rx, platH / 2, rz);
        // Inclinar ligeiramente as rampas norte/sul
        if (rx === dmX && rz < dmZ) ramp.rotation.x = Math.PI / 12;
        if (rx === dmX && rz > dmZ) ramp.rotation.x = -Math.PI / 12;
        ramp.castShadow = ramp.receiveShadow = true;
        worldGroup.add(ramp); colliders.push(ramp);
    }

    // ── PILARES DE COBERTURA (8 pilares em duas coroas) ──────────────────────────
    // Coroa interna (a ±24 do centro)
    for (const [px, pz] of [
        [-24, -24], [24, -24], [-24, 24], [24, 24],
    ]) {
        addWall(3, dmH, 3, px, dmH / 2, pz);
    }
    // Coroa externa (entre pilares e paredes, a ±32 — perto das paredes mas longe da lava)
    for (const [px, pz] of [
        [-32,   0], [32,   0],
        [  0, -32], [ 0,  32],
    ]) {
        addWall(2.5, dmH, 2.5, px, dmH / 2, pz);
    }

    // ── NICHOS NAS PAREDES (cobertura adicional) ──────────────────────────────────
    // Pequenas saliências a meio de cada parede (exceto cantos onde há lava)
    for (const [nx, nz, nw, nd] of [
        [dmX, dmZ - HD + 1, 8, 2],   // norte-centro
        [dmX, dmZ + HD - 1, 8, 2],   // sul-centro
        [dmX - HW + 1, dmZ, 2, 8],   // oeste-centro
        [dmX + HW - 1, dmZ, 2, 8],   // este-centro
    ]) {
        addWall(nw, 2.5, nd, nx, 1.25, nz, matPlatform);
    }

    // ── TOCHAS (azuis — identidade visual do deathmatch) ─────────────────────────
    // 4 tochas nas paredes laterais, espaçadas
    createWallTorch(dmX - HW + 0.2, 5, dmZ - 20, Math.PI / 2, 0x3399ff, true);
    createWallTorch(dmX - HW + 0.2, 5, dmZ + 20, Math.PI / 2, 0x3399ff, false);
    createWallTorch(dmX + HW - 0.2, 5, dmZ - 20, -Math.PI / 2, 0x3399ff, true);
    createWallTorch(dmX + HW - 0.2, 5, dmZ + 20, -Math.PI / 2, 0x3399ff, false);
    // 4 tochas nas paredes norte/sul (fora da zona de lava)
    createWallTorch(dmX - 20, 5, dmZ - HD + 0.2, 0, 0x3399ff, true);
    createWallTorch(dmX + 20, 5, dmZ - HD + 0.2, 0, 0x3399ff, false);
    createWallTorch(dmX - 20, 5, dmZ + HD - 0.2, Math.PI, 0x3399ff, false);
    createWallTorch(dmX + 20, 5, dmZ + HD - 0.2, Math.PI, 0x3399ff, true);
    // Tochas nos pilares da coroa interna (laranja-vermelho para dar calor de arena)
    createWallTorch(-24 + 1.6, 4, -24, -Math.PI / 4, 0xff5500, true);
    createWallTorch( 24 - 1.6, 4, -24, -3 * Math.PI / 4, 0xff5500, false);
    createWallTorch(-24 + 1.6, 4,  24,  Math.PI / 4, 0xff5500, false);
    createWallTorch( 24 - 1.6, 4,  24,  3 * Math.PI / 4, 0xff5500, true);

    // ── LUZ AMBIENTE ─────────────────────────────────────────────────────────────
    // Luz azul central (identidade de deathmatch)
    const dmAmbientLight = new THREE.PointLight(0x001166, 2.5, 120);
    dmAmbientLight.position.set(dmX, dmH / 2, dmZ);
    scene.add(dmAmbientLight);
    torchLights.push({ light: dmAmbientLight, baseIntensity: 2.5, flameMesh: null, emberMesh: null });

    // Luzes de lava nos 4 cantos (laranja escuro, baixas)
    for (const [sx, sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const ll = new THREE.PointLight(0xff3300, 2.0, 30);
        ll.position.set(sx * lavaOffX, 1.5, sz * lavaOffZ);
        scene.add(ll);
        torchLights.push({ light: ll, baseIntensity: 2.0, flameMesh: null, emberMesh: null });
    }

    // Constrói InstancedMesh de todas as tochas e adiciona ao worldGroup
    const { instanceGroup: _tIGDM, torchLights: _batchLightsDM } = _torchBatch.build(scene);
    worldGroup.add(_tIGDM);
    torchLights.push(..._batchLightsDM);

    scene.add(worldGroup);

    // ── ZONES DE LAVA para deteção de dano em app.js ─────────────────────────────
    // Cada zona: { minX, maxX, minZ, maxZ, maxY }
    // maxY=4.5 — a câmara (olhos) fica a y≈3 quando o jogador está no chão (y=0),
    // por isso maxY>3 é necessário para detetar contacto com a lava ao nível do chão.
    const lavaDMCorners = [
        { minX: dmX + HW - lavaC - 0.5, maxX: dmX + HW + 0.5, minZ: dmZ + HD - lavaC - 0.5, maxZ: dmZ + HD + 0.5, maxY: 4.5 }, // SE
        { minX: dmX + HW - lavaC - 0.5, maxX: dmX + HW + 0.5, minZ: dmZ - HD - 0.5, maxZ: dmZ - HD + lavaC + 0.5, maxY: 4.5 }, // NE
        { minX: dmX - HW - 0.5,         maxX: dmX - HW + lavaC + 0.5, minZ: dmZ + HD - lavaC - 0.5, maxZ: dmZ + HD + 0.5, maxY: 4.5 }, // SO
        { minX: dmX - HW - 0.5,         maxX: dmX - HW + lavaC + 0.5, minZ: dmZ - HD - 0.5, maxZ: dmZ - HD + lavaC + 0.5, maxY: 4.5 }, // NO
    ];

    return {
        worldGroup,
        colliders,
        tetos,
        torchLights,
        portas: [],
        objetosAnimados: [],
        layout: {
            spawn: new THREE.Vector3(dmX, 3, dmZ + HD - 6), // entrada sul
            lavaDMCorners,
        }
    };
}
