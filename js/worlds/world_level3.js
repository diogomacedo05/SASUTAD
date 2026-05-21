import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';
import { RoomActivator } from '../lazyLevel.js';

/**
 * Constrói o Nível 3 (Masmorra Infernal).
 * Retorna { worldGroup, colliders, portas, tetos, torchLights, objetosAnimados, layout, elevadores, roomActivator }
 *
 * Lazy Loading:
 *   Cada sala/corredor é um THREE.Group filho de worldGroup.
 *   O RoomActivator (layout.roomActivator) activa/desactiva grupos e
 *   sincroniza os colliders em função da posição Z do jogador.
 *   app.js chama roomActivator.update(camara.position.z, colliders) no loop.
 */
export function buildLevel3(scene) {
    const worldGroup = new THREE.Group();
    worldGroup.name = 'Level3Map';
    const colliders = [];
    const torchLights = [];
    const tetos = [];
    const portas = [];
    const objetosAnimados = [];
    const _propLoader = new GLTFLoader();

    // ── LAZY LOADING: Activador de salas ─────────────────────────────────────────
    // Cada sala/corredor tem o seu próprio Group e lista de colliders.
    // O RoomActivator gere quais grupos estão visíveis + quais colliders estão activos.
    const roomActivator = new RoomActivator(130);

    // Helper para criar um Group de sala e registá-lo no activator
    const _roomGroups = {};  // id → { group, ownColliders }
    function beginRoom(id, zMin, zMax) {
        const group = new THREE.Group();
        group.name = `Room_${id}`;
        worldGroup.add(group);
        _roomGroups[id] = { group, ownColliders: [], zMin, zMax };
        return group;
    }
    function endRoom(id) {
        const r = _roomGroups[id];
        if (r) roomActivator.addRoom(id, r.group, r.ownColliders, { zMin: r.zMin, zMax: r.zMax });
    }
    // currentRoom é o Group activo para addWall/createFloor/etc.
    // Enquanto não se chamar beginRoom, vai directamente para worldGroup.
    let _activeRoom = null;

    // Override de addWall/createFloor para suportar rooms
    // (os helpers internos já usam worldGroup; redefinimos aqui para usar o room group)
    // NOTA: os helpers são redefinidos APÓS a declaração dos materiais (ver abaixo).

    // ── TEXTURAS ─────────────────────────────────────────────────────────────────
    const textureLoader = new THREE.TextureLoader();
    function loadRetroTexture(path, rx = 1, ry = 1) {
        const tex = textureLoader.load(path);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(rx, ry);
        tex.magFilter = THREE.NearestFilter;
        return tex;
    }

    const texWall = loadRetroTexture('./Images/wall_stone.png', 2, 2);
    const texFloor = loadRetroTexture('./Images/floor.png', 4, 4);
    const texCeiling = loadRetroTexture('./Images/wall_stone.png', 4, 4);
    const texLava = loadRetroTexture('./Images/floor_lava.png', 6, 6);
    
    // O material de lava tem de ser atualizado no loop do app.js para ter o efeito visual de fluxo
    const matLava = new THREE.MeshStandardMaterial({ map: texLava, color: 0xffffff, emissive: 0xff4400, emissiveIntensity: 0.8 });

    const matFloor = new THREE.MeshStandardMaterial({ map: texFloor, color: 0xffffff });
    const matWall = new THREE.MeshStandardMaterial({ map: texWall, color: 0xffffff });
    const matCeiling = new THREE.MeshStandardMaterial({ map: texCeiling, color: 0x999999, roughness: 1.0, side: THREE.DoubleSide });
    
    // ── HELPERS ──────────────────────────────────────────────────────────────────
    // Todos os helpers usam _getTarget() em vez de worldGroup directamente,
    // para que os meshes vão para o Group da sala activa quando useRooms=true.
    function _getTarget() { return _activeRoom ?? worldGroup; }
    function _addCollider(mesh) {
        colliders.push(mesh);
        // Registar também na lista de colliders da sala activa (para lazy loading)
        if (_activeRoom) {
            const rId = _activeRoom.name.replace('Room_', '');
            if (_roomGroups[rId]) _roomGroups[rId].ownColliders.push(mesh);
        }
    }

    function createWall(w, h, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = mesh.castShadow = true;
        return mesh;
    }
    function addWall(w, h, d, x, y, z, mat) {
        const wall = createWall(w, h, d, x, y, z, mat);
        _getTarget().add(wall); _addCollider(wall);
    }
    function createFloor(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        _addCollider(mesh); // Necessário para raycaster de chão
        _getTarget().add(mesh);
        return mesh;
    }
    function createCeiling(w, d, x, y, z, mat) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), mat);
        mesh.position.set(x, y + 0.125, z);
        mesh.receiveShadow = true;
        mesh.userData.skipGroundRay = true;
        tetos.push(mesh); _addCollider(mesh);
        _getTarget().add(mesh);
        return mesh;
    }
    function createWallTorch(x, y, z, rotY, lightColor = 0xff8833, withLight = true) {
        const group = new THREE.Group();
        const matSupport = new THREE.MeshStandardMaterial({ map: texWall, color: 0x555555, roughness: 0.9 });
        const matIron = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.4 });
        const matFlame = new THREE.MeshStandardMaterial({ color: lightColor, emissive: new THREE.Color(lightColor), emissiveIntensity: 1.5, transparent: true, opacity: 0.9 });

        const support = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.5), matSupport); support.position.set(0, 0.2, 0.25); group.add(support);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6), matIron); stem.position.set(0, 0.3, 0.35); group.add(stem);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 6), matFlame); flame.position.set(0, 0.92, 0.35); group.add(flame);

        group.position.set(x, y, z); group.rotation.y = rotY; _getTarget().add(group);
        if (withLight) {
            const torchLight = new THREE.PointLight(lightColor, 2.0, 8);
            torchLight.position.set(x + Math.sin(rotY) * 0.5, y + 0.9, z + Math.cos(rotY) * 0.5);
            _getTarget().add(torchLight); // no grupo activo para ser limpo com a sala
            torchLights.push({ light: torchLight, baseIntensity: 2.0, flameMesh: flame, emberMesh: null });
        } else {
            torchLights.push({ light: null, baseIntensity: 0, flameMesh: flame, emberMesh: null });
        }
        return group;
    }

    // Pendulums
    function createPendulum(cx, cz, rodLen, bladeW, freq, phase, amplitude = Math.PI / 9) {
        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(cx, 12, cz); // pivot a altura 12

        const texRust = loadRetroTexture('./Images/pendulum_metal_rust.png', 1, 1);
        const matMetal = new THREE.MeshStandardMaterial({ map: texRust, color: 0xaaaaaa, metalness: 0.75, roughness: 0.55 });
        const matEdge = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 1.0, roughness: 0.03, emissive: new THREE.Color(0x330000), emissiveIntensity: 0.5 });
        
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, rodLen, 8), matMetal);
        rod.position.y = -rodLen / 2; rod.castShadow = true; pivotGroup.add(rod);
        
        const g1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, bladeW), matEdge);
        g1.position.set(0, -rodLen - 0.2, 0); pivotGroup.add(g1);
        
        const g2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, bladeW - 0.2), matMetal);
        g2.position.set(0, -rodLen, 0); pivotGroup.add(g2);
        
        _getTarget().add(pivotGroup);
        pivotGroup.userData = { freq, phase, amplitude, blade: g1 };
        return pivotGroup;
    }

    // Geysers de Lava
    const lavaGeysers = [];
    function createLavaGeyser(x, z, phase, speed, baseY) {
        const geom = new THREE.CylinderGeometry(1.2, 1.8, 4, 8);
        const mat = new THREE.MeshStandardMaterial({ map: texLava, emissive: 0xff6600, emissiveIntensity: 1.0, color: 0xffffff, transparent: true, opacity: 0.9 });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(x, baseY - 2, z); // afundado inicialmente
        mesh.userData.isGeyser = true;
        mesh.userData.skipGroundRay = true;
        _getTarget().add(mesh);
        lavaGeysers.push({ mesh, phase, speed, baseY });
    }

    // Caixas Quebráveis
    const breakableCrates = [];
    function loadBreakableCrate(positions, scale = 0.85) {
        const entries = [];
        // Capturar o grupo alvo no momento da chamada (antes do callback async)
        const targetGroup = _getTarget();
        for (const [px, py, pz, rotY = 0] of positions) {
            const HW = 0.7;
            const hitbox = new THREE.Mesh(
                new THREE.BoxGeometry(HW * 2, HW * 2, HW * 2),
                new THREE.MeshBasicMaterial({ visible: false })
            );
            hitbox.position.set(px, py + HW, pz);
            hitbox.userData.isBreakableCrate = true;
            hitbox.userData.broken = false;
            targetGroup.add(hitbox);
            _addCollider(hitbox);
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
                    if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; c.frustumCulled = false; }
                });
                targetGroup.add(mesh);
                entry.mesh = mesh;
                entry.hitbox.geometry.dispose();
                entry.hitbox.geometry = new THREE.BoxGeometry(sz.x, sz.y, sz.z);
                entry.hitbox.position.set(entry.px, entry.py + sz.y / 2, entry.pz);
            }
        }, undefined, err => console.warn('[world_level3] psx_crate:', err));
    }

    // Props Teto
    function loadCeilingProp(path, positions, scale = 1.0) {
        // Capturar o grupo alvo no momento da chamada (antes do callback async)
        const targetGroup = _getTarget();
        _propLoader.load(path, (gltf) => {
            gltf.scene.scale.setScalar(scale);
            gltf.scene.updateMatrixWorld(true);
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const yCorrection = -bbox.max.y; // topo em y=0
            for (const [px, py, pz, rotY = 0] of positions) {
                const clone = gltf.scene.clone(true);
                clone.scale.setScalar(scale);
                clone.position.set(px, py + yCorrection, pz);
                clone.rotation.y = rotY;
                clone.traverse(child => {
                    if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; child.frustumCulled = false; }
                });
                targetGroup.add(clone);
            }
        }, undefined, err => console.warn(`[world_level3] ${path}:`, err));
    }

    // ── GEOMETRIA DO NÍVEL ────────────────────────────────────────────────────────

    // Zonas de Armadilhas e Spikes
    const pendulums = [];
    const spikeTrapZones = [];

    // ── Sala 1: Spawn Room (40x40, centrada em x=0, z=-4) ────────────────────────
    // Bounds Z: +20 a -24 (incluindo parede sul + margem)
    _activeRoom = beginRoom('sala1', -24, 20);
    const s1W = 40, s1D = 40, h = 12; // altura 12
    const s1Z = -4;
    createFloor(s1W, s1D, 0, 0, s1Z, matFloor);
    createCeiling(s1W, s1D, 0, h, s1Z, matCeiling);
    
    // Paredes Sala 1
    addWall(s1W, h, 1, 0, h/2, s1Z + s1D/2, matWall); // Sul
    addWall(1, h, s1D, -s1W/2, h/2, s1Z, matWall); // Oeste
    addWall(1, h, s1D, s1W/2, h/2, s1Z, matWall); // Este
    // Parede Norte (com porta pro corredor)
    addWall((s1W - 8)/2, h, 1, -(s1W+8)/4, h/2, s1Z - s1D/2, matWall); // NO
    addWall((s1W - 8)/2, h, 1, (s1W+8)/4, h/2, s1Z - s1D/2, matWall); // NE
    addWall(8, h - 8, 1, 0, h - (h-8)/2, s1Z - s1D/2, matWall); // Topo da porta

    // 4 Pilares circulares (chão → teto, h=12)
    for (const [px, pz] of [[-10, 4], [10, 4], [-10, -12], [10, -12]]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, h, 12), matWall);
        pillar.position.set(px, h / 2, pz);
        pillar.castShadow = pillar.receiveShadow = true;
        _addCollider(pillar);
        _getTarget().add(pillar);
    }

    // Iluminação Sala 1
    createWallTorch( -10, 4, 15.8, 0 );
    createWallTorch(  10, 4, 15.8, 0 );
    createWallTorch( -10, 4, -23.8, Math.PI );
    createWallTorch(  10, 4, -23.8, Math.PI );
    createWallTorch( -19.8, 4, -4, Math.PI/2 );
    createWallTorch(  19.8, 4, -4, -Math.PI/2 );
    
    // Pedestal no centro (X=0, Z=-4) onde a nova arma ficará
    const matPedestal = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8, metalness: 0.2 });
    const matGold = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.8 });
    
    // Base do Pedestal (primeiro degrau)
    const pedestalBase1 = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.4, 8), matPedestal);
    pedestalBase1.position.set(0, 0.2, -4);
    pedestalBase1.castShadow = pedestalBase1.receiveShadow = true;
    _getTarget().add(pedestalBase1);
    _addCollider(pedestalBase1);

    // Coluna do Pedestal (segundo degrau)
    const pedestalBase2 = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 1.0, 8), matPedestal);
    pedestalBase2.position.set(0, 0.9, -4);
    pedestalBase2.castShadow = pedestalBase2.receiveShadow = true;
    _getTarget().add(pedestalBase2);
    _addCollider(pedestalBase2);
    
    // Anel dourado no topo do Pedestal
    const goldTop = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 8), matGold);
    goldTop.position.set(0, 1.45, -4);
    goldTop.castShadow = true;
    _getTarget().add(goldTop);
    _addCollider(goldTop);

    // Placeholder da arma a rodar e flutuar (Anel emissivo azul) — ESCONDIDO agora
    const matGlow = new THREE.MeshStandardMaterial({ color: 0x00ffff, emissive: 0x00ffff, emissiveIntensity: 1.5, wireframe: true });
    const weaponPlaceholder = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.1, 8, 24), matGlow);
    weaponPlaceholder.position.set(0, 2.3, -4);
    weaponPlaceholder.visible = false;
    _getTarget().add(weaponPlaceholder);

    // Blaster rifle no pedestal (carregado em app.js)
    const blasterPickupGroup = new THREE.Group();
    blasterPickupGroup.position.set(0, 2.3, -4);
    blasterPickupGroup.userData = { isBlasterPickup: true, active: true };
    _getTarget().add(blasterPickupGroup);
    objetosAnimados.push(blasterPickupGroup);  // Para rotação no loop
    _propLoader.load('./ObjetosExportados/jak_blaster_gun.glb', (gltf) => {
        gltf.scene.scale.setScalar(0.01);  // escala extremamente reduzida
        gltf.scene.traverse(child => {
            if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
        });
        blasterPickupGroup.add(gltf.scene);
    }, undefined, err => console.warn('[world_level3] jak_blaster_gun.glb:', err));

    loadBreakableCrate([
        [-18, 0, 14, 0],
        [ 18, 0, 14, Math.PI/2],
        [-18, 0, -22, Math.PI],
        [ 18, 0, -22, -Math.PI/2]
    ]);
    
    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [-12, h, -4, 0],
        [ 12, h, -4, 0],
        [ 0, h, -14, Math.PI/4]
    ]);

    endRoom('sala1');

    // ── Corredor 1: Pêndulos (z = -24 a -84) ─────────────────────────────────────
    _activeRoom = beginRoom('corredor1', -84, -24);
    const c1W = 8, c1D = 60, c1Z = -54;
    createFloor(c1W, c1D, 0, 0, c1Z, matFloor);
    createCeiling(c1W, c1D, 0, h, c1Z, matCeiling);
    addWall(1, h, c1D, -c1W/2, h/2, c1Z, matWall); // O
    addWall(1, h, c1D, c1W/2, h/2, c1Z, matWall); // E
    
    createWallTorch( -c1W/2 + 0.2, 4, -34, Math.PI/2 );
    createWallTorch(  c1W/2 - 0.2, 4, -54, -Math.PI/2 );
    createWallTorch( -c1W/2 + 0.2, 4, -74, Math.PI/2 );

    // Pêndulos no corredor 1 (Espaçados por grandes zonas seguras)
    // Coordenadas Z: -34, -54, -74
    // amplitude PI/12 (≈15°) — blade centre máx = 10.7*sin(15°) = 2.77u < 3.5u (parede interior)
    // → folga de 0.73u, visualmente claro. bladeW=4.0 (era 5.5) para ser mais estreita.
    pendulums.push(createPendulum(0, -34, h - 1.5, 4.0, 1.4, 0.0,    Math.PI / 12));
    pendulums.push(createPendulum(0, -54, h - 1.5, 4.0, 1.4, Math.PI, Math.PI / 12));
    pendulums.push(createPendulum(0, -74, h - 1.5, 4.0, 1.4, 0.0,    Math.PI / 12));
    
    // Degraus de ligação: fim do Corredor 1 (y=0) → primeira plataforma da Arena de Lava (topo y=3.5)
    // O corredor termina em z=-84; o primeiro pilar começa em z=-82. Os degraus ficam dentro do corredor.
    addWall(c1W, 1.2, 2, 0, 0.6, -78, matFloor);  // degrau 1 — topo em y=1.2
    addWall(c1W, 2.5, 2, 0, 1.25, -80, matFloor);  // degrau 2 — topo em y=2.5
    addWall(c1W, 3.5, 2, 0, 1.75, -82, matFloor);  // degrau 3 — topo em y=3.5 (= altura do pilar)

    endRoom('corredor1');

    // ── Sala 2: Arena de Lava Gigante (80×80, z = -84 a -164) ────────────────────
    _activeRoom = beginRoom('sala2', -164, -84);
    const aW = 80, aD = 80, aZ = -124;
    // Chão de Lava em baixo (y=0)
    const lavaFloor = new THREE.Mesh(new THREE.PlaneGeometry(aW, aD), matLava);
    lavaFloor.rotation.x = -Math.PI/2;
    lavaFloor.position.set(0, 0, aZ);
    _getTarget().add(lavaFloor);
    
    // Teto alto (altura 24)
    const aH = 24;
    createCeiling(aW, aD, 0, aH, aZ, matCeiling);
    // Paredes da Arena de Lava
    addWall((aW - c1W)/2, aH + 3, 1, -(aW+c1W)/4, (aH-3)/2, aZ + aD/2, matWall); // Sudoeste
    addWall((aW - c1W)/2, aH + 3, 1, (aW+c1W)/4, (aH-3)/2, aZ + aD/2, matWall); // Sudeste
    
    // Porta norte usa a largura do corredor 2 (c2W = 12)
    const c2W = 12;
    addWall((aW - c2W)/2, aH + 3, 1, -(aW+c2W)/4, (aH-3)/2, aZ - aD/2, matWall); // Noroeste
    addWall((aW - c2W)/2, aH + 3, 1, (aW+c2W)/4, (aH-3)/2, aZ - aD/2, matWall); // Nordeste
    
    addWall(1, aH + 3, aD, -aW/2, (aH-3)/2, aZ, matWall); // O
    addWall(1, aH + 3, aD, aW/2, (aH-3)/2, aZ, matWall); // E
    
    // Topo das portas S/N na arena
    addWall(c1W, aH - h, 1, 0, h + (aH-h)/2, aZ + aD/2, matWall);
    addWall(c2W, aH - h, 1, 0, h + (aH-h)/2, aZ - aD/2, matWall);

    // Plataformas de Parkour na Lava (Pilares Geométricos, top Y=3.0)
    // addWall(largura, altura, profundidade, x, y(centro), z, matFloor)
    function createPillar(w, d, x, z) {
        addWall(w, 3.5, d, x, 1.75, z, matFloor); // Fundo da lava no Y=0, pilar com 3.5 de altura entra no chão
    }
    
    // Caminhos de Parkour
    createPillar(12, 12, 0, -88); // Entrada
    createPillar(10, 10, -20, -100); // Esquerda 1
    createPillar(14, 14, -30, -124); // Plataforma Sniper Esquerda
    createPillar(10, 10, -15, -144); // Esquerda 3
    
    createPillar(10, 10, 20, -100); // Direita 1
    createPillar(14, 14, 30, -124); // Plataforma Sniper Direita
    createPillar(10, 10, 15, -144); // Direita 3
    
    createPillar(14, 14, 0, -124); // Plataforma Central (Alto Relevo)
    addWall(14, 5.0, 14, 0, 2.5, -124, matFloor); // Sobrepor um cubo mais alto no centro, Topo em Y=5.0
    
    createPillar(16, 16, 0, -160); // Saída

    // Geysers (a nascer da lava Y=0)
    createLavaGeyser( -10, -112, 0, 1.2, 0 );
    createLavaGeyser(  25, -110, 2, 1.5, 0 );
    createLavaGeyser(  -5, -135, 4, 1.0, 0 );
    createLavaGeyser(  15, -155, 1, 1.8, 0 );

    // Caixas nas plataformas (Snipers estão no centro das plataformas, caixas nas bermas)
    loadBreakableCrate([
        [-34, 3, -120, 0],  // Esquerda
        [ 34, 3, -128, Math.PI], // Direita
        [  4, 5, -120, Math.PI/4] // Centro alto
    ]);

    endRoom('sala2');

    // ── Corredor 2: Spikes (z = -164 a -194) ─────────────────────────────────────
    _activeRoom = beginRoom('corredor2', -194, -164);
    const c2D = 30, c2Z = -179;
    createFloor(c2W, c2D, 0, 0, c2Z, matFloor);
    createCeiling(c2W, c2D, 0, h, c2Z, matCeiling);
    addWall(1, h, c2D, -c2W/2, h/2, c2Z, matWall);
    addWall(1, h, c2D, c2W/2, h/2, c2Z, matWall);

    createWallTorch( -c2W/2 + 0.2, 4, -174, Math.PI/2 );
    createWallTorch(  c2W/2 - 0.2, 4, -184, -Math.PI/2 );

    // Espetos do chão — surgem verticalmente do chão
    const matSpike = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9, metalness: 0.1 });
    const matSpikeEdge = new THREE.MeshStandardMaterial({ color: 0x8a6040, metalness: 0.3, roughness: 0.6 });

    /**
     * Cria um grupo de espetos verticais que emergem do chão.
     * @param {number} z        - posição Z central da fila
     * @param {number} floorY   - Y do chão local (0 por omissão)
     * @param {number[]} xPositions - posições X dos espetos nesta fila
     * @returns {THREE.Group} grupo posicionado abaixo do chão (escondido)
     */
    function createFloorSpikeRow(z, floorY = 0, xPositions = [-3, 0, 3]) {
        const group = new THREE.Group();
        for (const xOff of xPositions) {
            // Cone vertical apontando para cima
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.2, 4), matSpike);
            spike.position.set(xOff, 1.1, 0); // centro a 1.1, ponta a 2.2
            spike.castShadow = true;
            group.add(spike);
            // Base metálica
            const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.3, 6), matSpikeEdge);
            base.position.set(xOff, 0.15, 0);
            group.add(base);
        }
        group.position.set(0, floorY - 3.0, z); // escondido abaixo do chão
        _getTarget().add(group);
        return group;
    }

    // Corredor 2: espetos do chão em 4 filas (corredor com 12u de largura)
    const wallW2 = c2W / 2; // 6
    const floorSpikeRowsC2 = [
        createFloorSpikeRow(-170, 0, [-4, -1.5, 1.5, 4]),
        createFloorSpikeRow(-175, 0, [-4, -1.5, 1.5, 4]),
        createFloorSpikeRow(-180, 0, [-4, -1.5, 1.5, 4]),
        createFloorSpikeRow(-185, 0, [-4, -1.5, 1.5, 4]),
    ];
    spikeTrapZones.push({
        minZ: -188, maxZ: -167,
        minX: -wallW2, maxX: wallW2,
        state: 'hidden',
        timer: 2.0,          // delay inicial para dar tempo ao jogador
        meshes: floorSpikeRowsC2,
        sideGroups: [],
        floorY: 0
    });

    endRoom('corredor2');

    // ── Sala 3: Recompensa / Arena (40×40, z = -194 a -234) ──────────────────────
    _activeRoom = beginRoom('sala3', -234, -194);
    const s3W = 40, s3D = 40, s3Z = -214;
    createFloor(s3W, s3D, 0, 0, s3Z, matFloor);
    createCeiling(s3W, s3D, 0, h, s3Z, matCeiling);
    
    // Paredes Sala 3
    // Parede Norte com porta de largura 12 para o corredor 3
    addWall((s3W - 12)/2, h, 1, -(s3W+12)/4, h/2, s3Z - s3D/2, matWall);
    addWall((s3W - 12)/2, h, 1, (s3W+12)/4, h/2, s3Z - s3D/2, matWall);
    addWall(12, h - 8, 1, 0, h - (h-8)/2, s3Z - s3D/2, matWall);

    addWall(1, h, s3D, -s3W/2, h/2, s3Z, matWall); // Oeste
    addWall(1, h, s3D, s3W/2, h/2, s3Z, matWall); // Este
    
    // Parede Sul (com porta pro corredor 2)
    addWall((s3W - c2W)/2, h, 1, -(s3W+c2W)/4, h/2, s3Z + s3D/2, matWall);
    addWall((s3W - c2W)/2, h, 1, (s3W+c2W)/4, h/2, s3Z + s3D/2, matWall);
    addWall(c2W, h - 8, 1, 0, h - (h-8)/2, s3Z + s3D/2, matWall);

    // Parede Sul da Sala 3 (z=-194): tochas contra a parede, rotY=Math.PI → apontam para o interior
    createWallTorch( -10, 4, -194.5, Math.PI );
    createWallTorch(  10, 4, -194.5, Math.PI );
    createWallTorch( -19.8, 4, -214, Math.PI/2 );
    createWallTorch(  19.8, 4, -214, -Math.PI/2 );

    // Pilares na sala do boss para cobertura
    addWall(2, h, 2, -10, h/2, -205, matWall);
    addWall(2, h, 2,  10, h/2, -205, matWall);
    addWall(2, h, 2, -10, h/2, -225, matWall);
    addWall(2, h, 2,  10, h/2, -225, matWall);

    loadBreakableCrate([
        [-18, 0, -196, 0],
        [ 18, 0, -196, Math.PI/2],
        [-18, 0, -232, Math.PI],
        [ 18, 0, -232, -Math.PI/2]
    ]);

    // Rampa/Degraus para subir até o Corredor 3 (ponte a Y=3.0)
    addWall(12, 1.0, 3, 0, 0.5, -227, matFloor);
    addWall(12, 2.0, 3, 0, 1.0, -230, matFloor);
    addWall(12, 3.0, 3, 0, 1.5, -233, matFloor);

    endRoom('sala3');

    // ── Corredor 3: Ponte Estreita (z = -234 a -284) ─────────────────────────────
    _activeRoom = beginRoom('corredor3', -284, -234);
    const c3W = 30, c3D = 50, c3Z = -259;
    
    // Caverna com teto alto (h = 16)
    createCeiling(c3W, c3D, 0, 16, c3Z, matCeiling);
    addWall(1, 16, c3D, -c3W/2, 8, c3Z, matWall); // Oeste
    addWall(1, 16, c3D, c3W/2, 8, c3Z, matWall); // Este

    // Chão de lava no fundo (Y=0)
    const lavaFloor3 = new THREE.Mesh(new THREE.PlaneGeometry(c3W, c3D), matLava);
    lavaFloor3.rotation.x = -Math.PI/2;
    lavaFloor3.position.set(0, 0, c3Z);
    _getTarget().add(lavaFloor3);

    // Ponte estreita no centro (Y=3.0)
    addWall(3, 3.0, 48, 0, 1.5, -259, matFloor); // largura 3, altura 3.0, topo a Y=3.0, Z de -235 a -283

    // Plataformas dos Snipers nas laterais (X=±10, Z=-259)
    addWall(6, 3.0, 6, -10, 1.5, -259, matFloor);
    addWall(6, 3.0, 6, 10, 1.5, -259, matFloor);
    
    createWallTorch( -c3W/2 + 0.2, 5, -249, Math.PI/2 );
    createWallTorch(  c3W/2 - 0.2, 5, -269, -Math.PI/2 );

    endRoom('corredor3');

    // ── Sala 4: O Matadouro (30×30, z = -284 a -314) ─────────────────────────────
    _activeRoom = beginRoom('sala4', -314, -284);
    const s4W = 30, s4D = 30, s4Z = -299;
    createFloor(s4W, s4D, 0, 3.0, s4Z, matFloor);
    createCeiling(s4W, s4D, 0, 15.0, s4Z, matCeiling);

    // Paredes Sala 4 (Y floor a 3.0, Y ceil a 15.0, centro Y a 9.0, altura 12)
    addWall(1, 12, s4D, -s4W/2, 9.0, s4Z, matWall); // Oeste
    addWall(1, 12, s4D, s4W/2, 9.0, s4Z, matWall); // Este
    
    // Parede Sul com porta de 12 (com o Corredor 3)
    addWall((s4W - 12)/2, 12, 1, -(s4W+12)/4, 9.0, s4Z + s4D/2, matWall);
    addWall((s4W - 12)/2, 12, 1, (s4W+12)/4, 9.0, s4Z + s4D/2, matWall);
    addWall(12, 12 - 8, 1, 0, 3.0 + 8 + (12-8)/2, s4Z + s4D/2, matWall);

    // Parede Norte com porta de 8 (para o Corredor 4)
    addWall((s4W - 8)/2, 12, 1, -(s4W+8)/4, 9.0, s4Z - s4D/2, matWall);
    addWall((s4W - 8)/2, 12, 1, (s4W+8)/4, 9.0, s4Z - s4D/2, matWall);
    addWall(8, 12 - 8, 1, 0, 3.0 + 8 + (12-8)/2, s4Z - s4D/2, matWall);

    createWallTorch( -14.8, 7, -299, Math.PI/2 );
    createWallTorch(  14.8, 7, -299, -Math.PI/2 );

    // Gaiolas de esqueleto penduradas
    loadCeilingProp('./ObjetosExportados/low_poly_skeleton_in_cage.glb', [
        [-6, 15.0, -294, 0],
        [ 6, 15.0, -294, 0],
        [-6, 15.0, -304, Math.PI/4],
        [ 6, 15.0, -304, -Math.PI/4]
    ]);

    loadBreakableCrate([
        [-8, 3.0, -288, 0],
        [ 8, 3.0, -288, Math.PI/2],
        [-8, 3.0, -310, Math.PI],
        [ 8, 3.0, -310, -Math.PI/2]
    ]);

    endRoom('sala4');

    // ── Corredor 4: Corredor da Morte (z = -314 a -354) ──────────────────────────
    _activeRoom = beginRoom('corredor4', -354, -314);
    const c4W = 8, c4D = 40, c4Z = -334;
    createFloor(c4W, c4D, 0, 3.0, c4Z, matFloor);
    createCeiling(c4W, c4D, 0, 15.0, c4Z, matCeiling);
    addWall(1, 12, c4D, -c4W/2, 9.0, c4Z, matWall); // Oeste
    addWall(1, 12, c4D, c4W/2, 9.0, c4Z, matWall); // Este

    createWallTorch( -c4W/2 + 0.2, 7, -324, Math.PI/2 );
    createWallTorch(  c4W/2 - 0.2, 7, -344, -Math.PI/2 );

    // Pêndulos no Corredor 4 (pivot no teto Y=15.0, comprimento da haste 7.0 para swing perfeito a Y=3.0)
    // createPendulum(cx, cz, rodLen, bladeW, freq, phase, amplitude)
    // amplitude π/5 ≈ 36° — rod=7 → max deslocamento 7*sin(36°)=4.1 ≈ corridorHW=4 (seguro)
    // amplitude PI/7 (≈25.7°) — blade centre ≤ 3.1u, parede interior em 3.5u → sem clipping
    pendulums.push(createPendulum(0, -324, 7.0, 5.5, 1.5, 0.0,    Math.PI / 7));
    pendulums.push(createPendulum(0, -344, 7.0, 5.5, 1.5, Math.PI, Math.PI / 7));

    // Espetos do chão no Corredor 4 (Y=3.0, corredor 8u de largura)
    const wallW4 = c4W / 2; // 4
    const floorSpikeRowsC4 = [
        createFloorSpikeRow(-324, 3.0, [-2.5, 0, 2.5]),
        createFloorSpikeRow(-329, 3.0, [-2.5, 0, 2.5]),
        createFloorSpikeRow(-334, 3.0, [-2.5, 0, 2.5]),
        createFloorSpikeRow(-339, 3.0, [-2.5, 0, 2.5]),
        createFloorSpikeRow(-344, 3.0, [-2.5, 0, 2.5]),
    ];
    spikeTrapZones.push({
        minZ: -348, maxZ: -320,
        minX: -wallW4, maxX: wallW4,
        state: 'hidden',
        timer: 2.0,
        meshes: floorSpikeRowsC4,
        sideGroups: [],
        floorY: 3.0
    });

    endRoom('corredor4');

    // ── Sala 5: Arena do Boss Final (100×100, z = -354 a -454) ───────────────────
    _activeRoom = beginRoom('sala5', -454, -354);
    const s5W = 100, s5D = 100, s5Z = -404;

    // Chão segmentado para criar buracos nos cantos para a lava
    // Parte central: 70x100
    createFloor(70, s5D, 0, 3.0, s5Z, matFloor);
    // Parte intermédia esquerda: 15x70
    createFloor(15, 70, -42.5, 3.0, s5Z, matFloor);
    // Parte intermédia direita: 15x70
    createFloor(15, 70, 42.5, 3.0, s5Z, matFloor);

    // Tetos e Paredes
    createCeiling(s5W, s5D, 0, 27.0, s5Z, matCeiling);
    addWall(s5W, 24, 1, 0, 15.0, s5Z - s5D/2, matWall); // Norte (Fim cego)
    addWall(1, 24, s5D, -s5W/2, 15.0, s5Z, matWall); // Oeste
    addWall(1, 24, s5D, s5W/2, 15.0, s5Z, matWall); // Este
    
    // Parede Sul — metades + porta controlada pelo boss (8u de largura, 8u de altura)
    addWall((s5W - 8)/2, 24, 1, -(s5W+8)/4, 15.0, s5Z + s5D/2, matWall);  // SW
    addWall((s5W - 8)/2, 24, 1,  (s5W+8)/4, 15.0, s5Z + s5D/2, matWall);  // SE
    addWall(8, 24 - 8, 1, 0, 3.0 + 8 + (24-8)/2, s5Z + s5D/2, matWall);   // Topo da porta

    // ── PORTA DA ARENA DO BOSS GNOME ─────────────────────────────────────────
    const bossGnomeDoorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(8, 8, 1),
        matWall
    );
    bossGnomeDoorMesh.position.set(0, 3.0 + 4, s5Z + s5D/2);
    bossGnomeDoorMesh.userData.isOpen   = false;
    bossGnomeDoorMesh.userData.locked   = false;
    bossGnomeDoorMesh.userData.openY    = 3.0 + 8 + 4;
    bossGnomeDoorMesh.userData.arenaCenter = new THREE.Vector3(0, 3.0, s5Z);
    bossGnomeDoorMesh.receiveShadow = true;
    _getTarget().add(bossGnomeDoorMesh);
    _addCollider(bossGnomeDoorMesh);
    portas.push(bossGnomeDoorMesh);
    const bossGnomeDoor = bossGnomeDoorMesh;

    // Poços de Lava nos 4 cantos (Y=0, tamanho 15x15)
    // lp1: Noroeste
    const lp1 = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), matLava);
    lp1.rotation.x = -Math.PI/2; lp1.position.set(-42.5, 0, -446.5); _getTarget().add(lp1);
    addWall(0.2, 3.0, 15, -35.0, 1.5, -446.5, matWall);
    addWall(15, 3.0, 0.2, -42.5, 1.5, -439.0, matWall);

    // lp2: Nordeste
    const lp2 = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), matLava);
    lp2.rotation.x = -Math.PI/2; lp2.position.set(42.5, 0, -446.5); _getTarget().add(lp2);
    addWall(0.2, 3.0, 15, 35.0, 1.5, -446.5, matWall);
    addWall(15, 3.0, 0.2, 42.5, 1.5, -439.0, matWall);

    // lp3: Sudoeste
    const lp3 = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), matLava);
    lp3.rotation.x = -Math.PI/2; lp3.position.set(-42.5, 0, -361.5); _getTarget().add(lp3);
    addWall(0.2, 3.0, 15, -35.0, 1.5, -361.5, matWall);
    addWall(15, 3.0, 0.2, -42.5, 1.5, -369.0, matWall);

    // lp4: Sudeste
    const lp4 = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), matLava);
    lp4.rotation.x = -Math.PI/2; lp4.position.set(42.5, 0, -361.5); _getTarget().add(lp4);
    addWall(0.2, 3.0, 15, 35.0, 1.5, -361.5, matWall);
    addWall(15, 3.0, 0.2, 42.5, 1.5, -369.0, matWall);

    // 4 Grandes pilares de cobertura na arena
    addWall(6, 24, 6, -20, 15.0, -384, matWall);
    addWall(6, 24, 6,  20, 15.0, -384, matWall);
    addWall(6, 24, 6, -20, 15.0, -424, matWall);
    addWall(6, 24, 6,  20, 15.0, -424, matWall);

    // Tochas — arena do boss tem mais atmosfera (verde emissivo nos cantos)
    createWallTorch( -s5W/2 + 0.2, 8, -384, Math.PI/2,  0x44ff44 );
    createWallTorch(  s5W/2 - 0.2, 8, -384, -Math.PI/2, 0x44ff44 );
    createWallTorch( -s5W/2 + 0.2, 8, -424, Math.PI/2,  0x44ff44 );
    createWallTorch(  s5W/2 - 0.2, 8, -424, -Math.PI/2, 0x44ff44 );
    createWallTorch( -45, 8, -452, Math.PI, 0xff8833 );
    createWallTorch(  45, 8, -452, Math.PI, 0xff8833 );

    loadBreakableCrate([
        [-30, 3.0, -374, 0],
        [ 30, 3.0, -374, Math.PI/2],
        [-30, 3.0, -434, Math.PI],
        [ 30, 3.0, -434, -Math.PI/2]
    ]);

    // Fechar a última sala e resetar _activeRoom
    endRoom('sala5');
    _activeRoom = null;

    scene.add(worldGroup);

    // Estrutura retornada lida por worldManager e app.js
    const layout = {
        spawn: new THREE.Vector3(0, 3, 8),
        returnSpawn: new THREE.Vector3(0, 3.0, -430), // portal de fim de nível no fundo da arena
        pendulums,
        spikeTrapZones,
        lavaGeysers,
        breakableCrates,
        lavaTexture: texLava,
        lavaZone: { zMin: -164, zMax: -84 },
        // ── Boss Gnome (Sala 5) ───────────────────────────────────────────────────
        bossGnomeSpawn:  new THREE.Vector3(0, 3.0, -430),   // fundo da arena, virado para sul
        arenaBounds5: { minX: -46, maxX: 46, minZ: -452, maxZ: -357 },
        // ── Lazy loading ──────────────────────────────────────────────────────────
        // app.js chama roomActivator.update(camara.position.z, colliders) no loop
        roomActivator,
    };

    return { worldGroup, colliders, portas, tetos, torchLights, objetosAnimados, layout, elevadores: [], bossGnomeDoor };
}
