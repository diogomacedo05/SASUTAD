import * as THREE from 'three';
import { buildWorld } from './world.js';

// -------------------------------------------------------------------
// 1. INICIALIZAÇÃO DA CENA, CÂMARA E RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000); // Fundo preto

// O "nevoeiro" ajuda com o feeling Retro e esconde limitações da BoxGeometry
cena.fog = new THREE.FogExp2(0x000000, 0.02);

const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
// Spawn position (Sala 1)
camara.position.set(0, 3, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true; // Ligar sombras
document.body.appendChild(renderer.domElement);

// -------------------------------------------------------------------
// 1.1 SISTEMA DE ÁUDIO (Requisito de Som)
// -------------------------------------------------------------------
const listener = new THREE.AudioListener();
camara.add(listener);

// Som Global para Música de Fundo
const musicaBackground = new THREE.Audio(listener);
const audioLoader = new THREE.AudioLoader();

// Carregar a música
console.log("A tentar carregar áudio: ./Sounds/music.mp3");
audioLoader.load('./Sounds/music.mp3', function(buffer) {
    console.log("Áudio carregado com sucesso!");
    musicaBackground.setBuffer(buffer);
    musicaBackground.setLoop(true);
    musicaBackground.setVolume(0.5); // Aumentei um pouco o volume
}, function(xhr) {
    // Progresso de carregamento (opcional)
    console.log((xhr.loaded / xhr.total * 100) + '% carregado');
}, function(err) {
    console.error("ERRO ao carregar áudio:", err);
    console.warn("Dica: Se estás a usar file://, o áudio será bloqueado. Usa um servidor local (Live Server).");
});

// -------------------------------------------------------------------
// 2. CONSTRUÇÃO DO MUNDO (Tarefa T2)
// -------------------------------------------------------------------
// Invoca o construtor do mundo primitivo (paredes, chãos)
const { objetosAnimados, colliders, portas = [] } = buildWorld(cena);
const colliderBoxes = colliders.map((mesh) => new THREE.Box3().setFromObject(mesh));
const jogadorRaio = 0.3;
const eixoY = new THREE.Vector3(0, 1, 0);
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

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

    return false;
}

const alturaChao = 3;
const gravidade = 24;
const impulsoSalto = 9;
let velocidadeVertical = 0;
let estaNoChao = true;

// -------------------------------------------------------------------
// 3. LUZES (Para conseguir visualizar a Geometria na T2)
// -------------------------------------------------------------------
const luzAmbiente = new THREE.AmbientLight(0xffffff, 0.2); // Fica muito escuro
cena.add(luzAmbiente);

const luzPonto = new THREE.PointLight(0xffaa55, 1.5, 50);
luzPonto.position.set(0, 4, 0); // Luz no meio da Sala 1
luzPonto.castShadow = true;
cena.add(luzPonto);

const luzCorredor = new THREE.PointLight(0xffaa55, 1, 30);
luzCorredor.position.set(0, 4, 15);
cena.add(luzCorredor);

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
    
    // Visibilidade do Crosshair
    document.getElementById('crosshair').style.display = isLocked ? 'block' : 'none';
    
    // Lógica de Pausa
    const pauseMenu = document.getElementById('pause-menu');
    if (jogoIniciado && !isLocked) {
        pauseMenu.style.display = 'flex';
        // Se quisermos que a música volte na pausa
        if (musicaBackground.buffer && !musicaBackground.isPlaying) {
            musicaBackground.play();
        }
    } else {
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
    
    // Tocar a música no Menu
    if (musicaBackground.buffer && !musicaBackground.isPlaying) {
        console.log("Música do menu iniciada.");
        musicaBackground.play();
    }
});

// Lógica do Botão START no Menu (Entrar no Jogo)
const startBtn = document.getElementById('start-btn');
const menuContainer = document.getElementById('menu-container');

