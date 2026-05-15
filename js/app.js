/**
 * app.js — Ponto de entrada principal do jogo SASUTAD.
 *
 * Responsabilidades deste módulo:
 *  - Inicializar a cena Three.js, câmara, renderer e luzes.
 *  - Gerir o estado global do jogo (sala atual, HP, munição, kills, game over).
 *  - Implementar o loop de física do jogador (movimento estilo Quake, gravidade, salto).
 *  - Coordenar o carregamento dinâmico de mapas via WorldManager.
 *  - Detetar colisões do jogador com o mundo, inimigos, portais e pickups.
 *  - Orquestrar o módulo Combat para disparo e explosões.
 *  - Gerir a IA do Boss e a sequência de abertura/fecho da arena.
 *  - Renderizar o minimap em viewport separado com fog-of-war.
 *  - Expor o painel de debug lil-gui (tecla I) e comandos de admin.
 *
 * Importa: WorldManager, Enemy, Boss, hud.js, Combat
 * Não exporta símbolos (módulo de topo; define variáveis globais de estado).
 */

import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';
import GUI from 'lil-gui';

import { WorldManager } from './worldManager.js';
import { Enemy } from './enemy.js';
import { TankEnemy } from './tank_enemy.js';
import { Boss } from './boss.js';
import {
    bossHpBar,
    updateBossHpBar,
    showBossMessage,
    showHitmarker,
    mostrarAvisoCorredo,
    dicaInteracao,
    mostrarLevelComplete,
} from './hud.js';
import { Combat } from './combat.js';
import { DeathmatchManager } from './deathmatch.js';

// -------------------------------------------------------------------
// 1. SCENE, CAMERA, RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000);

// Neblina exponencial — objetos a mais de ~50 u ficam invisíveis; guardamos a referência
// para a poder desativar durante a renderização do minimap.
const nevoeiroOriginal = new THREE.FogExp2(0x000000, 0.02);
cena.fog = nevoeiroOriginal;

// FOV 75° é próximo do ângulo de visão Quake; near=0.01 evita z-fighting em pickups próximos.
const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.01, 1000);
camara.position.set(-150, 6, -17);
cena.add(camara);

// --- PLAYER PHYSICS BODY ---
// A cápsula representa o corpo físico do jogador visível no minimap e noclip.
// Não tem lógica própria — é movida manualmente no loop para seguir a câmara.
const playerGeo  = new THREE.CapsuleGeometry(0.7, 1.4, 4, 12);
const playerMat  = new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.8 });
const playerMesh = new THREE.Mesh(playerGeo, playerMat);
playerMesh.castShadow    = true;
playerMesh.receiveShadow = true;
cena.add(playerMesh);

// --- ORTHOGRAPHIC CAMERA (minimap) ---
// Câmara ortográfica fixada no eixo Y, voltada para baixo, para renderizar o minimap.
// O up vector aponta para -Z para que "norte" (Z negativo) fique na parte de cima do mapa.
const tamanhoMapa = 60;
const aspeto      = window.innerWidth / window.innerHeight;
const camaraOrtografica = new THREE.OrthographicCamera(
    -tamanhoMapa * aspeto / 2,  tamanhoMapa * aspeto / 2,
     tamanhoMapa / 2,           -tamanhoMapa / 2,
    1, 1000
);
camaraOrtografica.position.set(0, 50, 20);
camaraOrtografica.lookAt(0, 0, 20);
camaraOrtografica.up.set(0, 0, -1);

let camaraAtiva = camara;

// --- FOG OF WAR (minimap) ---
// O fog-of-war do minimap é implementado com um canvas 2D sobreposto como plano 3D.
// O canvas começa completamente preto; a cada frame, usamos 'destination-out' (apaga pixels)
// com um gradiente radial centrado na posição do jogador para "revelar" a área visitada.
// Este plano fica apenas na layer 1, por isso a câmara principal (layer 0) nunca o renderiza.
const fogSize   = 400;  // dimensão em unidades do mundo que o plano cobre
const fogRes    = 1024; // resolução do canvas em píxeis
const fogCanvas = document.createElement('canvas');
fogCanvas.width  = fogRes;
fogCanvas.height = fogRes;
const fogCtx = fogCanvas.getContext('2d');
fogCtx.fillStyle = 'black';
fogCtx.fillRect(0, 0, fogRes, fogRes);

const fogTexture = new THREE.Texture(fogCanvas);
fogTexture.needsUpdate = true;
fogTexture.magFilter   = THREE.LinearFilter;
fogTexture.minFilter   = THREE.LinearFilter;

// depthWrite:false evita que o plano corte objetos 3D abaixo dele no minimap.
const fogMat   = new THREE.MeshBasicMaterial({ map: fogTexture, transparent: true, opacity: 0.98, depthWrite: false });
const fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(fogSize, fogSize), fogMat);
fogPlane.rotation.x = -Math.PI / 2;
fogPlane.position.y = 8; // ligeiramente acima do chão para ser o último a renderizar
// layer 1 = visível só pelo minimap; a câmara principal está na layer 0 (default)
fogPlane.layers.set(1);
camaraOrtografica.layers.enable(1);
cena.add(fogPlane);

/**
 * Preenche o canvas do fog-of-war a negro, ocultando toda a área do mapa.
 * Chamado ao mudar de mapa para que o jogador descubra novamente o espaço.
 */
function resetFogOfWar() {
    if (fogCtx) {
        fogCtx.globalCompositeOperation = 'source-over';
        fogCtx.fillStyle = 'black';
        fogCtx.fillRect(0, 0, fogRes, fogRes);
        fogTexture.needsUpdate = true;
    }
}

// ---------------------------------------------------------------
// PROGRESSION / PORTAL STATE
// ---------------------------------------------------------------
// salaAtual codifica em que secção do jogo o jogador está:
//   0 = hub, 1 = sala 1 (nível 1), 2 = sala 2 (nível 2), 3/4 = deathmatch
let salaAtual        = 0;
let portalInstance   = null;   // referência ao modelo GLB do portal de saída
let portalUnlocked   = false;  // true quando todos os inimigos do nível atual estão mortos

// Posições de spawn padrão; atualizadas depois do mapa ser carregado via layout.
let sala1Spawn    = new THREE.Vector3(0, 3, 0);
let level2Spawn   = new THREE.Vector3(140, 3, 0);
let portalPosSala1 = new THREE.Vector3(0, 0, 50);

// Mixer principal para animações de objetos (portas, objetos animados em geral)
let mixer = null;

const gltfLoader = new GLTFLoader();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.position    = 'absolute';
renderer.domElement.style.top         = '0';
renderer.domElement.style.left        = '0';
renderer.domElement.style.pointerEvents = 'none';

// -------------------------------------------------------------------
// 1.1 AUDIO
// -------------------------------------------------------------------
const listener   = new THREE.AudioListener();
camara.add(listener);
const audioLoader = new THREE.AudioLoader();

function carregarSom(caminho, loop = false, volume = 1.0) {
    const som = new THREE.Audio(listener);
    audioLoader.load(caminho, (buf) => {
        som.setBuffer(buf);
        som.setLoop(loop);
        som.setVolume(volume);
    }, undefined, (err) => console.warn('Erro ao carregar som:', caminho, err));
    return som;
}

const musicaMenu    = carregarSom('./Sounds/musicamenuinicial.mp3', true, 0.5);
const somTiroRPG    = carregarSom('./Sounds/firerpg2.wav',          false, 0.7);
const somAmmo       = carregarSom('./Sounds/pickammo.wav',          false, 0.9);
const somMorte      = carregarSom('./Sounds/deathenmies.wav',       false, 0.8);
const somTiroShotgun = carregarSom('./Sounds/shotgunsound.wav',     false, 0.7);
const somReload     = carregarSom('./Sounds/reloadshotgun.wav',     false, 0.6);

// -------------------------------------------------------------------
// 2. WORLD / MAP MANAGEMENT
// -------------------------------------------------------------------
// Estas listas são populadas por carregarMapa() e consumidas pelo loop de jogo.
// São limpas/reconstruídas a cada transição de mapa.
let objetosAnimados = [];  // pickups e objetos que rodam/animam no loop
let colliders       = [];  // meshes sólidos usados em deteção de colisão (Box3)
let portas          = [];  // objetos com userData.isOpen + animação de Y
let elevadores      = [];  // plataformas móveis com userData.isUp
let tetos           = [];  // malhas de teto — excluídas do raio descendente (_rayDown) para o jogador não aterrar no teto
let boss            = null;       // instância única de Boss; null quando não há boss no mapa
let bossDoorRef     = null;       // referência à porta da arena do boss (para abrir/fechar)
let bossSpawnPos    = null;       // Vector3 com o ponto de spawn do boss
let bossModelGLTF   = null;       // GLTF pré-carregado do modelo do boss (partilhado entre mapas)
let gruntModelGLTF  = null;       // GLTF pré-carregado do mutant_grunt (partilhado com deathmatch)
let deathmatchManager = null;     // instância do DeathmatchManager (ativo só no modo deathmatch)
let bossArenaMessageShown  = false; // garante que a mensagem de aviso só aparece uma vez
let bossArenaClosingTimer  = -1;    // segundos até a porta da arena fechar após abrir
let torchLights     = [];  // { light, flameMesh, emberMesh, baseIntensity } — para flickering
let layout          = null;         // objeto de layout do mapa atual (posições de salas, spawn, etc.)
const groundColliders = [];   // coliders do chão usados em snapObjectToFloor
const colliderBoxes   = [];   // cache de Box3 correspondentes a colliders[] (para evitar recalcular)
let hubPortals        = [];   // clones do portal para o hub (Modo História, Seleção, Deathmatch)

const worldManager = new WorldManager(cena);

/**
 * Carrega um mapa pelo ID, descarregando o anterior.
 *
 * Padrão de carregamento dinâmico:
 *  1. worldManager.unload() remove da cena todos os objetos do mapa anterior.
 *  2. worldManager.load(mapId) instancia o novo mapa e devolve um objeto `data`
 *     com listas de coliders, portas, elevadores, pickups, tochas e layout.
 *  3. Cada lista é concatenada nas arrays globais para o loop de jogo as consumir.
 *  4. Se o mapa tiver bossSpawn, cria-se uma nova instância de Boss (invisível)
 *     e aplica-se o modelo GLTF já carregado (ou aguarda pelo load assíncrono).
 *
 * @param {string} mapId - Identificador do mapa ('hub' | 'story' | 'deathmatch')
 */
function carregarMapa(mapId) {
    worldManager.unload();
    resetFogOfWar();

    // Parar o deathmatch manager quando sair do modo deathmatch
    if (deathmatchManager) { deathmatchManager.stop(); deathmatchManager = null; }

    // Limpar todas as referências do mapa anterior (length = 0 reutiliza o mesmo array)
    objetosAnimados.length = 0;
    colliders.length       = 0;
    portas.length          = 0;
    elevadores.length      = 0;
    tetos.length           = 0;
    bossDoorRef            = null;
    bossSpawnPos           = null;
    bossArenaMessageShown  = false;
    bossArenaClosingTimer  = -1;
    if (boss) { cena.remove(boss.container); boss = null; }
    torchLights.length   = 0;
    colliderBoxes.length = 0;

    const data = worldManager.load(mapId);
    if (!data) return;

    // Preencher as listas globais com os dados do novo mapa
    if (data.objetosAnimados) objetosAnimados.push(...data.objetosAnimados);
    if (data.colliders)       colliders.push(...data.colliders);
    if (data.portas)          portas.push(...data.portas);
    if (data.elevadores)      elevadores.push(...data.elevadores);
    if (data.tetos)           tetos.push(...data.tetos);
    if (data.bossDoor)        bossDoorRef  = data.bossDoor;
    if (data.bossSpawn)       bossSpawnPos = data.bossSpawn;

    if (data.bossSpawn) {
        const sp = data.bossSpawn;
        boss         = new Boss(sp.x, sp.y, sp.z, cena);
        boss.floorY  = sp.y;
        boss.container.visible = false; // permanece invisível até o jogador entrar na arena
        // Se o modelo GLTF já terminou de carregar, aplica imediatamente
        if (bossModelGLTF) boss.setModel(bossModelGLTF);
    }
    if (data.torchLights) torchLights.push(...data.torchLights);
    if (data.layout)      layout = data.layout;

    // Iniciar DeathmatchManager quando o mapa é 'deathmatch'
    if (mapId === 'deathmatch') {
        deathmatchManager = new DeathmatchManager(cena, colliders, gruntModelGLTF);
        deathmatchManager.start();
    }

    // O portalCollider é um objeto persistente (não pertence ao mapa) —
    // adicioná-lo aqui garante que fica nos colliders após cada carregamento.
    if (typeof portalCollider !== 'undefined') {
        colliders.push(portalCollider);
    }

    // Mostrar os portais do hub apenas quando o mapa é 'hub'
    if (typeof hubPortals !== 'undefined') {
        for (const hp of hubPortals) hp.visible = (mapId === 'hub');
    }
}

