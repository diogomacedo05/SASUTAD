import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';
import { TorchBatch } from '../props/torch.js';
import { Bus } from '../eventBus.js';

/**
 * Constrói o Nível 2 — Arena Quake + Extensão de Lava + Backrooms + Sala do Boss Robot.
 * Retorna { worldGroup, colliders, portas, tetos, torchLights, objetosAnimados, layout }
 */
export function buildLevel2(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Level2';
    const colliders = [];
    const torchLights = [];
    const tetos = [];
    const _propLoader = new GLTFLoader();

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
    const texDoor = loadRetroTexture('./Images/porta.svg', 1, 1);

    const matFloor = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0xaaaaaa, roughness: 1.0, side: THREE.DoubleSide });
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
        colliders.push(mesh);
        return mesh;
    }
    function createCeiling(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), mat);
        mesh.position.set(x, y + 0.25, z); // face inferior em y+0.125, acima do topo das paredes (evita Z-fighting)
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

    // ── NÍVEL 2 — ARENA QUAKE ────────────────────────────────────────────────────
    const l2W = 48, l2D = 48, l2H = 10;
    const l2X = 140, l2Z = 0;

    // Constantes da escadaria (declaradas aqui para reutilizar nos cálculos das paredes)
    const stairW = 6;
    const stairX = l2X;
    const numSteps = 4;
    const stepD = 3;
    const stepH = 2;
    const stairHW = stairW / 2;
    const stairTotalD = stepD * numSteps;  // 12u total
    const secFloorY = -(stepH * numSteps); // y=-8

    // Sala de spawn inicial
    const spawnGapW = 4;
    const spRoomW = 10;
    const spRoomD = 10;
    const spRoomX = l2X;
    const spRoomZ = l2Z + l2D / 2 + spRoomD / 2;

    // Chão e teto da arena
    worldGroup.add(createFloor(l2W, l2D, l2X, 0, l2Z, matFloor));
    worldGroup.add(createCeiling(l2W, l2D, l2X, l2H, l2Z, matCeiling));

    // ── Porta-chave do nível 2 ────────────────────────────────────────────────────
    const keyDoorW = 4;
    const northWallZ = l2Z - l2D / 2; // z = -24

    const northSegW = (l2W - keyDoorW) / 2; // 22u cada lado
    addWall(northSegW, l2H, 1,
        l2X - keyDoorW / 2 - northSegW / 2, l2H / 2, northWallZ, matWall);
    addWall(northSegW, l2H, 1,
        l2X + keyDoorW / 2 + northSegW / 2, l2H / 2, northWallZ, matWall);

    const matKeyDoor = new THREE.MeshStandardMaterial({
        color: 0x2a1800, metalness: 0.88, roughness: 0.25,
        emissive: new THREE.Color(0x5a2500), emissiveIntensity: 0.5
    });
    const keyDoor = new THREE.Mesh(
        new THREE.BoxGeometry(keyDoorW, l2H, 0.45), matKeyDoor
    );
    keyDoor.position.set(l2X, l2H / 2, northWallZ);
    keyDoor.castShadow = false; keyDoor.receiveShadow = true;
    keyDoor.userData = {
        isOpen: false,
        openY: l2H * 1.8,
        closedY: l2H / 2,
        animSpeed: 3,
        locked: true,
        doorType: 'key',
    };
    worldGroup.add(keyDoor);
    colliders.push(keyDoor);
    addWall((l2W - spawnGapW) / 2, l2H, 1,
        l2X - spawnGapW / 2 - (l2W - spawnGapW) / 4, l2H / 2, l2Z + l2D / 2, matWall);
    addWall((l2W - spawnGapW) / 2, l2H, 1,
        l2X + spawnGapW / 2 + (l2W - spawnGapW) / 4, l2H / 2, l2Z + l2D / 2, matWall);
    addWall(1, l2H, l2D, l2X - l2W / 2, l2H / 2, l2Z, matWall);
    addWall(1, l2H, l2D, l2X + l2W / 2, l2H / 2, l2Z, matWall);

    // Sala de spawn
    worldGroup.add(createFloor(spRoomW, spRoomD, spRoomX, 0, spRoomZ, matFloor));
    worldGroup.add(createCeiling(spRoomW, spRoomD, spRoomX, l2H, spRoomZ, matCeiling));
    addWall(0.5, l2H, spRoomD, spRoomX - spRoomW / 2, l2H / 2, spRoomZ, matWall);
    addWall(0.5, l2H, spRoomD, spRoomX + spRoomW / 2, l2H / 2, spRoomZ, matWall);
    addWall(spRoomW, l2H, 0.5, spRoomX, l2H / 2, spRoomZ + spRoomD / 2, matWall);
    createWallTorch(spRoomX, 5.0, spRoomZ + spRoomD / 2 - 0.2, Math.PI, 0xff2200);

    const torchTriggerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 2.5, 1.5),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    torchTriggerMesh.position.set(spRoomX, 5.0, spRoomZ + spRoomD / 2 - 0.4);
    worldGroup.add(torchTriggerMesh);

    // Plataformas de canto
    const texPlatWall = loadRetroTexture('./Images/muroennimigosadisparar.png', 2, 1);
    const matPlatform = new THREE.MeshStandardMaterial({
        map: texPlatWall, color: 0xffffff, roughness: 0.85, metalness: 0.1
    });
    const cPlatW = 12, cPlatD = 12, cPlatH = 3;
    for (const [px, pz] of [
        [l2X - 18, l2Z - 18],
        [l2X + 18, l2Z - 18],
        [l2X - 18, l2Z + 18],
        [l2X + 18, l2Z + 18],
    ]) {
        const ps = createFloor(cPlatW, cPlatD, px, cPlatH + 0.01, pz, matFloor);
        worldGroup.add(ps); colliders.push(ps);
        const pb = new THREE.Mesh(new THREE.BoxGeometry(cPlatW, cPlatH, cPlatD), matPlatform);
        pb.position.set(px, cPlatH / 2, pz);
        pb.castShadow = false; pb.receiveShadow = true;
        worldGroup.add(pb); colliders.push(pb);
    }

    // ── SALA DE EXTENSÃO — PARKOUR DE LAVA ────────────────────────────────────────
    const extD = 60;
    const extZ = northWallZ - extD / 2;   // centro z = -54
    const extN = northWallZ - extD;       // parede norte z = -84

    const texLava = textureLoader.load('./Images/floor_lava.png');
    texLava.wrapS = texLava.wrapT = THREE.RepeatWrapping;
    texLava.repeat.set(8, 8);
    texLava.magFilter = THREE.NearestFilter;
    const matLava = new THREE.MeshStandardMaterial({
        map: texLava,
        color: 0xffffff,
        emissive: new THREE.Color(0xff2200),
        emissiveIntensity: 0.45,
        roughness: 0.8,
        metalness: 0.0,
    });

    addWall(1, l2H, extD, l2X - l2W / 2, l2H / 2, extZ, matWall);
    addWall(1, l2H, extD, l2X + l2W / 2, l2H / 2, extZ, matWall);

    const extPassW = 5;
    const extSegW = (l2W - extPassW) / 2;
    addWall(extSegW, l2H, 1, l2X - extPassW / 2 - extSegW / 2, l2H / 2, extN, matWall);
    addWall(extSegW, l2H, 1, l2X + extPassW / 2 + extSegW / 2, l2H / 2, extN, matWall);

    worldGroup.add(createCeiling(l2W, extD, l2X, l2H, extZ, matCeiling));

    const entryPadMesh = new THREE.Mesh(
        new THREE.BoxGeometry(keyDoorW, 0.15, 2.5),
        new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff })
    );
    entryPadMesh.position.set(l2X, 0.075, northWallZ - 1.25);
    entryPadMesh.receiveShadow = true;
    worldGroup.add(entryPadMesh); colliders.push(entryPadMesh);

    const lavaFloorMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(l2W, extD + 0.5),
        matLava
    );
    lavaFloorMesh.rotation.x = -Math.PI / 2;
    lavaFloorMesh.position.set(l2X, 0.02, extZ - 0.25);
    lavaFloorMesh.receiveShadow = true;
    lavaFloorMesh.userData.isLava = true;
    worldGroup.add(lavaFloorMesh);
    colliders.push(lavaFloorMesh);

    // Plataformas de parkour (pedra, em colliders, disposição em zig-zag)
    const matStonePlat = new THREE.MeshStandardMaterial({
        map: texFloor, color: 0x888888, roughness: 0.95, metalness: 0.0
    });
    const pW = 4, pD = 3, pH = 1.2;
    for (const [px, pz] of [
        [l2X - 9, northWallZ - 5.0],
        [l2X + 9, northWallZ - 9.5],
        [l2X - 2, northWallZ - 14.0],
        [l2X + 13, northWallZ - 17.5],
        [l2X - 12, northWallZ - 21.0],
        [l2X + 7, northWallZ - 25.0],
        [l2X - 10, northWallZ - 29.5],
        [l2X + 3, northWallZ - 33.5],
        [l2X + 14, northWallZ - 37.5],
        [l2X - 8, northWallZ - 41.5],
        [l2X + 6, northWallZ - 45.5],
        [l2X - 11, northWallZ - 49.5],
        [l2X + 2, northWallZ - 53.5],
        [l2X + 13, northWallZ - 57.5],
    ]) {
        const pb = new THREE.Mesh(new THREE.BoxGeometry(pW, pH, pD), matStonePlat);
        pb.position.set(px, pH / 2, pz);
        pb.castShadow = false; pb.receiveShadow = true;
        worldGroup.add(pb); colliders.push(pb);
        const pt = createFloor(pW, pD, px, pH + 0.01, pz, matFloor);
        worldGroup.add(pt); colliders.push(pt);
    }

    // Plataformas nas paredes laterais com pacote de vida
    const wallPlatW = 5, wallPlatD = 4, wallPlatH = 2.5;
    const matWallPlat = new THREE.MeshStandardMaterial({
        map: texFloor, color: 0x777777, roughness: 0.9, metalness: 0.0
    });

    const lavaHealthPickups = [];
    for (const [wpX, wpZ] of [
        [l2X - l2W / 2 + wallPlatW / 2 + 0.6, northWallZ - 22.0],
        [l2X + l2W / 2 - wallPlatW / 2 - 0.6, northWallZ - 46.0],
    ]) {
        const wpb = new THREE.Mesh(new THREE.BoxGeometry(wallPlatW, wallPlatH, wallPlatD), matWallPlat);
        wpb.position.set(wpX, wallPlatH / 2, wpZ);
        wpb.castShadow = false; wpb.receiveShadow = true;
        worldGroup.add(wpb); colliders.push(wpb);
        const wpt = createFloor(wallPlatW, wallPlatD, wpX, wallPlatH + 0.01, wpZ, matFloor);
        worldGroup.add(wpt); colliders.push(wpt);

        const edgeMat = new THREE.MeshStandardMaterial({
            color: 0x00cc44, emissive: new THREE.Color(0x00aa22), emissiveIntensity: 1.2
        });
        const edgeGlow = new THREE.Mesh(new THREE.BoxGeometry(wallPlatW + 0.1, 0.08, wallPlatD + 0.1), edgeMat);
        edgeGlow.position.set(wpX, wallPlatH + 0.04, wpZ);
        worldGroup.add(edgeGlow);

        const placeholder = new THREE.Group();
        placeholder.position.set(wpX, wallPlatH + 0.05, wpZ);
        worldGroup.add(placeholder);
        const pickupEntry = { mesh: placeholder, active: true, respawnTimer: 0 };
        lavaHealthPickups.push(pickupEntry);

        const _wpX = wpX, _wpZ = wpZ;
        _propLoader.load('./ObjetosExportados/medical_container.glb', (gltf) => {
            const mk = gltf.scene;
            mk.updateMatrixWorld(true);
            const mkBox  = new THREE.Box3().setFromObject(mk);
            const mkSize = mkBox.getSize(new THREE.Vector3());
            const mkScale = (mkSize.y > 0.001) ? (0.6 / mkSize.y) : 1.0;
            mk.scale.setScalar(mkScale);
            mk.updateMatrixWorld(true);
            const mkBox2 = new THREE.Box3().setFromObject(mk);
            mk.position.set(_wpX, wallPlatH - mkBox2.min.y + 0.05, _wpZ);
            mk.traverse(child => {
                if (child.isMesh) {
                    child.castShadow = false;
                    child.receiveShadow = true;
                    child.frustumCulled = false;
                }
            });
            worldGroup.add(mk);
            worldGroup.remove(placeholder);
            pickupEntry.mesh = mk;
        }, undefined, err => console.warn('[world_level2] medical_container.glb (lava platform):', err));

        const hpLight = new THREE.PointLight(0x00ff44, 1.2, 7);
        hpLight.position.set(wpX, wallPlatH + 2, wpZ);
        scene.add(hpLight);
        torchLights.push({ light: hpLight, baseIntensity: 1.2, flameMesh: null, emberMesh: null });
    }

    const exitPadMesh = new THREE.Mesh(
        new THREE.BoxGeometry(extPassW, 0.15, 2.5),
        new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff })
    );
    exitPadMesh.position.set(l2X, 0.075, extN + 1.25);
    exitPadMesh.receiveShadow = true;
    worldGroup.add(exitPadMesh); colliders.push(exitPadMesh);

    // Géiseres de lava
    const matGeyser = new THREE.MeshStandardMaterial({
        color: 0xff6600, emissive: new THREE.Color(0xff3300), emissiveIntensity: 1.0,
        roughness: 0.5, metalness: 0.0, transparent: true, opacity: 0.85
    });
    const lavaGeysers = [];
    for (const [gx, gz, gPhase, gSpeed] of [
        [l2X + 6, northWallZ - 4.5, 0.0, 0.65],
        [l2X - 16, northWallZ - 8.5, 2.1, 0.55],
        [l2X + 17, northWallZ - 13.5, 4.2, 0.70],
        [l2X - 4, northWallZ - 17.5, 1.0, 0.60],
        [l2X + 5, northWallZ - 22.0, 3.3, 0.75],
        [l2X - 12, northWallZ - 26.0, 1.4, 0.68],
        [l2X + 10, northWallZ - 30.5, 5.0, 0.62],
        [l2X - 8, northWallZ - 35.0, 2.8, 0.70],
        [l2X + 15, northWallZ - 39.0, 4.1, 0.58],
        [l2X - 1, northWallZ - 43.0, 0.9, 0.72],
        [l2X + 7, northWallZ - 47.0, 3.6, 0.64],
        [l2X - 14, northWallZ - 51.0, 1.7, 0.69],
        [l2X + 3, northWallZ - 55.0, 5.2, 0.61],
        [l2X - 19, northWallZ - 58.5, 2.3, 0.73],
    ]) {
        const gm = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.50, 1, 8),
            matGeyser.clone()
        );
        gm.position.set(gx, 0.5, gz);
        gm.scale.y = 0.02;
        worldGroup.add(gm);
        lavaGeysers.push({ mesh: gm, phase: gPhase, speed: gSpeed, baseY: 0.0 });
    }

    // Tochas nas paredes oeste/este (corredor de lava)
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 10, Math.PI / 2, 0xff4400);
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, northWallZ - 20, -Math.PI / 2, 0xff4400);
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 32, Math.PI / 2, 0xff4400);
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, northWallZ - 44, -Math.PI / 2, 0xff4400);
    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, northWallZ - 56, Math.PI / 2, 0xff4400);

    const lavaLight1 = new THREE.PointLight(0xff3300, 3.5, 40);
    lavaLight1.position.set(l2X, 2.5, northWallZ - 18);
    scene.add(lavaLight1);
    torchLights.push({ light: lavaLight1, baseIntensity: 3.5, flameMesh: null, emberMesh: null });

    const lavaLight2 = new THREE.PointLight(0xff3300, 3.0, 38);
    lavaLight2.position.set(l2X, 2.5, northWallZ - 48);
    scene.add(lavaLight2);
    torchLights.push({ light: lavaLight2, baseIntensity: 3.0, flameMesh: null, emberMesh: null });

    // ── SALINHA DE RECOMPENSA (EXPANDIDA) ────────────────────────────────────────
    const srW = 36, srD = 25;
    const srX = l2X;
    const srZ = extN - srD / 2;   // centro z = -60.5
    const srN = extN - srD;       // parede norte z = -73

    const stairOpenW = 8;
    const srSideW = (srW - stairOpenW) / 2;

    addWall(1, l2H, srD, srX - srW / 2, l2H / 2, srZ, matWall);
    addWall(1, l2H, srD, srX + srW / 2, l2H / 2, srZ, matWall);
    addWall(srSideW, l2H, 1, srX - stairOpenW / 2 - srSideW / 2, l2H / 2, srN, matWall);
    addWall(srSideW, l2H, 1, srX + stairOpenW / 2 + srSideW / 2, l2H / 2, srN, matWall);
    addWall(stairOpenW, 10, 1, srX, 15, srN, matWall);

    worldGroup.add(createFloor(srW, srD, srX, 0, srZ, matFloor));
    worldGroup.add(createCeiling(srW, srD, srX, l2H, srZ, matCeiling));

    createWallTorch(srX - 13, 5.5, srN + 0.2, 0, 0xffbb55);
    createWallTorch(srX + 13, 5.5, srN + 0.2, 0, 0xffbb55);
    const srLight = new THREE.PointLight(0xffcc66, 2.8, 35);
    srLight.position.set(srX, 5, srZ);
    scene.add(srLight);
    torchLights.push({ light: srLight, baseIntensity: 2.8, flameMesh: null, emberMesh: null });

    // ── CELA DE PRISÃO (canto nordeste da salinha) ────────────────────────────
    const cellX = srX + srW / 2;
    const cellWallX = srX + srW / 2 - 7;
    const cellZS = srN + 9;
    const cellZN = srN;
    const cellDepth = cellZS - cellZN;

    addWall(1, l2H, cellDepth, cellWallX, l2H / 2, (cellZN + cellZS) / 2, matWall);

    {
        const barsTargetX = cellWallX + (cellX - cellWallX) / 2;
        const barsTargetZ = cellZS;
        const barsScale   = 2.0;

        const barsCollider = new THREE.Mesh(
            new THREE.BoxGeometry(cellX - cellWallX, l2H, 0.4),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        barsCollider.position.set(barsTargetX, l2H / 2, barsTargetZ);
        worldGroup.add(barsCollider); colliders.push(barsCollider);

        _propLoader.load('./ObjetosExportados/dungeonprison_bars__door.glb', (gltf) => {
            const bars = gltf.scene;
            bars.scale.setScalar(barsScale);
            bars.rotation.y = Math.PI / 2;
            bars.updateMatrixWorld(true);
            let bbox = new THREE.Box3().setFromObject(bars);
            const bboxSize = bbox.getSize(new THREE.Vector3());

            const targetWidth = cellX - cellWallX - 1.0;
            if (bboxSize.x > 0) {
                bars.scale.z *= targetWidth / bboxSize.x;
                bars.updateMatrixWorld(true);
                bbox = new THREE.Box3().setFromObject(bars);
            }

            const center = new THREE.Vector3();
            bbox.getCenter(center);
            bars.position.set(
                barsTargetX - center.x,
                -bbox.min.y,
                barsTargetZ - center.z
            );
            bars.traverse(child => {
                if (child.isMesh) {
                    child.castShadow = false;
                    child.receiveShadow = true;
                    child.frustumCulled = false;
                }
            });
            worldGroup.add(bars);

            const barsWorldH = bbox.max.y - bbox.min.y;
            const gapH = l2H - barsWorldH;
            if (gapH > 0.05) {
                const gapMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(targetWidth + 1.0, gapH, 0.4),
                    matWall
                );
                gapMesh.position.set(barsTargetX, barsWorldH + gapH / 2, barsTargetZ);
                gapMesh.castShadow = false; gapMesh.receiveShadow = true;
                worldGroup.add(gapMesh);
                colliders.push(gapMesh);
            }
        }, undefined, err => console.warn('[world_level2] dungeonprison_bars__door.glb:', err));
    }

    // ── ESCADARIA (salinha y=0 → sala do boss y=6) ────────────────────────────
    const stairStepH = 1;
    const stairStepD = 2;
    const numStairSteps = 6;
    const totalStairD = numStairSteps * stairStepD;  // 12u
    const totalStairH = numStairSteps * stairStepH;  // 6u
    const stairStartZ = srN;                          // z=-73

    const matStair = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xdddddd, roughness: 0.85 });
    for (let si = 0; si < numStairSteps; si++) {
        const sh = (si + 1) * stairStepH;
        const stepZ = stairStartZ - si * stairStepD - stairStepD / 2;

        const stepCol = new THREE.Mesh(
            new THREE.BoxGeometry(stairOpenW, sh, stairStepD),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        stepCol.position.set(srX, sh / 2, stepZ);
        worldGroup.add(stepCol); colliders.push(stepCol);

        const step = new THREE.Mesh(
            new THREE.BoxGeometry(stairOpenW, stairStepH, stairStepD),
            matStair
        );
        step.position.set(srX, sh - stairStepH / 2, stepZ);
        step.receiveShadow = true;
        worldGroup.add(step);
    }

    const stairwallH = totalStairH + 14 + 1;
    const stairwallZc = stairStartZ - totalStairD / 2;
    addWall(1, stairwallH, totalStairD, srX - stairOpenW / 2, stairwallH / 2, stairwallZc, matWall);
    addWall(1, stairwallH, totalStairD, srX + stairOpenW / 2, stairwallH / 2, stairwallZc, matWall);

    createWallTorch(srX - stairOpenW / 2 + 0.2, 4.0, stairStartZ - 3, Math.PI / 2, 0xffcc55, true);
    createWallTorch(srX + stairOpenW / 2 - 0.2, 4.0, stairStartZ - 9, -Math.PI / 2, 0xffcc55, true);

    const stairCeilY = totalStairH + 14;
    worldGroup.add(createCeiling(stairOpenW, totalStairD, srX, stairCeilY, stairwallZc, matCeiling));

    // ── SALA DO BOSS ──────────────────────────────────────────────────────────
    const bossRoomW = 60;
    const bossRoomD = 60;
    const bossRoomH = 14;
    const bossFloorY = totalStairH;      // y = 6
    const bossCeilY = bossFloorY + bossRoomH; // y = 20
    const bossRoomZS = stairStartZ - totalStairD;        // z=-85
    const bossRoomZc = bossRoomZS - bossRoomD / 2;       // z=-115
    const bossRoomZN = bossRoomZS - bossRoomD;           // z=-145
    const bossWallCY = bossFloorY + bossRoomH / 2;       // y=13

    worldGroup.add(createFloor(bossRoomW, bossRoomD, srX, bossFloorY, bossRoomZc, matFloor));
    worldGroup.add(createCeiling(bossRoomW, bossRoomD, srX, bossCeilY, bossRoomZc, matCeiling));

    addWall(bossRoomW, bossRoomH, 1, srX, bossWallCY, bossRoomZN, matWall);
    addWall(1, bossRoomH, bossRoomD, srX - bossRoomW / 2, bossWallCY, bossRoomZc, matWall);
    addWall(1, bossRoomH, bossRoomD, srX + bossRoomW / 2, bossWallCY, bossRoomZc, matWall);

    const bsSideW = (bossRoomW - stairOpenW) / 2;
    // Parede sul da boss room — lado da abertura da escada
    // Uma única parede do chão (y=0) ao teto (y=bossCeilY) em vez de dois pedaços coplanares
    // (antes: bossRoomH + bossFloorY separados partilhavam face em y=bossFloorY → Z-fighting)
    addWall(bsSideW, bossCeilY, 1, srX - stairOpenW / 2 - bsSideW / 2, bossCeilY / 2, bossRoomZS, matWall);
    addWall(bsSideW, bossCeilY, 1, srX + stairOpenW / 2 + bsSideW / 2, bossCeilY / 2, bossRoomZS, matWall);

    for (const [px, pz] of [
        [srX - 20, bossRoomZS - 12],
        [srX + 20, bossRoomZS - 12],
        [srX - 20, bossRoomZN + 12],
        [srX + 20, bossRoomZN + 12],
    ]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(3, bossRoomH, 3), matWall);
        pillar.position.set(px, bossWallCY, pz);
        worldGroup.add(pillar); colliders.push(pillar);
    }

    // ── PORTA DO BOSS ROBOT ────────────────────────────────────────────────────
    const bossRobotDoorH = bossRoomH;   // 14u
    const bossRobotDoor = new THREE.Mesh(
        new THREE.BoxGeometry(stairOpenW - 0.25, bossRobotDoorH, 0.35),
        matDoor
    );
    bossRobotDoor.position.set(srX, bossFloorY + bossRobotDoorH / 2, bossRoomZS);
    bossRobotDoor.castShadow = false; bossRobotDoor.receiveShadow = true;
    bossRobotDoor.userData = {
        isDoor: false,
        isBossRobotDoor: true,
        isOpen: false,
        locked: false,
        closedY: bossFloorY + bossRobotDoorH / 2,
        openY:   bossFloorY + bossRobotDoorH + bossRobotDoorH / 2 + 0.2,
        animSpeed: 3.0,
        arenaCenter: new THREE.Vector3(srX, bossFloorY + 1, bossRoomZc),
    };
    worldGroup.add(bossRobotDoor); colliders.push(bossRobotDoor);

    const bossLight1 = new THREE.PointLight(0xff1100, 4.5, 40);
    bossLight1.position.set(srX, bossFloorY + 9, bossRoomZc);
    scene.add(bossLight1);
    torchLights.push({ light: bossLight1, baseIntensity: 4.5, flameMesh: null, emberMesh: null });

    const bossLight2 = new THREE.PointLight(0x5500cc, 2.5, 45);
    bossLight2.position.set(srX, bossFloorY + 10, bossRoomZN + 8);
    scene.add(bossLight2);
    torchLights.push({ light: bossLight2, baseIntensity: 2.5, flameMesh: null, emberMesh: null });

    createWallTorch(srX - bossRoomW / 2 + 0.2, bossFloorY + 5.0, bossRoomZc - 15, Math.PI / 2, 0xff3300);
    createWallTorch(srX + bossRoomW / 2 - 0.2, bossFloorY + 5.0, bossRoomZc - 15, -Math.PI / 2, 0xff3300);
    createWallTorch(srX - bossRoomW / 2 + 0.2, bossFloorY + 5.0, bossRoomZc + 15, Math.PI / 2, 0xff3300);
    createWallTorch(srX + bossRoomW / 2 - 0.2, bossFloorY + 5.0, bossRoomZc + 15, -Math.PI / 2, 0xff3300);

    const arenaLight = new THREE.PointLight(0xffddaa, 2.0, 18);
    arenaLight.position.set(l2X, 6, l2Z);
    scene.add(arenaLight);
    torchLights.push({ light: arenaLight, baseIntensity: 2.0, flameMesh: null, emberMesh: null });

    createWallTorch(l2X - l2W / 2 + 0.2, 5.0, l2Z, Math.PI / 2, 0xff6600);
    createWallTorch(l2X + l2W / 2 - 0.2, 5.0, l2Z, -Math.PI / 2, 0xff6600);
    createWallTorch(l2X - l2W / 4, 5.0, l2Z + l2D / 2 - 0.2, Math.PI, 0xff6600);
    createWallTorch(l2X + l2W / 4, 5.0, l2Z + l2D / 2 - 0.2, Math.PI, 0xff6600);

    // ── ESCADARIA SECRETA ──────────────────────────────────────────────────────
    const stairZ0 = l2Z - l2D / 2 + 6;  // z=-18
    const pitH = Math.abs(secFloorY);   // 8u
    const pitCY = secFloorY + pitH / 2;  // y=-4

    const secH = 5;
    const secHalf = secH / 2;

    const mainZ0 = stairZ0 - stairTotalD; // z=-30

    {
        const capWall = new THREE.Mesh(
            new THREE.BoxGeometry(l2W, pitH + 2, 0.5),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        capWall.position.set(stairX, pitCY, mainZ0 - 0.3);
        worldGroup.add(capWall); colliders.push(capWall);
    }

    // ── SALA SECRETA — backrooms_vr_room_baked.glb ────────────────────────────────────
    const glbZ = mainZ0 - 200;  // z=-230
    const mainZ1 = glbZ + 10;    // z=-220

    const secFloorBox = new THREE.Mesh(
        new THREE.BoxGeometry(350, 0.3, 350),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    secFloorBox.position.set(stairX, secFloorY - 0.15, glbZ - 40);
    worldGroup.add(secFloorBox); colliders.push(secFloorBox);

    const brWallH = Math.abs(secFloorY) + 1;   // 9u
    const brWallCY = secFloorY + brWallH / 2;
    const brWallMat = new THREE.MeshBasicMaterial({ visible: false });
    const brWestX = stairX - 150;
    const brEastX = stairX + 150;
    const brNorthZ = glbZ - 140;
    const brSouthZ = glbZ + 50;
    const brLenX = brEastX - brWestX;
    const brLenZ = Math.abs(brNorthZ - brSouthZ);
    for (const [wx, wz, ww, wd] of [
        [brWestX, (brNorthZ + brSouthZ) / 2, 1, brLenZ],
        [brEastX, (brNorthZ + brSouthZ) / 2, 1, brLenZ],
        [(brWestX + brEastX) / 2, brNorthZ, brLenX, 1],
        [(brWestX + brEastX) / 2, brSouthZ, brLenX, 1],
    ]) {
        const bw = new THREE.Mesh(new THREE.BoxGeometry(ww, brWallH, wd), brWallMat);
        bw.position.set(wx, brWallCY, wz);
        worldGroup.add(bw); colliders.push(bw);
    }

    _propLoader.load('./ObjetosExportados/original_backrooms.glb', (gltf) => {
        const room = gltf.scene;
        room.scale.set(2.5, 2.5, 2.5);
        room.updateMatrixWorld(true);
        const bbox = new THREE.Box3().setFromObject(room);
        const yCorr = -bbox.min.y;
        room.position.set(stairX, secFloorY + yCorr, glbZ);
        worldGroup.add(room);

        // Atualizar matrizes mundo DEPOIS de adicionar ao worldGroup e definir position,
        // para que os raycasts de colisão usem as coordenadas mundiais corretas.
        room.updateMatrixWorld(true);

        room.traverse(child => {
            if (child.isMesh) {
                child.frustumCulled = false;
                child.castShadow = false;
                child.receiveShadow = false;
                // Adicionar cada mesh às colisões — paredes, chão e teto do GLB passam
                // a bloquear o jogador e são detetados pelo raycaster de chão/paredes.
                colliders.push(child);
            }
        });

        // Avisar o app.js para reconstruir o spatialHash — o GLB carregou depois do
        // hash ter sido construído, por isso os seus colliders estariam invisíveis ao sistema.
        Bus.emit('colliders:rebuilt');

        console.log('[world_level2] backrooms GLB | tamanho (2.5×):', bbox.getSize(new THREE.Vector3()),
                    '| meshes de colisão:', gltf.scene.children.length);
    }, undefined, err => console.warn('[world_level2] original_backrooms.glb:', err));

    const portalH = 3.2;
    const portalCY = secFloorY + portalH / 2 + 0.05;
    const portalX = 167;   // ← alterar aqui para mover o portal horizontalmente
    const portalZ = -260;  // ← alterar aqui para mover o portal em profundidade
    const matReturn = new THREE.MeshStandardMaterial({
        color: 0x0088ff,
        emissive: new THREE.Color(0x0044ff),
        emissiveIntensity: 3.0,
        side: THREE.DoubleSide,
    });
    const returnMark = new THREE.Mesh(new THREE.PlaneGeometry(4, portalH), matReturn);
    returnMark.position.set(portalX, portalCY, portalZ);
    worldGroup.add(returnMark);

    const portalLight = new THREE.PointLight(0x2255ff, 4.0, 20);
    portalLight.position.set(portalX, secFloorY + 2, portalZ + 1);
    scene.add(portalLight);

    const returnTriggerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(4, portalH + 1, 2.0),
        new THREE.MeshBasicMaterial({ visible: false })
    );
    returnTriggerMesh.position.set(portalX, portalCY, portalZ + 0.5);
    worldGroup.add(returnTriggerMesh);

    // ── Props decorativos GLB ─────────────────────────────────────────────────────
    function loadCeilingProp(path, positions, scale = 1.0) {
        _propLoader.load(path, (gltf) => {
            gltf.scene.scale.setScalar(scale);
            gltf.scene.updateMatrixWorld(true);
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const yCorrection = -bbox.max.y;
            for (const [px, py, pz, rotY = 0] of positions) {
                const clone = gltf.scene.clone(true);
                clone.scale.setScalar(scale);
                clone.position.set(px, py + yCorrection, pz);
                clone.rotation.y = rotY;
                clone.traverse(child => {
                    if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; child.frustumCulled = false; }
                });
                worldGroup.add(clone);
            }
        }, undefined, err => console.warn(`[world_level2] ${path}:`, err));
    }

    const breakableCrates = [];
    function loadBreakableCrate(positions, scale = 0.85) {
        const entries = [];
        for (const [px, py, pz, rotY = 0] of positions) {
            const HW = 0.7;
            const hitbox = new THREE.Mesh(
                new THREE.BoxGeometry(HW * 2, HW * 2, HW * 2),
                new THREE.MeshBasicMaterial({ visible: false })
            );
            hitbox.position.set(px, py + HW, pz);
            hitbox.userData.isBreakableCrate = true;
            hitbox.userData.broken = false;
            worldGroup.add(hitbox);
            colliders.push(hitbox);
            const entry = { hitbox, mesh: null, broken: false, px, py, pz, rotY };
            hitbox.userData.crateEntry = entry;
            breakableCrates.push(entry);
            entries.push(entry);
        }
        _propLoader.load('./ObjetosExportados/psx_style_low_poly_crate_1.glb', (gltf) => {
            gltf.scene.scale.setScalar(scale);
            gltf.scene.updateMatrixWorld(true);
            const bbox0 = new THREE.Box3().setFromObject(gltf.scene);
            const sz   = bbox0.getSize(new THREE.Vector3());
            const yOff = -bbox0.min.y;
            for (const entry of entries) {
                const mesh = gltf.scene.clone(true);
                mesh.scale.setScalar(scale);
                mesh.position.set(entry.px, entry.py + yOff, entry.pz);
                mesh.rotation.y = entry.rotY;
                mesh.traverse(c => {
                    if (c.isMesh) { c.castShadow = false; c.receiveShadow = true; c.frustumCulled = false; }
                });
                worldGroup.add(mesh);
                entry.mesh = mesh;
                entry.hitbox.geometry.dispose();
                entry.hitbox.geometry = new THREE.BoxGeometry(sz.x, sz.y, sz.z);
                entry.hitbox.position.set(entry.px, entry.py + sz.y / 2, entry.pz);
            }
        }, undefined, err => console.warn('[world_level2] psx_crate:', err));
    }

    // ── 1ª Sala: Arena ────────────────────────────────────────────────────────────
    const pco = 18 + cPlatW / 2 - 1.5; // platCornerOffset = 22.5
    loadBreakableCrate([
        [l2X - pco, cPlatH, l2Z - pco, 0],
        [l2X + pco, cPlatH, l2Z - pco, Math.PI / 2],
        [l2X - pco, cPlatH, l2Z + pco, -Math.PI / 2],
        [l2X + pco, cPlatH, l2Z + pco, Math.PI],
    ], 0.85);

    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [l2X - l2W / 2 + 2, l2H, l2Z,              Math.PI / 2],
        [l2X + l2W / 2 - 2, l2H, l2Z,             -Math.PI / 2],
        [l2X,               l2H, l2Z + l2D / 2 - 1.5, 0],
    ], 1.3);

    // ── 3ª Sala: Salinha de Recompensa ────────────────────────────────────────────
    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [srX - srW / 2 + 2, l2H, srZ,      Math.PI / 2],
        [srX,               l2H, srN + 6,   0],
        [srX - 10,          l2H, extN - 4,  0],
    ], 1.3);

    loadBreakableCrate([
        [srX - srW / 2 + 1.5, 0, srN + 2.5, 0],
        [srX - srW / 2 + 1.5, 0, srZ,        Math.PI / 3],
        [srX - srW / 2 + 1.5, 0, extN - 4.5, Math.PI * 0.7],
    ], 0.85);

    // Constrói InstancedMesh de todas as tochas e adiciona ao worldGroup
    const { instanceGroup: _tIG2, torchLights: _batchLights2 } = _torchBatch.build(scene);
    worldGroup.add(_tIG2);
    torchLights.push(..._batchLights2);

    scene.add(worldGroup);

    return {
        worldGroup,
        colliders,
        tetos,
        torchLights,
        portas: [keyDoor, bossRobotDoor],
        bossRobotDoor,
        bossRobotSpawn: new THREE.Vector3(srX, bossFloorY, bossRoomZN + 10),
        objetosAnimados: [],
        layout: {
            level2: { x: l2X, z: l2Z, w: l2W, d: l2D },
            level2Spawn: new THREE.Vector3(l2X, 3, l2Z),
            level2PlayerSpawn: new THREE.Vector3(spRoomX, 3, spRoomZ),
            returnTrigger: returnTriggerMesh,
            returnSpawn: new THREE.Vector3(l2X, 3, l2Z + 5),
            torchTrigger: torchTriggerMesh,
            backroomsSpawn: new THREE.Vector3(stairX, secFloorY + 3, glbZ),
            bossRoomSpawn: new THREE.Vector3(srX, bossFloorY + 3, bossRoomZc),
            bossRobotArenaBounds: {
                minX: srX - bossRoomW / 2 + 2,
                maxX: srX + bossRoomW / 2 - 2,
                minZ: bossRoomZN + 2,
                maxZ: bossRoomZS - 2,
            },
            lavaTexture: texLava,
            lavaGeysers,
            lavaHealthPickups,
            breakableCrates,
            lavaZone: {
                zMin: extN + 3.5,
                zMax: northWallZ - 2.0,
            },
            keyDoor,
        }
    };
}
