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
const pontoMaisProximo = new THREE.Vector3();
const vetorSeparacao = new THREE.Vector3();

function colideComMundo(x, z) {
    jogadorSphere.center.set(x, 1.5, z);

    for (const box of colliderBoxes) {
        if (box.intersectsSphere(jogadorSphere)) {
            return true;
        }
    }

    return false;
}

function resolverColisoes(posicao) {
    const alturaCentro = 1.5;
    const maxIter = 3;

    for (let iter = 0; iter < maxIter; iter++) {
        let houveCorrecao = false;
        jogadorSphere.center.set(posicao.x, alturaCentro, posicao.z);

        for (const box of colliderBoxes) {
            box.clampPoint(jogadorSphere.center, pontoMaisProximo);
            vetorSeparacao.subVectors(jogadorSphere.center, pontoMaisProximo);

            const distSq = vetorSeparacao.lengthSq();
            const raioSq = jogadorRaio * jogadorRaio;

            if (distSq >= raioSq) {
                continue;
            }

            if (distSq > 1e-8) {
                const dist = Math.sqrt(distSq);
                const push = (jogadorRaio - dist) / dist;
                posicao.x += vetorSeparacao.x * push;
                posicao.z += vetorSeparacao.z * push;
            } else {
                const left = Math.abs(jogadorSphere.center.x - box.min.x);
                const right = Math.abs(box.max.x - jogadorSphere.center.x);
                const back = Math.abs(jogadorSphere.center.z - box.min.z);
                const front = Math.abs(box.max.z - jogadorSphere.center.z);

                const minX = Math.min(left, right);
                const minZ = Math.min(back, front);

                if (minX < minZ) {
                    posicao.x += left < right ? -(jogadorRaio + left) : (jogadorRaio + right);
                } else {
                    posicao.z += back < front ? -(jogadorRaio + back) : (jogadorRaio + front);
                }
            }

            houveCorrecao = true;
            jogadorSphere.center.set(posicao.x, alturaCentro, posicao.z);
        }

        if (!houveCorrecao) {
            break;
        }
    }
}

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

const debugHUD = document.createElement('div');
debugHUD.style.position = 'absolute';
debugHUD.style.left = '12px';
debugHUD.style.top = '12px';
debugHUD.style.padding = '10px 12px';
debugHUD.style.background = 'rgba(0, 0, 0, 0.65)';
debugHUD.style.border = '1px solid rgba(255, 255, 255, 0.25)';
debugHUD.style.color = '#9CFF8A';
debugHUD.style.fontFamily = 'Courier New';
debugHUD.style.fontSize = '13px';
debugHUD.style.lineHeight = '1.35';
debugHUD.style.whiteSpace = 'pre';
debugHUD.style.pointerEvents = 'none';
debugHUD.style.zIndex = '10';
debugHUD.style.display = 'none';
document.body.appendChild(debugHUD);

const debugInfo = {
    enabled: false,
    fpsSuavizado: 60,
    updateAccum: 0,
};

const posicaoAnteriorFrame = new THREE.Vector3().copy(camara.position);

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

const alturaChao = 3;
const gravidade = 24;
const impulsoSalto = 9;
let velocidadeVertical = 0;
let estaNoChao = true;

document.addEventListener('keydown', (e) => {
    if (e.code === 'F8') {
        e.preventDefault();
        if (e.repeat) {
            return;
        }

        debugInfo.enabled = !debugInfo.enabled;
        debugHUD.style.display = debugInfo.enabled ? 'block' : 'none';
        return;
    }

    if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat && estaNoChao) {
            velocidadeVertical = impulsoSalto;
            estaNoChao = false;
        }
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

    const deltaBruto = relogio.getDelta();
    const delta = Math.min(deltaBruto, 0.05);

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

        if (movimento.lengthSq() > 0) {
            movimento.normalize().multiplyScalar(moveStep);
        }

        camara.position.x += movimento.x;
        resolverColisoes(camara.position);

        camara.position.z += movimento.z;
        resolverColisoes(camara.position);
    }

    velocidadeVertical -= gravidade * delta;
    camara.position.y += velocidadeVertical * delta;

    if (camara.position.y <= alturaChao) {
        camara.position.y = alturaChao;
        velocidadeVertical = 0;
        estaNoChao = true;
    }

    const dx = camara.position.x - posicaoAnteriorFrame.x;
    const dz = camara.position.z - posicaoAnteriorFrame.z;
    const distanciaHorizontal = Math.sqrt(dx * dx + dz * dz);
    const velocidadeHorizontal = distanciaHorizontal / Math.max(delta, 1e-6);

    posicaoAnteriorFrame.copy(camara.position);

    const fpsInstantaneo = 1 / Math.max(deltaBruto, 1e-6);
    debugInfo.fpsSuavizado = THREE.MathUtils.lerp(debugInfo.fpsSuavizado, fpsInstantaneo, 0.12);
    debugInfo.updateAccum += deltaBruto;

    // Animar Objetos Interativos (Placeholders da Fase 1)
    for(let obj of objetosAnimados) {
        obj.rotation.y += 1 * delta;
        obj.rotation.x += 0.5 * delta;
    }

    renderer.render(cena, camara);

    if (debugInfo.enabled && debugInfo.updateAccum >= 0.1) {
        debugInfo.updateAccum = 0;

        debugHUD.textContent = [
            'DEBUG (F8)',
            `FPS: ${debugInfo.fpsSuavizado.toFixed(1)}  |  Frame: ${(deltaBruto * 1000).toFixed(2)} ms`,
            `Speed H: ${velocidadeHorizontal.toFixed(2)} u/s  |  Speed V: ${velocidadeVertical.toFixed(2)} u/s`,
            `Pos: X ${camara.position.x.toFixed(2)}  Y ${camara.position.y.toFixed(2)}  Z ${camara.position.z.toFixed(2)}`,
            `Grounded: ${estaNoChao ? 'yes' : 'no'}  |  Locked: ${isLocked ? 'yes' : 'no'}`,
            `DrawCalls: ${renderer.info.render.calls}  |  Tris: ${renderer.info.render.triangles}`,
        ].join('\n');
    }
}

loop();