startBtn.addEventListener('click', () => {
    // 1. Esconder o menu
    menuContainer.classList.add('hidden');
    jogoIniciado = true; // Agora o jogo começou oficialmente
    
    // 2. Bloquear o rato
    renderer.domElement.requestPointerLock();
    
    // 3. PARAR a música ao entrar no jogo (como pediste)
    if (musicaBackground.isPlaying) {
        console.log("A parar música do menu para entrar no jogo.");
        musicaBackground.stop();
    }
});

// Lógica do Modal de Controlos
const controlsBtn = document.getElementById('controls-btn');
const backBtn = document.getElementById('back-btn');
const controlsModal = document.getElementById('controls-modal');

controlsBtn.addEventListener('click', () => {
    controlsModal.style.display = 'flex';
});

backBtn.addEventListener('click', () => {
    controlsModal.style.display = 'none';
});

// Lógica do Menu de Pausa
const resumeBtn = document.getElementById('resume-btn');
const pauseControlsBtn = document.getElementById('pause-controls-btn');
const pauseMenu = document.getElementById('pause-menu');

resumeBtn.addEventListener('click', () => {
    renderer.domElement.requestPointerLock(); // Bloquear rato esconde o menu automaticamente
    if (musicaBackground.isPlaying) {
        musicaBackground.stop(); // Parar música ao voltar ao jogo
    }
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

document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat && estaNoChao) {
            velocidadeVertical = impulsoSalto;
            estaNoChao = false;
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
    }
});

const relogio = new THREE.Clock();
const velocidadeMovimento = 10.0;

// -------------------------------------------------------------------
// 5. CICLO DE ANIMAÇÃO / RENDER LOOP
// -------------------------------------------------------------------
window.addEventListener('resize', onWindowResize, false);
function onWindowResize() {
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function loop() {
    requestAnimationFrame(loop);

    const delta = Math.min(relogio.getDelta(), 0.05);

    camara.rotation.y = mouseLook.yaw;
    camara.rotation.x = mouseLook.pitch;

    // Atualizar Movimento FPS
    if (isLocked === true) {
        const moveStep = velocidadeMovimento * delta;
        const frente = new THREE.Vector3();
        camara.getWorldDirection(frente);
        frente.y = 0;
        frente.normalize();

        const direita = new THREE.Vector3().crossVectors(frente, eixoY).normalize();
        const movimento = new THREE.Vector3();

        if (estadoTeclas.w) movimento.addScaledVector(frente, moveStep);
        if (estadoTeclas.s) movimento.addScaledVector(frente, -moveStep);
        if (estadoTeclas.a) movimento.addScaledVector(direita, -moveStep);
        if (estadoTeclas.d) movimento.addScaledVector(direita, moveStep);

        // Sliding por eixo: tenta X e Z separadamente para deslizar em paredes
        const novoX = camara.position.x + movimento.x;
        if (!colideComMundo(novoX, camara.position.z)) {
            camara.position.x = novoX;
        }

        const novoZ = camara.position.z + movimento.z;
        if (!colideComMundo(camara.position.x, novoZ)) {
            camara.position.z = novoZ;
        }

    }

    velocidadeVertical -= gravidade * delta;
    camara.position.y += velocidadeVertical * delta;

    if (camara.position.y <= alturaChao) {
        camara.position.y = alturaChao;
        velocidadeVertical = 0;
        estaNoChao = true;
    }

    // Animar Objetos Interativos (Placeholders da Fase 1)
    for (let obj of objetosAnimados) {
        obj.rotation.y += 1 * delta;
        obj.rotation.x += 0.5 * delta;
    }

    // Animacao das portas (abre para cima)
    for (const porta of portas) {
        const targetY = porta.userData.isOpen ? porta.userData.openY : porta.userData.closedY;
        porta.position.y = THREE.MathUtils.damp(porta.position.y, targetY, porta.userData.animSpeed, delta);
    }

    const portaPerto = isLocked ? getPortaPerto() : null;
    dicaInteracao.style.display = portaPerto ? 'block' : 'none';

    renderer.render(cena, camara);
}

loop();