// O portalCollider é um mesh invisível que replica o volume do portal visível.
// Fica fora do campo visível (9999,-9999,9999) quando inativo, evitando colisões falsas.
// skipGroundRay:true evita que o raio descendente de deteção de chão aterro no portal.
const portalCollider = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ visible: false })
);
portalCollider.visible = false;
portalCollider.position.set(9999, -9999, 9999);
portalCollider.userData = { isPortalCollider: true, active: false, skipGroundRay: true };
cena.add(portalCollider);
colliders.push(portalCollider);

carregarMapa('hub');

/**
 * Recalcula a geometria e posição do portalCollider para corresponder ao portal visível.
 * Deve ser chamado sempre que o portal é movido, escalado ou rodado.
 * A profundidade (eixo Z) é reduzida a 35% do tamanho real para o jogador não colidir
 * com o portal ao passar por ele lateralmente.
 */
function atualizarPortalColliderFromPortal() {
    if (!portalInstance) return;
    portalInstance.updateMatrixWorld(true);
    const box    = new THREE.Box3().setFromObject(portalInstance);
    const size   = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // Profundidade reduzida (35% do Z real) para evitar bloqueio do jogador ao passar pelo portal
    const depth  = Math.max(0.4, Math.min(1.0, size.z * 0.35));

    if (portalCollider.geometry) portalCollider.geometry.dispose();
    portalCollider.geometry = new THREE.BoxGeometry(size.x, size.y, depth);
    portalCollider.position.copy(center);
    portalCollider.rotation.set(0, portalInstance.rotation.y, 0);
    portalCollider.updateMatrixWorld(true);
}

// Sync spawn/portal positions with actual world layout
if (layout) {
    if (layout.room1)  sala1Spawn.set(layout.room1.x,   3, layout.room1.z);
    if (layout.room2)  portalPosSala1.set(layout.room2.x, 0, layout.room2.z + layout.room2.d / 2 - 2.5);
    if (layout.level2) level2Spawn.set(layout.level2.x, 3, layout.level2.z);
}

// --- PORTAL LOAD ---
gltfLoader.load('./ObjetosExportados/portal.glb', (gltf) => {
    portalInstance = gltf.scene;
    portalInstance.traverse((child) => {
        if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
    });

    portalInstance.updateMatrixWorld(true);
    const box      = new THREE.Box3().setFromObject(portalInstance);
    const size     = box.getSize(new THREE.Vector3());
    const targetH  = (layout?.roomHeight ?? 7) * 0.9;
    const s        = (size.y > 0.0001) ? (targetH / size.y) : 1.0;
    portalInstance.scale.setScalar(THREE.MathUtils.clamp(s, 0.05, 6.0));

    portalInstance.position.copy(portalPosSala1);
    portalInstance.rotation.y = Math.PI;
    colocarNoChaoPorBBox(portalInstance);
    portalPosSala1.y = portalInstance.position.y;

    atualizarPortalColliderFromPortal();
    portalCollider.userData.active = false;

    portalInstance.userData = { isPortal: true, interactDistance: 3.0 };
    portalInstance.visible  = false;
    cena.add(portalInstance);

    // Create HUB portals
    if (layout && layout.hub) {
        const hx      = layout.hub.x;
        const portalZ = 40;

        const p1 = portalInstance.clone();
        p1.position.set(hx - 23, portalInstance.position.y, portalZ);
        p1.visible  = true;
        p1.userData = { isHubPortal: true, mode: 'levelSelect' };
        cena.add(p1);
        hubPortals.push(p1);

        const p2 = portalInstance.clone();
        p2.position.set(hx, portalInstance.position.y, portalZ);
        p2.visible  = true;
        p2.userData = { isHubPortal: true, mode: 'story' };
        cena.add(p2);
        hubPortals.push(p2);

        const p3 = portalInstance.clone();
        p3.position.set(hx + 23, portalInstance.position.y, portalZ);
        p3.visible  = true;
        p3.userData = { isHubPortal: true, mode: 'deathmatch' };
        cena.add(p3);
        hubPortals.push(p3);
    }

    console.log('Portal carregado e portais do hub criados!');
}, undefined, (err) => {
    console.warn('Erro ao carregar portal.glb:', err);
});

// Esfera de colisão do jogador usada em colideComMundo().
// Raio pequeno (0.3 u) para que o jogador passe em corredores estreitos.
const jogadorRaio  = 0.3;
const eixoY        = new THREE.Vector3(0, 1, 0); // vetor constante reutilizado para cross products
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

// ── Objectos Three.js pré-alocados para evitar alocações por frame ──────────
// Reutilizados com .set() / .copy() / .crossVectors() dentro do loop de animação
// e em funções chamadas a cada frame (colideComMundo, sector check do boss, etc.).
// Nunca guardar referências externas a estes objectos — são partilhados e sobrescritos.
const _tmpVec3A  = new THREE.Vector3();
const _tmpVec3B  = new THREE.Vector3();
const _tmpVec3C  = new THREE.Vector3();
const _tmpVec3D  = new THREE.Vector3();
const _tmpEuler  = new THREE.Euler();

// Raycaster descendente para deteção de chão.
// Aponta para baixo (0,-1,0) e ignora objetos com skipGroundRay=true (portais, tetos)
// para que o jogador não "aterrasse" no tecto ao passar por baixo de uma plataforma.
const _rayDown  = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 100);
const _vecDown  = new THREE.Vector3(0, -1, 0);

// --- ENEMIES ---
const inimigos = [
    new Enemy(0,  0, 45,  cena, 1, 4.0),
    new Enemy(4,  0, 45,  cena, 2, 7.0),
    new Enemy(-4, 0, 129, cena, 1, 4.5),
    new Enemy(4,  0, 133, cena, 3, 0),
    new Enemy(level2Spawn.x - 18, 0, level2Spawn.z - 10, cena, 3, 4.2),
    new Enemy(level2Spawn.x + 18, 0, level2Spawn.z - 10, cena, 1, 4.4),
    new Enemy(level2Spawn.x - 10, 0, level2Spawn.z + 14, cena, 2, 7.0),
    new Enemy(level2Spawn.x + 10, 0, level2Spawn.z + 14, cena, 3, 7.2),
    new Enemy(level2Spawn.x,      0, level2Spawn.z + 24, cena, 1, 4.8),
    new Enemy(-15, 0, -15, cena, 3, 5.0),
    new Enemy( 15, 0, -15, cena, 2, 6.0),
    new Enemy(  0, 0,  15, cena, 1, 5.5),
    new Enemy(-10, 0,  10, cena, 3, 7.0),
    new Enemy( 10, 0,  10, cena, 1, 5.2),
];

for (let i = 0; i < inimigos.length; i++) {
    const ini = inimigos[i];
    if (i < 4)      ini.container.userData.level = 1;
    else if (i < 9) ini.container.userData.level = 2;
    else            ini.container.userData.level = 3;
}

for (const ini of inimigos) {
    if (ini?.container?.userData?.level > 1) {
        ini.container.visible = false;
        ini.state = 'DEAD';
    }
}

// ── Mini-Tanques (100% procedurais) — Level 2 ────────────────────────────
const tankEnemies = [
    new TankEnemy(level2Spawn.x - 22, 0, level2Spawn.z + 20, cena),
    new TankEnemy(level2Spawn.x + 22, 0, level2Spawn.z + 20, cena),
];
for (const tank of tankEnemies) {
    tank.container.userData.level = 2;
    // Começa invisível/morto — ativado em avancarSala() ou startLevel(2)
    tank.container.visible = false;
    tank.state = 'DEAD';
}

gltfLoader.load('./Models/mutant_grunt.glb', (gltf) => {
    gltf.scene.traverse((child) => {
        if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
    });
    gruntModelGLTF = gltf;
    inimigos.forEach(ini => ini.setModel(gltf));
    if (deathmatchManager) deathmatchManager.setModel(gltf);
    console.log('Modelos Grunt atribuídos aos inimigos!');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar mutant_grunt.glb:', err);
    showBossMessage('⚠ Erro: modelo de inimigo não carregou', 5.0);
});

gltfLoader.load('./Models/skeleton_-_low_tier_enemy.glb', (gltf) => {
    bossModelGLTF = gltf;
    if (boss) boss.setModel(gltf);
    console.log('Boss model (skeleton) carregado!');
}, undefined, (err) => console.warn('Erro ao carregar boss GLB:', err));

gltfLoader.load('./Models/patan_dhoka_lion_-_nepal_heritage.glb', (gltf) => {

    const lionL = gltf.scene;
    lionL.traverse((child) => {
        if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
    });
    lionL.position.set(-150 - 25, 2.6, 5);
    lionL.scale.setScalar(0.1);
    lionL.rotation.y = Math.PI / 4;
    cena.add(lionL);

    const lionR = lionL.clone();
    lionR.position.set(-150 + 25, 2.6, 5);
    lionR.rotation.y = -Math.PI / 4;
    cena.add(lionR);

    lionL.updateMatrixWorld(true);
    colliders.push(lionL);
    colliderBoxes.push(new THREE.Box3().setFromObject(lionL));

    lionR.updateMatrixWorld(true);
    colliders.push(lionR);
    colliderBoxes.push(new THREE.Box3().setFromObject(lionR));

    console.log('Modelos Leão carregados nas fontes!');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './Models/patan_dhoka_lion_-_nepal_heritage.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (patan_dhoka_lion_-_nepal_heritage.glb)', 5.0);
});

gltfLoader.load('./ObjetosExportados/low_poly_skeleton_in_cage.glb', (gltf) => {
    const cageL = gltf.scene;
    cageL.traverse((child) => {
        if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
    });

    const scale = 1.0;
    const yPos  = 5;

    const cage1 = cageL.clone(); cage1.position.set(-15, yPos, -15); cage1.scale.setScalar(scale); cage1.rotation.y =  Math.PI / 4;       cena.add(cage1);
    const cage2 = cageL.clone(); cage2.position.set( 15, yPos, -15); cage2.scale.setScalar(scale); cage2.rotation.y = -Math.PI / 4;       cena.add(cage2);
    const cage3 = cageL.clone(); cage3.position.set(-15, yPos,  15); cage3.scale.setScalar(scale); cage3.rotation.y =  Math.PI * 0.75;    cena.add(cage3);
    const cage4 = cageL.clone(); cage4.position.set( 15, yPos,  15); cage4.scale.setScalar(scale); cage4.rotation.y = -Math.PI * 0.75;    cena.add(cage4);

    console.log('Modelos das Gaiolas carregados e pendurados na Sala 1!');
}, undefined, (error) => {
    console.warn('Ficheiro da gaiola ainda não existe. Guarda-o como low_poly_skeleton_in_cage.glb', error);
});

// -------------------------------------------------------------------
// PLAYER HEALTH
// -------------------------------------------------------------------
let playerHP = 100;
const dmgFlash = document.createElement('div');
dmgFlash.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;background-color:red;opacity:0;pointer-events:none;transition:opacity 0.2s;';
document.body.appendChild(dmgFlash);

// -------------------------------------------------------------------
// GAME STATE
// -------------------------------------------------------------------
let kills            = 0;
let gameOverAtivo    = false;
let levelCompleteAtivo = false;
let levelSelectAtivo   = false;
let levelStartTime     = 0;

// -------------------------------------------------------------------
// UTILITY FUNCTIONS
// -------------------------------------------------------------------

/**
 * Move o objeto para que o ponto mais baixo da sua bounding box fique em `chaoY`.
 * Útil para colocar modelos GLB no chão sem saber a sua altura real.
 * @param {THREE.Object3D} obj
 * @param {number} [chaoY=0]
 */
function colocarNoChaoPorBBox(obj, chaoY = 0) {
    if (!obj) return;
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const dy  = chaoY - box.min.y;
    if (Number.isFinite(dy)) obj.position.y += dy;
}

/**
 * Distância horizontal (XZ) entre um ponto e o AABB mais próximo (Chebyshev no plano XZ).
 * Devolve 0 se o ponto estiver dentro da box — útil para deteção de proximidade com portais.
 * @param {THREE.Vector3} pos
 * @param {THREE.Box3} box
 * @returns {number}
 */
function distanciaHorizontalAABB(pos, box) {
    const dx = Math.max(box.min.x - pos.x, 0, pos.x - box.max.x);
    const dz = Math.max(box.min.z - pos.z, 0, pos.z - box.max.z);
    return Math.hypot(dx, dz);
}

/**
 * Distância horizontal (XZ) entre dois Vector3 (ignora Y).
 * @param {THREE.Vector3} a
 * @param {THREE.Vector3} b
 * @returns {number}
 */
