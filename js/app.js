import * as THREE from 'three';
import { FBXLoader } from 'FBXLoader';
import { GLTFLoader } from 'GLTFLoader';
import { GUI } from 'lil-gui';
import { buildWorld } from './world.js';
import { Enemy } from './enemy.js';

// -------------------------------------------------------------------
// 1. INICIALIZAÇÃO DA CENA, CÂMARA E RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000); // Fundo preto

// O "nevoeiro" ajuda com o feeling Retro e esconde limitações da BoxGeometry
const nevoeiroOriginal = new THREE.FogExp2(0x000000, 0.02);
cena.fog = nevoeiroOriginal;

const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
camara.position.set(0, 3, 0); // Voltar ao spawn original na Sala 1

// Importante: tudo o que for `camara.add(...)` (ex.: arma 1ª pessoa)
// só é renderizado se a câmara fizer parte do grafo da cena.
cena.add(camara);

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

let camaraAtiva = camara; // Começamos com a Perspetiva

// PERSONAGEM REMOVIDO TEMPORARIAMENTE A PEDIDO DO UTILIZADOR
let personagem = null;
let mixer = null;

const gltfLoader = new GLTFLoader();
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true; // Ligar sombras
document.body.appendChild(renderer.domElement);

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
const somTiroRPG  = carregarSom('./Sounds/firerpg2.wav',     false, 0.7);
const somAmmo     = carregarSom('./Sounds/pickammo.wav',     false, 0.9);
const somMorte    = carregarSom('./Sounds/deathenmies.wav',  false, 0.8);
const somTiroShotgun = carregarSom('./Sounds/shotgunsound.wav', false, 0.7);
const somReload   = carregarSom('./Sounds/reloadshotgun.wav', false, 0.6);

// -------------------------------------------------------------------
// 2. CONSTRUÇÃO DO MUNDO (Tarefa T2)
// -------------------------------------------------------------------
// Invoca o construtor do mundo primitivo (paredes, chãos)
const { objetosAnimados, colliders, portas = [], tetos = [], torchLights = [] } = buildWorld(cena);
const groundColliders = []; // Novo array para detetar o chão sem travar o movimento horizontal

// --- CARREGAR O MAPA INICIAL (START.GLB) ---
gltfLoader.load('./ObjetosExportados/start.glb', (gltf) => {
    const startMap = gltf.scene;
    startMap.scale.set(3, 3, 3); // Escalar se necessário
    
    // Centralizar o mapa dinamicamente para o ponto de spawn
    const box = new THREE.Box3().setFromObject(startMap);
    const center = box.getCenter(new THREE.Vector3());
    
    // Move o mapa para que o seu centro X/Z fique em (0, -70) e o chão (min Y) fique no 0
    startMap.position.x += (0 - center.x);
    startMap.position.z += (-70 - center.z);
    startMap.position.y += (0 - box.min.y); 
    
    cena.add(startMap);
    
    // Adicionar os meshes do mapa APENAS ao groundColliders para detetar altura
    // Se adicionarmos ao 'colliders' normal, as Bounding Boxes gigantes do modelo travam o movimento
    startMap.traverse((child) => {
        if (child.isMesh) {
            groundColliders.push(child);
        }
    });
    
    console.log("Mapa de início carregado e centrado!");
});
const colliderBoxes = colliders.map((mesh) => new THREE.Box3().setFromObject(mesh));
const jogadorRaio = 0.3;
const eixoY = new THREE.Vector3(0, 1, 0);
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

// --- INIMIGOS ---
// Instanciar dois inimigos na Sala 2
const inimigos = [
    new Enemy(0, 0, 45, cena, 1, 4.0), // Inimigo 1 (Grunt Normal): Patrulha + Raycast
    new Enemy(4, 0, 45, cena, 2, 7.0)  // Inimigo 2 (Grunt Veloz): Emboscada / Predição
];

