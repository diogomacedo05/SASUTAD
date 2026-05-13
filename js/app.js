import * as THREE from 'three';
import { FBXLoader } from 'FBXLoader';
import { GLTFLoader } from 'GLTFLoader';

// world.js removido — os mapas são geridos exclusivamente pelo WorldManager (worldManager.js)
import { WorldManager } from './worldManager.js';
import { Enemy } from './enemy.js';
import { Boss } from './boss.js';

// -------------------------------------------------------------------
// 1. INICIALIZAÇÃO DA CENA, CÂMARA E RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000); // Fundo preto

// O "nevoeiro" ajuda com o feeling Retro e esconde limitações da BoxGeometry
const nevoeiroOriginal = new THREE.FogExp2(0x000000, 0.02);
cena.fog = nevoeiroOriginal;

const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.01, 1000);
camara.position.set(-150, 6, -17); // Spawn nas escadas mais compridas do novo Hub

// Importante: tudo o que for `camara.add(...)` (ex.: arma 1ª pessoa)
// só é renderizado se a câmara fizer parte do grafo da cena.
cena.add(camara);

// --- MODELO FÍSICO DO JOGADOR ("FEIJÃO") ---
const playerGeo = new THREE.CapsuleGeometry(0.7, 1.4, 4, 12);
const playerMat = new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.8 });
const playerMesh = new THREE.Mesh(playerGeo, playerMat);
playerMesh.castShadow = true;
playerMesh.receiveShadow = true;
// A câmara não pode estar perfeitamente no centro do modelo, caso contrário vemos as paredes do feijão por dentro.
// Se o material fosse transparente não havia problema, mas assim vamos garantir que a câmara fica ligeiramente à frente ou cortamos a renderização dupla do feijão.
// Neste caso, a melhor solução é usar raycaster / ou deixá-lo visível para sombras mas invisível para a câmara (castShadow = true mas visible só no raycaster? Não, para third person precisas de visible).
// Vamos só atualizar a posição dele abaixo da câmara depois.
cena.add(playerMesh);

// --- CÂMARA ORTOGRÁFICA (Tarefa T5 - Mapa Superior) ---
const tamanhoMapa = 60; // Área visível do mapa
const aspeto = window.innerWidth / window.innerHeight;
const camaraOrtografica = new THREE.OrthographicCamera(
    -tamanhoMapa * aspeto / 2, tamanhoMapa * aspeto / 2,
    tamanhoMapa / 2, -tamanhoMapa / 2,
    1, 1000
);
camaraOrtografica.position.set(0, 50, 20); // Posicionada no topo
camaraOrtografica.lookAt(0, 0, 20);
// Para vista top-down estável (evita roll estranho quando a câmara olha quase “para baixo”)
camaraOrtografica.up.set(0, 0, -1);

let camaraAtiva = camara; // Começamos com a Perspetiva

// --- FOG OF WAR (Minimapa) ---
const fogSize = 400; // Área grande para cobrir a maioria dos níveis
const fogRes = 1024; // Resolução do nevoeiro
const fogCanvas = document.createElement('canvas');
fogCanvas.width = fogRes;
fogCanvas.height = fogRes;
const fogCtx = fogCanvas.getContext('2d');
fogCtx.fillStyle = 'black';
fogCtx.fillRect(0, 0, fogRes, fogRes);

const fogTexture = new THREE.Texture(fogCanvas);
fogTexture.needsUpdate = true;
fogTexture.magFilter = THREE.LinearFilter;
fogTexture.minFilter = THREE.LinearFilter;

const fogMat = new THREE.MeshBasicMaterial({
    map: fogTexture,
    transparent: true,
    opacity: 0.98,
    depthWrite: false
});
const fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(fogSize, fogSize), fogMat);
fogPlane.rotation.x = -Math.PI / 2;
fogPlane.position.y = 8; // Acima dos tetos (y=7) mas abaixo da câmara minimapa (y=50)
fogPlane.layers.set(1); // Apenas visível na layer 1
camaraOrtografica.layers.enable(1); // A câmara do minimapa vê a layer 0 (default) e a layer 1 (fog)
cena.add(fogPlane);

function resetFogOfWar() {
    if (fogCtx) {
        fogCtx.globalCompositeOperation = 'source-over';
        fogCtx.fillStyle = 'black';
        fogCtx.fillRect(0, 0, fogRes, fogRes);
        fogTexture.needsUpdate = true;
    }
}

// ---------------------------------------------------------------
// PROGRESSÃO POR SALAS / PORTAL
// ---------------------------------------------------------------
let salaAtual = 0; // 0 = HUB, 1 = Nível 1, 2 = Nível 2, 3 = Deathmatch
let portalInstance = null;
let portalUnlocked = false;

// Valores por defeito; são sincronizados com o layout retornado por carregarMapa() via WorldManager
let sala1Spawn = new THREE.Vector3(0, 3, 0);
let sala2Spawn = new THREE.Vector3(0, 3, 45); // Sala 2 original (onde ficam os inimigos do nível 1)
let level2Spawn = new THREE.Vector3(140, 3, 0);
let hubSpawn = new THREE.Vector3(-150, 3, 0);
let portalPosSala1 = new THREE.Vector3(0, 0, 50);

// PERSONAGEM REMOVIDO TEMPORARIAMENTE A PEDIDO DO UTILIZADOR
let personagem = null;
let mixer = null;

const gltfLoader = new GLTFLoader();
const renderer = new THREE.WebGLRenderer({ antialias: true }); // antialias ligado novamente
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true; // Sombras reativadas
document.body.appendChild(renderer.domElement);
// Enquanto o menu está visível, o canvas não deve bloquear os cliques nos botões
renderer.domElement.style.position = 'absolute';
renderer.domElement.style.top = '0';
renderer.domElement.style.left = '0';
renderer.domElement.style.pointerEvents = 'none';

// -------------------------------------------------------------------
// 1.1 SISTEMA DE ÁUDIO
// -------------------------------------------------------------------
const listener = new THREE.AudioListener();
camara.add(listener);
const audioLoader = new THREE.AudioLoader();

// Helper para carregar sons de forma simples
function carregarSom(caminho, loop = false, volume = 1.0) {
    const som = new THREE.Audio(listener);
    audioLoader.load(caminho, (buf) => {
        som.setBuffer(buf);
        som.setLoop(loop);
        som.setVolume(volume);
    }, undefined, (err) => console.warn('Erro ao carregar som:', caminho, err));
    return som;
}

// --- MÚSICA DO MENU (só toca no menu inicial) ---
const musicaMenu = carregarSom('./Sounds/musicamenuinicial.mp3', true, 0.5);

// --- SONS DE JOGO ---
const somTiroRPG = carregarSom('./Sounds/firerpg2.wav', false, 0.7);
const somAmmo = carregarSom('./Sounds/pickammo.wav', false, 0.9);
const somMorte = carregarSom('./Sounds/deathenmies.wav', false, 0.8);
const somTiroShotgun = carregarSom('./Sounds/shotgunsound.wav', false, 0.7);
const somReload = carregarSom('./Sounds/reloadshotgun.wav', false, 0.6);

// -------------------------------------------------------------------
// 2. CONSTRUÇÃO DO MUNDO (Tarefa T2) - Dinâmico via WorldManager
// -------------------------------------------------------------------
let objetosAnimados = [];
let colliders = [];
let portas = [];
let elevadores = [];
let tetos = [];
let boss = null;
let bossDoorRef = null;
let bossSpawnPos = null;
let bossModelGLTF = null;  // cache do modelo carregado
let bossArenaMessageShown = false;
let torchLights = [];
let layout = null;
const groundColliders = [];
const colliderBoxes = [];
let hubPortals = [];

const worldManager = new WorldManager(cena);

function carregarMapa(mapId) {
    worldManager.unload();
    resetFogOfWar(); // Repor o nevoeiro sempre que muda de nível

    // Limpar arrays para evitar colisões com mapas antigos
    objetosAnimados.length = 0;
    colliders.length = 0;
    portas.length = 0;
    elevadores.length = 0;
    tetos.length = 0;
    bossDoorRef = null;
    bossSpawnPos = null;
    bossArenaMessageShown = false;
    if (boss) { cena.remove(boss.container); boss = null; }
    torchLights.length = 0;
    colliderBoxes.length = 0;

    const data = worldManager.load(mapId);
    if (!data) return;

    if (data.objetosAnimados) objetosAnimados.push(...data.objetosAnimados);
    if (data.colliders) colliders.push(...data.colliders);
    if (data.portas) portas.push(...data.portas);
    if (data.elevadores) elevadores.push(...data.elevadores);
    if (data.tetos) tetos.push(...data.tetos);
    if (data.bossDoor)   bossDoorRef  = data.bossDoor;
    if (data.bossSpawn)  bossSpawnPos = data.bossSpawn;

    // Spawnar boss se o mapa tiver arena (modo história)
    if (data.bossSpawn) {
        const sp = data.bossSpawn;
        boss = new Boss(sp.x, sp.y, sp.z, cena);
        boss.floorY = sp.y;  // Y do chão da arena — usado para ancorar o Boss
        boss.container.visible = false; // Escondido até a porta abrir
        if (bossModelGLTF) boss.setModel(bossModelGLTF);
    }
    if (data.torchLights) torchLights.push(...data.torchLights);
    if (data.layout) layout = data.layout;

    if (typeof portalCollider !== 'undefined') {
        colliders.push(portalCollider);
    }

    if (typeof hubPortals !== 'undefined') {
        for (const hp of hubPortals) {
            hp.visible = (mapId === 'hub');
        }
    }
}

const portalCollider = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ visible: false })
);
portalCollider.visible = false;
portalCollider.position.set(9999, -9999, 9999);
portalCollider.userData = {
    isPortalCollider: true,
    active: false,
    skipGroundRay: true,
};
cena.add(portalCollider);
colliders.push(portalCollider);

// Agora que todas as variáveis globais estão declaradas, carrega apenas o HUB no arranque do jogo
carregarMapa('hub');

function atualizarPortalColliderFromPortal() {
    if (!portalInstance) return;
    portalInstance.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(portalInstance);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Como o nosso sistema usa AABB, mantemos o colisor “parede” com pouca espessura.
    const depth = Math.max(0.4, Math.min(1.0, size.z * 0.35));

    if (portalCollider.geometry) portalCollider.geometry.dispose();
    portalCollider.geometry = new THREE.BoxGeometry(size.x, size.y, depth);
    portalCollider.position.copy(center);
    portalCollider.rotation.set(0, portalInstance.rotation.y, 0);
    portalCollider.updateMatrixWorld(true);
}

// Sincronizar spawns/portal com o layout real do mundo
if (layout) {
    if (layout.room1) {
        sala1Spawn.set(layout.room1.x, 3, layout.room1.z);
    }
    if (layout.room2) {
        // Sala 2 original: centro da sala (onde os inimigos do nível 1 estavam antes)
        sala2Spawn.set(layout.room2.x, 3, layout.room2.z);
        // Portal aparece dentro da Sala 2, perto da parede de fundo
        portalPosSala1.set(layout.room2.x, 0, layout.room2.z + layout.room2.d / 2 - 2.5);
    }
    if (layout.level2) {
        // Spawn no nível 2 (bloco separado)
        level2Spawn.set(layout.level2.x, 3, layout.level2.z);
    }
    if (layout.hub) {
        hubSpawn.set(layout.hub.x, 3, layout.hub.z);
    }
}




// --- PORTAL (progressão por salas) ---
gltfLoader.load('./ObjetosExportados/portal.glb', (gltf) => {
    portalInstance = gltf.scene;
    portalInstance.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });

    // Escalar o portal para ficar com ~altura de sala (evita ficar gigante e parecer "no meio")
    portalInstance.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(portalInstance);
    const size = box.getSize(new THREE.Vector3());
    const targetH = (layout?.roomHeight ?? 7) * 0.9;
    const s = (size.y > 0.0001) ? (targetH / size.y) : 1.0;
    portalInstance.scale.setScalar(THREE.MathUtils.clamp(s, 0.05, 6.0));

    portalInstance.position.copy(portalPosSala1);
    portalInstance.rotation.y = Math.PI; // virar para o jogador vindo da Sala 1
    colocarNoChaoPorBBox(portalInstance);

    // Importante: guardar o Y correto (senão no unlock/reset voltava a y=0 e ficava enterrado)
    portalPosSala1.y = portalInstance.position.y;

    // Preparar colisor (parede), mas mantê-lo desativado até ao unlock.
    atualizarPortalColliderFromPortal();
    portalCollider.userData.active = false;

    portalInstance.userData = {
        isPortal: true,
        interactDistance: 3.0,
    };

    // Começa escondido — só aparece quando a condição da Sala 1 for cumprida.
    portalInstance.visible = false;
    cena.add(portalInstance);

    // Criar portais do HUB
    if (layout && layout.hub) {
        const hx = layout.hub.x;
        // z real do centro da sala era 0. Corredores terminam perto de z = 41 (hubD/2 = 25, hcD = 16)
        const portalZ = 40;

        const p1 = portalInstance.clone();
        p1.position.set(hx - 23, portalInstance.position.y, portalZ);
        p1.visible = true;
        p1.userData = { isHubPortal: true, mode: 'levelSelect' };
        cena.add(p1);
        hubPortals.push(p1);

        const p2 = portalInstance.clone();
        p2.position.set(hx, portalInstance.position.y, portalZ);
        p2.visible = true;
        p2.userData = { isHubPortal: true, mode: 'story' };
        cena.add(p2);
        hubPortals.push(p2);

        const p3 = portalInstance.clone();
        p3.position.set(hx + 23, portalInstance.position.y, portalZ);
        p3.visible = true;
        p3.userData = { isHubPortal: true, mode: 'deathmatch' };
        cena.add(p3);
        hubPortals.push(p3);
    }

    console.log('Portal carregado e portais do hub criados!');
}, undefined, (err) => {
    console.warn('Erro ao carregar portal.glb:', err);
});

