import * as THREE from 'three';
import { FBXLoader } from 'FBXLoader';
import { GUI } from 'lil-gui';
import { buildWorld } from './world.js';

// -------------------------------------------------------------------
// 1. INICIALIZAÇÃO DA CENA, CÂMARA E RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000); // Fundo preto

// O "nevoeiro" ajuda com o feeling Retro e esconde limitações da BoxGeometry
const nevoeiroOriginal = new THREE.FogExp2(0x000000, 0.02);
cena.fog = nevoeiroOriginal;

const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
camara.position.set(0, 3, 0);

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

// --- PERSONAGEM (Tutorial 6 - Samba Dancing) ---
let mixer;
let personagem;
const loader = new FBXLoader();
loader.load('./Models/Samba Dancing.fbx', (fbx) => {
    personagem = fbx;
    personagem.scale.set(0.02, 0.02, 0.02); // FBX costumam ser gigantes
    personagem.position.set(0, 0, 0);
    personagem.visible = false; // Esconder inicialmente no modo FPS
    cena.add(personagem);

    mixer = new THREE.AnimationMixer(personagem);
    const action = mixer.clipAction(fbx.animations[0]);
    action.play();
    console.log("Personagem carregado e a dançar!");
}, undefined, (error) => {
    console.error("Erro ao carregar o bacano:", error);
});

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
const { objetosAnimados, colliders, portas = [], tetos = [] } = buildWorld(cena);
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

const modelFolder = gui.addFolder('Character');
modelFolder.add(guiParams, 'showModel').name('Show Bacano').onChange(v => {
    if (personagem) personagem.visible = v;
});
modelFolder.add(guiParams, 'animationSpeed', 0, 3).name('Samba Speed').onChange(v => {
    if (mixer) mixer.timeScale = v;
});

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
    
    // Se o rato for preso pelo utilizador (clique ou fechar menu), limpamos a flag do GUI
    if (isLocked) isGuiOpen = false;

    // Mostrar/Esconder o menu GUI (lil-gui) conforme o rato está preso ou não
    gui.domElement.style.display = (isLocked) ? 'none' : 'block';
    
    // Visibilidade do Crosshair
    document.getElementById('crosshair').style.display = isLocked ? 'block' : 'none';
    
    // Lógica de Pausa: Só mostra se NÃO for o menu GUI que está aberto
    const pauseMenu = document.getElementById('pause-menu');
    if (jogoIniciado && !isLocked && !isGuiOpen) {
        pauseMenu.style.display = 'flex';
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
    // 1. Esconder TUDO o que for interface
    menuContainer.classList.add('hidden');
    controlsModal.style.display = 'none'; // Fechar se estiver aberto
    pauseMenu.style.display = 'none';
    
    jogoIniciado = true; // Agora o jogo começou oficialmente
    
    // 2. Bloquear o rato
    renderer.domElement.requestPointerLock();
    
    // 3. PARAR a música ao entrar no jogo (como pediste)
    if (musicaBackground.isPlaying) {
        console.log("A parar música do menu para entrar no jogo.");
        musicaBackground.stop();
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

checkAmbient.addEventListener('change', (e) => luzAmbiente.visible = e.target.checked);
checkDirectional.addEventListener('change', (e) => luzDirecional.visible = e.target.checked);
checkPoint.addEventListener('change', (e) => {
    luzPonto1.visible = e.target.checked;
    luzPonto2.visible = e.target.checked;
});

// Lógica do Menu de Pausa
const resumeBtn = document.getElementById('resume-btn');
const pauseMenu = document.getElementById('pause-menu');

resumeBtn.addEventListener('click', () => {
    pauseMenu.style.display = 'none';
    controlsModal.style.display = 'none';
    renderer.domElement.requestPointerLock(); 
    if (musicaBackground.isPlaying) {
        musicaBackground.stop(); 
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
        case 'ShiftLeft': estadoTeclas.shift = true; break;
        case 'KeyM': // Alternar Câmaras (T5)
            if(!e.repeat && isLocked) {
                camaraAtiva = (camaraAtiva === camara) ? camaraOrtografica : camara;
                
                // Esconder tetos se estivermos no mapa, mostrar se estivermos em FPS
                const noMapa = (camaraAtiva === camaraOrtografica);
                tetos.forEach(t => t.visible = !noMapa);
                
                // Mostrar personagem apenas no mapa
                if (personagem) personagem.visible = noMapa;
                
                // --- AJUSTES VISUAIS PARA O MAPA (T5) ---
                luzAmbiente.intensity = noMapa ? 1.5 : 0.2; // Mais luz no mapa
                cena.fog = noMapa ? null : nevoeiroOriginal; // Sem nevoeiro no mapa
                document.getElementById('crosshair').style.display = noMapa ? 'none' : 'block';
                
                console.log("Câmara alterada para: " + (noMapa ? "Ortográfica (Luz Max + Nevoeiro Off)" : "Perspetiva"));
            }
            break;
        case 'Digit1': // Alternar Luz Ambiente (T8)
            luzAmbiente.visible = !luzAmbiente.visible;
            checkAmbient.checked = luzAmbiente.visible; // Sincronizar com menu
            break;
        case 'Digit2': // Alternar Luz Direcional (T8)
            luzDirecional.visible = !luzDirecional.visible;
            checkDirectional.checked = luzDirecional.visible; // Sincronizar com menu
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
        case 'Digit3': // Alternar Luzes de Ponto (T8)
            luzPonto1.visible = !luzPonto1.visible;
            luzPonto2.visible = !luzPonto2.visible;
            checkPoint.checked = luzPonto1.visible; // Sincronizar com menu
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
        // Se estiver em pausa, a velocidade abranda gradualmente
        velocidadeJogador.multiplyScalar(0.9);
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

    // --- ATUALIZAR PERSONAGEM (Bacano do Tutorial 6) ---
    if (mixer) mixer.update(delta);
    if (personagem) {
        // Sincronizar posição (no chão) com a câmara do jogador
        personagem.position.set(camara.position.x, 0, camara.position.z);
        // O personagem olha para a direção da câmara (compensando o offset do modelo se necessário)
        personagem.rotation.y = mouseLook.yaw + Math.PI; 
    }

    renderer.render(cena, camaraAtiva);
}

loop();