function distanciaHorizontal(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Devolve o portal de saída se o jogador estiver suficientemente perto e o portal
 * estiver desbloqueado. A deteção usa o portalCollider (Box3) e não o modelo visual,
 * pois o modelo pode ter uma geometria complexa que dificulta cálculos de distância.
 * @returns {THREE.Object3D|null}
 */
function getPortalPerto() {
    if (!portalInstance || !portalUnlocked) return null;
    if (!portalInstance.visible) return null;
    if (salaAtual !== 1 && salaAtual !== 2) return null;
    const box      = new THREE.Box3().setFromObject(portalCollider);
    const distancia = distanciaHorizontalAABB(camara.position, box);
    const alcance   = portalInstance.userData?.interactDistance ?? 3.0;
    return (distancia < alcance) ? portalInstance : null;
}

function unlockPortalSala1() {
    portalUnlocked = true;
    if (portalInstance) {
        portalInstance.position.copy(portalPosSala1);
        colocarNoChaoPorBBox(portalInstance);
        portalPosSala1.y = portalInstance.position.y;
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
    }
}

function checkPortalUnlockSala1() {
    if (portalUnlocked) return;
    if (salaAtual !== 1) return;
    const inimigosNivel1 = inimigos.filter(e => e?.container?.userData?.level === 1);
    if (inimigosNivel1.length === 0) return;
    if (inimigosNivel1.every(e => e && e.state === 'DEAD')) unlockPortalSala1();
}

function unlockPortalSala2() {
    portalUnlocked = true;
    if (portalInstance) {
        portalInstance.position.set(layout.level2.x, 0, layout.level2.z + 30);
        colocarNoChaoPorBBox(portalInstance);
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
    }
}

function checkPortalUnlockSala2() {
    if (portalUnlocked) return;
    if (salaAtual !== 2) return;
    const inimigosNivel2 = inimigos.filter(e => e?.container?.userData?.level === 2);
    if (inimigosNivel2.length === 0 && tankEnemies.length === 0) return;
    const todosInimigos = inimigosNivel2.every(e => e && e.state === 'DEAD');
    const todosTanques  = tankEnemies.every(t => t && t.state === 'DEAD');
    if (todosInimigos && todosTanques) unlockPortalSala2();
}

/**
 * Chamado pelo módulo Combat quando o boss morre.
 * Desbloqueia a porta da arena e, após um delay dramático de 2.5 s,
 * materializa o portal de saída junto ao spawn do boss.
 * O delay permite que o jogador veja a animação de morte antes de ser distraído pelo portal.
 */
function onBossDefeated() {
    showBossMessage('BOSS DERROTADO!', 2.5);
    bossHpBar.style.display = 'none';

    // Desbloquear a porta da arena para o jogador poder sair
    if (bossDoorRef) {
        bossDoorRef.userData.locked = false;
        bossDoorRef.userData.isOpen = true;
    }

    setTimeout(() => {
        if (!portalInstance || !bossSpawnPos) return;
        const bossFloorY = bossSpawnPos.y - 1;
        // Colocar o portal à frente do ponto de spawn do boss
        portalInstance.position.set(bossSpawnPos.x, bossFloorY, bossSpawnPos.z - 3);
        portalInstance.rotation.y = 0;
        portalInstance.updateMatrixWorld(true);
        const pBox = new THREE.Box3().setFromObject(portalInstance);
        // Ajustar Y para que o pé do portal fique no chão (+ 0.8 de margem visual)
        portalInstance.position.y += (bossFloorY - pBox.min.y) + 0.8;
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
        portalUnlocked = true;
        showBossMessage('USA O PORTAL PARA IR AO NÍVEL 2!', 4.0);
    }, 2500);
}

function avancarSala() {
    if (salaAtual === 1) {
        salaAtual = 2;
        const spawnL2 = layout?.level2 ? new THREE.Vector3(layout.level2.x, 3, layout.level2.z) : level2Spawn;
        camara.position.copy(spawnL2);
        velocidadeVertical = 0;
        estaNoChao = false;
        levelStartTime = relogio.elapsedTime;

        if (portalInstance) portalInstance.visible = false;
        portalCollider.userData.active = false;
        portalUnlocked = false;

        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 2) ini.reset();
        }
        for (const tank of tankEnemies) {
            tank.reset();
        }
    } else if (salaAtual === 2) {
        carregarMapa('deathmatch');
        salaAtual = 4;
        const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
        camara.position.copy(spawn);
        camara.rotation.set(0, Math.PI, 0);
        mouseLook.yaw   = Math.PI;
        mouseLook.pitch = 0;
        velocidadeJogador.set(0, 0, 0);
        velocidadeVertical = 0;
        estaNoChao = false;
        levelStartTime = relogio.elapsedTime;

        if (portalInstance) portalInstance.visible = false;
        portalCollider.userData.active = false;
        portalUnlocked = false;

        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 4) ini.reset();
            else { ini.container.visible = false; ini.state = 'DEAD'; }
        }
    }

    atualizarHUD();
    document.getElementById('quake-hud').style.display        = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('crosshair').style.display         = 'block';
    document.getElementById('fps-counter').style.display       = 'block';
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

window.startLevel = function (level) {
    levelSelectAtivo = false;
    document.getElementById('level-select-overlay').style.display = 'none';

    playerHP       = 100;
    kills          = 0;
    municaoShotgun = 30;
    municaoRPG     = 0;
    trocarArma(1);

    if (level === 1 || level === 2) {
        carregarMapa('story');
        atualizarReferenciasPickups();

        if (level === 1) {
            salaAtual = 1;
            const spawn = layout?.room1 ? new THREE.Vector3(layout.room1.x, 3, layout.room1.z) : sala1Spawn;
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 1) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
            for (const tank of tankEnemies) { tank.container.visible = false; tank.state = 'DEAD'; }
        } else {
            salaAtual = 2;
            const spawn = layout?.level2 ? new THREE.Vector3(layout.level2.x, 3, layout.level2.z) : level2Spawn;
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 2) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
            for (const tank of tankEnemies) { tank.reset(); }

            // Dar RPG ao jogador — esconder o pickup (como se já tivesse apanhado)
            municaoRPG = 10;
            if (weaponPickupModel) weaponPickupModel.visible = false;
            trocarArma(2); // equipar RPG
            setTimeout(() => trocarArma(1), 50); // voltar à shotgun (default)
        }

        if (weaponPickupModel) weaponPickupModel.visible = (level !== 2);

    } else if (level === 3 || level === 4) {
        carregarMapa('deathmatch');
        salaAtual = 3;
        const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
        camara.position.copy(spawn);
        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 3) ini.reset();
            else { ini.container.visible = false; ini.state = 'DEAD'; }
        }
    }

    camara.rotation.set(0, Math.PI, 0);
    mouseLook.yaw   = Math.PI;
    mouseLook.pitch = 0;
    velocidadeJogador.set(0, 0, 0);
    levelStartTime = relogio.elapsedTime;
    jogoIniciado   = true;
    atualizarHUD();
    document.getElementById('quake-hud').style.display        = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('crosshair').style.display         = 'block';
    renderer.domElement.requestPointerLock();
};

window.closeLevelSelect = function () {
    levelSelectAtivo = false;
    document.getElementById('level-select-overlay').style.display = 'none';
    renderer.domElement.requestPointerLock();
};

function resetRunAndResume() {
    const goOverlay = document.getElementById('game-over-overlay');
    const lcOverlay = document.getElementById('level-complete-overlay');
    if (goOverlay) goOverlay.style.display = 'none';
    if (lcOverlay) lcOverlay.style.display = 'none';

    gameOverAtivo      = false;
    levelCompleteAtivo = false;
    playerHP           = 100;
    kills              = 0;
    levelStartTime     = relogio.elapsedTime;

    salaAtual      = 0;
    portalUnlocked = false;

    carregarMapa('hub');
    const spawn = layout?.hub ? new THREE.Vector3(layout.hub.x, layout.hub.y || 3, layout.hub.z) : new THREE.Vector3(-150, 3, 0);
    camara.position.copy(spawn);
    camara.rotation.set(0, Math.PI, 0);
    mouseLook.yaw   = Math.PI;
    mouseLook.pitch = 0;

    municaoShotgun = 30;
    municaoRPG     = 0;
    trocarArma(1);

    if (modeloArmaCamera) { camara.remove(modeloArmaCamera); modeloArmaCamera = null; }
    if (weaponPickupModel) weaponPickupModel.visible = true;
    for (const inimigo of inimigos) {
        if ((inimigo?.container?.userData?.level ?? 0) === salaAtual) inimigo.reset();
        else inimigo.container.visible = false;
    }

    if (portalInstance) {
        portalInstance.visible = false;
        portalInstance.position.copy(portalPosSala1);
    }
    portalCollider.userData.active = false;

    portas.forEach(porta => {
        porta.userData.isOpen = false;
        porta.position.y      = porta.userData.closedY;
    });

    for (const p of extraAmmoPickups) {
        if (!p) continue;
        p.userData.active       = true;
        p.userData.respawnTimer = 0;
        p.visible               = true;
    }

    atualizarHUD();
    document.getElementById('quake-hud').style.display        = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

// -------------------------------------------------------------------
// DROPS (Medkit)
// -------------------------------------------------------------------
let modeloMedkit  = null;
const medkitsNoChao = [];
const MEDKIT_HEAL   = 25;

/**
 * Coloca um objeto no chão em (x, z) usando raycasting.
 * Lança um raio do ponto (x, 60, z) para baixo e usa o primeiro ponto de interseção
 * como Y de chão; depois ajusta o objeto para que o seu ponto mais baixo fique exatamente
 * no chão com um pequeno offset visual (0.12 u) para evitar z-fighting.
 * @param {THREE.Object3D} obj
 * @param {number} x
 * @param {number} z
 */
function snapObjectToFloor(obj, x, z) {
    const ray  = new THREE.Raycaster(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0), 0, 200);
    // Excluir portais e outros objetos com skipGroundRay para não aterrar em colisores fantasma
    const hits = ray.intersectObjects([...colliders.filter(o => o?.userData?.skipGroundRay !== true), ...groundColliders], true);
    const y    = hits.length > 0 ? hits[0].point.y : 0;

    obj.position.set(x, y, z);
    obj.updateMatrixWorld(true);
    const box         = new THREE.Box3().setFromObject(obj);
    const extraOffset = 0.12; // margem para evitar z-fighting com a superfície do chão
    obj.position.y   += (y - box.min.y) + extraOffset;
}

function criarInstanciaMedkit() {
    if (modeloMedkit) {
        const mk = modeloMedkit.clone(true);
        mk.traverse((child) => {
            if (child.isMesh) {
                child.castShadow    = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
                if (child.material) {
                    if (Array.isArray(child.material)) {
                        child.material = child.material.map(m => (m && m.clone) ? m.clone() : m);
                    } else if (child.material.clone) {
                        child.material = child.material.clone();
                    }
                }
            }
        });
        mk.updateMatrixWorld(true);
        const box     = new THREE.Box3().setFromObject(mk);
        const size    = box.getSize(new THREE.Vector3());
        const targetH = 0.6;
        const s       = (size.y > 0.0001) ? (targetH / size.y) : 1.0;
        mk.scale.setScalar(s);
        mk.updateMatrixWorld(true);
        const box2 = new THREE.Box3().setFromObject(mk);
        mk.position.y += (0 - box2.min.y);
        return mk;
    }
    // Fallback
    const geom = new THREE.BoxGeometry(0.5, 0.25, 0.35);
    const mat  = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow    = true;
    mesh.receiveShadow = true;
    return mesh;
}

function droparMedkit(enemy) {
    if (!enemy || !enemy.container) return;
    const mk = criarInstanciaMedkit();
    if (!mk) return;
    snapObjectToFloor(mk, enemy.container.position.x, enemy.container.position.z);
    mk.userData.isMedkit = true;
    cena.add(mk);
    medkitsNoChao.push(mk);
}

function onEnemyKilled(enemy, weaponKilled) {
    kills++;
    atualizarHUD();
    if (somMorte.buffer) {
        if (somMorte.isPlaying) somMorte.stop();
        somMorte.play();
    }
    droparMedkit(enemy);

    if (weaponKilled) {
        let base  = null;
        let pType = null;
        if (weaponKilled === 1 && ammoShotgunModel) { base = ammoShotgunModel; pType = 'shotgun'; }
        else if (weaponKilled === 2 && ammoRPGModel) { base = ammoRPGModel;   pType = 'rpg'; }

        if (base) {
            const clone = base.clone(true);
            const x     = enemy.container.position.x + 1.2;
            const z     = enemy.container.position.z + 1.2;
            clone.position.set(x, base.position.y, z);
            colocarNoChaoPorBBox(clone);
            clone.visible  = true;
            clone.userData = {
                active:        true,
                pickupType:    pType,
                respawnTimer:  0,
                isExtraPickup: true,
                level:         enemy.container.userData.level || 1,
                isDrop:        true,
            };
            cena.add(clone);
            objetosAnimados.push(clone);
            extraAmmoPickups.push(clone);
        }
    }

    checkPortalUnlockSala1();
    checkPortalUnlockSala2();
}

function atualizarHUD() {
    const hudHp   = document.getElementById('hud-hp');
    const hudAmmo = document.getElementById('hud-ammo');
    const hudKill = document.getElementById('hud-kills');
    if (hudHp) {
        hudHp.textContent = Math.max(0, playerHP);
        hudHp.classList.toggle('low', playerHP <= 30);
    }
    if (hudAmmo) {
        if (armaAtual === 1)      hudAmmo.textContent = municaoShotgun;
        else if (armaAtual === 2) hudAmmo.textContent = municaoRPG;
        else                      hudAmmo.textContent = '0';
    }
    if (hudKill) hudKill.textContent = kills;
}

// -------------------------------------------------------------------
// WEAPON / AMMO STATE
// -------------------------------------------------------------------
let temArma        = false;
let municaoShotgun = 30;
let municaoRPG     = 0;
const AMMO_RESPAWN_TIME = 10.0;
const extraAmmoPickups  = [];
let extraPickupsCriados = false;