const jogadorRaio = 0.3;
const eixoY = new THREE.Vector3(0, 1, 0);
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

// Raycaster pré-alocado para deteção de chão
const _rayDown = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 100);
const _vecDown = new THREE.Vector3(0, -1, 0);

// --- INIMIGOS ---
// Nível 1: manter como antes -> inimigos na Sala 2 original
// Nível 2: 5 inimigos no bloco separado
const inimigos = [
    // Inimigos do nível 1 — Sala 2 (primeiros guardas)
    new Enemy(0, 0, 45, cena, 1, 4.0),
    new Enemy(4, 0, 45, cena, 2, 7.0),

    // Inimigos do nível 1 — Salinha do elevador (guardam o acesso ao 2º andar)
    // room3X=0, room3Z≈134; elevZ≈136
    new Enemy(-4, 0, 129, cena, 1, 4.5),
    new Enemy(4, 0, 133, cena, 3, 0),

    // Inimigos do nível 2 (bloco separado)
    new Enemy(level2Spawn.x - 18, 0, level2Spawn.z - 10, cena, 3, 4.2),
    new Enemy(level2Spawn.x + 18, 0, level2Spawn.z - 10, cena, 1, 4.4),
    new Enemy(level2Spawn.x - 10, 0, level2Spawn.z + 14, cena, 2, 7.0),
    new Enemy(level2Spawn.x + 10, 0, level2Spawn.z + 14, cena, 3, 7.2),
    new Enemy(level2Spawn.x, 0, level2Spawn.z + 24, cena, 1, 4.8),

    // Inimigos do Deathmatch (world_deathmatch.js: arena centrada em x=0, z=0)
    new Enemy(-15, 0, -15, cena, 3, 5.0),
    new Enemy(15, 0, -15, cena, 2, 6.0),
    new Enemy(0, 0, 15, cena, 1, 5.5),
    new Enemy(-10, 0, 10, cena, 3, 7.0),
    new Enemy(10, 0, 10, cena, 1, 5.2),
];

// Marcar nível de cada inimigo
// Índices: 0-3 = Nível 1 (Sala 2 + Salinha), 4-8 = Nível 2 (bloco separado), 9-13 = Nível 3 (Deathmatch)
for (let i = 0; i < inimigos.length; i += 1) {
    const inimigo = inimigos[i];
    if (i < 4) inimigo.container.userData.level = 1;
    else if (i < 9) inimigo.container.userData.level = 2;
    else inimigo.container.userData.level = 3; // Deathmatch
}

// Inimigos de níveis superiores começam escondidos
for (const ini of inimigos) {
    if (ini?.container?.userData?.level > 1) {
        ini.container.visible = false;
        ini.state = 'DEAD';
    }
}

// --- CARREGAR O MODELO DOS INIMIGOS (MUTANT GRUNT .GLB) ---
gltfLoader.load('./Models/mutant_grunt.glb', (gltf) => {
    gltf.scene.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });

    // Atribuir o modelo a todos os inimigos
    inimigos.forEach(inimigo => {
        inimigo.setModel(gltf);
    });

    console.log("Modelos Grunt atribuídos aos dois tipos de inimigos!");
});

// --- CARREGAR O MODELO DO BOSS ---
gltfLoader.load('./Models/skeleton_-_low_tier_enemy.glb', (gltf) => {
    bossModelGLTF = gltf;
    if (boss) boss.setModel(gltf);
    console.log('Boss model (skeleton) carregado!');
}, undefined, (err) => console.warn('Erro ao carregar boss GLB:', err));

// --- CARREGAR O LEÃO ---
gltfLoader.load('./Models/patan_dhoka_lion_-_nepal_heritage.glb', (gltf) => {
    const lionL = gltf.scene;
    lionL.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });

    // Colocar na fonte Esquerda
    lionL.position.set(-150 - 25, 2.6, 5);
    lionL.scale.setScalar(0.1);
    lionL.rotation.y = Math.PI / 4; // Olhar para o centro da sala

    cena.add(lionL);

    // Colocar na fonte Direita
    const lionR = lionL.clone();
    lionR.position.set(-150 + 25, 2.6, 5);
    lionR.rotation.y = -Math.PI / 4; // Olhar para o centro da sala
    cena.add(lionR);

    // Adicionar colisão (para não atravessar os leões)
    lionL.updateMatrixWorld(true);
    colliders.push(lionL);
    colliderBoxes.push(new THREE.Box3().setFromObject(lionL));

    lionR.updateMatrixWorld(true);
    colliders.push(lionR);
    colliderBoxes.push(new THREE.Box3().setFromObject(lionR));

    console.log("Modelos Leão carregados nas fontes!");
});

// --- CARREGAR ESQUELETO NA GAIOLA ---
gltfLoader.load('./ObjetosExportados/low_poly_skeleton_in_cage.glb', (gltf) => {
    const cageL = gltf.scene;
    cageL.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });

    // Colocar Gaiolas na Sala 1 (Modo História)
    // O teto da Sala 1 está em y=7
    const scale = 1.0;
    const yPos = 5; // Mais alto — mais perto do teto (y=7)

    // Canto Noroeste
    const cage1 = cageL.clone();
    cage1.position.set(-15, yPos, -15);
    cage1.scale.setScalar(scale);
    cage1.rotation.y = Math.PI / 4;
    cena.add(cage1);

    // Canto Nordeste
    const cage2 = cageL.clone();
    cage2.position.set(15, yPos, -15);
    cage2.scale.setScalar(scale);
    cage2.rotation.y = -Math.PI / 4;
    cena.add(cage2);

    // Canto Sudoeste
    const cage3 = cageL.clone();
    cage3.position.set(-15, yPos, 15);
    cage3.scale.setScalar(scale);
    cage3.rotation.y = Math.PI * 0.75;
    cena.add(cage3);

    // Canto Sudeste
    const cage4 = cageL.clone();
    cage4.position.set(15, yPos, 15);
    cage4.scale.setScalar(scale);
    cage4.rotation.y = -Math.PI * 0.75;
    cena.add(cage4);

    console.log("Modelos das Gaiolas carregados e pendurados na Sala 1!");
}, undefined, (error) => {
    console.warn("Ficheiro da gaiola ainda não existe na pasta Models. Guarda-o como low_poly_skeleton_in_cage.glb", error);
});

// --- SISTEMA DE VIDA DO JOGADOR ---
let playerHP = 100;
const dmgFlash = document.createElement('div');
dmgFlash.style.position = 'absolute';
dmgFlash.style.top = '0';
dmgFlash.style.left = '0';
dmgFlash.style.width = '100%';
dmgFlash.style.height = '100%';
dmgFlash.style.backgroundColor = 'red';
dmgFlash.style.opacity = '0';
dmgFlash.style.pointerEvents = 'none';
dmgFlash.style.transition = 'opacity 0.2s';
document.body.appendChild(dmgFlash);

// --- BOSS HP BAR ---
const bossHpBar = document.createElement('div');
bossHpBar.id = 'boss-hp-bar';
bossHpBar.style.cssText = 'position:absolute;bottom:70px;left:50%;transform:translateX(-50%);width:420px;display:none;pointer-events:none;';
bossHpBar.innerHTML = `<div style="color:#ff3300;font-family:monospace;font-size:13px;letter-spacing:3px;text-align:center;margin-bottom:5px;text-shadow:0 0 8px #f00;">&#9658; TOTAL HORROR &#9668;</div><div style="background:rgba(30,0,0,0.85);border:2px solid #cc0000;height:18px;width:100%;box-sizing:border-box;"><div id="boss-hp-fill" style="background:linear-gradient(90deg,#aa0000,#ff2200);height:100%;width:100%;transition:width 0.05s;"></div></div>`;
document.body.appendChild(bossHpBar);

// --- BOSS MESSAGE ---
const bossMessageDiv = document.createElement('div');
bossMessageDiv.id = 'boss-message';
bossMessageDiv.style.cssText = 'position:absolute;top:28%;left:50%;transform:translate(-50%,-50%);font-family:monospace;font-size:30px;font-weight:bold;color:#ff0000;text-align:center;text-shadow:0 0 20px #ff0000,0 0 40px #ff0000;display:none;pointer-events:none;letter-spacing:4px;';
document.body.appendChild(bossMessageDiv);

function showBossMessage(text, duration) {
    bossMessageDiv.textContent = text;
    bossMessageDiv.style.display = 'block';
    setTimeout(() => { bossMessageDiv.style.display = 'none'; }, (duration ?? 3.5) * 1000);
}

// --- SISTEMA DE COMBATE E INVENTÁRIO ---
let kills = 0;
let gameOverAtivo = false; // Guard contra double-trigger

// --- LEVEL COMPLETE (overlay usado para fim de nível / transições) ---
let levelCompleteAtivo = false;
let levelSelectAtivo = false;
let levelStartTime = 0;

function colocarNoChaoPorBBox(obj, chaoY = 0) {
    if (!obj) return;
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const dy = (chaoY - box.min.y);
    if (Number.isFinite(dy)) obj.position.y += dy;
}

function distanciaHorizontalAABB(pos, box) {
    // Distância no plano XZ de um ponto a uma AABB (0 se estiver “em cima”/dentro no XZ)
    const dx = Math.max(box.min.x - pos.x, 0, pos.x - box.max.x);
    const dz = Math.max(box.min.z - pos.z, 0, pos.z - box.max.z);
    return Math.hypot(dx, dz);
}

function getPortalPerto() {
    if (!portalInstance || !portalUnlocked) return null;
    if (!portalInstance.visible) return null;
    if (salaAtual !== 1 && salaAtual !== 2) return null;
    // Portal do boss fica no 2º andar (y > 6) — salaAtual pode continuar 1
    const box = new THREE.Box3().setFromObject(portalCollider);
    const distancia = distanciaHorizontalAABB(camara.position, box);
    const alcance = portalInstance.userData?.interactDistance ?? 3.0;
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
    if (inimigosNivel1.every(e => e && e.state === 'DEAD')) {
        unlockPortalSala1();
    }
}

function unlockPortalSala2() {
    portalUnlocked = true;
    if (portalInstance) {
        // Colocar portal no Nível 2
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
    if (inimigosNivel2.length === 0) return;
    if (inimigosNivel2.every(e => e && e.state === 'DEAD')) {
        unlockPortalSala2();
    }
}

function onBossDefeated() {
    showBossMessage('BOSS DERROTADO!', 2.5);
    // Colocar portal na arena do boss 2s depois
    setTimeout(() => {
        if (!portalInstance || !bossSpawnPos) return;
        portalInstance.position.set(bossSpawnPos.x, bossSpawnPos.y, bossSpawnPos.z);
        colocarNoChaoPorBBox(portalInstance, 7.0); // 7.0 is the boss room floor height
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
        portalUnlocked = true;
        showBossMessage('SEGUE O PORTAL!', 3.0);
    }, 2500);
}

function avancarSala() {
    // Nível 1 -> Nível 2
    if (salaAtual === 1) {
        salaAtual = 2;
        camara.position.copy(level2Spawn);
        velocidadeVertical = 0;
        estaNoChao = false;
        // Reiniciar o timer do nível (stats do overlay passam a contar o novo nível)
        levelStartTime = relogio.elapsedTime;

        // Depois de usar, escondemos o portal para não re-trigger.
        if (portalInstance) portalInstance.visible = false;
        portalCollider.userData.active = false;
        portalUnlocked = false; // Reset portal state for level 2

        // Ativar (reset) inimigos do nível 2 agora que chegámos lá
        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 2) {
                ini.reset();
            } else if (ini?.container?.userData?.level === 1) {
                // Não mexer no estado do nível 1
            }
        }
    } else if (salaAtual === 2) {
        // Nível 2 -> Nível 4 (Pit Room, usa deathmatch por enquanto)
        carregarMapa('deathmatch');
        salaAtual = 4;
        const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
        camara.position.copy(spawn);
        camara.rotation.set(0, Math.PI, 0);
        mouseLook.yaw = Math.PI;
        mouseLook.pitch = 0;
        velocidadeJogador.set(0, 0, 0);

        velocidadeVertical = 0;
        estaNoChao = false;
        levelStartTime = relogio.elapsedTime;

        if (portalInstance) portalInstance.visible = false;
        portalCollider.userData.active = false;
        portalUnlocked = false;

        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 4) {
                ini.reset();
            } else {
                ini.container.visible = false;
                ini.state = 'DEAD';
            }
        }
    }

    // Voltar ao jogo (o pointer lock é pedido num clique no overlay)
    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('crosshair').style.display = 'block';
    document.getElementById('fps-counter').style.display = 'block';
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