// --- CARREGAR O MODELO DOS INIMIGOS (GRUNT .GLB) ---
gltfLoader.load('./Models/grunt.glb', (gltf) => {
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

// --- SISTEMA DE COMBATE E INVENTÁRIO ---
let kills = 0;
let gameOverAtivo = false; // Guard contra double-trigger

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
    const objectsToCheck = [...colliders, ...groundColliders];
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

function onEnemyKilled(enemy) {
    kills++;
    atualizarHUD();
    if (somMorte.buffer) {
        if (somMorte.isPlaying) somMorte.stop();
        somMorte.play();
    }
    droparMedkit(enemy);
}

function atualizarHUD() {
    const hudHp   = document.getElementById('hud-hp');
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
const projeteis = [];
const explosioes = [];   // Array para as Shockwaves
const particulas = [];   // Array para partículas de explosão
let modeloArmaCamera = null;

const weaponPickupModel = objetosAnimados.length > 0 ? objetosAnimados[0] : null;
const ammoRPGModel     = objetosAnimados.length > 1 ? objetosAnimados[1] : null;
const ammoShotgunModel = objetosAnimados.length > 2 ? objetosAnimados[2] : null;

if (ammoRPGModel) ammoRPGModel.userData = { active: true };
if (ammoShotgunModel) ammoShotgunModel.userData = { active: true };

let ammoRPGRespawnTimer = 0;
let ammoShotgunRespawnTimer = 0;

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

    // Viewmodel: não depender de luz/fog e não ser escondida por depth-test.
    modeloArmaCamera.traverse((child) => {
        if (!child.isMesh) {
            return;
        }

        const originalMat = Array.isArray(child.material) ? child.material[0] : child.material;
        const color = (originalMat && originalMat.color) ? originalMat.color : 0xffffff;
        const map = (originalMat && originalMat.map) ? originalMat.map : null;
        
        child.material = new THREE.MeshBasicMaterial({ color: color, map: map });
        child.material.depthTest = false;
        child.material.depthWrite = false;

        child.frustumCulled = false;
        child.castShadow = false;
        child.receiveShadow = false;
        child.renderOrder = 999;
    });

    modeloArmaCamera.position.set(0.3, -0.3, -0.8);
    modeloArmaCamera.rotation.set(0, Math.PI, 0);
    modeloArmaCamera.scale.set(0.3, 0.3, 0.3);
    
    // Ajustes específicos para a shotgun (ESTILO QUAKE: CENTRADA E DE FRENTE)
    if (armaAtual === 1) {
        modeloArmaCamera.position.set(0, -0.3, -0.6); // Centrada, ligeiramente mais baixa
        // O modelo parece estar modelado de lado (apontar para X). 
        // Rodar Math.PI / 2 (90 graus) deve alinhá-lo para a frente (-Z).
        modeloArmaCamera.rotation.set(0, Math.PI / 2, 0); 
        modeloArmaCamera.scale.set(0.6, 0.6, 0.6); // Um bocadinho maior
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
    shells.scale.set(0.5, 0.5, 0.5); // Escalar conforme necessário
    
    // Posicionar um pouco para cima para não ficar afundado no chão
    shells.position.y = 0.5;
    
    if (ammoShotgunModel) {
        ammoShotgunModel.add(shells);
        console.log("Munição da shotgun (shells) carregada.");
    }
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
        // Só deixa equipar o RPG se já o apanhou do chão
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
let canShoot = true; // Para gerir a cadência de tiro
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
        
        // Efeito de coice visual
        if (modeloArmaCamera) {
            modeloArmaCamera.position.z += 0.05;
            setTimeout(() => {
                if (modeloArmaCamera) modeloArmaCamera.position.z -= 0.05;
            }, 100);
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
            const pelletDamage = 3;
            const spread = 0.03;
            const range = 45;

            const baseDir = direction.clone().normalize();
            const raycaster = new THREE.Raycaster();
            raycaster.far = range;

            const worldTargets = [...colliders, ...groundColliders];

            let fezHit = false;
            let primeiroHitPoint = null;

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

                if (bestEnemy) {
                    fezHit = true;
                    if (!primeiroHitPoint) {
                        primeiroHitPoint = camara.position.clone().addScaledVector(pelletDir, bestT);
                    }

                    const eraVivo = bestEnemy.state !== 'DEAD';
                    bestEnemy.takeDamage(pelletDamage);
                    if (eraVivo && bestEnemy.state === 'DEAD') {
                        onEnemyKilled(bestEnemy);
                    }
                }
            }

            // Feedback visual simples quando acertou (evita sensação de "não está a funcionar")
            if (fezHit && primeiroHitPoint) {
                showHitmarker();
                const geomFaisca = new THREE.SphereGeometry(0.15, 4, 4);
                const matFaisca = new THREE.MeshBasicMaterial({ color: 0xffffaa, transparent: true, opacity: 0.8 });
                const faisca = new THREE.Mesh(geomFaisca, matFaisca);
                faisca.position.copy(primeiroHitPoint);
                cena.add(faisca);
                explosioes.push({ mesh: faisca, scale: 1.0, maxScale: 0.5, lifetime: 0.1 });
            }

            // Cadência
            setTimeout(() => { canShoot = true; }, 800);

        } else if (armaAtual === 2) {
            // RPG
            if (somTiroRPG.buffer) {
                if (somTiroRPG.isPlaying) somTiroRPG.stop();
                somTiroRPG.play();
            }

            const geometry = new THREE.CylinderGeometry(0.15, 0.15, 0.8, 8);
            const material = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
            const missil = new THREE.Mesh(geometry, material);
            missil.position.copy(camara.position);
            missil.quaternion.copy(camara.quaternion);
            missil.rotateX(Math.PI / 2);
            cena.add(missil);
            
            projeteis.push({
                mesh: missil,
                velocity: direction.multiplyScalar(30.0),
                lifetime: 3.0,
                type: 'rpg'
            });

            setTimeout(() => { canShoot = true; }, 1200);
        }
    }
});