let modeloArmaCamera = null;

let weaponPickupModel  = null;
let ammoRPGModel       = null;
let ammoShotgunModel   = null;
let shellsModel        = null;

function atualizarReferenciasPickups() {
    weaponPickupModel = objetosAnimados.length > 0 ? objetosAnimados[0] : null;
    ammoRPGModel      = objetosAnimados.length > 1 ? objetosAnimados[1] : null;
    ammoShotgunModel  = objetosAnimados.length > 2 ? objetosAnimados[2] : null;
    if (ammoRPGModel)     ammoRPGModel.userData     = { active: true };
    if (ammoShotgunModel) {
        ammoShotgunModel.userData = { active: true };
        if (shellsModel) {
            const clone = shellsModel.clone();
            clone.name = 'shells';
            ammoShotgunModel.add(clone);
        }
    }
}

criarExtraAmmoPickupsSala2();

let ammoRPGRespawnTimer      = 0;
let ammoShotgunRespawnTimer  = 0;

function criarExtraAmmoPickupsSala2() {
    if (extraPickupsCriados) return;
    if (!ammoRPGModel || !ammoShotgunModel) return;

    const spawns = [
        { type: 'shotgun', x: level2Spawn.x - 18, z: level2Spawn.z + 18 },
        { type: 'shotgun', x: level2Spawn.x + 18, z: level2Spawn.z + 18 },
        { type: 'shotgun', x: level2Spawn.x,      z: level2Spawn.z - 20 },
        { type: 'rpg',     x: level2Spawn.x - 22, z: level2Spawn.z - 6  },
        { type: 'rpg',     x: level2Spawn.x + 22, z: level2Spawn.z - 6  },
    ];

    for (const s of spawns) {
        const base  = (s.type === 'shotgun') ? ammoShotgunModel : ammoRPGModel;
        const clone = base.clone(true);
        clone.position.set(s.x, base.position.y, s.z);
        colocarNoChaoPorBBox(clone);
        clone.visible  = true;
        clone.userData = { active: true, pickupType: s.type, respawnTimer: 0, isExtraPickup: true, level: 2 };
        cena.add(clone);
        objetosAnimados.push(clone);
        extraAmmoPickups.push(clone);
    }

    extraPickupsCriados = true;
}

function criarArmaPrimeiraPessoa(sourceModel) {
    if (!sourceModel) return;

    if (modeloArmaCamera) { camara.remove(modeloArmaCamera); modeloArmaCamera = null; }

    modeloArmaCamera = sourceModel.clone(true);
    modeloArmaCamera.visible = true;

    modeloArmaCamera.traverse((child) => {
        if (!child.isMesh) return;
        const originalMat = Array.isArray(child.material) ? child.material[0] : child.material;
        if (originalMat && originalMat.clone) child.material = originalMat.clone();
        else child.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
        child.material.depthTest  = true;
        child.material.depthWrite = true;
        child.frustumCulled = false;
        child.castShadow    = false;
        child.receiveShadow = false;
    });

    modeloArmaCamera.renderOrder = 999;
    modeloArmaCamera.onBeforeRender = (renderer) => renderer.clearDepth();

    // Defaults
    modeloArmaCamera.position.set(0.3, -0.3, -0.8);
    modeloArmaCamera.rotation.set(0, Math.PI, 0);
    modeloArmaCamera.scale.set(0.3, 0.3, 0.3);

    if (armaAtual === 1) {
        modeloArmaCamera.position.set(0, -0.3, -0.6);
        modeloArmaCamera.rotation.set(0, Math.PI / 2, 0);
        modeloArmaCamera.scale.set(0.6, 0.6, 0.6);
    } else if (armaAtual === 2) {
        modeloArmaCamera.position.set(0, -0.3, -0.8);
        modeloArmaCamera.rotation.set(0, Math.PI, 0);
        modeloArmaCamera.scale.set(0.45, 0.45, 0.45);
    }

    camara.add(modeloArmaCamera);
}

let armaAtual    = 0;
let modeloShotgun = null;

gltfLoader.load('./ObjetosExportados/shotgun.glb', (gltf) => {
    modeloShotgun = gltf.scene;
    console.log('Shotgun carregada com sucesso.');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './ObjetosExportados/shotgun.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (shotgun.glb)', 5.0);
});

gltfLoader.load('./ObjetosExportados/shotgunshells.glb', (gltf) => {
    const shells     = gltf.scene;
    shells.scale.set(1, 1, 1);
    shells.position.y = 0.1;
    shellsModel = shells;

    if (ammoShotgunModel) {
        const clone = shells.clone();
        clone.name = 'shells';
        ammoShotgunModel.add(clone);
        console.log('Municao da shotgun (shells) carregada.');
    }

    criarExtraAmmoPickupsSala2();
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './ObjetosExportados/shotgunshells.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (shotgunshells.glb)', 5.0);
});

gltfLoader.load('./ObjetosExportados/medical_container.glb', (gltf) => {
    modeloMedkit = gltf.scene;
    modeloMedkit.traverse((child) => {
        if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; child.frustumCulled = false; }
    });
    console.log('Medkit (medical_container.glb) carregado.');
}, undefined, (err) => console.warn('Erro ao carregar medical_container.glb', err));

function trocarArma(id) {
    if (id === 1 && modeloShotgun) {
        armaAtual = 1;
        temArma   = true;
        criarArmaPrimeiraPessoa(modeloShotgun);
    } else if (id === 2 && weaponPickupModel && !weaponPickupModel.visible) {
        armaAtual = 2;
        temArma   = true;
        criarArmaPrimeiraPessoa(weaponPickupModel);
    } else if (id === 3) {
        armaAtual = 0;
        temArma   = false;
        if (modeloArmaCamera) { camara.remove(modeloArmaCamera); modeloArmaCamera = null; }
    }
    atualizarHUD();
}

// -------------------------------------------------------------------
// COMBAT MODULE SETUP
// ──────────────────────────────────────────────────────────────────────
// O Combat é instanciado uma vez e recebe getters para inimigos e boss
// em vez de referências diretas, porque estas podem ser substituídas
// ao longo da sessão (ex.: carregarMapa cria um novo boss).
// -------------------------------------------------------------------
const combat = new Combat({
    cena,
    camara,
    colliders,
    colliderBoxes,
    getInimigos:     () => salaAtual === 3 && deathmatchManager ? deathmatchManager.enemies : inimigos,
    getBoss:         () => boss,
    getTankEnemies:  () => salaAtual === 2 ? tankEnemies : [],
    onEnemyKilled,
    onBossDefeated,
    levarDano,
});

// Estado de recuo da arma — lerped no loop para criar animação suave de kick-back
let weaponRecoilCurrent = 0;
let weaponRecoilTarget  = 0;
let weaponBaseZ         = -0.8; // posição Z "em repouso" da arma em espaço de câmara
let canShoot            = true; // falso durante o cooldown de disparo (evita auto-fire)

// Weapon scroll — troca entre shotgun (1) e RPG (2) com a roda do rato
// Só troca se o RPG já foi apanhado (weaponPickupModel não visível = apanhado)
document.addEventListener('wheel', (e) => {
    if (!jogoIniciado || !isLocked || !temArma) return;
    const temRPG = weaponPickupModel && !weaponPickupModel.visible;
    if (temRPG && e.deltaY !== 0) {
        if (armaAtual === 1)      trocarArma(2);
        else if (armaAtual === 2) trocarArma(1);
    }
});

// Fire
document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !jogoIniciado || !isLocked || !temArma || !canShoot) return;

    let temBalasParaAtirar = false;
    if (armaAtual === 1 && municaoShotgun > 0) { municaoShotgun--; temBalasParaAtirar = true; }
    else if (armaAtual === 2 && municaoRPG > 0) { municaoRPG--;    temBalasParaAtirar = true; }
    if (!temBalasParaAtirar) return;

    atualizarHUD();
    canShoot = false;

    if (modeloArmaCamera) {
        const kickZ = armaAtual === 2 ? 0.22 : 0.06;
        weaponRecoilTarget = kickZ;
        setTimeout(() => { weaponRecoilTarget = 0; }, armaAtual === 2 ? 180 : 120);
    }

    if (armaAtual === 1) {
        // SHOTGUN
        if (somTiroShotgun.buffer) {
            if (somTiroShotgun.isPlaying) somTiroShotgun.stop();
            somTiroShotgun.play();
        }
        setTimeout(() => {
            if (somReload.buffer && jogoIniciado) {
                if (somReload.isPlaying) somReload.stop();
                somReload.play();
            }
        }, 400);

        const direction = new THREE.Vector3();
        camara.getWorldDirection(direction);

        const { hitPoint, worldImpact, worldDir } = combat.dispararShotgun();
        if (hitPoint)     combat.spawnShotgunShards(hitPoint, direction);
        else if (worldImpact) combat.spawnShotgunShards(worldImpact, worldDir);

        setTimeout(() => { canShoot = true; }, 800);

    } else if (armaAtual === 2) {
        // RPG
        if (somTiroRPG.buffer) {
            if (somTiroRPG.isPlaying) somTiroRPG.stop();
            somTiroRPG.play();
        }
        combat.dispararRPG();
        setTimeout(() => { canShoot = true; }, 1200);
    }
});

atualizarHUD();

function levarDano(dano) {
    if (gameOverAtivo)    return;
    if (godMode)          return;
    if (modoViagemAtivo)  return;
    playerHP -= dano;
    atualizarHUD();

    dmgFlash.style.opacity = '0.5';
    setTimeout(() => { dmgFlash.style.opacity = '0'; }, 200);

    if (playerHP <= 0) {
        gameOverAtivo = true;
        jogoIniciado  = false;
        isLocked      = false;
        document.exitPointerLock();

        document.getElementById('quake-hud').style.display        = 'none';
        document.getElementById('minimap-container').style.display = 'none';
        document.getElementById('crosshair').style.display         = 'none';

        // Animação de morte: câmara inclina e cai durante 1.2 segundos
        // antes de mostrar o game-over — dá sensação de corpo a cair
        const _deathStartY    = camara.position.y;
        const _deathTargetY   = _deathStartY - 1.4;
        const _deathDuration  = 1.2;
        let   _deathElapsed   = 0;
        let   _lastDeathTime  = performance.now();

        function _animateDeath() {
            const now   = performance.now();
            _deathElapsed += (now - _lastDeathTime) / 1000;
            _lastDeathTime = now;

            const t      = Math.min(_deathElapsed / _deathDuration, 1.0);
            const eased  = t * t;   // ease-in: começa devagar, acelera na queda

            camara.position.y = _deathStartY + (_deathTargetY - _deathStartY) * eased;
            camara.rotation.z = (Math.PI / 5) * t;  // inclina até ~36° para a direita

            renderer.render(cena, camara);  // forçar render durante a animação (jogoIniciado=false)

            if (t < 1.0) {
                requestAnimationFrame(_animateDeath);
            } else {
                // Mostrar game-over só depois da câmara ter caído
                const goOverlay = document.getElementById('game-over-overlay');
                document.getElementById('go-kills-text').textContent = `KILLS: ${kills}`;
                goOverlay.style.display = 'flex';
                document.getElementById('restart-btn').onclick = () => {
                    camara.rotation.z = 0;  // reset do roll antes de reiniciar
                    resetRunAndResume();
                };
            }
        }
        requestAnimationFrame(_animateDeath);
    }
}

/**
 * Testa se o jogador colide com o mundo em (x, z) na posição atual de Y.
 *
 * Algoritmo:
 *  1. Atualiza jogadorSphere para (x, camara.y - 0.8, z) — o centro fica a 0.8 u
 *     abaixo dos olhos, aproximadamente ao nível do peito.
 *  2. Testa colisão sphere-vs-Box3 contra todos os colliders do mapa.
 *  3. Testa sphere-vs-sphere contra inimigos vivos do nível atual.
 *     O teste extra de distância (distNova < distVelha) assegura que só bloqueamos
 *     o movimento se o jogador se aproximou do inimigo — evita ficar preso ao afastar.
 *
 * @param {number} x
 * @param {number} z
 * @returns {boolean} true se houver colisão
 */