window.startLevel = function (level) {
    levelSelectAtivo = false;
    document.getElementById('level-select-overlay').style.display = 'none';

    // Repor estado do jogador
    playerHP = 100;
    kills = 0;
    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    if (level === 1 || level === 2) {
        // Carregar mapa de história (contém sala 1, corredor, sala 2, nível 2)
        carregarMapa('story');
        atualizarReferenciasPickups(); // Atualizar refs apos carregar o mapa

        if (level === 1) {
            salaAtual = 1;
            const spawn = layout?.room1 ? new THREE.Vector3(layout.room1.x, 3, layout.room1.z) : sala1Spawn;
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 1) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
        } else {
            salaAtual = 2;
            const spawn = layout?.level2 ? new THREE.Vector3(layout.level2.x, 3, layout.level2.z) : level2Spawn;
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 2) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
        }

        if (weaponPickupModel) weaponPickupModel.visible = true;

    } else if (level === 3 || level === 4) {
        // Nível 3 = Deathmatch; Nível 4 (PIT ROOM) também usa deathmatch por agora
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
    mouseLook.yaw = Math.PI;
    mouseLook.pitch = 0;
    velocidadeJogador.set(0, 0, 0);

    levelStartTime = relogio.elapsedTime;
    jogoIniciado = true;
    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('crosshair').style.display = 'block';

    renderer.domElement.requestPointerLock();
}

window.closeLevelSelect = function () {
    levelSelectAtivo = false;
    document.getElementById('level-select-overlay').style.display = 'none';
    renderer.domElement.requestPointerLock();
}

function resetRunAndResume() {
    // Fecha overlays se estiverem visíveis
    const goOverlay = document.getElementById('game-over-overlay');
    const lcOverlay = document.getElementById('level-complete-overlay');
    if (goOverlay) goOverlay.style.display = 'none';
    if (lcOverlay) lcOverlay.style.display = 'none';

    // Repor estado do jogo (mesma lógica do restart do Game Over)
    gameOverAtivo = false;
    levelCompleteAtivo = false;
    playerHP = 100;
    kills = 0;
    levelStartTime = relogio.elapsedTime;

    salaAtual = 0; // 0 = HUB
    portalUnlocked = false;

    // Regressar ao HUB
    carregarMapa('hub');
    const spawn = layout?.hub ? new THREE.Vector3(layout.hub.x, layout.hub.y || 3, layout.hub.z) : new THREE.Vector3(-150, 3, 0);
    camara.position.copy(spawn);
    camara.rotation.set(0, Math.PI, 0);
    mouseLook.yaw = Math.PI;
    mouseLook.pitch = 0;

    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    if (modeloArmaCamera) {
        camara.remove(modeloArmaCamera);
        modeloArmaCamera = null;
    }
    if (weaponPickupModel) weaponPickupModel.visible = true;
    for (const inimigo of inimigos) {
        if ((inimigo?.container?.userData?.level ?? 0) === salaAtual) {
            inimigo.reset();
        } else {
            inimigo.container.visible = false;
        }
    }

    // Repor portal (bloqueado, invisível até matar inimigos da Sala 1)
    if (portalInstance) {
        portalInstance.visible = false;
        portalInstance.position.copy(portalPosSala1);
    }
    portalCollider.userData.active = false;

    // Repor portas
    portas.forEach(porta => {
        porta.userData.isOpen = false;
        porta.position.y = porta.userData.closedY;
    });

    // Repor munições extra
    for (const p of extraAmmoPickups) {
        if (!p) continue;
        p.userData.active = true;
        p.userData.respawnTimer = 0;
        p.visible = true;
    }

    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    document.getElementById('minimap-container').style.display = 'block';

    // Voltar ao jogo — o pointer lock só funciona de forma fiável num gesto do utilizador.
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

function formatTimeSeconds(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
}

let levelCompleteCountdownId = null;
let levelCompleteClickHandler = null;

function mostrarLevelComplete(opcoes = {}) {
    if (levelCompleteAtivo || gameOverAtivo) return;
    levelCompleteAtivo = true;
    jogoIniciado = false;
    isLocked = false;
    document.exitPointerLock();

    document.getElementById('quake-hud').style.display = 'none';
    document.getElementById('minimap-container').style.display = 'none';
    document.getElementById('crosshair').style.display = 'none';

    const overlay = document.getElementById('level-complete-overlay');
    const titleEl = document.getElementById('lc-title');
    const timeEl = document.getElementById('lc-time');
    const killsEl = document.getElementById('lc-kills');
    const contEl = document.getElementById('lc-continue');
    const nextBtn = document.getElementById('lc-next-level-btn');

    // Reset visual do botão (caso uma execução anterior tenha mostrado)
    if (nextBtn) {
        nextBtn.style.display = 'none';
        nextBtn.onclick = null;
    }

    const titulo = (typeof opcoes.title === 'string' && opcoes.title.trim()) ? opcoes.title.trim() : 'COMPLETED!';
    if (titleEl) titleEl.textContent = titulo;

    if (timeEl) timeEl.textContent = formatTimeSeconds(relogio.elapsedTime - levelStartTime);
    if (killsEl) {
        if (typeof opcoes.killsText === 'string') {
            killsEl.textContent = opcoes.killsText;
        } else {
            killsEl.textContent = `${kills}/${inimigos.length}`;
        }
    }
    if (overlay) overlay.style.display = 'flex';

    // Limpeza de timers/listeners de execuções anteriores
    if (levelCompleteCountdownId) {
        clearInterval(levelCompleteCountdownId);
        levelCompleteCountdownId = null;
    }
    if (overlay && levelCompleteClickHandler) {
        overlay.removeEventListener('click', levelCompleteClickHandler);
        levelCompleteClickHandler = null;
        overlay.style.cursor = 'default';
    }

    // Modo especial: mostrar botão para avançar de nível (sem countdown)
    if (opcoes.mode === 'nextLevel') {
        const onNextLevel = (typeof opcoes.onNextLevel === 'function') ? opcoes.onNextLevel : null;
        if (contEl) contEl.textContent = 'CLICA NO BOTÃO PARA IR PARA O NÍVEL 2';
        if (nextBtn) {
            nextBtn.textContent = (typeof opcoes.buttonText === 'string' && opcoes.buttonText.trim())
                ? opcoes.buttonText.trim()
                : 'IR PARA O NÍVEL 2';
            nextBtn.style.display = 'block';
            nextBtn.onclick = () => {
                if (overlay) overlay.style.display = 'none';
                levelCompleteAtivo = false;
                if (onNextLevel) onNextLevel();
            };
        }
        return;
    }

    // Default: countdown + clique para continuar
    const onContinue = (typeof opcoes.onContinue === 'function') ? opcoes.onContinue : resetRunAndResume;

    let c = 3;
    if (contEl) contEl.textContent = `CONTINUE IN ${c}...`;
    levelCompleteCountdownId = setInterval(() => {
        c -= 1;
        if (contEl) contEl.textContent = c > 0 ? `CONTINUE IN ${c}...` : 'CONTINUE...';
        if (c <= 0) {
            clearInterval(levelCompleteCountdownId);
            levelCompleteCountdownId = null;

            // Em vez de recarregar a página (que manda para o menu), pedimos um clique.
            // Assim garantimos que o browser permite `requestPointerLock()`.
            if (contEl) contEl.textContent = 'CLICA PARA CONTINUAR';
            if (overlay) {
                overlay.style.cursor = 'pointer';
                levelCompleteClickHandler = () => {
                    if (!overlay) return;
                    overlay.removeEventListener('click', levelCompleteClickHandler);
                    levelCompleteClickHandler = null;
                    overlay.style.cursor = 'default';
                    overlay.style.display = 'none';
                    levelCompleteAtivo = false;
                    onContinue();
                };
                overlay.addEventListener('click', levelCompleteClickHandler);
            }
        }
    }, 1000);
}

function checkLevelComplete() {
    // Desativado: a progressão passa a ser feita via portal/salas.
    return;
}

// -------------------------------------------------------------------
// HITMARKER (Crosshair)
// -------------------------------------------------------------------
const crosshairEl = document.getElementById('crosshair');
let hitmarkerTimer = null;
function showHitmarker() {
    if (!crosshairEl) return;
    crosshairEl.classList.add('hit');
    if (hitmarkerTimer) clearTimeout(hitmarkerTimer);
    hitmarkerTimer = setTimeout(() => crosshairEl.classList.remove('hit'), 80);
}

// -------------------------------------------------------------------
// DROPS (Medkit)
// -------------------------------------------------------------------
let modeloMedkit = null;
const medkitsNoChao = [];
const MEDKIT_HEAL = 25;

function snapObjectToFloor(obj, x, z) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0), 0, 200);
    const objectsToCheck = [...colliders.filter(o => o?.userData?.skipGroundRay !== true), ...groundColliders];
    const hits = ray.intersectObjects(objectsToCheck, true);
    const y = hits.length > 0 ? hits[0].point.y : 0;

    // Colocar no chão usando o bounding box para evitar ficar "enterrado"
    obj.position.set(x, y, z);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);

    // Ajustar para que o ponto mais baixo encoste no chão e subir um bocadinho
    const extraOffset = 0.12;
    obj.position.y += (y - box.min.y) + extraOffset;
}

function criarInstanciaMedkit() {
    if (modeloMedkit) {
        const mk = modeloMedkit.clone(true);
        mk.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                child.frustumCulled = false;
                if (child.material) {
                    if (Array.isArray(child.material)) {
                        child.material = child.material.map((m) => (m && m.clone) ? m.clone() : m);
                    } else if (child.material.clone) {
                        child.material = child.material.clone();
                    }
                }
            }
        });

        // Normalizar tamanho: colocar com ~0.6m de altura
        mk.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(mk);
        const size = box.getSize(new THREE.Vector3());
        const targetH = 0.6;
        const s = (size.y > 0.0001) ? (targetH / size.y) : 1.0;
        mk.scale.setScalar(s);

        mk.updateMatrixWorld(true);
        const box2 = new THREE.Box3().setFromObject(mk);
        mk.position.y += (0 - box2.min.y);

        return mk;
    }

    // Fallback (caso o GLB ainda não tenha carregado)
    const geom = new THREE.BoxGeometry(0.5, 0.25, 0.35);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

function droparMedkit(enemy) {
    if (!enemy || !enemy.container) return;

    const mk = criarInstanciaMedkit();
    if (!mk) return;

    const x = enemy.container.position.x;
    const z = enemy.container.position.z;
    snapObjectToFloor(mk, x, z);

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
        let base = null;
        let pType = null;
        if (weaponKilled === 1 && ammoShotgunModel) {
            base = ammoShotgunModel;
            pType = 'shotgun';
        } else if (weaponKilled === 2 && ammoRPGModel) {
            base = ammoRPGModel;
            pType = 'rpg';
        }

        if (base) {
            const clone = base.clone(true);
            const x = enemy.container.position.x + 1.2; // Offset para não sobrepor com medkit
            const z = enemy.container.position.z + 1.2;
            clone.position.set(x, base.position.y, z);
            colocarNoChaoPorBBox(clone);
            clone.visible = true;
            clone.userData = {
                active: true,
                pickupType: pType,
                respawnTimer: 0,
                isExtraPickup: true,
                level: enemy.container.userData.level || 1,
                isDrop: true
            };

            cena.add(clone);
            objetosAnimados.push(clone);
            extraAmmoPickups.push(clone);
        }
    }

    // Desbloquear portal quando todos os inimigos da Sala 1 morrerem
    checkPortalUnlockSala1();
    checkPortalUnlockSala2();
}

function atualizarHUD() {
    const hudHp = document.getElementById('hud-hp');
    const hudAmmo = document.getElementById('hud-ammo');
    const hudKill = document.getElementById('hud-kills');
    if (hudHp) {
        hudHp.textContent = Math.max(0, playerHP);
        // HP baixo: ficar vermelho (estilo Quake)
        hudHp.classList.toggle('low', playerHP <= 30);
    }
    if (hudAmmo) {
        if (armaAtual === 1) hudAmmo.textContent = municaoShotgun;
        else if (armaAtual === 2) hudAmmo.textContent = municaoRPG;
        else hudAmmo.textContent = "0"; // Nenhuma arma
    }
    if (hudKill) hudKill.textContent = kills;
}
let temArma = false;
let municaoShotgun = 30;
let municaoRPG = 0;
const AMMO_RESPAWN_TIME = 10.0;
const extraAmmoPickups = [];
let extraPickupsCriados = false;
const projeteis = [];
const explosioes = [];   // Array para as Shockwaves
const particulas = [];   // Array para partículas de explosão
let modeloArmaCamera = null;

function spawnShotgunShards(position, direction) {
    if (!position) return;

    const baseDir = (direction && direction.isVector3) ? direction.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const count = 14;
    for (let i = 0; i < count; i++) {
        const geom = new THREE.BoxGeometry(0.04, 0.02, 0.01);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffddaa, transparent: true, opacity: 0.95, depthWrite: false });
        const shard = new THREE.Mesh(geom, mat);
        shard.position.copy(position);

        const rand = new THREE.Vector3(
            (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.2) * 0.9,
            (Math.random() - 0.5) * 0.8
        );
        const dir = baseDir.clone().multiplyScalar(-0.2).add(rand).normalize();
        const speed = 5.5 + Math.random() * 6.5;

        shard.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        shard.scale.setScalar(0.8 + Math.random() * 0.6);

        cena.add(shard);

        particulas.push({
            mesh: shard,
            velocity: dir.multiplyScalar(speed),
            lifetime: 0.35 + Math.random() * 0.15,
            maxLifetime: 0.5
        });
    }
}

// Pickup models — iniciam null (hub nao tem objetosAnimados).
// Sao atualizados por atualizarReferenciasPickups() apos carregar o mapa story.
let weaponPickupModel = null;
let ammoRPGModel = null;
let ammoShotgunModel = null;
let shellsModel = null; // Referencia ao modelo de cartuchos, para reutilizar ao recarregar o mapa

