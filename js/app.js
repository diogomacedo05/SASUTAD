import * as THREE from 'three';
import { PointerLockControls } from 'PointerLockControls';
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
const objetosAnimados = buildWorld(cena);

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
const controls = new PointerLockControls(camara, renderer.domElement);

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

controls.addEventListener('lock', () => {
    divInstrucoes.style.display = 'none';
});
controls.addEventListener('unlock', () => {
    divInstrucoes.style.display = 'block';
});
document.addEventListener('click', () => {
    controls.lock();
}, false);


// Estado das teclas
const estadoTeclas = { w: false, a: false, s: false, d: false };

document.addEventListener('keydown', (e) => {
    switch(e.code) {
        case 'KeyW': estadoTeclas.w = true; break;
        case 'KeyS': estadoTeclas.s = true; break;
        case 'KeyA': estadoTeclas.a = true; break;
        case 'KeyD': estadoTeclas.d = true; break;
    }
});

document.addEventListener('keyup', (e) => {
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

    const delta = relogio.getDelta();

    // Atualizar Movimento FPS
    if (controls.isLocked === true) {
        if (estadoTeclas.w) controls.moveForward(velocidadeMovimento * delta);
        if (estadoTeclas.s) controls.moveForward(-velocidadeMovimento * delta);
        if (estadoTeclas.a) controls.moveRight(-velocidadeMovimento * delta);
        if (estadoTeclas.d) controls.moveRight(velocidadeMovimento * delta);
        
        // Manter a câmara à altura fixa de uma pessoa (y=3)
        camara.position.y = 3;
    }

    // Animar Objetos Interativos (Placeholders da Fase 1)
    for(let obj of objetosAnimados) {
        obj.rotation.y += 1 * delta;
        obj.rotation.x += 0.5 * delta;
    }

    renderer.render(cena, camara);
}

loop();