function colideComMundo(x, z) {
    jogadorSphere.center.set(x, camara.position.y - 0.8, z);

    for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c?.userData?.active === false) continue;
        if (!colliderBoxes[i]) colliderBoxes[i] = new THREE.Box3();
        colliderBoxes[i].setFromObject(c);
        if (colliderBoxes[i].intersectsSphere(jogadorSphere)) return true;
    }

    for (const inimigo of inimigos) {
        if ((inimigo?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
        if (inimigo.state !== 'DEAD') {
            inimigo.colliderSphere.center.set(
                inimigo.container.position.x,
                inimigo.container.position.y + (inimigo.colliderOffsetY ?? 1.0),
                inimigo.container.position.z
            );
            if (jogadorSphere.intersectsSphere(inimigo.colliderSphere)) {
                // Só bloqueia se o jogador está a aproximar-se (distNova < distVelha)
                _tmpVec3A.set(camara.position.x, camara.position.y - 0.8, camara.position.z);
                const distVelha = _tmpVec3A.distanceTo(inimigo.colliderSphere.center);
                const distNova  = jogadorSphere.center.distanceTo(inimigo.colliderSphere.center);
                if (distNova < distVelha) return true;
            }
        }
    }

    // Colisão com mini-tanques
    for (const tank of tankEnemies) {
        if (tank.state !== 'DEAD') {
            tank.colliderSphere.center.set(
                tank.container.position.x,
                tank.container.position.y + tank.colliderOffsetY,
                tank.container.position.z
            );
            if (jogadorSphere.intersectsSphere(tank.colliderSphere)) {
                _tmpVec3A.set(camara.position.x, camara.position.y - 0.8, camara.position.z);
                const distVelha = _tmpVec3A.distanceTo(tank.colliderSphere.center);
                const distNova  = jogadorSphere.center.distanceTo(tank.colliderSphere.center);
                if (distNova < distVelha) return true;
            }
        }
    }

    // Deathmatch enemies collision
    if (salaAtual === 3 && deathmatchManager) {
        for (const inimigo of deathmatchManager.enemies) {
            if (inimigo.state !== 'DEAD') {
                inimigo.colliderSphere.center.set(
                    inimigo.container.position.x,
                    inimigo.container.position.y + (inimigo.colliderOffsetY ?? 1.0),
                    inimigo.container.position.z
                );
                if (jogadorSphere.intersectsSphere(inimigo.colliderSphere)) {
                    const posVelha  = new THREE.Vector3(camara.position.x, camara.position.y - 0.8, camara.position.z);
                    const distVelha = posVelha.distanceTo(inimigo.colliderSphere.center);
                    const distNova  = jogadorSphere.center.distanceTo(inimigo.colliderSphere.center);
                    if (distNova < distVelha) return true;
                }
            }
        }
    }

    return false;
}

let alturaChao      = 3;   // Y do chão detetado pelo raio descendente (atualizado cada frame)
const gravidade     = 24;  // aceleração gravitacional em u/s² (≈ 2.5× a terrestre — sensação arcade)
const impulsoSalto  = 9;   // velocidade vertical inicial do salto em u/s
let velocidadeVertical = 0; // aceleração vertical acumulada (positivo = subir, negativo = cair)
let estaNoChao      = true; // falso durante o ar; impede salto duplo

// -------------------------------------------------------------------
// 3. LIGHTS
// -------------------------------------------------------------------
const luzAmbiente = new THREE.AmbientLight(0xffffff, 0.2);
cena.add(luzAmbiente);

const luzDirecional = new THREE.DirectionalLight(0xffffff, 0.5);
luzDirecional.position.set(10, 20, 10);
luzDirecional.castShadow = true;
cena.add(luzDirecional);

const luzPonto1 = new THREE.PointLight(0xffaa55, 1.5, 50);
luzPonto1.position.set(0, 4, 0);
luzPonto1.castShadow = false;
cena.add(luzPonto1);

const luzPonto2 = new THREE.PointLight(0x55aaff, 1.5, 50);
luzPonto2.position.set(0, 4, 45);
luzPonto2.castShadow = false;
cena.add(luzPonto2);

let isGuiOpen = false;

// -------------------------------------------------------------------
// 4. PLAYER CONTROLS
// -------------------------------------------------------------------
let isLocked                = false;
let ignorarProximoMouseMove = false;
let jogoIniciado            = false;

const mouseLook = {
    sensitivity: 0.0015,
    maxDelta:    320,
    pitchLimit:  Math.PI / 2 - 0.05,
    yaw:         0,
    pitch:       0,
};

camara.rotation.order = 'YXZ';
camara.rotation.y     = Math.PI;
mouseLook.yaw         = camara.rotation.y;
mouseLook.pitch       = camara.rotation.x;

function getPortaPerto() {
    let candidata = null;
    let menorDist = Infinity;
    for (const porta of portas) {
        if (porta.userData.locked) continue;
        const dx       = camara.position.x - porta.position.x;
        const dz       = camara.position.z - porta.position.z;
        const distancia = Math.hypot(dx, dz);
        const alcance  = porta.userData.interactDistance ?? 3;
        if (distancia < alcance && distancia < menorDist) { candidata = porta; menorDist = distancia; }
    }
    return candidata;
}

function getElevadorPerto() {
    let candidato = null;
    let menorDist = Infinity;
    for (const elev of elevadores) {
        const dx    = camara.position.x - elev.position.x;
        const dz    = camara.position.z - elev.position.z;
        const dist  = Math.hypot(dx, dz);
        const alcance = elev.userData.interactDistance ?? 3.5;
        if (dist < alcance && dist < menorDist) { candidato = elev; menorDist = dist; }
    }
    return candidato;
}

function alternarPortaProxima() {
    const porta = getPortaPerto();
    if (!porta) return;

    if (porta.userData.doorType === 'story') {
        camara.position.copy(sala1Spawn);
        camara.rotation.set(0, Math.PI, 0);
        mouseLook.yaw   = Math.PI;
        mouseLook.pitch = 0;
        return;
    }
    porta.userData.isOpen = !porta.userData.isOpen;
}

document.addEventListener('pointerlockchange', () => {
    isLocked = document.pointerLockElement === renderer.domElement;
    if (isLocked) isGuiOpen = false;

    if (gameOverAtivo || levelCompleteAtivo) {
        const pauseMenu = document.getElementById('pause-menu');
        if (pauseMenu) pauseMenu.style.display = 'none';
        return;
    }

    document.getElementById('crosshair').style.display = isLocked ? 'block' : 'none';

    const pauseMenu = document.getElementById('pause-menu');
    if (jogoIniciado && !isLocked && !isGuiOpen && !levelSelectAtivo) {
        pauseMenu.style.display = 'flex';
    } else if (isLocked || isGuiOpen || levelSelectAtivo) {
        pauseMenu.style.display = 'none';
    }

    ignorarProximoMouseMove = isLocked;
});

document.addEventListener('click', () => {
    if (!jogoIniciado && musicaMenu && musicaMenu.buffer && !musicaMenu.isPlaying) {
        musicaMenu.play();
    }
}, { once: true });

const startBtn       = document.getElementById('start-btn');
const menuContainer  = document.getElementById('menu-container');
const pauseMenu      = document.getElementById('pause-menu');

startBtn.addEventListener('click', () => {
    menuContainer.classList.add('hidden');
    controlsModal.style.display = 'none';
    pauseMenu.style.display     = 'none';

    renderer.domElement.style.pointerEvents = 'auto';

    jogoIniciado   = true;
    levelStartTime = relogio.elapsedTime;

    municaoShotgun = 30;
    municaoRPG     = 0;
    trocarArma(1);

    document.getElementById('quake-hud').style.display        = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('fps-counter').style.display       = 'block';
    atualizarHUD();

    renderer.domElement.requestPointerLock();

    if (musicaMenu.isPlaying) musicaMenu.stop();
});

const controlsBtn      = document.getElementById('controls-btn');
const pauseControlsBtn = document.getElementById('pause-controls-btn');
const settingsBtn      = document.getElementById('settings-btn');
const pauseSettingsBtn = document.getElementById('pause-settings-btn');
const controlsModal    = document.getElementById('controls-modal');
const settingsModal    = document.getElementById('settings-modal');
const backBtn          = document.getElementById('back-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');

controlsBtn.addEventListener('click',      () => controlsModal.style.display = 'flex');
pauseControlsBtn.addEventListener('click', () => controlsModal.style.display = 'flex');
backBtn.addEventListener('click',          () => controlsModal.style.display = 'none');

settingsBtn.addEventListener('click',      () => settingsModal.style.display = 'flex');
pauseSettingsBtn.addEventListener('click', () => settingsModal.style.display = 'flex');
closeSettingsBtn.addEventListener('click', () => {
    settingsModal.style.display = 'none';
    if (isGuiOpen && !isLocked) {
        isGuiOpen = false;
        renderer.domElement.requestPointerLock();
    }
});

// Settings sliders
const volMaster = document.getElementById('vol-master');
const volMusic  = document.getElementById('vol-music');
const volSfx    = document.getElementById('vol-sfx');
const sensMouse = document.getElementById('sens-mouse');

volMaster.addEventListener('input', (e) => listener.setMasterVolume(parseFloat(e.target.value)));
volMusic.addEventListener('input',  (e) => musicaMenu.setVolume(parseFloat(e.target.value)));
volSfx.addEventListener('input', (e) => {
    const scale = parseFloat(e.target.value);
    somTiroRPG.setVolume(0.7 * scale);
    somAmmo.setVolume(0.9 * scale);
    somMorte.setVolume(0.8 * scale);
    somTiroShotgun.setVolume(0.7 * scale);
    somReload.setVolume(0.6 * scale);
});
sensMouse.addEventListener('input', (e) => { mouseLook.sensitivity = parseFloat(e.target.value); });

// Init volumes
listener.setMasterVolume(parseFloat(volMaster.value));
musicaMenu.setVolume(parseFloat(volMusic.value));
{
    const s = parseFloat(volSfx.value);
    somTiroRPG.setVolume(0.7 * s); somAmmo.setVolume(0.9 * s); somMorte.setVolume(0.8 * s);
    somTiroShotgun.setVolume(0.7 * s); somReload.setVolume(0.6 * s);
}
mouseLook.sensitivity = parseFloat(sensMouse.value);

// -------------------------------------------------------------------
// ADMIN / DEBUG — lil-gui (I key)
// ──────────────────────────────────────────────────────────────────────
// O painel lil-gui só fica visível quando o jogador prime 'I' durante o jogo.
// Ao abrir o painel, o pointer lock é libertado (necessário para interagir com o GUI).
// Ao fechar (segundo 'I'), o pointer lock é retomado automaticamente.
// Cada parâmetro em guiParams é uma variável de estado ou um botão de ação imediata.
// -------------------------------------------------------------------
let godMode      = false;
let hitboxHelpers = [];

function rebuildHitboxHelpers(show) {
    hitboxHelpers.forEach(h => h.parent?.remove(h));
    hitboxHelpers = [];
    if (!show) return;
    const addSphere = (parent, radius, offsetY, color) => {
        const geo  = new THREE.SphereGeometry(radius, 10, 10);
        const mat  = new THREE.MeshBasicMaterial({ color, wireframe: true, opacity: 0.75, transparent: true });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = offsetY;
        parent.add(mesh);
        hitboxHelpers.push(mesh);
    };
    for (const ini of inimigos) {
        if (!ini?.container) continue;
        addSphere(ini.container, ini.colliderSphere?.radius ?? 0.8, ini.colliderOffsetY ?? 1.0, 0xff2222);
    }
    if (boss?.container) addSphere(boss.container, boss.colliderSphere?.radius ?? 2.8, boss.colliderOffsetY ?? 3.5, 0xff8800);
}

const guiParams = {
    'Luz Ambiente':   true,
    'Luz Direcional': true,
    'Luzes de Ponto': true,
    'Tochas':         true,
    'FOV':            75,
    'Neblina':        0.02,
    'Hitboxes':       false,
    'Modo Deus':      false,
    'Noclip':         false,
    'Matar Todos': () => {
        for (const ini of inimigos) {
            if (!ini || ini.state === 'DEAD') continue;
            if ((ini?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
            const eraVivo = ini.state !== 'DEAD';
            ini.takeDamage(99999);
            if (eraVivo && ini.state === 'DEAD') onEnemyKilled(ini, armaAtual);
        }
        for (const tank of tankEnemies) {
            if (!tank || tank.state === 'DEAD') continue;
            if (tank.container.userData.level !== salaAtual) continue;
            tank.takeDamage(99999);
        }
        if (boss && boss.state !== 'DEAD' && boss.isActive) {
            boss.takeDamage(99999);
            onBossDefeated();
        }
    },
    'Teleporte Boss': () => {
        if (!bossSpawnPos) return;
        const bossFloorY = bossSpawnPos.y - 1;
        camara.position.set(bossSpawnPos.x, bossFloorY + 3, bossSpawnPos.z - 6);
        mouseLook.yaw   = 0;
        mouseLook.pitch = 0;
        velocidadeJogador.set(0, 0, 0);
        velocidadeVertical = 0;
        estaNoChao = false;
    },
    'Munição Máxima': () => { municaoShotgun = 999; municaoRPG = 99; atualizarHUD(); },
    'HP Máximo':      () => { playerHP = 100; atualizarHUD(); },
};

const gui = new GUI({ title: 'SASUTAD Config' });
gui.hide();

const fIlum = gui.addFolder('Iluminação');
fIlum.add(guiParams, 'Luz Ambiente').onChange(v => luzAmbiente.visible = v);
fIlum.add(guiParams, 'Luz Direcional').onChange(v => luzDirecional.visible = v);
fIlum.add(guiParams, 'Luzes de Ponto').onChange(v => { luzPonto1.visible = v; luzPonto2.visible = v; });
fIlum.add(guiParams, 'Tochas').onChange(v => {
    torchLights.forEach(t => {
        t.light.visible = v;
        if (t.flameMesh) t.flameMesh.visible = v;
        if (t.emberMesh) t.emberMesh.visible = v;
    });
});

const fCam = gui.addFolder('Câmara');
fCam.add(guiParams, 'FOV', 60, 120, 5).onChange(v => { camara.fov = v; camara.updateProjectionMatrix(); });
fCam.add(guiParams, 'Neblina', 0, 0.06, 0.002).onChange(v => { nevoeiroOriginal.density = v; });

const fDebug = gui.addFolder('Debug');
fDebug.add(guiParams, 'Hitboxes').onChange(v => rebuildHitboxHelpers(v));
fDebug.add(guiParams, 'Modo Deus').onChange(v => { godMode = v; });
fDebug.add(guiParams, 'Noclip').onChange(v => {
    modoViagemAtivo = v;
    if (v) { velocidadeVertical = 0; estaNoChao = false; }
});

const fAdmin = gui.addFolder('Admin');
fAdmin.add(guiParams, 'Matar Todos');
fAdmin.add(guiParams, 'Teleporte Boss');
fAdmin.add(guiParams, 'Munição Máxima');
fAdmin.add(guiParams, 'HP Máximo');

function syncGuiLighting() {
    guiParams['Luz Ambiente']   = luzAmbiente.visible;
    guiParams['Luz Direcional'] = luzDirecional.visible;
    guiParams['Luzes de Ponto'] = luzPonto1.visible;
    gui.controllersRecursive().forEach(c => c.updateDisplay());
}

const resumeBtn = document.getElementById('resume-btn');
resumeBtn.addEventListener('click', () => {
    pauseMenu.style.display     = 'none';
    controlsModal.style.display = 'none';
    renderer.domElement.requestPointerLock();
});

document.addEventListener('mousemove', (e) => {
    if (!isLocked) return;
    if (ignorarProximoMouseMove) { ignorarProximoMouseMove = false; return; }

    const dx = THREE.MathUtils.clamp(e.movementX, -mouseLook.maxDelta, mouseLook.maxDelta);
    const dy = THREE.MathUtils.clamp(e.movementY, -mouseLook.maxDelta, mouseLook.maxDelta);
    mouseLook.yaw   -= dx * mouseLook.sensitivity;
    mouseLook.pitch -= dy * mouseLook.sensitivity;
    mouseLook.pitch  = THREE.MathUtils.clamp(mouseLook.pitch, -mouseLook.pitchLimit, mouseLook.pitchLimit);
}, false);

const estadoTeclas = { w: false, a: false, s: false, d: false };

// -------------------------------------------------------------------
// NOCLIP (modo viagem / spectator)
// ──────────────────────────────────────────────────────────────────────
// Em modo viagem: sem gravidade, sem colisões, movimento livre em 6 graus.
// Ativado com 'V' ou pelo painel debug. Mantido sincronizado com guiParams['Noclip'].
// -------------------------------------------------------------------
let modoViagemAtivo              = false;
const velocidadeModoViagem       = 22.0;  // velocidade horizontal em noclip (u/s)
const velocidadeVerticalModoViagem = 14.0; // velocidade vertical em noclip (Space/Ctrl)

document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
        if (jogoIniciado && isLocked) isGuiOpen = false;
        return;
    }

    if (e.code === 'Space') {
        e.preventDefault();
        if (!modoViagemAtivo) {
            if (!e.repeat && estaNoChao) { velocidadeVertical = impulsoSalto; estaNoChao = false; }
        } else {
            estadoTeclas.up = true;
        }
        return;
    }

    if (e.code === 'KeyE') {
        if (!e.repeat && isLocked) {
            const portalPerto = getPortalPerto();
            if (portalPerto) {
                if (salaAtual === 1 && camara.position.y > 6) {
                    mostrarLevelComplete(
                        {
                            title:      'BOSS DERROTADO!',
                            killsText:  `${kills} inimigos eliminados`,
                            mode:       'nextLevel',
                            buttonText: 'IR PARA O NÍVEL 2',
                            onNextLevel: avancarSala,
                            elapsedTime:    relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => { levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display        = 'none';
                            document.getElementById('minimap-container').style.display = 'none';
                            document.getElementById('crosshair').style.display         = 'none';
                        }
                    );
                } else if (salaAtual === 1) {
                    const inimigosNivel1 = inimigos.filter(en => en?.container?.userData?.level === 1);
                    mostrarLevelComplete(
                        {
                            title:      'FINAL DO NÍVEL 1',
                            killsText:  `${inimigosNivel1.filter(en => en && en.state === 'DEAD').length}/${inimigosNivel1.length}`,
                            mode:       'nextLevel',
                            buttonText: 'IR PARA O NÍVEL 2',
                            onNextLevel: avancarSala,
                            elapsedTime:    relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => { levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display        = 'none';
                            document.getElementById('minimap-container').style.display = 'none';
                            document.getElementById('crosshair').style.display         = 'none';
                        }
                    );
                } else if (salaAtual === 2) {
                    const inimigosNivel2 = inimigos.filter(en => en?.container?.userData?.level === 2);
                    mostrarLevelComplete(
                        {
                            title:      'FINAL DO NÍVEL 2',
                            killsText:  `${inimigosNivel2.filter(en => en && en.state === 'DEAD').length}/${inimigosNivel2.length}`,
                            mode:       'nextLevel',
                            buttonText: 'IR PARA O FOSSO (NÍVEL 3)',
                            onNextLevel: avancarSala,
                            elapsedTime:    relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => { levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display        = 'none';
                            document.getElementById('minimap-container').style.display = 'none';
                            document.getElementById('crosshair').style.display         = 'none';
                        }
                    );
                }
            } else {
                const elevPerto = getElevadorPerto();
                if (elevPerto) elevPerto.userData.isUp = !elevPerto.userData.isUp;
                else alternarPortaProxima();
            }
        }
        return;
    }

    switch (e.code) {
        case 'KeyW':       estadoTeclas.w     = true; break;
        case 'KeyS':       estadoTeclas.s     = true; break;
        case 'KeyA':       estadoTeclas.a     = true; break;
        case 'KeyD':       estadoTeclas.d     = true; break;
        case 'ShiftLeft':  estadoTeclas.shift = true; break;
        case 'ControlLeft':
        case 'ControlRight': estadoTeclas.down = true; break;
        case 'KeyV':
            if (!e.repeat && jogoIniciado) {
                modoViagemAtivo = !modoViagemAtivo;
                if (modoViagemAtivo) { velocidadeVertical = 0; estaNoChao = false; }
                guiParams['Noclip'] = modoViagemAtivo;
                gui.controllersRecursive().find(c => c.property === 'Noclip')?.updateDisplay();
            }
            break;
        case 'KeyM':
            if (!e.repeat && isLocked) {
                camaraAtiva = (camaraAtiva === camara) ? camaraOrtografica : camara;
                const noMapa = (camaraAtiva === camaraOrtografica);
                tetos.forEach(t => t.visible = !noMapa);
                fogPlane.visible = !noMapa;
                luzAmbiente.intensity = noMapa ? 1.5 : 0.2;
                cena.fog = noMapa ? null : nevoeiroOriginal;
                document.getElementById('crosshair').style.display = noMapa ? 'none' : 'block';
            }
            break;
        case 'Digit1': if (jogoIniciado && isLocked) trocarArma(1); break;
        case 'Digit2': if (jogoIniciado && isLocked) trocarArma(2); break;
        case 'Digit3': if (jogoIniciado && isLocked) trocarArma(3); break;
        case 'Digit7': luzAmbiente.visible   = !luzAmbiente.visible;   syncGuiLighting(); break;
        case 'Digit8': luzDirecional.visible = !luzDirecional.visible; syncGuiLighting(); break;
        case 'Digit9':
            luzPonto1.visible = !luzPonto1.visible;
            luzPonto2.visible = !luzPonto2.visible;
            syncGuiLighting();
            break;
        case 'Digit0': {
            const torchesOn = torchLights.length > 0 ? torchLights[0].light.visible : true;
            const novoEstado = !torchesOn;
            torchLights.forEach(t => {
                t.light.visible = novoEstado;
                if (t.flameMesh) t.flameMesh.visible = novoEstado;
                if (t.emberMesh) t.emberMesh.visible = novoEstado;
            });
            guiParams['Tochas'] = novoEstado;
            syncGuiLighting();
            break;
        }
        case 'KeyI':
            if (jogoIniciado) {
                if (isLocked) {
                    isGuiOpen = true;
                    document.exitPointerLock();
                    gui.show();
                } else if (isGuiOpen) {
                    isGuiOpen = false;
                    gui.hide();
                    renderer.domElement.requestPointerLock();
                }
            }
            break;
    }
});

document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') e.preventDefault();
    switch (e.code) {
        case 'KeyW':         estadoTeclas.w     = false; break;
        case 'KeyS':         estadoTeclas.s     = false; break;
        case 'KeyA':         estadoTeclas.a     = false; break;
        case 'KeyD':         estadoTeclas.d     = false; break;
        case 'ShiftLeft':    estadoTeclas.shift = false; break;
        case 'ControlLeft':
        case 'ControlRight': estadoTeclas.down  = false; break;
        case 'Space':        estadoTeclas.up    = false; break;
    }
});

const relogio = new THREE.Clock();

const velocidadeBase    = 12.0;
const aceleracao        = 80.0;
const velocidadeJogador = new THREE.Vector3();

// -------------------------------------------------------------------
// 5. GAME LOOP
// -------------------------------------------------------------------
window.addEventListener('resize', () => {
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();

    const aspetoNovo = window.innerWidth / window.innerHeight;
    camaraOrtografica.left   = -tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.right  =  tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.top    =  tamanhoMapa / 2;
    camaraOrtografica.bottom = -tamanhoMapa / 2;
    camaraOrtografica.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
}, false);

let _fpsFrames   = 0;
let _fpsLastTime = performance.now();

function loop() {
    requestAnimationFrame(loop);

    const delta = Math.min(relogio.getDelta(), 0.05);

    // FPS counter
    _fpsFrames++;
    const _now = performance.now();
    if (_now - _fpsLastTime >= 500) {
        const fps    = Math.round(_fpsFrames * 1000 / (_now - _fpsLastTime));
        const fpsDiv = document.getElementById('fps-counter');
        if (fpsDiv && fpsDiv.style.display !== 'none') {
            fpsDiv.textContent = `FPS: ${fps}`;
            fpsDiv.style.color      = fps >= 50 ? '#33ff33' : fps >= 30 ? '#ffaa00' : '#ff3333';
            fpsDiv.style.textShadow = fps >= 50 ? '0 0 6px rgba(0,255,0,0.5)' : fps >= 30 ? '0 0 6px rgba(255,170,0,0.5)' : '0 0 6px rgba(255,0,0,0.5)';
        }
        _fpsFrames   = 0;
        _fpsLastTime = _now;
    }

    camara.rotation.y = mouseLook.yaw;
    camara.rotation.x = mouseLook.pitch;

    // --- PLAYER MOVEMENT (estilo Quake) ---
    // O movimento segue o modelo de física simplificada do Quake:
    //  • inputDir é calculado a partir das teclas pressionadas no referencial da câmara (yaw only).
    //  • velocidadeJogador é lerped em direção a targetVel com aceleração constante —
    //    isto cria o efeito de atrito: soltar as teclas desacelera suavemente (sem pré-definir
    //    fricção separada, o lerp serve os dois propósitos).
    //  • Colisão resolvida por eixo (X e Z separados): se X colidir, zeramos velocidadeJogador.x
    //    mas mantemos Z, implementando naturalmente "wall sliding".
    //  • O head bobbing é uma sinusoide aplicada ao Y da câmara enquanto o jogador anda no chão.
    //  • Em modo noclip (modoViagemAtivo), ignora gravidade e colisões.
    if (isLocked === true) {
        // Reuse pre-allocated vectors — _tmpVec3A=inputDir, _tmpVec3B=frente, _tmpVec3C=direita
        const inputDir = _tmpVec3A.set(0, 0, 0);
        const frente   = _tmpVec3B;
        camara.getWorldDirection(frente);
        frente.y = 0; // ignorar componente vertical da câmara (evita "voar" ao olhar para cima)
        frente.normalize();
        // Vetor direita = cross(frente, Y) — aponta para a direita relativa à câmara
        const direita = _tmpVec3C.crossVectors(frente, eixoY).normalize();

        if (estadoTeclas.w) inputDir.add(frente);
        if (estadoTeclas.s) inputDir.sub(frente);
        if (estadoTeclas.a) inputDir.sub(direita);
        if (estadoTeclas.d) inputDir.add(direita);
        inputDir.normalize(); // normalizar para que diagonal não seja mais rápida que reto

        if (!modoViagemAtivo) {
            const multiAcel = estadoTeclas.shift ? 1.8 : 1.0;
            // _tmpVec3D = targetVel; copy inputDir first so we don't clobber it before lerp
            const targetVel = _tmpVec3D.copy(inputDir).multiplyScalar(velocidadeBase * multiAcel);
            // lerp com aceleracao*delta/10 — divisor 10 calibra a velocidade de atrito
            velocidadeJogador.lerp(targetVel, aceleracao * delta / 10);

            // reuse _tmpVec3D for movimento (targetVel is no longer needed after the lerp)
            const movimento = _tmpVec3D.copy(velocidadeJogador).multiplyScalar(delta);
            const novoX     = camara.position.x + movimento.x;
            // Resolver colisão eixo X separado de Z → permite deslizar ao longo das paredes
            if (!colideComMundo(novoX, camara.position.z)) camara.position.x = novoX;
            else velocidadeJogador.x = 0;

            const novoZ = camara.position.z + movimento.z;
            if (!colideComMundo(camara.position.x, novoZ)) camara.position.z = novoZ;
            else velocidadeJogador.z = 0;

            // Head bobbing: sinusoide no Y da câmara sincronizada com a velocidade de andar
            if (inputDir.lengthSq() > 0 && estaNoChao) {
                const freq = estadoTeclas.shift ? 12 : 8;  // mais rápido a correr
                const amp  = estadoTeclas.shift ? 0.15 : 0.08;
                camara.position.y += Math.sin(relogio.elapsedTime * freq) * amp * delta * 10;
            }
        } else {
            // Noclip: movimento direto sem aceleração nem colisões
            const multiAcel = estadoTeclas.shift ? 1.8 : 1.0;
            const v         = velocidadeModoViagem * multiAcel;
            camara.position.x += inputDir.x * v * delta;
            camara.position.z += inputDir.z * v * delta;
            if (estadoTeclas.up)   camara.position.y += velocidadeVerticalModoViagem * delta;
            if (estadoTeclas.down) camara.position.y -= velocidadeVerticalModoViagem * delta;
            velocidadeJogador.set(0, 0, 0);
        }
    } else {
        // Pointer lock perdido (ex.: menu aberto) — travar suavemente em vez de parar de golpe
        velocidadeJogador.multiplyScalar(0.9);
    }

    if (!modoViagemAtivo) {
        // Deteção de chão: raio descendente a partir da câmara.
        // Objetos com skipGroundRay (portais, tetos) são excluídos para evitar que o jogador
        // "aterrasse" no tecto ao passar por baixo de uma plataforma.
        _rayDown.set(camara.position, _vecDown);
        const objectsToCheck = colliders.filter(o => o?.userData?.skipGroundRay !== true);
        const intersects     = _rayDown.intersectObjects(objectsToCheck, false);
        // alturaChao = Y do ponto de interseção + 3 u (altura dos olhos acima do chão)
        alturaChao = intersects.length > 0 ? intersects[0].point.y + 3 : 3;

        // Gravidade: integração Euler explícita simples (suficiente para um FPS arcade)
        velocidadeVertical    -= gravidade * delta;
        camara.position.y     += velocidadeVertical * delta;

        // Ao tocar no chão, parar a velocidade vertical e marcar estaNoChao=true
        if (camara.position.y <= alturaChao) {
            camara.position.y  = alturaChao;
            velocidadeVertical = 0;
            estaNoChao         = true;
        }
    }

    // Update player body mesh
    playerMesh.position.copy(camara.position);
    playerMesh.position.y -= 0.8;
    _tmpEuler.setFromQuaternion(camara.quaternion, 'YXZ');
    playerMesh.rotation.y = _tmpEuler.y;

    // --- PICKUPS AND COMBAT ---
    if (jogoIniciado && isLocked) {
        // Weapon recoil lerp
        if (modeloArmaCamera) {
            const speed = weaponRecoilTarget > weaponRecoilCurrent ? 30 : 10;
            weaponRecoilCurrent = THREE.MathUtils.lerp(weaponRecoilCurrent, weaponRecoilTarget, speed * delta);
            modeloArmaCamera.position.z = weaponBaseZ + weaponRecoilCurrent;
        }

        // Animate pickups
        for (const obj of objetosAnimados) {
            if (obj && obj.visible && (obj.userData.active !== false)) {
                obj.rotation.y += 1 * delta;
                if (obj !== ammoRPGModel && obj !== ammoShotgunModel) obj.rotation.x += 0.5 * delta;
            }
        }

        // HUB portal collision + corridor warning
        // Cada portal do hub tem um 'mode' que define o que acontece quando o jogador entra.
        // A colisão é detetada por distância horizontal simples (sem Box3) porque os portais
        // do hub são estáticos e a geometria é suficientemente simples.
        // O "corridor warning" aparece quando o jogador está a 25 u do portal mas ainda
        // fora do raio de colisão (2.5 u), para indicar para onde leva o corredor.
        let approachingPortal = null;
        for (const portal of hubPortals) {
            const dist = Math.hypot(camara.position.x - portal.position.x, camara.position.z - portal.position.z);
            if (dist < 2.5) {
                if (portal.userData.mode === 'story') {
                    carregarMapa('story');
                    atualizarReferenciasPickups();
                    const spawn = layout?.room1 ? new THREE.Vector3(layout.room1.x, 3, layout.room1.z) : new THREE.Vector3(0, 3, 0);
                    camara.position.copy(spawn);
                    camara.rotation.set(0, Math.PI, 0);
                    mouseLook.yaw   = Math.PI;
                    mouseLook.pitch = 0;
                    velocidadeJogador.set(0, 0, 0);
                    salaAtual = 1;
                    document.getElementById('quake-hud').style.display = 'flex';
                    document.getElementById('crosshair').style.display = 'block';
                    jogoIniciado = true;
                    atualizarHUD();
                } else if (portal.userData.mode === 'levelSelect') {
                    const overlay = document.getElementById('level-select-overlay');
                    if (overlay) {
                        levelSelectAtivo = true;
                        overlay.style.display = 'flex';
                        document.exitPointerLock();
                    }
                    camara.position.z -= 5;
                } else if (portal.userData.mode === 'deathmatch') {
                    carregarMapa('deathmatch');
                    const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
                    camara.position.copy(spawn);
                    camara.rotation.set(0, Math.PI, 0);
                    mouseLook.yaw   = Math.PI;
                    mouseLook.pitch = 0;
                    velocidadeJogador.set(0, 0, 0);
                    salaAtual = 3;
                    document.getElementById('quake-hud').style.display = 'flex';
                    document.getElementById('crosshair').style.display = 'block';
                    jogoIniciado = true;
                    atualizarHUD();
                }
            } else if (dist < 25 && portal.position.z > camara.position.z && Math.abs(camara.position.x - portal.position.x) < 10) {
                approachingPortal = portal;
            }
        }
        mostrarAvisoCorredo(approachingPortal);

        // Pickup: weapon
        if (weaponPickupModel && weaponPickupModel.visible) {
            if (distanciaHorizontal(camara.position, weaponPickupModel.position) < 2.6) {
                weaponPickupModel.visible = false;
                trocarArma(2);
            }
        }

        // Pickup: RPG ammo
        if (ammoRPGModel) {
            if (!ammoRPGModel.userData.active) {
                ammoRPGRespawnTimer -= delta;
                if (ammoRPGRespawnTimer <= 0) { ammoRPGModel.userData.active = true; ammoRPGModel.visible = true; }
            } else if (distanciaHorizontal(camara.position, ammoRPGModel.position) < 2.6) {
                municaoRPG += 5;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                ammoRPGModel.userData.active = false;
                ammoRPGRespawnTimer          = AMMO_RESPAWN_TIME;
                ammoRPGModel.visible         = false;
            }
        }

        // Pickup: shotgun ammo
        if (ammoShotgunModel) {
            if (!ammoShotgunModel.userData.active) {
                ammoShotgunRespawnTimer -= delta;
                if (ammoShotgunRespawnTimer <= 0) { ammoShotgunModel.userData.active = true; ammoShotgunModel.visible = true; }
            } else if (distanciaHorizontal(camara.position, ammoShotgunModel.position) < 2.6) {
                municaoShotgun += 15;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                ammoShotgunModel.userData.active = false;
                ammoShotgunRespawnTimer          = AMMO_RESPAWN_TIME;
                ammoShotgunModel.visible         = false;
            }
        }

        // Pickup: extra ammo (pickups do mundo + drops de inimigos mortos)
        // Pickups com isDrop:true são de uso único — removidos da cena após apanhar.
        // Pickups fixos (isDrop:false) reaparecem após AMMO_RESPAWN_TIME segundos.
        // O filtro por 'level' evita apanhar pickups de outros níveis que estejam
        // invisíveis mas ainda na cena (o array extraAmmoPickups é global e persistente).
        for (const p of extraAmmoPickups) {
            if (!p || !p.userData || p.userData.isExtraPickup !== true) continue;
            if (!p.userData.isDrop && p.userData.level !== undefined && p.userData.level !== salaAtual) continue;
            if (!p.userData.active) {
                if (p.userData.isDrop) continue; // drops não reaparecem
                p.userData.respawnTimer -= delta;
                if (p.userData.respawnTimer <= 0) { p.userData.active = true; p.visible = true; }
                continue;
            }
            if (distanciaHorizontal(camara.position, p.position) < 2.6) {
                if (p.userData.pickupType === 'shotgun') municaoShotgun += 15;
                else                                      municaoRPG     += 5;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                p.userData.active = false;
                p.visible         = false;
                // Drops eliminados permanentemente; pickups fixos reiniciam timer de respawn
                if (p.userData.isDrop) { p.userData.isExtraPickup = false; cena.remove(p); }
                else                    p.userData.respawnTimer = AMMO_RESPAWN_TIME;
            }
        }

        // Pickup: medkits
        for (let i = medkitsNoChao.length - 1; i >= 0; i--) {
            const mk = medkitsNoChao[i];
            if (!mk) { medkitsNoChao.splice(i, 1); continue; }
            if (distanciaHorizontal(camara.position, mk.position) < 2.2) {
                playerHP = Math.min(100, playerHP + MEDKIT_HEAL);
                atualizarHUD();
                cena.remove(mk);
                medkitsNoChao.splice(i, 1);
            }
        }

        // Combat: update projectiles, explosions, particles
        combat.atualizarProjeteis(delta);
        combat.atualizarExplosoes(delta);
        combat.atualizarParticulas(delta);
    }

    // Door animation
    for (const porta of portas) {
        const targetY = porta.userData.isOpen ? porta.userData.openY : porta.userData.closedY;
        porta.position.y = THREE.MathUtils.damp(porta.position.y, targetY, porta.userData.animSpeed, delta);
    }

    // Elevator animation
    for (const elev of elevadores) {
        const targetY = elev.userData.isUp ? elev.userData.topY : elev.userData.groundY;
        elev.position.y = THREE.MathUtils.damp(elev.position.y, targetY, elev.userData.animSpeed, delta);
    }

    // Interaction hints
    const portalPerto = isLocked ? getPortalPerto() : null;
    const portaPerto  = (!portalPerto && isLocked) ? getPortaPerto() : null;
    const elevPerto   = (!portalPerto && !portaPerto && isLocked) ? getElevadorPerto() : null;
    const alvo        = portalPerto || portaPerto || elevPerto;

    dicaInteracao.style.display = alvo ? 'block' : 'none';
    if (alvo) {
        if (portalPerto) {
            dicaInteracao.textContent = salaAtual === 1
                ? 'Prime E para ir para o Nível 2'
                : 'Prime E para descer ao fosso (Nível 3)';
        } else if (elevPerto) {
            dicaInteracao.textContent = elevPerto.userData.isUp ? 'Prime E para descer o elevador' : 'Prime E para subir o elevador';
        } else if (portaPerto.userData.doorType === 'story') {
            dicaInteracao.textContent = 'Prime E para jogar Modo História';
        } else if (portaPerto.userData.doorType === 'levelSelect') {
            dicaInteracao.textContent = 'Prime E para Seleção de Nível';
        } else if (portaPerto.userData.doorType === 'deathmatch') {
            dicaInteracao.textContent = 'Prime E para Deathmatch';
        } else {
            dicaInteracao.textContent = 'Prime E para abrir/fechar porta';
        }
    }

    // Mixer (animation)
    if (jogoIniciado && isLocked && mixer) mixer.update(delta);

    // Torch flickering
    const t = relogio.elapsedTime;
    for (const torch of torchLights) {
        const flicker = 0.7 + 0.3 * Math.sin(t * 7.3 + torch.light.position.x)
            + 0.15 * Math.sin(t * 13.1 + torch.light.position.z)
            + 0.05 * Math.sin(t * 23.7);
        torch.light.intensity = torch.baseIntensity * flicker;
        if (torch.flameMesh) {
            torch.flameMesh.scale.y = 0.85 + 0.3 * Math.sin(t * 11.0 + torch.light.position.x);
            torch.flameMesh.scale.x = 0.9  + 0.1 * Math.sin(t * 9.0);
        }
        if (torch.emberMesh && torch.emberMesh.material) {
            torch.emberMesh.material.emissiveIntensity = 1.5 + 0.8 * Math.sin(t * 8.5 + torch.light.position.z);
        }
    }

    // --- DEATHMATCH MANAGER UPDATE ---
    if (jogoIniciado && isLocked && salaAtual === 3 && deathmatchManager) {
        deathmatchManager.update(delta);
    }

    // --- ENEMY AI ---
    if (jogoIniciado && isLocked) {
        // Deathmatch enemies — actualizados pelo DeathmatchManager array
        if (salaAtual === 3 && deathmatchManager) {
            for (const inimigo of deathmatchManager.enemies) {
                const result = inimigo.update(delta, camara.position, colliderBoxes, deathmatchManager.enemies);
                if (typeof result === 'number' && result > 0) {
                    levarDano(result);
                } else if (typeof result === 'object' && result.type === 'shoot') {
                    const origin = new THREE.Vector3(
                        inimigo.container.position.x,
                        inimigo.container.position.y + (inimigo.colliderOffsetY || 1.0),
                        inimigo.container.position.z
                    );
                    const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                    const dir    = new THREE.Vector3().subVectors(target, origin).normalize();

                    const geom     = new THREE.DodecahedronGeometry(0.35, 0);
                    const mat      = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
                    const fireball = new THREE.Mesh(geom, mat);
                    fireball.position.copy(origin);
                    cena.add(fireball);

                    combat.projeteis.push({
                        mesh:     fireball,
                        velocity: dir.multiplyScalar(12),
                        lifetime: 5.0,
                        type:     'enemy_fireball',
                        damage:   result.damage,
                    });
                }
            }
        }

        for (const inimigo of inimigos) {
            if ((inimigo?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
            const result = inimigo.update(delta, camara.position, colliderBoxes, inimigos);
            if (typeof result === 'number' && result > 0) {
                levarDano(result);
            } else if (typeof result === 'object' && result.type === 'shoot') {
                const origin = new THREE.Vector3(
                    inimigo.container.position.x,
                    inimigo.container.position.y + (inimigo.colliderOffsetY || 1.0),
                    inimigo.container.position.z
                );
                const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                const dir    = new THREE.Vector3().subVectors(target, origin).normalize();

                const geom     = new THREE.DodecahedronGeometry(0.35, 0);
                const mat      = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
                const fireball = new THREE.Mesh(geom, mat);
                fireball.position.copy(origin);
                cena.add(fireball);

                combat.projeteis.push({
                    mesh:     fireball,
                    velocity: dir.multiplyScalar(12),
                    lifetime: 5.0,
                    type:     'enemy_fireball',
                    damage:   result.damage,
                });
            }
        }

        // ── Mini-Tanques — update IA + animação procedural ────────────────────
        if (salaAtual === 2) {
            for (const tank of tankEnemies) {
                if (tank.state === 'DEAD' && !tank.container.visible) continue;
                // Passa todos os inimigos do nível (tank incluído) para separação
                const allLevel2 = [
                    ...inimigos.filter(e => e?.container?.userData?.level === 2),
                    ...tankEnemies,
                ];
                const result = tank.update(delta, camara.position, colliderBoxes, allLevel2);
                if (typeof result === 'number' && result > 0) {
                    levarDano(result);
                } else if (typeof result === 'object' && result.type === 'shoot') {
                    // Projétil de canhão: nasce na ponta do bocal real
                    const origin = tank.getMuzzleWorldPosition();
                    const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                    const dir    = new THREE.Vector3().subVectors(target, origin).normalize();

                    // Esfera laranja grande e mais rápida
                    const geom       = new THREE.SphereGeometry(0.45, 10, 10);
                    const mat        = new THREE.MeshBasicMaterial({ color: 0xff6600 });
                    const cannonball = new THREE.Mesh(geom, mat);
                    cannonball.position.copy(origin);
                    cena.add(cannonball);

                    combat.projeteis.push({
                        mesh:     cannonball,
                        velocity: dir.multiplyScalar(16),
                        lifetime: 6.0,
                        type:     'cannonball',
                        damage:   result.damage,
                    });
                }

                // Drop de RPG ammo quando o tanque morre
                if (tank.state === 'DEAD' && !tank.container.userData._dropDone) {
                    tank.container.userData._dropDone = true;
                    onEnemyKilled(tank, 2); // weaponKilled=2 → drop de RPG ammo
                }
            }
        }
    }

    // --- BOSS AI ---
    // Sequência de abertura/fecho da arena do boss (chamada uma única vez por encontro):
    //
    //  Fase 1 — Aproximação:
    //    Quando o jogador está no 2º andar (camara.y > 6) e a menos de 7 u da porta,
    //    a porta abre automaticamente e o timer bossArenaClosingTimer arranca a 2.5 s.
    //    O aviso de boss aparece no ecrã (apenas uma vez via bossArenaMessageShown).
    //
    //  Fase 2 — Fecho automático:
    //    Após 2.5 s a porta fecha e fica trancada (locked=true). Isso garante que o
    //    jogador não pode fugir sem matar o boss.
    //
    //  Fase 3 — Ativação do boss:
    //    Quando o jogador entra no interior da arena (distância ao arenaCenter < 18 u),
    //    o boss torna-se visível e ativo, os arenaBounds são definidos (para o boss
    //    não sair da arena via perseguição), e a porta é definitivamente trancada.
    if (jogoIniciado && isLocked && boss && boss.state !== 'DEAD') {
        // Fase 1: Abrir a porta quando o jogador se aproxima (só no 2º andar, y > 6)
        if (bossDoorRef && !bossDoorRef.userData.isOpen && !bossDoorRef.userData.locked && camara.position.y > 6) {
            bossDoorRef.getWorldPosition(_tmpVec3A); // reuse pre-alloc — no heap alloc per frame
            if (camara.position.distanceTo(_tmpVec3A) < 7) {
                bossDoorRef.userData.isOpen   = true;
                bossArenaClosingTimer         = 2.5; // segundos até a porta fechar automaticamente
                if (!bossArenaMessageShown) {
                    bossArenaMessageShown = true;
                    showBossMessage('⚠ PREPARE-TE PARA O BOSS! ⚠', 3.5);
                }
            }
        }

        // Fase 2: Fechar e trancar a porta após o timer expirar
        if (bossArenaClosingTimer > 0) {
            bossArenaClosingTimer -= delta;
            if (bossArenaClosingTimer <= 0) {
                if (bossDoorRef) { bossDoorRef.userData.isOpen = false; bossDoorRef.userData.locked = true; }
            }
        }

        // Fase 3: Ativar o boss quando o jogador entra na arena
        if (!boss.isActive && bossArenaMessageShown) {
            const arenaCenter = bossDoorRef?.userData.arenaCenter;
            if (arenaCenter && camara.position.distanceTo(arenaCenter) < 18) {
                boss.isActive             = true;
                boss.container.visible    = true;
                if (bossSpawnPos) {
                    // Definir limites da arena — impede o boss de sair da sala (noclip exploit)
                    boss.arenaBounds = {
                        minX: bossSpawnPos.x - 16, maxX: bossSpawnPos.x + 16,
                        minZ: bossSpawnPos.z - 16, maxZ: bossSpawnPos.z + 16,
                    };
                }
                if (bossDoorRef) {
                    bossDoorRef.userData.isOpen  = false;
                    bossDoorRef.userData.locked  = true;  // trancada definitivamente até o boss morrer
                    bossArenaClosingTimer        = -1;     // cancelar qualquer timer pendente
                }
                showBossMessage('⚠ NÃO HÁ SAÍDA — MATA O BOSS! ⚠', 3.0);
            }
        }

        const bossResult = boss.update(delta, camara.position, colliderBoxes);
        if (bossResult) {
            if (bossResult.type === 'melee') {
                // Shockwave melee do boss — arco frontal de 130° (PI*0.72 rad) e raio 5.5 u.
                // O dano só é aplicado se o jogador estiver dentro do arco:
                //   1. Calcular ângulo entre o vetor boss→jogador e o vetor forward do boss.
                //   2. Se o ângulo for menor que metade do arco, o jogador está na zona de impacto.
                // Este é um "sector check" puro sem raycasting (sem verificação de paredes).
                const swRaio   = 5.5;
                const swArcRad = Math.PI * 0.72; // ~130° de arco frontal
                const bossYaw  = boss.container.rotation.y;

                // VFX: círculo laranja no chão que anima com o sistema de explosões
                const swGeom = new THREE.CircleGeometry(swRaio, 20, -swArcRad / 2, swArcRad);
                const swMat  = new THREE.MeshBasicMaterial({ color: 0xff4400, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
                const sw     = new THREE.Mesh(swGeom, swMat);
                sw.position.set(boss.container.position.x, boss.floorY + 0.12, boss.container.position.z);
                sw.rotation.x = -Math.PI / 2;
                sw.rotation.z = -bossYaw; // alinhar o arco com a direção do boss
                cena.add(sw);
                combat.explosioes.push({ mesh: sw, scale: 0.15, maxScale: 1.0, lifetime: 0.45, totalLifetime: 0.45 });

                const distPlayerBoss = Math.hypot(
                    camara.position.x - boss.container.position.x,
                    camara.position.z - boss.container.position.z
                );
                if (distPlayerBoss <= swRaio) {
                    // Sector check: produto escalar entre forward do boss e vetor boss→jogador
                    // Reuse pre-allocated vectors for sector check — no heap alloc per frame
                    const toPlayer = _tmpVec3A.set(
                        camara.position.x - boss.container.position.x,
                        0,
                        camara.position.z - boss.container.position.z
                    ).normalize();
                    _tmpEuler.set(0, boss.container.rotation.y, 0);
                    const bossForward = _tmpVec3B.set(0, 0, 1).applyEuler(_tmpEuler);
                    const dot   = bossForward.dot(toPlayer);
                    const angle = Math.acos(THREE.MathUtils.clamp(dot, -1, 1));
                    if (angle <= swArcRad / 2) levarDano(bossResult.damage);
                }
            } else if (bossResult.type === 'projectile') {
                const origin = new THREE.Vector3(
                    boss.container.position.x,
                    boss.container.position.y + boss.colliderOffsetY,
                    boss.container.position.z
                );
                const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                const dir    = new THREE.Vector3().subVectors(target, origin).normalize();
                const geom   = new THREE.DodecahedronGeometry(0.5, 0);
                const mat    = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
                const fb     = new THREE.Mesh(geom, mat);
                fb.position.copy(origin);
                cena.add(fb);
                combat.projeteis.push({ mesh: fb, velocity: dir.multiplyScalar(14), lifetime: 4.0, type: 'enemy_fireball', damage: bossResult.damage });
            }
        }
    } else if (jogoIniciado && boss) {
        if (boss.mixer) boss.mixer.update(delta);
    }

    // Boss HP bar update
    if (boss && boss.isActive) {
        updateBossHpBar(boss.health, boss.maxHealth, boss.isActive, boss.state === 'DEAD');
    } else {
        bossHpBar.style.display = 'none';
    }

    // --- MINIMAP CAMERA FOLLOW + FOG OF WAR ---
    // A câmara ortográfica segue o jogador no plano XZ (apenas posição, não rotação).
    // O fog-of-war é revelado frame a frame: convertemos a posição do jogador em
    // coordenadas do canvas (px, py) e apagamos (destination-out) pixels nessa área
    // com um gradiente radial para criar um "efeito de lanterna" suave.
    if (jogoIniciado) {
        camaraOrtografica.position.x = camara.position.x;
        camaraOrtografica.position.z = camara.position.z;
        camaraOrtografica.lookAt(camara.position.x, 0, camara.position.z);

        // Converter posição mundo → coordenadas pixel do canvas do fog
        const px = Math.floor((camara.position.x + fogSize / 2) / fogSize * fogRes);
        const py = Math.floor((camara.position.z + fogSize / 2) / fogSize * fogRes);

        if (fogCtx) {
            // 'destination-out' apaga os pixels existentes no canvas onde o gradiente é opaco
            fogCtx.globalCompositeOperation = 'destination-out';
            const raioFog = 35; // raio de visão revelada em píxeis do canvas
            const gradient = fogCtx.createRadialGradient(px, py, 0, px, py, raioFog);
            gradient.addColorStop(0,   'rgba(0, 0, 0, 1)');   // centro: totalmente revelado
            gradient.addColorStop(0.6, 'rgba(0, 0, 0, 0.5)'); // zona intermédia: semitransparente
            gradient.addColorStop(1,   'rgba(0, 0, 0, 0)');   // borda: não apaga nada
            fogCtx.fillStyle = gradient;
            fogCtx.beginPath();
            fogCtx.arc(px, py, raioFog, 0, Math.PI * 2);
            fogCtx.fill();
            fogCtx.globalCompositeOperation = 'source-over'; // repor modo normal
            fogTexture.needsUpdate = true; // forçar upload da textura ao GPU
        }
    }

    // --- MAIN RENDER ---
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    renderer.render(cena, camaraAtiva);

    // --- MINIMAP RENDER (canto superior direito) ---
    // O minimap é renderizado na mesma canvas do renderer principal usando scissor/viewport.
    // Antes de renderizar, desativamos a neblina e aumentamos a luz ambiente para que
    // o minimap fique sempre iluminado (independentemente das configurações de cena).
    // Após o render, restauramos os valores para a câmara principal.
    if (jogoIniciado) {
        const mmSize = 180;
        const mmX    = window.innerWidth - mmSize - 16;
        const mmY    = 16;

        // Guardar estado de iluminação/neblina da cena principal
        const fogAntes = cena.fog;
        const ambAntes = luzAmbiente.intensity;
        cena.fog              = null;  // sem neblina no minimap — toda a área visível
        luzAmbiente.intensity = 1.5;   // iluminação plena para boa leitura

        // Render do minimap em sub-janela (scissor = área de clip, viewport = área de desenho)
        renderer.setScissorTest(true);
        renderer.setScissor(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.setViewport(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.render(cena, camaraOrtografica);
        renderer.setScissorTest(false);

        // Restaurar estado para o próximo frame da câmara principal
        cena.fog              = fogAntes;
        luzAmbiente.intensity = ambAntes;
        renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    }
}

loop();