function atualizarReferenciasPickups() {
    weaponPickupModel = objetosAnimados.length > 0 ? objetosAnimados[0] : null;
    ammoRPGModel = objetosAnimados.length > 1 ? objetosAnimados[1] : null;
    ammoShotgunModel = objetosAnimados.length > 2 ? objetosAnimados[2] : null;
    if (ammoRPGModel) ammoRPGModel.userData = { active: true };
    if (ammoShotgunModel) {
        ammoShotgunModel.userData = { active: true };
        // Se os cartuchos ja estiverem carregados, adiciona-os ao novo modelo base
        if (shellsModel) {
            const clone = shellsModel.clone();
            clone.name = 'shells';
            ammoShotgunModel.add(clone);
        }
    }
}

// Caso as shells ainda não tenham carregado, esta chamada não cria clones (e será chamada de novo no callback do GLB).
criarExtraAmmoPickupsSala2();

let ammoRPGRespawnTimer = 0;
let ammoShotgunRespawnTimer = 0;

function criarExtraAmmoPickupsSala2() {
    if (extraPickupsCriados) return;
    if (!ammoRPGModel || !ammoShotgunModel) return;

    // Clones de munição para o Nível 2 (bloco separado)
    const spawns = [
        { type: 'shotgun', x: level2Spawn.x - 18, z: level2Spawn.z + 18 },
        { type: 'shotgun', x: level2Spawn.x + 18, z: level2Spawn.z + 18 },
        { type: 'shotgun', x: level2Spawn.x, z: level2Spawn.z - 20 },
        { type: 'rpg', x: level2Spawn.x - 22, z: level2Spawn.z - 6 },
        { type: 'rpg', x: level2Spawn.x + 22, z: level2Spawn.z - 6 },
    ];

    for (const s of spawns) {
        const base = (s.type === 'shotgun') ? ammoShotgunModel : ammoRPGModel;
        const clone = base.clone(true);
        clone.position.set(s.x, base.position.y, s.z);
        colocarNoChaoPorBBox(clone);
        clone.visible = true;
        clone.userData = {
            active: true,
            pickupType: s.type,
            respawnTimer: 0,
            isExtraPickup: true,
            level: 2,
        };

        cena.add(clone);
        objetosAnimados.push(clone);
        extraAmmoPickups.push(clone);
    }

    extraPickupsCriados = true;
}

function distanciaHorizontal(a, b) {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    return Math.hypot(dx, dz);
}

function criarArmaPrimeiraPessoa(sourceModel) {
    if (!sourceModel) {
        return;
    }

    if (modeloArmaCamera) {
        camara.remove(modeloArmaCamera);
        modeloArmaCamera = null;
    }

    modeloArmaCamera = sourceModel.clone(true);
    modeloArmaCamera.visible = true;

    // Viewmodel: as peças usam depthTest normal entre si (para não se sobreporem).
    // O grupo tem renderOrder alto + onBeforeRender que limpa o depth buffer antes de renderizar,
    // garantindo que o viewmodel aparece sempre por cima do mundo MAS com profundidade correta internamente.
    modeloArmaCamera.traverse((child) => {
        if (!child.isMesh) return;

        const originalMat = Array.isArray(child.material) ? child.material[0] : child.material;

        if (originalMat && originalMat.clone) {
            child.material = originalMat.clone();
        } else {
            child.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
        }

        // Depth LIGADO (as peças testam profundidade entre si — resolve a sobreposição)
        child.material.depthTest = true;
        child.material.depthWrite = true;

        child.frustumCulled = false;
        child.castShadow = false;
        child.receiveShadow = false;
    });

    // Renderizar o grupo por cima de tudo (após o mundo)
    modeloArmaCamera.renderOrder = 999;

    // Limpar depth buffer ANTES de renderizar o viewmodel:
    // assim o viewmodel ignora a profundidade do mundo mas as suas peças testam entre si.
    modeloArmaCamera.onBeforeRender = (renderer) => renderer.clearDepth();

    // Defaults (fallback)
    modeloArmaCamera.position.set(0.3, -0.3, -0.8);
    modeloArmaCamera.rotation.set(0, Math.PI, 0);
    modeloArmaCamera.scale.set(0.3, 0.3, 0.3);

    // Ajustes específicos para a shotgun (ESTILO QUAKE: CENTRADA E DE FRENTE)
    if (armaAtual === 1) {
        modeloArmaCamera.position.set(0, -0.3, -0.6);
        modeloArmaCamera.rotation.set(0, Math.PI / 2, 0);
        modeloArmaCamera.scale.set(0.6, 0.6, 0.6);
    }
    // RPG: centrado, maior
    else if (armaAtual === 2) {
        modeloArmaCamera.position.set(0, -0.3, -0.8);
        modeloArmaCamera.rotation.set(0, Math.PI, 0);
        modeloArmaCamera.scale.set(0.45, 0.45, 0.45);
    }

    camara.add(modeloArmaCamera);
}

let armaAtual = 0; // 0 = nada, 1 = shotgun, 2 = rpg
let modeloShotgun = null;

// Carregar Shotgun
gltfLoader.load('./ObjetosExportados/shotgun.glb', (gltf) => {
    modeloShotgun = gltf.scene;
    // Quando o jogo inicia, a arma 1 (Shotgun) já está disponível
    console.log("Shotgun carregada com sucesso.");
});

// Carregar balas da Shotgun para o pickup
gltfLoader.load('./ObjetosExportados/shotgunshells.glb', (gltf) => {
    const shells = gltf.scene;
    shells.scale.set(1, 1, 1); // Tamanho pequeno para caber sobre o pickup
    shells.position.y = 0.1;            // Ligeiramente acima do centro do grupo
    shellsModel = shells; // Guardar referencia para reutilizar ao recarregar o mapa

    if (ammoShotgunModel) {
        const clone = shells.clone();
        clone.name = 'shells';
        ammoShotgunModel.add(clone);
        console.log("Municao da shotgun (shells) carregada.");
    }

    // Agora que a municao visual ja existe no pickup base, podemos criar clones para a Sala 2.
    criarExtraAmmoPickupsSala2();
});

// Carregar Medkit (drop dos inimigos)
gltfLoader.load('./ObjetosExportados/medical_container.glb', (gltf) => {
    modeloMedkit = gltf.scene;
    modeloMedkit.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            child.frustumCulled = false;
        }
    });
    console.log('Medkit (medical_container.glb) carregado.');
}, undefined, (err) => console.warn('Erro ao carregar medical_container.glb', err));

function trocarArma(id) {
    if (id === 1 && modeloShotgun) {
        armaAtual = 1;
        temArma = true;
        criarArmaPrimeiraPessoa(modeloShotgun);
    } else if (id === 2 && weaponPickupModel && !weaponPickupModel.visible) {
        armaAtual = 2;
        temArma = true;
        criarArmaPrimeiraPessoa(weaponPickupModel);
    } else if (id === 3) {
        armaAtual = 0;
        temArma = false;
        if (modeloArmaCamera) {
            camara.remove(modeloArmaCamera);
            modeloArmaCamera = null;
        }
    }
    atualizarHUD();
}

// --- EVENTO DE DISPARO ---
// Recoil suave: interpolado no game loop
let weaponRecoilCurrent = 0;  // offset Z atual
let weaponRecoilTarget = 0;  // offset Z alvo
let weaponBaseZ = -0.8;       // posição Z de repouso do viewmodel

let canShoot = true;

// Trocar de arma com o scroll do rato
document.addEventListener('wheel', (e) => {
    if (!jogoIniciado || !isLocked || !temArma) return;

    // Verificar se tem o RPG (se weaponPickupModel.visible = false, já o apanhou)
    const temRPG = weaponPickupModel && !weaponPickupModel.visible;

    if (temRPG && e.deltaY !== 0) {
        if (armaAtual === 1) trocarArma(2);
        else if (armaAtual === 2) trocarArma(1);
    }
});

document.addEventListener('mousedown', (e) => {
    if (e.button === 0 && jogoIniciado && isLocked && temArma && canShoot) {
        // Verificar qual arma está ativa e se tem balas dessa arma
        let temBalasParaAtirar = false;

        if (armaAtual === 1 && municaoShotgun > 0) {
            municaoShotgun--;
            temBalasParaAtirar = true;
        } else if (armaAtual === 2 && municaoRPG > 0) {
            municaoRPG--;
            temBalasParaAtirar = true;
        }

        if (!temBalasParaAtirar) return; // Fim se não tiver balas da arma atual

        atualizarHUD();
        canShoot = false;

        // Recoil suave: define o target e o game loop faz o lerp
        if (modeloArmaCamera) {
            const kickZ = armaAtual === 2 ? 0.22 : 0.06;
            weaponRecoilTarget = kickZ;                          // kick para a frente
            setTimeout(() => { weaponRecoilTarget = 0; }, armaAtual === 2 ? 180 : 120);
        }

        const direction = new THREE.Vector3();
        camara.getWorldDirection(direction);

        if (armaAtual === 1) {
            // SHOTGUN
            if (somTiroShotgun.buffer) {
                if (somTiroShotgun.isPlaying) somTiroShotgun.stop();
                somTiroShotgun.play();
            }
            // Som de reload logo a seguir
            setTimeout(() => {
                if (somReload.buffer && jogoIniciado) {
                    if (somReload.isPlaying) somReload.stop();
                    somReload.play();
                }
            }, 400);

            // Hitscan (shotgun): 6 pellets com ligeiro spread.
            // Dano total aproximado: 6 * 3 = 18 (≈ 6 tiros para matar 100 HP se acertar bem).
            const pellets = 6;
            const pelletDamage = 5;
            const spread = 0.03;
            const range = 45;

            const baseDir = direction.clone().normalize();
            const raycaster = new THREE.Raycaster();
            raycaster.far = range;

            const worldTargets = [...colliders, ...groundColliders];

            let fezHit = false;
            let primeiroHitPoint = null;
            let primeiroImpactoMundo = null;
            let dirPrimeiroImpacto = null;

            for (let k = 0; k < pellets; k++) {
                const pelletDir = new THREE.Vector3(
                    baseDir.x + (Math.random() - 0.5) * spread,
                    baseDir.y + (Math.random() - 0.5) * spread,
                    baseDir.z + (Math.random() - 0.5) * spread
                ).normalize();

                raycaster.set(camara.position, pelletDir);

                const hitWorld = raycaster.intersectObjects(worldTargets, true)[0] ?? null;

                const maxDist = Math.min(range, hitWorld ? hitWorld.distance : Infinity);

                // Ray vs esfera (hitbox) — mais robusto do que raycast no mesh.
                let bestEnemy = null;
                let bestT = maxDist;

                for (const enemy of inimigos) {
                    if (!enemy || enemy.state === 'DEAD') continue;

                    const cy = enemy.container.position.y + (enemy.colliderOffsetY ?? 1.0);
                    const center = new THREE.Vector3(enemy.container.position.x, cy, enemy.container.position.z);
                    const r = enemy.colliderSphere?.radius ?? 0.8;

                    const oc = new THREE.Vector3().subVectors(camara.position, center);
                    const b = oc.dot(pelletDir);
                    const c = oc.dot(oc) - r * r;
                    const disc = b * b - c;
                    if (disc < 0) continue;

                    const tHit = -b - Math.sqrt(disc);
                    if (tHit > 0 && tHit < bestT) {
                        bestT = tHit;
                        bestEnemy = enemy;
                    }
                }

                // Shotgun hitscan vs boss
                if (!bestEnemy && boss && boss.state !== 'DEAD' && boss.isActive) {
                    const bcy = boss.container.position.y + boss.colliderOffsetY;
                    const bc = new THREE.Vector3(boss.container.position.x, bcy, boss.container.position.z);
                    const br = boss.colliderSphere?.radius ?? 1.2;
                    const boc = new THREE.Vector3().subVectors(camara.position, bc);
                    const bb = boc.dot(pelletDir);
                    const bcc = boc.dot(boc) - br * br;
                    const bdisc = bb * bb - bcc;
                    if (bdisc >= 0) {
                        const btHit = -bb - Math.sqrt(bdisc);
                        if (btHit > 0 && btHit < bestT) {
                            fezHit = true;
                            if (!primeiroHitPoint) primeiroHitPoint = camara.position.clone().addScaledVector(pelletDir, btHit);
                            const eraVivo = boss.state !== 'DEAD';
                            boss.takeDamage(pelletDamage, 'shotgun');
                            if (eraVivo && boss.state === 'DEAD') onBossDefeated();
                        }
                    }
                }

                if (bestEnemy) {
                    fezHit = true;
                    if (!primeiroHitPoint) {
                        primeiroHitPoint = camara.position.clone().addScaledVector(pelletDir, bestT);
                    }

                    const eraVivo = bestEnemy.state !== 'DEAD';
                    bestEnemy.takeDamage(pelletDamage);
                    if (eraVivo && bestEnemy.state === 'DEAD') {
                        onEnemyKilled(bestEnemy, 1);
                    }
                } else if (hitWorld && !primeiroImpactoMundo) {
                    primeiroImpactoMundo = hitWorld.point.clone();
                    dirPrimeiroImpacto = pelletDir.clone();
                }
            }

            // Feedback visual simples quando acertou (evita sensação de "não está a funcionar")
            if (fezHit && primeiroHitPoint) {
                showHitmarker();
                spawnShotgunShards(primeiroHitPoint, direction);
            } else if (primeiroImpactoMundo) {
                spawnShotgunShards(primeiroImpactoMundo, dirPrimeiroImpacto);
            }

            // Cadência
            setTimeout(() => { canShoot = true; }, 800);

        } else if (armaAtual === 2) {
            // RPG — clonar direção ANTES de qualquer mutação
            const shootDir = direction.clone().normalize();

            if (somTiroRPG.buffer) {
                if (somTiroRPG.isPlaying) somTiroRPG.stop();
                somTiroRPG.play();
            }

            // Spawn do míssil: ligeiramente abaixo do centro para parecer que sai da arma
            const spawnPos = camara.position.clone()
                .addScaledVector(shootDir, 1.0)    // à frente da câmara
                .add(new THREE.Vector3(0, -0.25, 0)); // um pouco abaixo

            const geometry = new THREE.CylinderGeometry(0.15, 0.15, 0.8, 8);
            const material = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
            const missil = new THREE.Mesh(geometry, material);
            missil.position.copy(spawnPos);
            missil.quaternion.copy(camara.quaternion);
            missil.rotateX(Math.PI / 2);
            cena.add(missil);

            projeteis.push({
                mesh: missil,
                velocity: shootDir.clone().multiplyScalar(30.0),
                lifetime: 3.0,
                type: 'rpg'
            });

            // FUMO — usa shootDir (normalizado, não mutado)
            const smokeOrigin = spawnPos.clone();
            for (let s = 0; s < 12; s++) {
                const smokeGeo = new THREE.SphereGeometry(0.08 + Math.random() * 0.10, 4, 4);
                const smokeMat = new THREE.MeshBasicMaterial({
                    color: 0xcccccc,
                    transparent: true,
                    opacity: 0.30 + Math.random() * 0.20,
                    depthWrite: false,
                });
                const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
                smokeMesh.position.copy(smokeOrigin).add(
                    new THREE.Vector3(
                        (Math.random() - 0.5) * 0.4,
                        Math.random() * 0.25,
                        (Math.random() - 0.5) * 0.4
                    )
                );
                cena.add(smokeMesh);
                particulas.push({
                    mesh: smokeMesh,
                    velocity: new THREE.Vector3(
                        (Math.random() - 0.5) * 0.4,
                        0.5 + Math.random() * 0.6,
                        (Math.random() - 0.5) * 0.4
                    ),
                    lifetime: 1.0 + Math.random() * 0.5,
                    maxLifetime: 1.4,
                });
            }

            setTimeout(() => { canShoot = true; }, 1200);
        }
    }
});