// Atualizar HUD inicial
atualizarHUD();

function levarDano(dano) {
    if (gameOverAtivo) return; // Ignorar dano depois do game over já ter disparado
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
        gui.domElement.style.display = 'none'; // Esconder lil-gui no game over

        // Esconder HUD de jogo e mostrar Game Over
        document.getElementById('quake-hud').style.display = 'none';
        document.getElementById('minimap-container').style.display = 'none';
        document.getElementById('crosshair').style.display = 'none';

        const goOverlay = document.getElementById('game-over-overlay');
        document.getElementById('go-kills-text').textContent = `KILLS: ${kills}`;
        goOverlay.style.display = 'flex';

        const restartBtn = document.getElementById('restart-btn');
        restartBtn.onclick = () => {
            goOverlay.style.display = 'none';
            gameOverAtivo = false; // Repor o guard
            playerHP = 100;
            kills = 0;
            camara.position.set(0, 3, 0); // Reset para o spawn original na Sala 1
            camara.rotation.set(0, Math.PI, 0);
            mouseLook.yaw = Math.PI;
            mouseLook.pitch = 0;
            municaoShotgun = 30; // Começa com munição de shotgun
            municaoRPG = 0; // Zera os mísseis
            trocarArma(1); // Equipa shotgun por defeito
            if (modeloArmaCamera) { camara.remove(modeloArmaCamera); modeloArmaCamera = null; }
            if (weaponPickupModel) weaponPickupModel.visible = true;
            for (const inimigo of inimigos) { inimigo.reset(); }
            
            // --- REPOR AS PORTAS ---
            portas.forEach(porta => {
                porta.userData.isOpen = false;
                porta.position.y = porta.userData.closedY;
            });

            atualizarHUD();
            document.getElementById('quake-hud').style.display = 'flex';
            document.getElementById('minimap-container').style.display = 'block';
            jogoIniciado = true;
            renderer.domElement.requestPointerLock();
        };
    }
}

