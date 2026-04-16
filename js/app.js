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
// 2. CONSTRUÇÃO DO MUNDO (Tarefa T2)
// -------------------------------------------------------------------
// Invoca o construtor do mundo primitivo (paredes, chãos)
const { objetosAnimados, colliders } = buildWorld(cena);
const colliderBoxes = colliders.map((mesh) => new THREE.Box3().setFromObject(mesh));
const jogadorRaio = 0.3;
const eixoY = new THREE.Vector3(0, 1, 0);
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

function colideComMundo(x, z) {
    jogadorSphere.center.set(x, 1.5, z);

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

const mouseLook = {
    sensitivity: 0.002,
    maxDelta: 320,
    smoothFactor: 65,
    pitchLimit: Math.PI / 2 - 0.05,
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
};

camara.rotation.order = 'YXZ';
mouseLook.yaw = camara.rotation.y;
mouseLook.pitch = camara.rotation.x;
mouseLook.targetYaw = mouseLook.yaw;
mouseLook.targetPitch = mouseLook.pitch;

const divInstrucoes = document.createElement('div');
divInstrucoes.style.position = 'absolute';
divInstrucoes.style.top = '50%';
divInstrucoes.style.width = '100%';
divInstrucoes.style.textAlign = 'center';
divInstrucoes.style.color = 'white';
divInstrucoes.style.fontFamily = 'Courier New';
divInstrucoes.style.fontSize = '24px';
divInstrucoes.innerHTML = 'Clica para jogar (W,A,S,D para mover)';
document.body.appendChild(divInstrucoes);

document.addEventListener('pointerlockchange', () => {
    isLocked = document.pointerLockElement === renderer.domElement;
    divInstrucoes.style.display = isLocked ? 'none' : 'block';
});

document.addEventListener('mousemove', (e) => {
    if (!isLocked) {
        return;
    }

    const dx = THREE.MathUtils.clamp(e.movementX, -mouseLook.maxDelta, mouseLook.maxDelta);
    const dy = THREE.MathUtils.clamp(e.movementY, -mouseLook.maxDelta, mouseLook.maxDelta);

    mouseLook.targetYaw -= dx * mouseLook.sensitivity;
    mouseLook.targetPitch -= dy * mouseLook.sensitivity;
    mouseLook.targetPitch = THREE.MathUtils.clamp(
        mouseLook.targetPitch,
        -mouseLook.pitchLimit,
        mouseLook.pitchLimit
    );
}, false);

document.addEventListener('click', () => {
    renderer.domElement.requestPointerLock();
}, false);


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

    switch(e.code) {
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

    switch(e.code) {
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

    const alpha = 1 - Math.exp(-mouseLook.smoothFactor * delta);
    mouseLook.yaw = THREE.MathUtils.lerp(mouseLook.yaw, mouseLook.targetYaw, alpha);
    mouseLook.pitch = THREE.MathUtils.lerp(mouseLook.pitch, mouseLook.targetPitch, alpha);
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
    for(let obj of objetosAnimados) {
        obj.rotation.y += 1 * delta;
        obj.rotation.x += 0.5 * delta;
    }

    renderer.render(cena, camara);
}

loop();