// Atualizar HUD inicial
atualizarHUD();

function levarDano(dano) {
    if (gameOverAtivo) return; // Ignorar dano depois do game over já ter disparado
    if (modoViagemAtivo) return; // Noclip dá invencibilidade
    playerHP -= dano;
    atualizarHUD();

    // Efeito de flash vermelho
    dmgFlash.style.opacity = '0.5';
    setTimeout(() => { dmgFlash.style.opacity = '0'; }, 200);

    if (playerHP <= 0) {
        gameOverAtivo = true;
        jogoIniciado = false;
        isLocked = false;
        document.exitPointerLock();

        // Esconder HUD de jogo e mostrar Game Over
        document.getElementById('quake-hud').style.display = 'none';
        document.getElementById('minimap-container').style.display = 'none';
        document.getElementById('crosshair').style.display = 'none';

        const goOverlay = document.getElementById('game-over-overlay');
        document.getElementById('go-kills-text').textContent = `KILLS: ${kills}`;
        goOverlay.style.display = 'flex';

        const restartBtn = document.getElementById('restart-btn');
        restartBtn.onclick = () => {
            resetRunAndResume();
        };
    }
}

function colideComMundo(x, z) {
    // A hitbox real (esfera) agora acompanha a altura exata do novo "feijão" (corpo)
    jogadorSphere.center.set(x, camara.position.y - 0.8, z);

    // Atualiza Box3 em runtime para suportar objetos que se movem
    for (let i = 0; i < colliders.length; i += 1) {
        const c = colliders[i];
        if (c?.userData?.active === false) continue;

        if (!colliderBoxes[i]) colliderBoxes[i] = new THREE.Box3();
        colliderBoxes[i].setFromObject(c);

        if (colliderBoxes[i].intersectsSphere(jogadorSphere)) {
            return true;
        }
    }

    // --- NOVA COLISÃO: Jogador vs Inimigos ---
    if (typeof inimigos !== 'undefined') {
        for (const inimigo of inimigos) {
            if ((inimigo?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
            if (inimigo.state !== 'DEAD') {
                // Sincronizar temporariamente o colisor do inimigo com a sua posição atual para o check
                inimigo.colliderSphere.center.set(
                    inimigo.container.position.x,
                    inimigo.container.position.y + (inimigo.colliderOffsetY ?? 1.0),
                    inimigo.container.position.z
                );

                if (jogadorSphere.intersectsSphere(inimigo.colliderSphere)) {
                    // LÓGICA DE ESCAPE: Se já houver sobreposição, só bloqueamos o movimento
                    // se o jogador estiver a tentar ir AINDA MAIS contra o inimigo.
                    // Se o movimento (distNova) for para mais longe do que estava (distVelha), deixamos andar!
                    const posVelha = new THREE.Vector3(camara.position.x, camara.position.y - 0.8, camara.position.z);
                    const distVelha = posVelha.distanceTo(inimigo.colliderSphere.center);
                    const distNova = jogadorSphere.center.distanceTo(inimigo.colliderSphere.center);

                    if (distNova < distVelha) {
                        return true; // Bloqueia porque está a ir contra o inimigo
                    }
                }
            }
        }
    }

    return false;
}

let alturaChao = 3;
const gravidade = 24;
const impulsoSalto = 9;
let velocidadeVertical = 0;
let estaNoChao = true;

// -------------------------------------------------------------------
// 3. LUZES (Tarefa T6/T8 - Sistema Interativo)
// -------------------------------------------------------------------
const luzAmbiente = new THREE.AmbientLight(0xffffff, 0.2);
cena.add(luzAmbiente);

const luzDirecional = new THREE.DirectionalLight(0xffffff, 0.5);
luzDirecional.position.set(10, 20, 10);
luzDirecional.castShadow = true;
cena.add(luzDirecional);

const luzPonto1 = new THREE.PointLight(0xffaa55, 1.5, 50);
luzPonto1.position.set(0, 4, 0);
luzPonto1.castShadow = false; // Sombras de PointLight causam MUITO lag
cena.add(luzPonto1);

const luzPonto2 = new THREE.PointLight(0x55aaff, 1.5, 50); // Luz azulada para a Sala 2
luzPonto2.position.set(0, 4, 45);
luzPonto2.castShadow = false; // Sombras de PointLight causam MUITO lag
cena.add(luzPonto2);

let isGuiOpen = false; // Preserved for 'I' key logic mapping to settings modal

// -------------------------------------------------------------------
// 4. CONTROLOS DO JOGADOR (PointerLockControls adaptado do Tut 6)
// -------------------------------------------------------------------
let isLocked = false;
let ignorarProximoMouseMove = false;
let jogoIniciado = false; // Flag para saber se já passamos do menu inicial

const mouseLook = {
    sensitivity: 0.0015,
    maxDelta: 320,
    pitchLimit: Math.PI / 2 - 0.05,
    yaw: 0,
    pitch: 0,
};

camara.rotation.order = 'YXZ';

// Começar virado para o corredor/pickups (layout do mundo avança em +Z).
camara.rotation.y = Math.PI;

mouseLook.yaw = camara.rotation.y;
mouseLook.pitch = camara.rotation.x;

// divInstrucoes removida, agora usamos o Menu Inicial HTML

const dicaInteracao = document.createElement('div');
dicaInteracao.style.position = 'absolute';
dicaInteracao.style.bottom = '10%';
dicaInteracao.style.width = '100%';
dicaInteracao.style.textAlign = 'center';
dicaInteracao.style.color = '#ffc06a';
dicaInteracao.style.fontFamily = 'Courier New';
dicaInteracao.style.fontSize = '20px';
dicaInteracao.style.display = 'none';
dicaInteracao.textContent = 'Prime E para abrir/fechar porta';
document.body.appendChild(dicaInteracao);

function getPortaPerto() {
    let candidata = null;
    let menorDist = Infinity;

    for (const porta of portas) {
        const dx = camara.position.x - porta.position.x;
        const dz = camara.position.z - porta.position.z;
        const distancia = Math.hypot(dx, dz);
        const alcance = porta.userData.interactDistance ?? 3;
        if (distancia < alcance && distancia < menorDist) {
            candidata = porta;
            menorDist = distancia;
        }
    }

    return candidata;
}

function getElevadorPerto() {
    let candidato = null;
    let menorDist = Infinity;
    for (const elev of elevadores) {
        const dx = camara.position.x - elev.position.x;
        const dz = camara.position.z - elev.position.z;
        const dist = Math.hypot(dx, dz);
        const alcance = elev.userData.interactDistance ?? 3.5;
        if (dist < alcance && dist < menorDist) {
            candidato = elev;
            menorDist = dist;
        }
    }
    return candidato;
}

function alternarPortaProxima() {
    const porta = getPortaPerto();
    if (!porta) {
        return;
    }

    if (porta.userData.doorType === 'story') {
        camara.position.copy(sala1Spawn);
        camara.rotation.set(0, Math.PI, 0);
        mouseLook.yaw = Math.PI;
        mouseLook.pitch = 0;
        return;
    } else if (porta.userData.doorType === 'levelSelect') {
        console.log("Seleção de Níveis em construção!");
        // TODO: Implementar menu de níveis
    } else if (porta.userData.doorType === 'deathmatch') {
        console.log("Deathmatch em construção!");
        // TODO: Implementar deathmatch
    }

    porta.userData.isOpen = !porta.userData.isOpen;
}

document.addEventListener('pointerlockchange', () => {
    isLocked = document.pointerLockElement === renderer.domElement;

    if (isLocked) isGuiOpen = false;

    // Não alterar nada se o game over estiver ativo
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

// Lógica para tocar a música do menu no primeiro clique do utilizador
document.addEventListener('click', () => {
    if (!jogoIniciado && musicaMenu && musicaMenu.buffer && !musicaMenu.isPlaying) {
        musicaMenu.play();
    }
}, { once: true });

// Lógica do Botão START no Menu (Entrar no Jogo)
const startBtn = document.getElementById('start-btn');
const menuContainer = document.getElementById('menu-container');
const pauseMenu = document.getElementById('pause-menu'); // Declarado aqui para estar disponível no startBtn handler

startBtn.addEventListener('click', () => {
    // 1. Esconder TUDO o que for interface
    menuContainer.classList.add('hidden');
    controlsModal.style.display = 'none';
    pauseMenu.style.display = 'none';

    // Reativar eventos do rato no canvas (estava desativado para o menu funcionar)
    renderer.domElement.style.pointerEvents = 'auto';

    jogoIniciado = true;
    levelStartTime = relogio.elapsedTime;

    // Equipar Shotgun por defeito e dar balas
    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    // Mostrar HUD Quake e minimap
    document.getElementById('quake-hud').style.display = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    document.getElementById('fps-counter').style.display = 'block';
    atualizarHUD();

    // 2. Bloquear o rato
    renderer.domElement.requestPointerLock();

    // 3. Parar música do menu; não toca música durante o jogo (só sons)
    if (musicaMenu.isPlaying) {
        musicaMenu.stop();
    }
});

// Lógica do Menu de Controlos e Settings
const controlsBtn = document.getElementById('controls-btn');
const pauseControlsBtn = document.getElementById('pause-controls-btn');
const settingsBtn = document.getElementById('settings-btn');
const pauseSettingsBtn = document.getElementById('pause-settings-btn');

const controlsModal = document.getElementById('controls-modal');
const settingsModal = document.getElementById('settings-modal');

const backBtn = document.getElementById('back-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');

controlsBtn.addEventListener('click', () => controlsModal.style.display = 'flex');
pauseControlsBtn.addEventListener('click', () => controlsModal.style.display = 'flex');
backBtn.addEventListener('click', () => controlsModal.style.display = 'none');

// Menu de Settings
settingsBtn.addEventListener('click', () => settingsModal.style.display = 'flex');
pauseSettingsBtn.addEventListener('click', () => settingsModal.style.display = 'flex');
closeSettingsBtn.addEventListener('click', () => {
    settingsModal.style.display = 'none';
    if (isGuiOpen && !isLocked) {
        isGuiOpen = false;
        renderer.domElement.requestPointerLock();
    }
});

// --- SETTINGS (AUDIO, SENS, LUZ) ---
const volMaster = document.getElementById('vol-master');
const volMusic = document.getElementById('vol-music');
const volSfx = document.getElementById('vol-sfx');
const sensMouse = document.getElementById('sens-mouse');

const sfxSons = [somTiroRPG, somAmmo, somMorte, somTiroShotgun, somReload];

volMaster.addEventListener('input', (e) => {
    listener.setMasterVolume(parseFloat(e.target.value));
});

volMusic.addEventListener('input', (e) => {
    musicaMenu.setVolume(parseFloat(e.target.value));
});

volSfx.addEventListener('input', (e) => {
    const scale = parseFloat(e.target.value);
    // Somente atualiza os volumes para manter a proporção
    somTiroRPG.setVolume(0.7 * scale);
    somAmmo.setVolume(0.9 * scale);
    somMorte.setVolume(0.8 * scale);
    somTiroShotgun.setVolume(0.7 * scale);
    somReload.setVolume(0.6 * scale);
});

sensMouse.addEventListener('input', (e) => {
    mouseLook.sensitivity = parseFloat(e.target.value);
});

// Inicializar volumes baseados nos inputs
listener.setMasterVolume(parseFloat(volMaster.value));
musicaMenu.setVolume(parseFloat(volMusic.value));
const initialSfxScale = parseFloat(volSfx.value);
somTiroRPG.setVolume(0.7 * initialSfxScale);
somAmmo.setVolume(0.9 * initialSfxScale);
somMorte.setVolume(0.8 * initialSfxScale);
somTiroShotgun.setVolume(0.7 * initialSfxScale);
somReload.setVolume(0.6 * initialSfxScale);
mouseLook.sensitivity = parseFloat(sensMouse.value);

// Lógica dos Toggles de Luz
const checkAmbient = document.getElementById('check-ambient');
const checkDirectional = document.getElementById('check-directional');
const checkPoint = document.getElementById('check-point');
const checkTorches = document.getElementById('check-torches'); // Pode ser null se não existir no HTML

checkAmbient.addEventListener('change', (e) => luzAmbiente.visible = e.target.checked);
checkDirectional.addEventListener('change', (e) => luzDirecional.visible = e.target.checked);
checkPoint.addEventListener('change', (e) => {
    luzPonto1.visible = e.target.checked;
    luzPonto2.visible = e.target.checked;
});
if (checkTorches) {
    checkTorches.addEventListener('change', (e) => {
        const v = e.target.checked;
        torchLights.forEach(t => {
            t.light.visible = v;
            if (t.flameMesh) t.flameMesh.visible = v;
            if (t.emberMesh) t.emberMesh.visible = v;
        });
    });
}

// Lógica do Menu de Pausa
const resumeBtn = document.getElementById('resume-btn');
// pauseMenu já declarado acima

resumeBtn.addEventListener('click', () => {
    pauseMenu.style.display = 'none';
    controlsModal.style.display = 'none';
    renderer.domElement.requestPointerLock();
    // Música continua (não é preciso fazer nada)
});

pauseControlsBtn.addEventListener('click', () => {
    controlsModal.style.display = 'flex'; // Reutilizamos o modal de controlos
});

document.addEventListener('mousemove', (e) => {
    if (!isLocked) {
        return;
    }

    if (ignorarProximoMouseMove) {
        ignorarProximoMouseMove = false;
        return;
    }

    const dx = THREE.MathUtils.clamp(e.movementX, -mouseLook.maxDelta, mouseLook.maxDelta);
    const dy = THREE.MathUtils.clamp(e.movementY, -mouseLook.maxDelta, mouseLook.maxDelta);

    mouseLook.yaw -= dx * mouseLook.sensitivity;
    mouseLook.pitch -= dy * mouseLook.sensitivity;
    mouseLook.pitch = THREE.MathUtils.clamp(
        mouseLook.pitch,
        -mouseLook.pitchLimit,
        mouseLook.pitchLimit
    );
}, false);

// Removido o click genérico para não conflitar com o menu
/*
document.addEventListener('click', () => {
    renderer.domElement.requestPointerLock();
}, false);
*/


// Estado das teclas
const estadoTeclas = { w: false, a: false, s: false, d: false };

// -------------------------------------------------------------------
// MODO VIAGEM (noclip / spectator)
// -------------------------------------------------------------------
let modoViagemAtivo = false;
const velocidadeModoViagem = 22.0;
const velocidadeVerticalModoViagem = 14.0;

document.addEventListener('keydown', (e) => {
    // ESC: Pausa explícita — garante que isGuiOpen não bloqueia o pause menu
    if (e.code === 'Escape') {
        if (jogoIniciado && isLocked) {
            isGuiOpen = false; // Não é o GUI, é a pausa normal
            // O browser já trata de libertar o pointer lock ao receber ESC
        }
        return;
    }

    if (e.code === 'Space') {
        e.preventDefault();
        if (!modoViagemAtivo) {
            if (!e.repeat && estaNoChao) {
                velocidadeVertical = impulsoSalto;
                estaNoChao = false;
            }
        } else {
            estadoTeclas.up = true;
        }
        return;
    }

    if (e.code === 'KeyE') {
        if (!e.repeat && isLocked) {
            const portalPerto = getPortalPerto();
            if (portalPerto) {
                // Portal do boss (2º andar): vitória
                if (salaAtual === 1 && camara.position.y > 6) {
                    mostrarLevelComplete({
                        title: 'VITÓRIA!',
                        killsText: `${kills} inimigos eliminados`,
                        onContinue: resetRunAndResume,
                    });
                } else if (salaAtual === 1) {
                    const inimigosNivel1 = inimigos.filter(en => en?.container?.userData?.level === 1);
                    const total = inimigosNivel1.length;
                    const mortos = inimigosNivel1.filter(en => en && en.state === 'DEAD').length;
                    mostrarLevelComplete({
                        title: 'FINAL DO NÍVEL 1',
                        killsText: `${mortos}/${total}`,
                        mode: 'nextLevel',
                        buttonText: 'IR PARA O NÍVEL 2',
                        onNextLevel: avancarSala,
                    });
                } else if (salaAtual === 2) {
                    const inimigosNivel2 = inimigos.filter(en => en?.container?.userData?.level === 2);
                    const total = inimigosNivel2.length;
                    const mortos = inimigosNivel2.filter(en => en && en.state === 'DEAD').length;
                    mostrarLevelComplete({
                        title: 'FINAL DO NÍVEL 2',
                        killsText: `${mortos}/${total}`,
                        mode: 'nextLevel',
                        buttonText: 'IR PARA O FOSSO (NÍVEL 3)',
                        onNextLevel: avancarSala,
                    });
                }
            } else {
                const elevPerto = getElevadorPerto();
                if (elevPerto) {
                    elevPerto.userData.isUp = !elevPerto.userData.isUp;
                } else {
                    alternarPortaProxima();
                }
            }
        }
        return;
    }

    switch (e.code) {
        case 'KeyW': estadoTeclas.w = true; break;
        case 'KeyS': estadoTeclas.s = true; break;
        case 'KeyA': estadoTeclas.a = true; break;
        case 'KeyD': estadoTeclas.d = true; break;
        case 'ShiftLeft': estadoTeclas.shift = true; break;
        case 'ControlLeft':
        case 'ControlRight':
            estadoTeclas.down = true;
            break;
        case 'KeyV':
            if (!e.repeat && jogoIniciado) {
                modoViagemAtivo = !modoViagemAtivo;
                // Ao ativar, parar a queda para evitar “pulos”
                if (modoViagemAtivo) {
                    velocidadeVertical = 0;
                    estaNoChao = false;
                }
                console.log('Modo viagem:', modoViagemAtivo ? 'ON' : 'OFF');
            }
            break;
        case 'KeyM': // Alternar Câmaras (T5)
            if (!e.repeat && isLocked) {
                camaraAtiva = (camaraAtiva === camara) ? camaraOrtografica : camara;

                // Esconder tetos se estivermos no mapa, mostrar se estivermos em FPS
                const noMapa = (camaraAtiva === camaraOrtografica);
                tetos.forEach(t => t.visible = !noMapa);

                // Ocultar o nevoeiro de guerra quando vemos o mapa completo
                if (typeof fogPlane !== 'undefined') {
                    fogPlane.visible = !noMapa;
                }

                // O modelo do personagem agora é o inimigo, não precisa ser escondido

                // --- AJUSTES VISUAIS PARA O MAPA (T5) ---
                luzAmbiente.intensity = noMapa ? 1.5 : 0.2; // Mais luz no mapa
                cena.fog = noMapa ? null : nevoeiroOriginal; // Sem nevoeiro no mapa
                document.getElementById('crosshair').style.display = noMapa ? 'none' : 'block';

                console.log("Câmara alterada para: " + (noMapa ? "Ortográfica (Luz Max + Nevoeiro Off)" : "Perspetiva"));
            }
            break;
        case 'Digit1': // Mudar para Shotgun
            if (jogoIniciado && isLocked) trocarArma(1);
            break;
        case 'Digit2': // Mudar para RPG (se tiver)
            if (jogoIniciado && isLocked) trocarArma(2);
            break;
        case 'Digit3': // Ficar desarmado
            if (jogoIniciado && isLocked) trocarArma(3);
            break;

        case 'Digit7': // Alternar Luz Ambiente (T8)
            luzAmbiente.visible = !luzAmbiente.visible;
            checkAmbient.checked = luzAmbiente.visible;
            break;
        case 'Digit8': // Alternar Luz Direcional (T8)
            luzDirecional.visible = !luzDirecional.visible;
            checkDirectional.checked = luzDirecional.visible;
            break;
        case 'KeyI': // Menu de Configuração Rápido (T8)
            if (jogoIniciado) {
                if (isLocked) {
                    isGuiOpen = true;
                    document.exitPointerLock();
                    settingsModal.style.display = 'flex';
                } else if (isGuiOpen) {
                    isGuiOpen = false;
                    settingsModal.style.display = 'none';
                    renderer.domElement.requestPointerLock();
                }
            }
            break;
        case 'Digit9': // Alternar Luzes de Ponto (T8)
            luzPonto1.visible = !luzPonto1.visible;
            luzPonto2.visible = !luzPonto2.visible;
            checkPoint.checked = luzPonto1.visible; // Sincronizar com menu
            break;
        case 'Digit0': // Alternar Tochas (T8)
            {
                const torchesOn = torchLights.length > 0 ? torchLights[0].light.visible : true;
                const novoEstado = !torchesOn;
                torchLights.forEach(t => {
                    t.light.visible = novoEstado;
                    if (t.flameMesh) t.flameMesh.visible = novoEstado;
                    if (t.emberMesh) t.emberMesh.visible = novoEstado;
                });
                if (checkTorches) checkTorches.checked = novoEstado;
            }
            break;
    }
});

document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
    }

    switch (e.code) {
        case 'KeyW': estadoTeclas.w = false; break;
        case 'KeyS': estadoTeclas.s = false; break;
        case 'KeyA': estadoTeclas.a = false; break;
        case 'KeyD': estadoTeclas.d = false; break;
        case 'ShiftLeft': estadoTeclas.shift = false; break;
        case 'ControlLeft':
        case 'ControlRight':
            estadoTeclas.down = false;
            break;
        case 'Space':
            estadoTeclas.up = false;
            break;
    }
});

const relogio = new THREE.Clock();

// Configurações de Movimento (Estilo Quake - T4)
const velocidadeBase = 12.0;
const aceleracao = 80.0;
const friccao = 10.0;
const velocidadeJogador = new THREE.Vector3(); // Vetor de inércia

// -------------------------------------------------------------------
// 5. CICLO DE ANIMAÇÃO / RENDER LOOP
// -------------------------------------------------------------------
window.addEventListener('resize', onWindowResize, false);
function onWindowResize() {
    // Atualizar Perspetiva
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();

    // Atualizar Ortográfica (T5)
    const aspetoNovo = window.innerWidth / window.innerHeight;
    camaraOrtografica.left = -tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.right = tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.top = tamanhoMapa / 2;
    camaraOrtografica.bottom = -tamanhoMapa / 2;
    camaraOrtografica.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
}

// --- FPS Counter vars ---
let _fpsFrames = 0;
let _fpsLastTime = performance.now();

function loop() {
    requestAnimationFrame(loop);

    const delta = Math.min(relogio.getDelta(), 0.05);

    // FPS Counter — atualiza a cada 500ms
    _fpsFrames++;
    const _now = performance.now();
    if (_now - _fpsLastTime >= 500) {
        const fps = Math.round(_fpsFrames * 1000 / (_now - _fpsLastTime));
        const fpsDiv = document.getElementById('fps-counter');
        if (fpsDiv && fpsDiv.style.display !== 'none') {
            fpsDiv.textContent = `FPS: ${fps}`;
            fpsDiv.style.color = fps >= 50 ? '#33ff33' : fps >= 30 ? '#ffaa00' : '#ff3333';
            fpsDiv.style.textShadow = fps >= 50 ? '0 0 6px rgba(0,255,0,0.5)' : fps >= 30 ? '0 0 6px rgba(255,170,0,0.5)' : '0 0 6px rgba(255,0,0,0.5)';
        }
        _fpsFrames = 0;
        _fpsLastTime = _now;
    }

    camara.rotation.y = mouseLook.yaw;
    camara.rotation.x = mouseLook.pitch;

    // Atualizar Movimento FPS (T4 - Estilo Quake)
    if (isLocked === true) {
        const inputDir = new THREE.Vector3();
        const frente = new THREE.Vector3();
        camara.getWorldDirection(frente);
        frente.y = 0;
        frente.normalize();
        const direita = new THREE.Vector3().crossVectors(frente, eixoY).normalize();

        // Determinar direção do input
        if (estadoTeclas.w) inputDir.add(frente);
        if (estadoTeclas.s) inputDir.sub(frente);
        if (estadoTeclas.a) inputDir.sub(direita);
        if (estadoTeclas.d) inputDir.add(direita);
        inputDir.normalize();

        if (!modoViagemAtivo) {
            // Aplicar Aceleração
            const multiAcel = estadoTeclas.shift ? 1.8 : 1.0;
            const targetVel = inputDir.multiplyScalar(velocidadeBase * multiAcel);

            // Interpolação suave para inércia
            velocidadeJogador.lerp(targetVel, aceleracao * delta / 10);

            // Aplicar Movimento com Colisões
            const movimento = velocidadeJogador.clone().multiplyScalar(delta);

            // Deslizar em paredes (Sliding)
            const novoX = camara.position.x + movimento.x;
            if (!colideComMundo(novoX, camara.position.z)) {
                camara.position.x = novoX;
            } else {
                velocidadeJogador.x = 0; // Para ao bater
            }

            const novoZ = camara.position.z + movimento.z;
            if (!colideComMundo(camara.position.x, novoZ)) {
                camara.position.z = novoZ;
            } else {
                velocidadeJogador.z = 0;
            }

            // Head Bobbing (Oscilação da câmara ao andar)
            if (inputDir.lengthSq() > 0 && estaNoChao) {
                const freq = estadoTeclas.shift ? 12 : 8;
                const amp = estadoTeclas.shift ? 0.15 : 0.08;
                camara.position.y += Math.sin(relogio.elapsedTime * freq) * amp * delta * 10;
            }
        } else {
            // Modo viagem: sem colisões, sem inércia, movimento mais “solto”
            const multiAcel = estadoTeclas.shift ? 1.8 : 1.0;
            const v = velocidadeModoViagem * multiAcel;
            camara.position.x += inputDir.x * v * delta;
            camara.position.z += inputDir.z * v * delta;

            if (estadoTeclas.up) camara.position.y += velocidadeVerticalModoViagem * delta;
            if (estadoTeclas.down) camara.position.y -= velocidadeVerticalModoViagem * delta;

            // Evitar que “suba/desça” com o bobbing quando entra/sai de modos
            velocidadeJogador.set(0, 0, 0);
        }
    } else {
        // Se estiver em pausa, a velocidade abranda gradualmente
        velocidadeJogador.multiplyScalar(0.9);
    }

    if (!modoViagemAtivo) {
        // Detetar o chão dinamicamente
        // Verificamos tanto os colliders do mundo original como o novo mapa (groundColliders)
        // Detetar o chão — raycaster reutilizado (pre-allocated)
        _rayDown.set(camara.position, _vecDown);
        const objectsToCheck = colliders.filter(o => o?.userData?.skipGroundRay !== true);
        const intersects = _rayDown.intersectObjects(objectsToCheck, false);
        if (intersects.length > 0) {
            alturaChao = intersects[0].point.y + 3;
        } else {
            alturaChao = 3;
        }

        velocidadeVertical -= gravidade * delta;
        camara.position.y += velocidadeVertical * delta;

        if (camara.position.y <= alturaChao) {
            camara.position.y = alturaChao;
            velocidadeVertical = 0;
            estaNoChao = true;
        }
    }

    // --- ATUALIZAR MODELO DO JOGADOR ---
    // O corpo do jogador segue a câmara, mas fica ligeiramente abaixo
    // para que a câmara simule os "olhos" ou a cabeça.
    playerMesh.position.copy(camara.position);
    playerMesh.position.y -= 0.8; // Desce o centro do corpo
    // Fazer o corpo rodar com a câmara apenas no eixo Y (esquerda/direita)
    const euler = new THREE.Euler().setFromQuaternion(camara.quaternion, 'YXZ');
    playerMesh.rotation.y = euler.y;

    // --- LÓGICA DE PICKUPS E PROJÉTEIS ---
    if (jogoIniciado && isLocked) {
        // Recoil suave — lerp no game loop
        if (modeloArmaCamera) {
            const speed = weaponRecoilTarget > weaponRecoilCurrent ? 30 : 10; // kick rápido, retorno lento
            weaponRecoilCurrent = THREE.MathUtils.lerp(weaponRecoilCurrent, weaponRecoilTarget, speed * delta);
            modeloArmaCamera.position.z = weaponBaseZ + weaponRecoilCurrent;
        }
        // Animar Pickups
        for (let obj of objetosAnimados) {
            if (obj && obj.visible && (obj.userData.active !== false)) {
                obj.rotation.y += 1 * delta;
                if (obj !== ammoRPGModel && obj !== ammoShotgunModel) obj.rotation.x += 0.5 * delta;
            }
        }

        // Checar colisões com portais do HUB e avisos de aproximação
        let approachingPortal = null;
        for (const portal of hubPortals) {
            const dist = Math.hypot(camara.position.x - portal.position.x, camara.position.z - portal.position.z);
            if (dist < 2.5) {
                if (portal.userData.mode === 'story') {
                    carregarMapa('story');
                    atualizarReferenciasPickups(); // Atualizar refs apos carregar o mapa
                    const spawn = layout?.room1 ? new THREE.Vector3(layout.room1.x, 3, layout.room1.z) : new THREE.Vector3(0, 3, 0);
                    camara.position.copy(spawn);
                    camara.rotation.set(0, Math.PI, 0);
                    mouseLook.yaw = Math.PI;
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
                    camara.position.z -= 5; // afastar do portal para nao reentrar logo
                } else if (portal.userData.mode === 'deathmatch') {
                    carregarMapa('deathmatch');
                    const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
                    camara.position.copy(spawn);
                    camara.rotation.set(0, Math.PI, 0);
                    mouseLook.yaw = Math.PI;
                    mouseLook.pitch = 0;
                    velocidadeJogador.set(0, 0, 0);
                    salaAtual = 3;
                    document.getElementById('quake-hud').style.display = 'flex';
                    document.getElementById('crosshair').style.display = 'block';
                    jogoIniciado = true;
                    atualizarHUD();
                }
            } else if (dist < 25 && portal.position.z > camara.position.z && Math.abs(camara.position.x - portal.position.x) < 10) {
                // Se estiver no corredor (raio de visão frontal e alinhado no eixo X)
                approachingPortal = portal;
            }
        }

        const warningDiv = document.getElementById('corridor-warning');
        if (warningDiv) {
            if (approachingPortal) {
                let text = "";
                let color = "";
                if (approachingPortal.userData.mode === 'story') {
                    text = "MODO HISTÓRIA";
                    color = "#ff3333";
                } else if (approachingPortal.userData.mode === 'deathmatch') {
                    text = "MODO INFINITO";
                    color = "#3333ff";
                } else if (approachingPortal.userData.mode === 'levelSelect') {
                    text = "SELEÇÃO DE NÍVEIS";
                    color = "#33ff33";
                }
                warningDiv.innerText = text;
                warningDiv.style.color = color;
                warningDiv.style.textShadow = `0 0 10px ${color}`;
                warningDiv.style.display = 'block';
            } else {
                warningDiv.style.display = 'none';
            }
        }

        // Apanhar Arma
        if (weaponPickupModel && weaponPickupModel.visible) {
            // Distância só em X/Z para não penalizar a altura da câmara.
            if (distanciaHorizontal(camara.position, weaponPickupModel.position) < 2.6) {
                weaponPickupModel.visible = false; // Esconder do chão
                console.log('RPG apanhado!');
                trocarArma(2); // Muda automaticamente para o RPG
            }
        }

        // Apanhar Munição RPG
        if (ammoRPGModel) {
            if (!ammoRPGModel.userData.active) {
                ammoRPGRespawnTimer -= delta;
                if (ammoRPGRespawnTimer <= 0) {
                    ammoRPGModel.userData.active = true;
                    ammoRPGModel.visible = true;
                }
            } else {
                if (distanciaHorizontal(camara.position, ammoRPGModel.position) < 2.6) {
                    municaoRPG += 5; // Mísseis
                    atualizarHUD();
                    if (somAmmo.buffer) { somAmmo.play(); }
                    ammoRPGModel.userData.active = false;
                    ammoRPGRespawnTimer = AMMO_RESPAWN_TIME;
                    ammoRPGModel.visible = false;
                }
            }
        }

        // Apanhar Munição Shotgun
        if (ammoShotgunModel) {
            if (!ammoShotgunModel.userData.active) {
                ammoShotgunRespawnTimer -= delta;
                if (ammoShotgunRespawnTimer <= 0) {
                    ammoShotgunModel.userData.active = true;
                    ammoShotgunModel.visible = true;
                }
            } else {
                if (distanciaHorizontal(camara.position, ammoShotgunModel.position) < 2.6) {
                    municaoShotgun += 15; // Cartuchos de shotgun
                    atualizarHUD();
                    if (somAmmo.buffer) { somAmmo.play(); }
                    ammoShotgunModel.userData.active = false;
                    ammoShotgunRespawnTimer = AMMO_RESPAWN_TIME;
                    ammoShotgunModel.visible = false;
                }
            }
        }

        // Apanhar munições extra (Nível 2 e Drops)
        for (const p of extraAmmoPickups) {
            if (!p || !p.userData || p.userData.isExtraPickup !== true) continue;

            // Só ignorar se for munição fixa de outro nível
            if (!p.userData.isDrop && p.userData.level !== undefined && p.userData.level !== salaAtual) continue;

            if (!p.userData.active) {
                if (p.userData.isDrop) continue; // Nunca respawna drops
                p.userData.respawnTimer -= delta;
                if (p.userData.respawnTimer <= 0) {
                    p.userData.active = true;
                    p.visible = true;
                }
                continue;
            }

            if (distanciaHorizontal(camara.position, p.position) < 2.6) {
                if (p.userData.pickupType === 'shotgun') {
                    municaoShotgun += 15;
                } else {
                    municaoRPG += 5;
                }
                atualizarHUD();
                if (somAmmo.buffer) { somAmmo.play(); }

                p.userData.active = false;
                p.visible = false;
                if (p.userData.isDrop) {
                    p.userData.isExtraPickup = false; // Remove definitivamente
                    cena.remove(p);
                } else {
                    p.userData.respawnTimer = AMMO_RESPAWN_TIME;
                }
            }
        }

        // Apanhar Medkits (drops dos inimigos)
        for (let i = medkitsNoChao.length - 1; i >= 0; i--) {
            const mk = medkitsNoChao[i];
            if (!mk) {
                medkitsNoChao.splice(i, 1);
                continue;
            }

            if (distanciaHorizontal(camara.position, mk.position) < 2.2) {
                playerHP = Math.min(100, playerHP + MEDKIT_HEAL);
                atualizarHUD();
                cena.remove(mk);
                medkitsNoChao.splice(i, 1);
            }
        }

        // Movimentar Projéteis
        for (let i = projeteis.length - 1; i >= 0; i--) {
            const p = projeteis[i];
            p.lifetime -= delta;

            if (p.lifetime <= 0) {
                cena.remove(p.mesh);
                projeteis.splice(i, 1);
                continue;
            }

            // Mover míssil
            const mov = p.velocity.clone().multiplyScalar(delta);
            p.mesh.position.add(mov);

            // Colisões do míssil/bala
            const missilSphere = new THREE.Sphere(p.mesh.position, (p.type === 'rpg') ? 0.3 : (p.type === 'enemy_fireball' ? 0.25 : 0.1));
            let hit = false;
            let hitPoint = p.mesh.position.clone();

            // 1. Paredes
            for (let j = 0; j < colliders.length; j += 1) {
                const c = colliders[j];
                if (c?.userData?.active === false) continue;
                colliderBoxes[j].setFromObject(c);
                if (colliderBoxes[j].intersectsSphere(missilSphere)) {
                    hit = true;
                    break;
                }
            }

            // 1.5 Colisão com o Chão!
            if (p.mesh.position.y <= 0.2) {
                hit = true;
            }

            // 2. Inimigos ou Jogador (Impacto Direto)
            let hitBoss = false;
            if (!hit) {
                if (p.type === 'enemy_fireball') {
                    const playerCenter = new THREE.Vector3(camara.position.x, camara.position.y - 1.0, camara.position.z);
                    if (missilSphere.center.distanceTo(playerCenter) < 0.6 + missilSphere.radius) {
                        hit = true;
                        levarDano(p.damage);
                    }
                } else {
                    for (const ini of inimigos) {
                        if (ini.state !== 'DEAD') {
                            ini.colliderSphere.center.set(
                                ini.container.position.x,
                                ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                                ini.container.position.z
                            );
                            if (ini.colliderSphere.intersectsSphere(missilSphere)) {
                                hit = true;
                                break;
                            }
                        }
                    }
                    // Boss hit check
                    if (!hit && boss && boss.state !== 'DEAD' && boss.isActive) {
                        boss.colliderSphere.center.set(
                            boss.container.position.x,
                            boss.container.position.y + boss.colliderOffsetY,
                            boss.container.position.z
                        );
                        if (boss.colliderSphere.intersectsSphere(missilSphere)) {
                            hit = true;
                            hitBoss = true;
                        }
                    }
                }
            }

            if (hit) {
                if (p.type === 'rpg') {
                    // EXPLOSÃO RPG: Dano em Área (Splash Damage)
                    const raioExplosao = 4.0;
                    let rpgFezDano = false;
                    for (const ini of inimigos) {
                        if (ini.state !== 'DEAD') {
                            const enemyCenter = new THREE.Vector3(
                                ini.container.position.x,
                                ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                                ini.container.position.z
                            );
                            const distToExplosion = enemyCenter.distanceTo(hitPoint);
                            if (distToExplosion <= raioExplosao) {
                                const eraVivo = ini.state !== 'DEAD';
                                ini.takeDamage(45);
                                rpgFezDano = true;
                                if (eraVivo && ini.state === 'DEAD') {
                                    onEnemyKilled(ini, 2);
                                }
                            }
                        }
                    }
                    // RPG splash no boss
                    if (boss && boss.state !== 'DEAD' && boss.isActive) {
                        const bossCenter = new THREE.Vector3(boss.container.position.x, boss.container.position.y + boss.colliderOffsetY, boss.container.position.z);
                        if (bossCenter.distanceTo(hitPoint) <= raioExplosao) {
                            const eraVivo = boss.state !== 'DEAD';
                            boss.takeDamage(45, 'rpg');
                            rpgFezDano = true;
                            if (eraVivo && boss.state === 'DEAD') onBossDefeated();
                        }
                    }

                    if (rpgFezDano) {
                        showHitmarker();
                    }

                    // EFEITO VISUAL RPG: Shockwave
                    const geomExplosao = new THREE.SphereGeometry(1, 16, 16);
                    const matExplosao = new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.6, depthWrite: false });
                    const shockwave = new THREE.Mesh(geomExplosao, matExplosao);
                    shockwave.position.copy(hitPoint);
                    cena.add(shockwave);

                    explosioes.push({
                        mesh: shockwave,
                        scale: 1.0,
                        maxScale: raioExplosao,
                        lifetime: 0.3
                    });

                    // PARTÍCULAS RPG
                    const cores = [0xff4400, 0xff8800, 0xffcc00, 0xffffff, 0xff2200];
                    for (let pIdx = 0; pIdx < 25; pIdx++) {
                        const geomP = new THREE.SphereGeometry(0.08 + Math.random() * 0.1, 4, 4);
                        const matP = new THREE.MeshBasicMaterial({
                            color: cores[Math.floor(Math.random() * cores.length)],
                            transparent: true,
                            opacity: 1.0,
                            depthWrite: false
                        });
                        const meshP = new THREE.Mesh(geomP, matP);
                        meshP.position.copy(hitPoint);
                        cena.add(meshP);

                        const vel = new THREE.Vector3(
                            (Math.random() - 0.5) * 2,
                            Math.random() * 1.5,
                            (Math.random() - 0.5) * 2
                        ).normalize().multiplyScalar(3.0 + Math.random() * 5.0);

                        particulas.push({
                            mesh: meshP,
                            velocity: vel,
                            lifetime: 0.5 + Math.random() * 0.3,
                            maxLifetime: 0.6
                        });
                    }
                } else if (p.type === 'shotgun') {
                    // IMPACTO SHOTGUN: Dano a inimigos muito perto do raio de impacto
                    const raioImpacto = 1.0;
                    let shotgunFezDano = false;
                    for (const ini of inimigos) {
                        if (ini.state !== 'DEAD') {
                            const distToImpact = ini.container.position.distanceTo(hitPoint);
                            if (distToImpact <= raioImpacto) {
                                const eraVivo = ini.state !== 'DEAD';
                                ini.takeDamage(p.damage);
                                shotgunFezDano = true;
                                if (eraVivo && ini.state === 'DEAD') {
                                    onEnemyKilled(ini, 1);
                                }
                            }
                        }
                    }
                    // Shotgun direto no boss
                    if (hitBoss && boss && boss.state !== 'DEAD' && boss.isActive) {
                        const eraVivo = boss.state !== 'DEAD';
                        boss.takeDamage(p.damage, 'shotgun');
                        shotgunFezDano = true;
                        if (eraVivo && boss.state === 'DEAD') onBossDefeated();
                    }

                    if (shotgunFezDano) {
                        showHitmarker();
                    }

                    // Pequena faísca
                    const geomFaisca = new THREE.SphereGeometry(0.15, 4, 4);
                    const matFaisca = new THREE.MeshBasicMaterial({ color: 0xffffaa, transparent: true, opacity: 0.8 });
                    const faisca = new THREE.Mesh(geomFaisca, matFaisca);
                    faisca.position.copy(hitPoint);
                    cena.add(faisca);
                    explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.5, lifetime: 0.1 });
                } else if (p.type === 'enemy_fireball') {
                    // Pequena faísca vermelha
                    const geomFaisca = new THREE.SphereGeometry(0.3, 8, 8);
                    const matFaisca = new THREE.MeshBasicMaterial({ color: 0xff3300, transparent: true, opacity: 0.8 });
                    const faisca = new THREE.Mesh(geomFaisca, matFaisca);
                    faisca.position.copy(hitPoint);
                    cena.add(faisca);
                    explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.8, lifetime: 0.15 });
                }

                cena.remove(p.mesh);
                projeteis.splice(i, 1); // Destrói o projétil
            }
        }

        // --- ATUALIZAR EXPLOSÕES (SHOCKWAVES) ---
        for (let i = explosioes.length - 1; i >= 0; i--) {
            const exp = explosioes[i];
            exp.lifetime -= delta;
            exp.scale += (exp.maxScale / 0.3) * delta;
            exp.mesh.scale.set(exp.scale, exp.scale, exp.scale);
            exp.mesh.material.opacity = Math.max(0, (exp.lifetime / 0.3) * 0.6);
            if (exp.lifetime <= 0) {
                cena.remove(exp.mesh);
                explosioes.splice(i, 1);
            }
        }

        // --- ATUALIZAR PARTÍCULAS DE EXPLOSÃO ---
        for (let i = particulas.length - 1; i >= 0; i--) {
            const p = particulas[i];
            p.lifetime -= delta;
            if (p.lifetime <= 0) {
                cena.remove(p.mesh);
                particulas.splice(i, 1);
                continue;
            }
            // Mover com gravidade
            p.velocity.y -= 9.8 * delta;
            p.mesh.position.addScaledVector(p.velocity, delta);
            // Fade e shrink
            const pct = p.lifetime / p.maxLifetime;
            p.mesh.material.opacity = pct;
            p.mesh.scale.setScalar(pct);
        }
    }

    // Animacao das portas (abre para cima)
    for (const porta of portas) {
        const targetY = porta.userData.isOpen ? porta.userData.openY : porta.userData.closedY;
        porta.position.y = THREE.MathUtils.damp(porta.position.y, targetY, porta.userData.animSpeed, delta);
    }

    // Animação dos elevadores
    for (const elev of elevadores) {
        const targetY = elev.userData.isUp ? elev.userData.topY : elev.userData.groundY;
        elev.position.y = THREE.MathUtils.damp(elev.position.y, targetY, elev.userData.animSpeed, delta);
    }

    const portalPerto = isLocked ? getPortalPerto() : null;
    const portaPerto = (!portalPerto && isLocked) ? getPortaPerto() : null;
    const elevPerto = (!portalPerto && !portaPerto && isLocked) ? getElevadorPerto() : null;
    const alvo = portalPerto || portaPerto || elevPerto;

    dicaInteracao.style.display = alvo ? 'block' : 'none';
    if (alvo) {
        if (portalPerto) {
            dicaInteracao.textContent = salaAtual === 1 ? 'Prime E para ir para o Nível 2' : 'Prime E para descer ao fosso (Nível 3)';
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

    // --- ATUALIZAR ANIMAÇÃO (só quando o jogo está a correr, não em pausa) ---
    if (jogoIniciado && isLocked) {
        if (mixer) mixer.update(delta);
    }

    // --- FLICKERING DAS TOCHAS (efeito de chama viva) ---
    const t = relogio.elapsedTime;
    for (const torch of torchLights) {
        // Ruido quasi-aleatório com múltiplas frequências
        const flicker = 0.7 + 0.3 * Math.sin(t * 7.3 + torch.light.position.x)
            + 0.15 * Math.sin(t * 13.1 + torch.light.position.z)
            + 0.05 * Math.sin(t * 23.7);
        torch.light.intensity = torch.baseIntensity * flicker;
        // Escalar a chama verticalmente para dar sensação de movimento
        if (torch.flameMesh) {
            torch.flameMesh.scale.y = 0.85 + 0.3 * Math.sin(t * 11.0 + torch.light.position.x);
            torch.flameMesh.scale.x = 0.9 + 0.1 * Math.sin(t * 9.0);
        }
        // Pulsar o brilho da brasa
        if (torch.emberMesh && torch.emberMesh.material) {
            torch.emberMesh.material.emissiveIntensity = 1.5 + 0.8 * Math.sin(t * 8.5 + torch.light.position.z);
        }
    }

    // --- ATUALIZAR INIMIGOS ---
    if (jogoIniciado && isLocked) {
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
                const dir = new THREE.Vector3().subVectors(target, origin).normalize();

                const geom = new THREE.DodecahedronGeometry(0.35, 0);
                const mat = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
                const fireball = new THREE.Mesh(geom, mat);
                fireball.position.copy(origin);
                cena.add(fireball);

                projeteis.push({
                    mesh: fireball,
                    velocity: dir.multiplyScalar(12), // Velocidade do projétil inimigo
                    lifetime: 5.0,
                    type: 'enemy_fireball',
                    damage: result.damage
                });
            }
        }
    }

    // --- ATUALIZAR BOSS ---
    if (jogoIniciado && isLocked && boss && boss.state !== 'DEAD') {
        // Auto-abrir porta do boss quando jogador se aproxima (2º andar)
        if (bossDoorRef && !bossDoorRef.userData.isOpen && camara.position.y > 6) {
            const doorPos = new THREE.Vector3();
            bossDoorRef.getWorldPosition(doorPos);
            if (camara.position.distanceTo(doorPos) < 7) {
                bossDoorRef.userData.isOpen = true;
                if (!bossArenaMessageShown) {
                    bossArenaMessageShown = true;
                    showBossMessage('⚠ PREPARE-TE PARA O BOSS! ⚠', 3.5);
                }
            }
        }

        // Ativar boss quando jogador entra na arena
        if (!boss.isActive && bossDoorRef?.userData.isOpen) {
            const arenaCenter = bossDoorRef.userData.arenaCenter;
            if (arenaCenter && camara.position.distanceTo(arenaCenter) < 16) {
                boss.isActive = true;
                boss.container.visible = true;
            }
        }

        // Update IA do boss
        const bossResult = boss.update(delta, camara.position, colliderBoxes);
        if (bossResult) {
            if (bossResult.type === 'melee') {
                levarDano(bossResult.damage);
            } else if (bossResult.type === 'projectile') {
                const origin = new THREE.Vector3(
                    boss.container.position.x,
                    boss.container.position.y + boss.colliderOffsetY,
                    boss.container.position.z
                );
                const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                const dir = new THREE.Vector3().subVectors(target, origin).normalize();
                const geom = new THREE.DodecahedronGeometry(0.5, 0);
                const mat = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
                const fb = new THREE.Mesh(geom, mat);
                fb.position.copy(origin);
                cena.add(fb);
                projeteis.push({ mesh: fb, velocity: dir.multiplyScalar(14), lifetime: 4.0, type: 'enemy_fireball', damage: bossResult.damage });
            }
        }
    } else if (jogoIniciado && boss) {
        boss.update(delta, camara.position, colliderBoxes); // atualiza mixer (inclui animação de morte)
    }

    // Boss HP bar
    {
        const bossHpFill = document.getElementById('boss-hp-fill');
        if (boss && boss.isActive) {
            bossHpBar.style.display = boss.state !== 'DEAD' ? 'block' : 'none';
            if (bossHpFill) bossHpFill.style.width = (boss.health / boss.maxHealth * 100) + '%';
        } else {
            bossHpBar.style.display = 'none';
        }
    }

    // --- ATUALIZAR CÂMARA DO MINIMAP (seguir jogador) ---
    if (jogoIniciado) {
        camaraOrtografica.position.x = camara.position.x;
        camaraOrtografica.position.z = camara.position.z;
        camaraOrtografica.lookAt(camara.position.x, 0, camara.position.z);

        // Revelar o Fog of War de forma suave (Gradiente Radial)
        const px = Math.floor((camara.position.x + fogSize / 2) / fogSize * fogRes);
        const py = Math.floor((camara.position.z + fogSize / 2) / fogSize * fogRes);

        if (fogCtx) {
            fogCtx.globalCompositeOperation = 'destination-out';

            const raioFog = 35; // Um raio maior para cobrir melhor a sala
            const gradient = fogCtx.createRadialGradient(px, py, 0, px, py, raioFog);
            gradient.addColorStop(0, 'rgba(0, 0, 0, 1)');      // Apaga 100% no centro (jogador)
            gradient.addColorStop(0.6, 'rgba(0, 0, 0, 0.5)');  // Apaga 50% mais longe
            gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');      // Borda suave sem apagar

            fogCtx.fillStyle = gradient;
            fogCtx.beginPath();
            fogCtx.arc(px, py, raioFog, 0, Math.PI * 2);
            fogCtx.fill();

            fogCtx.globalCompositeOperation = 'source-over';
            fogTexture.needsUpdate = true;
        }
    }

    // --- RENDER PRINCIPAL ---
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    renderer.render(cena, camaraAtiva);

    // --- MINIMAP (canto superior direito, sempre visível durante o jogo) ---
    if (jogoIniciado) {
        const mmSize = 180;
        const mmX = window.innerWidth - mmSize - 16;
        const mmY = 16;

        // Guardar estados das luzes para o mapa (mais iluminado)
        const fogAntes = cena.fog;
        const ambAntes = luzAmbiente.intensity;
        cena.fog = null;
        luzAmbiente.intensity = 1.5;

        renderer.setScissorTest(true);
        renderer.setScissor(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.setViewport(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.render(cena, camaraOrtografica);
        renderer.setScissorTest(false);

        // Repor estados originais
        cena.fog = fogAntes;
        luzAmbiente.intensity = ambAntes;

        // Repor viewport para o frame seguinte
        renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    }
}

loop();
