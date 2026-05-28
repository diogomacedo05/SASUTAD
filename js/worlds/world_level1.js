import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';
import { TorchBatch } from '../props/torch.js';
import { createRPGModel } from '../props/rpg_model.js';

/**
 * Constrói a Sala 1 + Corredor + Sala 2 + Labirinto + Elevador + 2º Andar + Arena Boss (Nível 1).
 * Retorna { worldGroup, colliders, portas, tetos, torchLights, objetosAnimados, layout }
 */
export function buildLevel1(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Level1';
    const colliders = [];
    const torchLights = [];
    const tetos = [];
    const _propLoader = new GLTFLoader(); // declarado aqui para ser acessível a toda a função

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
        mesh.castShadow = false; mesh.receiveShadow = true;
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
        mesh.position.set(x, y + 0.25, z); // face inferior fica em y+0.125, acima do topo das paredes (evita Z-fighting)
        mesh.receiveShadow = true;
        mesh.userData.isCeiling = true;
        tetos.push(mesh); colliders.push(mesh);
        return mesh;
    }
    /** Acumula no batch — InstancedMesh construído em _buildTorches() antes de scene.add. */
    const _torchBatch = new TorchBatch();
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
        _torchBatch.add(x, y, z, rotY, { texWall, lightColor, withLight });
    }
    function createPillar(x, z, roomHeight) {
        const group = new THREE.Group();
        const matPillar = new THREE.MeshStandardMaterial({ map: texPillar, roughness: 0.9 });
        const matCapital = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.5, 8), matCapital); base.position.y = 0.25; group.add(base);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, roomHeight - 0.6, 8), matPillar); shaft.position.y = roomHeight / 2 + 0.1; shaft.castShadow = false; shaft.receiveShadow = true; group.add(shaft);
        const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.52, 0.55, 8), matCapital); capital.position.y = roomHeight - 0.15; group.add(capital);
        group.position.set(x, 0, z);
        worldGroup.add(group); colliders.push(shaft);
        return group;
    }

    /**
     * Cria um pêndulo/lâmina oscilante — objeto 3D complexo com animação sinusoidal.
     */
    function createPendulum(cx, cz, rodLen, bladeW, freq, phase, amplitude = Math.PI / 9) {
        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(cx, roomHeight, cz); // pivot no teto

        // Textura de ferrugem dedicada ao pêndulo
        const texRust = loadRetroTexture('./Images/pendulum_metal_rust.png', 1, 1);
        const matMetal = new THREE.MeshStandardMaterial({ map: texRust, color: 0xaaaaaa, metalness: 0.75, roughness: 0.55 });
        const matEdge = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 1.0, roughness: 0.03, emissive: new THREE.Color(0x330000), emissiveIntensity: 0.5 });
        const texRustBlade = loadRetroTexture('./Images/pendulum_metal_rust.png', 2, 1);
        const matFlat = new THREE.MeshStandardMaterial({ map: texRustBlade, color: 0xaaaaaa, metalness: 0.75, roughness: 0.55 });

        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.048, 8, 14), matMetal);
        ring.rotation.x = Math.PI / 2;
        pivotGroup.add(ring);

        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, rodLen, 8), matMetal);
        rod.position.y = -rodLen / 2;
        rod.castShadow = false;
        pivotGroup.add(rod);

        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.09, 0.24, 8), matMetal);
        knob.position.y = -rodLen;
        pivotGroup.add(knob);

        const blade = new THREE.Mesh(
            new THREE.BoxGeometry(bladeW, 0.07, 0.40),
            [matEdge, matEdge, matFlat, matFlat, matMetal, matMetal]
        );
        blade.position.y = -rodLen - 0.14;
        blade.castShadow = false;
        pivotGroup.add(blade);

        const matSpike = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1.0, roughness: 0.015 });
        const nSpikes = 5;
        for (let s = 0; s < nSpikes; s++) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.40, 6), matSpike);
            spike.position.set(
                -bladeW / 2 + (bladeW / (nSpikes - 1)) * s,
                -rodLen - 0.14 - 0.20,
                0
            );
            spike.rotation.z = Math.PI;
            spike.castShadow = false;
            pivotGroup.add(spike);
        }

        worldGroup.add(pivotGroup);
        pivotGroup.userData = { freq, phase, amplitude, blade, swingAxis: 'x' }; // eixo X = frente/trás (corredor estreito)
        return pivotGroup;
    }

    /**
     * Armadilha de picos no chão — jogador tem de saltar por cima.
     */
    function createFloorSpikeTrap(cx, cz) {
        const group = new THREE.Group();

        const texSpikeTrap = loadRetroTexture('./Images/spike_trap.png', 1, 1);
        const matBase = new THREE.MeshStandardMaterial({ map: texSpikeTrap, color: 0xffffff, roughness: 0.85, metalness: 0.3 });
        const matSpike = new THREE.MeshStandardMaterial({ color: 0xc0c0c0, metalness: 0.97, roughness: 0.03 });
        const matRing = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.5, roughness: 0.5 });

        const base = new THREE.Mesh(new THREE.BoxGeometry(cell - 1.3, 0.12, cell - 0.1), matBase);
        base.position.set(cx, 0.06, cz);
        worldGroup.add(base);

        const cols = 5, rows = 4, spikeH = 1.15;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const px = cx - cell / 2 + (cell / (cols + 1)) * (c + 1);
                const pz = cz - cell / 2 + (cell / (rows + 1)) * (r + 1);

                const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, spikeH, 6), matSpike);
                spike.position.set(px, spikeH / 2, pz);
                spike.castShadow = false;
                group.add(spike);

                const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 8), matRing);
                ring.rotation.x = Math.PI / 2;
                ring.position.set(px, 0.13, pz);
                group.add(ring);
            }
        }

        worldGroup.add(group);

        return {
            minX: cx - cell / 2 + 0.7, maxX: cx + cell / 2 - 0.7,
            minZ: cz - cell / 2 + 0.2, maxZ: cz + cell / 2 - 0.2
        };
    }

    // ---- Layout ----
    const roomHeight = 7;
    const room1W = 40, room1D = 40, room1X = 0, room1Z = 0;
    worldGroup.add(createFloor(room1W, room1D, room1X, 0, room1Z, matFloor));
    worldGroup.add(createCeiling(room1W, room1D, room1X, roomHeight, room1Z, matCeiling));
    addWall(room1W, roomHeight, 1, room1X, roomHeight / 2, room1Z - room1D / 2, matWall);
    addWall(1, roomHeight, room1D, room1X - room1W / 2, roomHeight / 2, room1Z, matWall);
    addWall(1, roomHeight, room1D, room1X + room1W / 2, roomHeight / 2, room1Z, matWall);

    const corridorW = 6, corridorD = 15;

    const r1SideW = room1W / 2 - corridorW / 2; // 17u cada segmento
    addWall(r1SideW, roomHeight, 1, room1X - corridorW / 2 - r1SideW / 2, roomHeight / 2, room1Z + room1D / 2, matWall);
    addWall(r1SideW, roomHeight, 1, room1X + corridorW / 2 + r1SideW / 2, roomHeight / 2, room1Z + room1D / 2, matWall);

    createPillar(-10, -8, roomHeight);
    createPillar(10, -8, roomHeight);
    createPillar(-10, 8, roomHeight);
    createPillar(10, 8, roomHeight);

    const corridorX = room1X, corridorZ = room1Z + room1D / 2 + corridorD / 2;
    worldGroup.add(createFloor(corridorW, corridorD, corridorX, 0, corridorZ, matFloor));
    worldGroup.add(createCeiling(corridorW, corridorD, corridorX, roomHeight, corridorZ, matCeiling));
    addWall(1, roomHeight, corridorD, corridorX - corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);
    addWall(1, roomHeight, corridorD, corridorX + corridorW / 2, roomHeight / 2, corridorZ, matCorridorWall);

    const room2W = 30, room2D = 20;
    const room2X = corridorX, room2Z = corridorZ + corridorD / 2 + room2D / 2;
    worldGroup.add(createFloor(room2W, room2D, room2X, 0, room2Z, matFloor));
    worldGroup.add(createCeiling(room2W, room2D, room2X, roomHeight, room2Z, matCeiling));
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

    // Armadilha 1 — Pêndulo na célula (0,1)
    const pendulums = [];
    const cp1 = cellToWorld(0, 1);
    pendulums.push(createPendulum(cp1.x, cp1.z, roomHeight - 2.5, 4.2, 1.4, 0.0, Math.PI / 2.8));

    // Armadilha 2 — Picos no chão na célula (0,6)
    const spikeTrapZones = [];
    const cp6 = cellToWorld(0, 6);
    spikeTrapZones.push(createFloorSpikeTrap(cp6.x, cp6.z));

    // --- SALINHA NO FIM DO LABIRINTO + ELEVADOR + 2º ANDAR ---
    const endP = cellToWorld(exitI, exitJ);
    const room3W = 18;
    const room3D = 14;
    const room3X = endP.x;
    const room3Z = endP.z + cell / 2 + room3D / 2;

    worldGroup.add(createFloor(room3W, room3D, room3X, 0, room3Z, matFloor));

    const segW = (room3W - cell) / 2;
    addWall(segW, roomHeight, wallT, room3X - cell / 2 - segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);
    addWall(segW, roomHeight, wallT, room3X + cell / 2 + segW / 2, roomHeight / 2, room3Z - room3D / 2, matWall);

    addWall(wallT, roomHeight, room3D, room3X - room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(wallT, roomHeight, room3D, room3X + room3W / 2, roomHeight / 2, room3Z, matWall);
    addWall(room3W, roomHeight, wallT, room3X, roomHeight / 2, room3Z + room3D / 2, matWall);

    const elevX = room3X;
    const elevZ = room3Z + 2;
    const elevPlatformSize = 5;
    const elevGroundY = 0.15;
    const elevTopY = roomHeight + 0.15;
    const shaftR = 3;

    const shaftNorthZ = elevZ - shaftR;
    const shaftSouthZ = elevZ + shaftR;
    const room3North = room3Z - room3D / 2;
    const room3South = room3Z + room3D / 2;
    const panNorth = shaftNorthZ - room3North;
    const panSouth = room3South - shaftSouthZ;
    const panSide = (room3W - shaftR * 2) / 2;

    function addDualPanel(w, d, x, y, z) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), matCeiling);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, y, z);
        m.receiveShadow = true;
        worldGroup.add(m);
        colliders.push(m);
    }

    addDualPanel(panSide, room3D, room3X - shaftR - panSide / 2, roomHeight, room3Z);
    addDualPanel(panSide, room3D, room3X + shaftR + panSide / 2, roomHeight, room3Z);
    addDualPanel(shaftR * 2, panNorth, room3X, roomHeight, room3North + panNorth / 2);
    if (panSouth > 0) addDualPanel(shaftR * 2, panSouth, room3X, roomHeight, shaftSouthZ + panSouth / 2);

    const matElev = new THREE.MeshStandardMaterial({ color: 0x445566, metalness: 0.8, roughness: 0.3 });
    const matElevStripe = new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: new THREE.Color(0xff8800), emissiveIntensity: 1.0 });

    const elevPlatform = new THREE.Mesh(
        new THREE.BoxGeometry(elevPlatformSize, 0.3, elevPlatformSize),
        matElev
    );
    elevPlatform.position.set(elevX, elevGroundY, elevZ);
    elevPlatform.castShadow = false;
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

    for (const sz of [-1.5, 0, 1.5]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(elevPlatformSize, 0.01, 0.25), matElevStripe);
        stripe.position.set(0, 0.16, sz);
        elevPlatform.add(stripe);
    }

    const matBtn = new THREE.MeshStandardMaterial({ color: 0x00ee44, emissive: new THREE.Color(0x00cc33), emissiveIntensity: 2.5 });
    const btnMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.15), matBtn);
    btnMesh.position.set(room3X - room3W / 2 + 0.15, 1.5, elevZ);
    worldGroup.add(btnMesh);

    const elevLight = new THREE.PointLight(0x4488ff, 1.5, 12);
    elevLight.position.set(elevX, 4, elevZ);
    worldGroup.add(elevLight);

    // --- 2º ANDAR (acima da salinha) ---
    const floor2H = 11;
    const floor2CeilY = roomHeight + floor2H;
    const f2wallCY = roomHeight + floor2H / 2;

    worldGroup.add(createCeiling(room3W, room3D, room3X, floor2CeilY, room3Z, matCeiling));

    const bcW = 6;
    addWall(room3W, floor2H, 1, room3X, f2wallCY, room3Z - room3D / 2, matWall);
    addWall((room3W - bcW) / 2, floor2H, 1,
        room3X - bcW / 2 - (room3W - bcW) / 4, f2wallCY, room3Z + room3D / 2, matWall);
    addWall((room3W - bcW) / 2, floor2H, 1,
        room3X + bcW / 2 + (room3W - bcW) / 4, f2wallCY, room3Z + room3D / 2, matWall);
    addWall(1, floor2H, room3D, room3X - room3W / 2, f2wallCY, room3Z, matWall);
    addWall(1, floor2H, room3D, room3X + room3W / 2, f2wallCY, room3Z, matWall);

    createWallTorch(room3X - room3W / 2 + 0.2, roomHeight + 3.5, room3Z, Math.PI / 2);
    createWallTorch(room3X + room3W / 2 - 0.2, roomHeight + 3.5, room3Z, -Math.PI / 2);

    // --- CORREDOR DO 2º ANDAR → ARENA DO BOSS ---
    const bcD = 10;
    const bcX = room3X;
    const bcZn = room3Z + room3D / 2;
    const bcCZ = bcZn + bcD / 2;
    const bcEndZ = bcZn + bcD;

    const bcFloor = new THREE.Mesh(new THREE.PlaneGeometry(bcW, bcD), matFloor);
    bcFloor.rotation.x = -Math.PI / 2;
    bcFloor.position.set(bcX, roomHeight, bcCZ);
    bcFloor.receiveShadow = true;
    worldGroup.add(bcFloor);
    colliders.push(bcFloor);

    worldGroup.add(createCeiling(bcW, bcD, bcX, roomHeight + floor2H, bcCZ, matCeiling));
    addWall(1, floor2H, bcD, bcX - bcW / 2, f2wallCY, bcCZ, matWall);
    addWall(1, floor2H, bcD, bcX + bcW / 2, f2wallCY, bcCZ, matWall);

    createWallTorch(bcX - bcW / 2 + 0.2, roomHeight + 3.0, bcCZ, Math.PI / 2, 0xff8833, true);

    // --- ARENA DO BOSS ---
    const baW = 54, baD = 54;
    const baX = bcX;
    const baCZ = bcEndZ + baD / 2;

    const texTerra = loadRetroTexture('./Images/terra.png', 6, 6);
    const matTerra = new THREE.MeshStandardMaterial({ map: texTerra, roughness: 0.95, metalness: 0.0 });
    const baFloor = new THREE.Mesh(new THREE.PlaneGeometry(baW, baD), matTerra);
    baFloor.rotation.x = -Math.PI / 2;
    baFloor.position.set(baX, roomHeight, baCZ);
    baFloor.receiveShadow = true;
    worldGroup.add(baFloor);
    colliders.push(baFloor);

    worldGroup.add(createCeiling(baW, baD, baX, roomHeight + floor2H, baCZ, matCeiling));

    addWall((baW - bcW) / 2, floor2H, 1,
        baX - bcW / 2 - (baW - bcW) / 4, f2wallCY, bcEndZ, matWall);
    addWall((baW - bcW) / 2, floor2H, 1,
        baX + bcW / 2 + (baW - bcW) / 4, f2wallCY, bcEndZ, matWall);
    addWall(baW, floor2H, 1, baX, f2wallCY, baCZ + baD / 2, matWall);
    addWall(1, floor2H, baD, baX - baW / 2, f2wallCY, baCZ, matWall);
    addWall(1, floor2H, baD, baX + baW / 2, f2wallCY, baCZ, matWall);

    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ - baD / 4, Math.PI / 2, 0xdd1100);
    createWallTorch(baX - baW / 2 + 0.2, roomHeight + 3.5, baCZ + baD / 4, Math.PI / 2, 0xdd1100);
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ - baD / 4, -Math.PI / 2, 0xdd1100);
    createWallTorch(baX + baW / 2 - 0.2, roomHeight + 3.5, baCZ + baD / 4, -Math.PI / 2, 0xdd1100);

    const bossAtmLight = new THREE.PointLight(0x550000, 1.8, 60);
    bossAtmLight.position.set(baX, roomHeight + 4, baCZ);
    scene.add(bossAtmLight);
    torchLights.push({ light: bossAtmLight, baseIntensity: 1.8, flameMesh: null, emberMesh: null });

    const bossDoorH = floor2H;
    const bossDoor = new THREE.Mesh(
        new THREE.BoxGeometry(bcW - 0.25, bossDoorH, 0.35),
        matDoor
    );
    bossDoor.position.set(bcX, roomHeight + bossDoorH / 2, bcEndZ);
    bossDoor.castShadow = false; bossDoor.receiveShadow = true;
    bossDoor.userData = {
        isDoor: true,
        isBossDoor: true,
        isOpen: false,
        closedY: roomHeight + bossDoorH / 2,
        openY: roomHeight + bossDoorH + bossDoorH / 2 + 0.2,
        animSpeed: 3.0,
        interactDistance: 4.0,
        arenaCenter: new THREE.Vector3(baX, roomHeight + 1.5, baCZ)
    };
    worldGroup.add(bossDoor);
    colliders.push(bossDoor);

    // Tochas do nível 1 (todas com PointLight)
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
    const doorHeight = roomHeight;
    const door1 = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, doorHeight, 0.35), matDoor);
    door1.position.set(corridorX, doorHeight / 2, corridorZ + 1.5);
    door1.castShadow = false; door1.receiveShadow = true;
    door1.userData = {
        isDoor: true,
        isOpen: false,
        closedY: doorHeight / 2,
        openY: roomHeight + doorHeight / 2 + 0.2,
        animSpeed: 4.0,
        interactDistance: 3.2
    };
    worldGroup.add(door1); colliders.push(door1);

    // Arma e munição
    /** Wrapper local — delega construção ao módulo props/rpg_model.js. */
    function createWeaponPickup(x, y, z) {
        const group = createRPGModel();
        group.position.set(x, y, z);
        worldGroup.add(group);
        return group;
    }
    function createAmmoCrate(x, y, z) {
        const group = new THREE.Group();
        const matBody  = new THREE.MeshStandardMaterial({ color: 0x3a5f1a, roughness: 0.6, metalness: 0.4 });
        const matNose  = new THREE.MeshStandardMaterial({ color: 0xcc2200, emissive: 0x661100, emissiveIntensity: 0.6 });
        const matFin   = new THREE.MeshStandardMaterial({ color: 0x1e3a0a, roughness: 0.8 });
        const matNozzle= new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.2 });

        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.45, 10), matBody);
        body.position.y = 0; group.add(body);

        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 10), matNose);
        nose.position.y = 0.30; group.add(nose);

        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.06, 8), matNozzle);
        nozzle.position.y = -0.255; group.add(nozzle);

        for (let i = 0; i < 3; i++) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.10, 0.08), matFin);
            const angle = (i / 3) * Math.PI * 2;
            fin.position.set(Math.cos(angle) * 0.07, -0.17, Math.sin(angle) * 0.07);
            fin.rotation.y = -angle;
            group.add(fin);
        }

        group.position.set(x, y, z); worldGroup.add(group); return group;
    }

    const weaponCell = cellToWorld(1, 1);
    const weapon1 = createWeaponPickup(weaponCell.x, 1, weaponCell.z);
    const ammoRPG = createAmmoCrate(weaponCell.x, 0.5, weaponCell.z - 2);

    const ammoShotgunGroup = new THREE.Group();
    ammoShotgunGroup.position.set(room1X + 12, 0.5, room1Z + 5);
    worldGroup.add(ammoShotgunGroup);
    const ammoShotgun = ammoShotgunGroup;

    // Props decorativos GLB (withCollision=true adiciona hitbox invisível baseada no bbox do modelo)
    function loadDecorProp(path, positions, scale = 1.0, withCollision = false) {
        _propLoader.load(path, (gltf) => {
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const yCorrection = -bbox.min.y * scale;
            const size = bbox.getSize(new THREE.Vector3()).multiplyScalar(scale);

            for (const [px, py, pz, rotY = 0] of positions) {
                const clone = gltf.scene.clone(true);
                clone.scale.setScalar(scale);
                clone.position.set(px, py + yCorrection, pz);
                clone.rotation.y = rotY;
                clone.traverse(child => {
                    if (child.isMesh) {
                        child.castShadow = false;
                        child.receiveShadow = true;
                        child.frustumCulled = false;
                    }
                });
                worldGroup.add(clone);

                if (withCollision) {
                    const collBox = new THREE.Mesh(
                        new THREE.BoxGeometry(size.x * 0.85, size.y, size.z * 0.85),
                        new THREE.MeshBasicMaterial({ visible: false })
                    );
                    collBox.position.set(px, py + yCorrection + size.y / 2, pz);
                    collBox.rotation.y = rotY;
                    worldGroup.add(collBox);
                    colliders.push(collBox);
                }
            }
        }, undefined,
            (err) => console.warn(`[world_level1] Não foi possível carregar ${path}:`, err));
    }

    // Lápide do boss 1 (O Enterrado) — parede sul da arena (entrada), virada para o interior
    loadDecorProp('./ObjetosExportados/ps1_gravestone.glb', [
        [baX, roomHeight, baCZ + 22, Math.PI],
    ], 5.0, true); // withCollision = true → hitbox automática do bbox

    // Caveira — na salinha do elevador
    loadDecorProp('./ObjetosExportados/skull.glb', [
        [room3X + room3W / 2 - 1.5, 0, room3Z - 3.0, Math.PI / 2],
    ], 0.4);

    // Constrói InstancedMesh de todas as tochas e adiciona ao worldGroup
    const { instanceGroup: _tIG1, torchLights: _batchLights1 } = _torchBatch.build(scene);
    worldGroup.add(_tIG1);
    torchLights.push(..._batchLights1);

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        tetos,
        torchLights,
        portas: [door1, bossDoor],
        elevadores: [elevPlatform],
        bossDoor,
        bossSpawn: new THREE.Vector3(baX, roomHeight, baCZ),
        objetosAnimados: [weapon1, ammoRPG, ammoShotgun],
        layout: {
            roomHeight,
            room1: { x: room1X, z: room1Z, w: room1W, d: room1D },
            corridor: { x: corridorX, z: corridorZ, w: corridorW, d: corridorD },
            room2: { x: room2X, z: room2Z, w: room2W, d: room2D },
            sala1Spawn: new THREE.Vector3(room1X, 3, room1Z),
            pendulums,
            spikeTrapZones,
        }
    };
}