function colideComMundo(x, z) {
    jogadorSphere.center.set(x, 1.5, z);

    // Atualiza Box3 em runtime para suportar objetos que se movem (ex: portas)
    for (let i = 0; i < colliders.length; i += 1) {
        colliderBoxes[i].setFromObject(colliders[i]);
    }

    for (const box of colliderBoxes) {
        if (box.intersectsSphere(jogadorSphere)) {
            return true;
        }
    }

    // --- NOVA COLISÃO: Jogador vs Inimigos ---
    if (typeof inimigos !== 'undefined') {
        for (const inimigo of inimigos) {
            if (inimigo.state !== 'DEAD') {
                // Sincronizar temporariamente o colisor do inimigo com a sua posição atual para o check
                inimigo.colliderSphere.center.set(
                    inimigo.container.position.x, 
                    inimigo.container.position.y + (inimigo.colliderOffsetY ?? 1.0), 
                    inimigo.container.position.z
                );
                
                if (jogadorSphere.intersectsSphere(inimigo.colliderSphere)) {
                    return true; // Bateu num inimigo!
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
luzPonto1.castShadow = true;
cena.add(luzPonto1);

const luzPonto2 = new THREE.PointLight(0x55aaff, 1.5, 50); // Luz azulada para a Sala 2
luzPonto2.position.set(0, 4, 45);
luzPonto2.castShadow = true;
cena.add(luzPonto2);

// --- MENU GUI (lil-gui) ---
let isGuiOpen = false; // Flag para saber se abrimos o menu com o "I"
const gui = new GUI({ title: 'SASUTAD Config' });
const guiParams = {
    ambient: luzAmbiente.visible,
    directional: luzDirecional.visible,
    pointLights: true,
    torches: true,
    showModel: true,
    animationSpeed: 1.0,
    showCeilings: true
};

const lightFolder = gui.addFolder('Lighting');
lightFolder.add(guiParams, 'ambient').name('Ambient Light').onChange(v => {
    luzAmbiente.visible = v;
    document.getElementById('check-ambient').checked = v;
});
lightFolder.add(guiParams, 'directional').name('Directional Light').onChange(v => {
    luzDirecional.visible = v;
    document.getElementById('check-directional').checked = v;
});
lightFolder.add(guiParams, 'pointLights').name('Point Lights').onChange(v => {
    luzPonto1.visible = v;
    luzPonto2.visible = v;
    document.getElementById('check-point').checked = v;
});
lightFolder.add(guiParams, 'torches').name('Wall Torches').onChange(v => {
    torchLights.forEach(t => {
        t.light.visible = v;
        if (t.flameMesh) t.flameMesh.visible = v;
        if (t.emberMesh) t.emberMesh.visible = v;
    });
    if (checkTorches) checkTorches.checked = v;
});

// Pasta do personagem removida (Samba Speed / Show Bacano)

const worldFolder = gui.addFolder('World');
worldFolder.add(guiParams, 'showCeilings').name('Show Ceilings').onChange(v => {
    tetos.forEach(t => t.visible = v);
});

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

function alternarPortaProxima() {
    const porta = getPortaPerto();
    if (!porta) {
        return;
    }

    porta.userData.isOpen = !porta.userData.isOpen;
}

document.addEventListener('pointerlockchange', () => {
    isLocked = document.pointerLockElement === renderer.domElement;
    
    if (isLocked) isGuiOpen = false;

    // Não alterar nada se o game over estiver ativo
    if (gameOverAtivo) {
        gui.domElement.style.display = 'none';
        return;
    }

    gui.domElement.style.display = (isLocked) ? 'none' : 'block';
    document.getElementById('crosshair').style.display = isLocked ? 'block' : 'none';
    
    const pauseMenu = document.getElementById('pause-menu');
    if (jogoIniciado && !isLocked && !isGuiOpen) {
        pauseMenu.style.display = 'flex';
    } else if (isLocked || isGuiOpen) {
        pauseMenu.style.display = 'none';
    }
    
    ignorarProximoMouseMove = isLocked;
});

// Lógica do Ecrã de Entrada (para ativar áudio)
const overlayInicio = document.getElementById('overlay-inicio');

overlayInicio.addEventListener('click', () => {
    overlayInicio.classList.add('hidden');
    menuContainer.classList.remove('hidden');
    menuContainer.style.opacity = "1";
    
    // Tocar a música do menu
    if (musicaMenu.buffer && !musicaMenu.isPlaying) {
        musicaMenu.play();
    }
});

// Lógica do Botão START no Menu (Entrar no Jogo)
const startBtn = document.getElementById('start-btn');
const menuContainer = document.getElementById('menu-container');

startBtn.addEventListener('click', () => {
    // 1. Esconder TUDO o que for interface
    menuContainer.classList.add('hidden');
    controlsModal.style.display = 'none';
    pauseMenu.style.display = 'none';
    
    jogoIniciado = true;
    
    // Equipar Shotgun por defeito e dar balas
    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    // Mostrar HUD Quake e minimap
    document.getElementById('quake-hud').style.display = 'flex';
    document.getElementById('minimap-container').style.display = 'block';
    atualizarHUD();

    // 2. Bloquear o rato
    renderer.domElement.requestPointerLock();
    
    // 3. Parar música do menu; não toca música durante o jogo (só sons)
    if (musicaMenu.isPlaying) {
        musicaMenu.stop();
    }
});

// Lógica do Menu de Controlos e Luzes
const controlsBtn = document.getElementById('controls-btn');
const pauseControlsBtn = document.getElementById('pause-controls-btn');
const pauseLightsBtn = document.getElementById('pause-lights-btn');
const controlsModal = document.getElementById('controls-modal');
const lightsModal = document.getElementById('lights-modal');
const backBtn = document.getElementById('back-btn');
const closeLightsBtn = document.getElementById('close-lights-btn');

controlsBtn.addEventListener('click', () => controlsModal.style.display = 'flex');
pauseControlsBtn.addEventListener('click', () => controlsModal.style.display = 'flex');
backBtn.addEventListener('click', () => controlsModal.style.display = 'none');

// Menu de Luzes
pauseLightsBtn.addEventListener('click', () => lightsModal.style.display = 'flex');
closeLightsBtn.addEventListener('click', () => lightsModal.style.display = 'none');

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
        guiParams.torches = v;
    });
}

// Lógica do Menu de Pausa
const resumeBtn = document.getElementById('resume-btn');
const pauseMenu = document.getElementById('pause-menu');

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
            alternarPortaProxima();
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
            if(!e.repeat && isLocked) {
                camaraAtiva = (camaraAtiva === camara) ? camaraOrtografica : camara;
                
                // Esconder tetos se estivermos no mapa, mostrar se estivermos em FPS
                const noMapa = (camaraAtiva === camaraOrtografica);
                tetos.forEach(t => t.visible = !noMapa);
                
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
                } else if (isGuiOpen) {
                    isGuiOpen = false;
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
                guiParams.torches = novoEstado;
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

function loop() {
    requestAnimationFrame(loop);

    const delta = Math.min(relogio.getDelta(), 0.05);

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
        const rayDown = new THREE.Raycaster(camara.position, new THREE.Vector3(0, -1, 0), 0, 100);
        const objectsToCheck = [...colliders, ...groundColliders];
        const intersects = rayDown.intersectObjects(objectsToCheck, true);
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

    // --- LÓGICA DE PICKUPS E PROJÉTEIS ---
    if (jogoIniciado && isLocked) {
        // Animar Pickups
        for (let obj of objetosAnimados) {
            if (obj && obj.visible && (obj.userData.active !== false)) {
                obj.rotation.y += 1 * delta;
                if (obj !== ammoRPGModel && obj !== ammoShotgunModel) obj.rotation.x += 0.5 * delta;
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
            const missilSphere = new THREE.Sphere(p.mesh.position, (p.type === 'rpg') ? 0.3 : 0.1);
            let hit = false;
            let hitPoint = p.mesh.position.clone();

            // 1. Paredes
            for (const box of colliderBoxes) {
                if (box.intersectsSphere(missilSphere)) {
                    hit = true; break;
                }
            }

            // 1.5 Colisão com o Chão!
            if (p.mesh.position.y <= 0.2) {
                hit = true;
            }

            // 2. Inimigos (Impacto Direto)
            if (!hit) {
                for (const ini of inimigos) {
                    if (ini.state !== 'DEAD') {
                        ini.colliderSphere.center.set(
                            ini.container.position.x,
                            ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                            ini.container.position.z
                        );
                        if (ini.colliderSphere.intersectsSphere(missilSphere)) {
                            hit = true;
                            break; // Se bateu no inimigo em cheio, faz trigger!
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
                            // Usar o centro do inimigo (não os pés), senão impactos no tronco contam como "longe".
                            const enemyCenter = new THREE.Vector3(
                                ini.container.position.x,
                                ini.container.position.y + (ini.colliderOffsetY ?? 1.0),
                                ini.container.position.z
                            );
                            const distToExplosion = enemyCenter.distanceTo(hitPoint);
                            if (distToExplosion <= raioExplosao) {
                                const eraVivo = ini.state !== 'DEAD';
                                if (distToExplosion < 1.2) {
                                    ini.takeDamage(60); // ~2 impactos em cheio
                                } else {
                                    ini.takeDamage(40); // ~3 impactos dentro do raio
                                }
                                rpgFezDano = true;
                                if (eraVivo && ini.state === 'DEAD') {
                                    onEnemyKilled(ini);
                                }
                            }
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
                                    onEnemyKilled(ini);
                                }
                            }
                        }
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

    const portaPerto = isLocked ? getPortaPerto() : null;
    dicaInteracao.style.display = portaPerto ? 'block' : 'none';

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
            const dano = inimigo.update(delta, camara.position, colliderBoxes, inimigos);
            if (dano > 0) {
                levarDano(dano);
            }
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
