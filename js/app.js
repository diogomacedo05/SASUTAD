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
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ÍNDICE DOS 5 REQUISITOS — onde encontrar cada um neste ficheiro
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  REQ. 1 — Objetos 3D com primitivas + texturas
 *  ─────────────────────────────────────────────────────────────────────────
 *  Linha   ~82   → playerMesh: CapsuleGeometry (corpo do jogador)
 *  Linha  ~1719  → criarDropBlaster(): cápsula de energia com 9 primitivas
 *                  (Cylinder, Box, Sphere, Torus, Cone, Plane)
 *                  usa textura importada robot_panel.png no corpo
 *  Linha  ~1840  → criarDropShotgunAmmo(): munição de shotgun com primitivas
 *  Linha  ~1873  → criarDropAmmoRPG(): foguete RPG com primitivas
 *  Outros ficheiros:
 *    props/rpg_model.js     → modelo do lança-mísseis (100% primitivas nativas)
 *    enemies/custom_enemy.js → Stone Sentinel (22 primitivas + textura robot_panel.png)
 *    worlds/world_level1.js  → paredes/chãos com texturas importadas (wall_stone.png, floor.png)
 *
 *  REQ. 2 — Configuração de câmara (perspetiva + ortográfica)
 *  ─────────────────────────────────────────────────────────────────────────
 *  Linha   ~63   → PerspectiveCamera (câmara principal 1ª pessoa, FOV 50–120°)
 *  Linha   ~71   → PerspectiveCamera (câmara da arma, FOV 75° fixo)
 *  Linha   ~94   → OrthographicCamera (câmara do minimap, vista de topo)
 *  Linha  ~2934  → slider FOV nas Definições → camara.fov + updateProjectionMatrix()
 *
 *  REQ. 3 — Configuração de luzes (vários tipos, toggleáveis)
 *  ─────────────────────────────────────────────────────────────────────────
 *  Linha  ~2727  → AmbientLight    (iluminação base global, toggle: 'Luz Ambiente')
 *  Linha  ~2730  → DirectionalLight (luz solar + sombras,   toggle: 'Luz Direcional')
 *  Linha  ~2745  → PointLight warm  (tom quente 0xffaa55,   toggle: 'Luzes de Ponto')
 *  Linha  ~2750  → PointLight cool  (tom frio  0x55aaff,    toggle: 'Luzes de Ponto')
 *  Linha  ~3075  → lil-gui: toggles individuais por tipo de luz (tecla I)
 *  Linha  ~3110  → teclas 8/9: atalhos de teclado para ligar/desligar luzes
 *  Tochas → props/torch.js: PointLight por tocha, toggle: 'Tochas' nas Definições
 *
 *  REQ. 4 — Interação com a cena (rato + teclado)
 *  ─────────────────────────────────────────────────────────────────────────
 *  Linha  ~2512  → wheel event:    roda do rato cicla entre armas
 *  Linha  ~2528  → mousedown:      botão esquerdo dispara a arma atual
 *  Linha  ~2930  → mousemove:      rotação da câmara (yaw/pitch) via Pointer Lock
 *  Linha  ~3325  → keydown:        W/A/S/D mover | Space saltar | Shift correr
 *                                  E interagir | I abrir menu | 1/2/3 trocar arma
 *  Linha  ~3505  → keyup:          limpa flags de movimento
 *
 *  REQ. 5 — Animação (repetível)
 *  ─────────────────────────────────────────────────────────────────────────
 *  Linha  ~3655  → Head-bobbing:   câmara oscila em Y ao andar (Math.sin)
 *  Linha  ~3749  → Pickups:        objetosAnimados[] rodam em Y+X a cada frame
 *  Linha  ~3997  → Lava UV scroll: textura de lava desloca-se (ilusão de fluxo)
 *  Linha  ~4179  → Pêndulos:       pivotGroups oscilam com Math.sin (loop infinito)
 *  Outros ficheiros:
 *    enemies/custom_enemy.js → olho pulsa (sin), orbe orbita, corpo oscila
 *    enemies/enemy.js        → animações esqueléticas GLB (idle, walk, attack, death)
 *    bosses/boss*.js         → animações esqueléticas dos 3 bosses
 *    props/torch.js          → chama animada (InstancedMesh update por frame)
 *
 * ════════════════════════════════════════════════════════════════════════════
 */

import * as THREE from 'three';
import { GLTFLoader } from 'GLTFLoader';
import GUI from 'lil-gui';

import { WorldManager } from './worldManager.js';
import { Enemy } from './enemies/enemy.js';
import { StoneSentinel } from './enemies/custom_enemy.js';
import { Boss } from './bosses/boss.js';
import { BossRobot } from './bosses/boss_robot.js';
import { BossGnome } from './bosses/boss_gnome.js?v=2.5';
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

// ── MÓDULOS DE ARQUITECTURA ───────────────────────────────────────────────────
import { Bus }           from './eventBus.js';
import { WeaponManager } from './weapons/weaponManager.js';
import { SpatialHash }   from './spatialHash.js';
import { ObjectPool }    from './objectPool.js';
import { FogOfWar }      from './fogOfWar.js';
import { buildPathGrid } from './pathfinding.js';
import { createRPGModel } from './props/rpg_model.js';
import { resetTorchLightBudget } from './props/torch.js';

// -------------------------------------------------------------------
// 1. SCENE, CAMERA, RENDERER
// -------------------------------------------------------------------
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x000000);

// Neblina exponencial — objetos a mais de ~50 u ficam invisíveis; guardamos a referência
// para a poder desativar durante a renderização do minimap.
const nevoeiroOriginal = new THREE.FogExp2(0x000000, 0.02);
cena.fog = nevoeiroOriginal;

// ═══════════════════════════════════════════════════════════════════════════════
// REQUISITO 2 — CONFIGURAÇÃO DE CÂMARA
//   • PerspectiveCamera  → câmara principal em 1ª pessoa (FOV ajustável 50–120°)
//   • OrthographicCamera → câmara do minimap (vista de topo, eixo Y, bottom-up)
//   • WeaponCamera       → câmara separada FOV 75° para a arma (sem distorção)
// Alternância:  o jogador usa o slider "Field of View" nas Definições (tecla I)
//               para ajustar a perspetiva em tempo real.
// ═══════════════════════════════════════════════════════════════════════════════
// FOV 75° é próximo do ângulo de visão Quake; near=0.01 evita z-fighting em pickups próximos.
const camara = new THREE.PerspectiveCamera(120, window.innerWidth / window.innerHeight, 0.01, 1000);
camara.position.set(-150, 6, -17);
cena.add(camara);

// --- WEAPON SCENE (cena de armas em 1ª pessoa) ---
// Cena separada com câmara de FOV fixo (75°) para que a arma não se deforme
// quando o jogador altera o FOV. Renderizada após a cena principal com clearDepth.
const weaponScene = new THREE.Scene();
const weaponCamera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 10);
weaponScene.add(weaponCamera);
// Iluminação própria da weapon scene (independente da cena principal)
weaponScene.add(new THREE.AmbientLight(0xffffff, 1.2));
const _wepDirLight = new THREE.DirectionalLight(0xffffff, 0.7);
_wepDirLight.position.set(0.5, 1.0, 0.5).normalize();
weaponScene.add(_wepDirLight);

// --- PLAYER PHYSICS BODY ---
// A cápsula representa o corpo físico do jogador visível no minimap e noclip.
// Não tem lógica própria — é movida manualmente no loop para seguir a câmara.
const playerGeo = new THREE.CapsuleGeometry(0.7, 1.4, 4, 12);
const playerMat = new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.8 });
const playerMesh = new THREE.Mesh(playerGeo, playerMat);
playerMesh.castShadow = false;
playerMesh.receiveShadow = true;
cena.add(playerMesh);

// ═══════════════════════════════════════════════════════════════════════════
// REQUISITO 2 — CÂMARA ORTOGRÁFICA (minimap, vista de topo)
// A câmara ortográfica não tem perspetiva — objetos afastados não ficam
// mais pequenos. Ideal para mapas e HUDs. Usada APENAS no minimap.
// ═══════════════════════════════════════════════════════════════════════════
const tamanhoMapa = 60; // ZOOM DO MINIMAP ← aumentar = vê mais área (mais afastado)
                        //                   diminuir = zoom maior (área menor visível)
                        // Exemplo: 40 = muito zoom | 60 = normal | 100 = muito afastado

const aspeto = window.innerWidth / window.innerHeight; // rácio do ecrã (automático)

// OrthographicCamera(left, right, top, bottom, near, far)
// Os valores left/right/top/bottom definem a "janela" visível em unidades do mundo.
// São calculados a partir de tamanhoMapa para manter as proporções do ecrã.
const camaraOrtografica = new THREE.OrthographicCamera(
    -tamanhoMapa * aspeto / 2,  // left  — limite esquerdo da janela
     tamanhoMapa * aspeto / 2,  // right — limite direito  (aspeto = não distorcer)
     tamanhoMapa / 2,           // top   — limite superior
    -tamanhoMapa / 2,           // bottom — limite inferior
    1,    // near — distância mínima de clip (não alterar)
    1000  // far  — distância máxima de clip (deve ser > altura da câmara, que é 50)
);

camaraOrtografica.position.set(0, 50, 20); // posição inicial (Y=50: voa acima do mundo)
                                            // No loop, X e Z são atualizados para seguir o jogador
camaraOrtografica.lookAt(0, 0, 20);        // aponta para baixo (lookAt com mesmo X,Z mas Y=0)
camaraOrtografica.up.set(0, 0, -1);        // "norte" do mapa = direção -Z (corredores vão para +Z)
                                            // Mudar para (0,0,1) inverteria o mapa verticalmente

let camaraAtiva = camara; // câmara ativa no render principal — começa na perspetiva (1ª pessoa)

// ═══════════════════════════════════════════════════════════════════════════
// FOG OF WAR — névoa de guerra persistente no minimap
// Módulo fogOfWar.js mantém um canvas 2D com as áreas já exploradas.
// Quando o jogador anda, revela um círculo à sua volta.
// Áreas reveladas ficam visíveis mesmo depois de o jogador se afastar.
// ═══════════════════════════════════════════════════════════════════════════
const fogSize = 400; // ÁREA COBERTA pelo fog em unidades do mundo
                     // Deve ser >= ao tamanho total dos mapas para cobrir tudo
                     // Aumentar se houver áreas do mapa sem fog (a negro no minimap)

const fowSystem = new FogOfWar({
    worldSize:    fogSize, // deve ser igual a fogSize acima
    canvasSize:   1024,    // resolução do canvas 2D (píxeis) — 512=baixa, 1024=normal, 2048=alta
                           // Aumentar = fog mais nítido mas mais memória de GPU
    revealRadius: 60,      // RAIO DE VISÃO ← unidades do mundo reveladas ao redor do jogador
                           // Aumentar = revela mais área ao andar | Diminuir = área mais pequena
    persistent:   true,    // true = áreas reveladas ficam visíveis (fog persistente)
                           // false = só mostra o que está perto do jogador agora
});

// Plano que exibe o fog — colocado acima de toda a geometria para ser visível no minimap
const fogMat = new THREE.MeshBasicMaterial({
    map:         fowSystem.texture, // textura gerada pelo FogOfWar (canvas → texture)
    transparent: true,
    opacity:     0.98,   // OPACIDADE DO FOG ← 1.0 = totalmente opaco (negro absoluto)
                         //                    0.5 = semi-transparente (vê-se tudo sob o fog)
    depthWrite:  false,  // não escreve no depth buffer (evita artefactos visuais)
});
const fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(fogSize, fogSize), fogMat);
fogPlane.rotation.x = -Math.PI / 2; // deitado horizontalmente (paralelo ao chão)
fogPlane.position.y = 30;           // altitude do plano — deve estar acima de todo o mapa
                                    // Aumentar se o fog desaparecer atrás de geometria alta
fogPlane.layers.set(1);             // layer 1 = só visível na câmara ortográfica (minimap)
camaraOrtografica.layers.enable(1); // ativa layer 1 na câmara ortográfica
cena.add(fogPlane);
fowSystem.attachToScene(cena, fogPlane);

// Aliases mantidos por compatibilidade com código mais antigo neste ficheiro
const fogCanvas  = fowSystem.fogCanvas;
const fogCtx     = fowSystem.fogCtx;
const fogTexture = fowSystem.texture;

/**
 * Apaga o fog-of-war (torna tudo negro novamente).
 * Chamado em carregarMapa() para que o jogador explore o novo mapa do zero.
 */
function resetFogOfWar() {
    fowSystem.reset();
    {  // bloco vazio para compatibilidade sintáctica com o código antigo
        const _ = true;
    }
}

// ── MINIMAP MARKERS ──────────────────────────────────────────────────────────
// ---------------------------------------------------------------
// MINIMAP ICON SYSTEM
// ---------------------------------------------------------------
// Cada tipo de item tem um ícone desenhado em Canvas (círculo + símbolo).
// Os ícones são PlaneGeometry na layer 1 (só visível pela câmara ortográfica).
// createMinimapIcon() → devolve o mesh; removeMinimapIcon() → remove individualmente.
// clearMinimapMarkers() limpa tudo ao mudar de mapa.
// ---------------------------------------------------------------

let _minimapMarkerMeshes = [];
let _deadMarkers = []; // { mesh, timeLeft } — marcadores de inimigos mortos com timeout

/**
 * Gera uma CanvasTexture com o ícone do tipo pedido.
 * Tipos: 'weapon' | 'ammo_rpg' | 'ammo_sg' | 'trap_pendulum' | 'trap_spike'
 *        | 'portal' | 'medkit' | 'enemy_dead'
 */
function _makeIconTexture(type) {
    const S = 64, cx = 32, cy = 32, r = 28;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext('2d');

    const palette = {
        weapon: '#e8e8ff',
        ammo_rpg: '#00ff88',
        ammo_sg: '#ff8800',
        trap_pendulum: '#ffee00',
        trap_spike: '#ffcc00',
        portal: '#bb66ff',
        medkit: '#ff3355',
        enemy_dead: '#ff3300',
    };
    const col = palette[type] || '#ffffff';

    // Fundo circular com gradiente suave
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    grad.addColorStop(0, col + '44');
    grad.addColorStop(1, col + '00');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad; ctx.fill();

    // Borda
    ctx.beginPath(); ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
    ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();

    // Símbolo interior
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const d = r * 0.58; // raio de desenho

    switch (type) {
        case 'weapon': {
            // Corpo da arma (retângulo) + cano + punho
            ctx.fillRect(cx - d * 0.75, cy - d * 0.22, d * 1.4, d * 0.44);
            ctx.fillRect(cx + d * 0.45, cy - d * 0.44, d * 0.28, d * 0.22);
            ctx.fillRect(cx - d * 0.05, cy + d * 0.22, d * 0.32, d * 0.52);
            break;
        }
        case 'ammo_rpg': {
            // Foguete: cilindro + ogiva + asas
            ctx.fillRect(cx - d * 0.16, cy - d * 0.55, d * 0.32, d * 0.85);
            ctx.beginPath();
            ctx.moveTo(cx - d * 0.16, cy - d * 0.55);
            ctx.lineTo(cx, cy - d * 0.95);
            ctx.lineTo(cx + d * 0.16, cy - d * 0.55);
            ctx.closePath(); ctx.fill();
            ctx.fillRect(cx - d * 0.38, cy + d * 0.18, d * 0.22, d * 0.28);
            ctx.fillRect(cx + d * 0.16, cy + d * 0.18, d * 0.22, d * 0.28);
            break;
        }
        case 'ammo_sg': {
            // 3 cartuchos lado a lado
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.arc(cx + i * d * 0.38, cy, d * 0.24, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
        }
        case 'trap_pendulum': {
            // Lâmina horizontal + triângulo (pêndulo visto de cima)
            ctx.fillRect(cx - d * 0.85, cy - d * 0.16, d * 1.7, d * 0.32);
            ctx.beginPath();
            ctx.moveTo(cx - d * 0.38, cy + d * 0.16);
            ctx.lineTo(cx, cy + d * 0.72);
            ctx.lineTo(cx + d * 0.38, cy + d * 0.16);
            ctx.closePath(); ctx.fill();
            break;
        }
        case 'trap_spike': {
            // 3 triângulos apontados para cima (picos)
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.moveTo(cx + i * d * 0.6 - d * 0.2, cy + d * 0.52);
                ctx.lineTo(cx + i * d * 0.6, cy - d * 0.52);
                ctx.lineTo(cx + i * d * 0.6 + d * 0.2, cy + d * 0.52);
                ctx.closePath(); ctx.fill();
            }
            break;
        }
        case 'portal': {
            // Dois anéis concêntricos + centro
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(cx, cy, d * 0.72, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(cx, cy, d * 0.38, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(cx, cy, d * 0.14, 0, Math.PI * 2); ctx.fill();
            break;
        }
        case 'medkit': {
            // Cruz vermelha
            ctx.fillRect(cx - d * 0.22, cy - d * 0.72, d * 0.44, d * 1.44);
            ctx.fillRect(cx - d * 0.72, cy - d * 0.22, d * 1.44, d * 0.44);
            break;
        }
        case 'enemy_dead':
        default: {
            // X
            ctx.lineWidth = 4.5;
            ctx.beginPath(); ctx.moveTo(cx - d * 0.62, cy - d * 0.62);
            ctx.lineTo(cx + d * 0.62, cy + d * 0.62); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx + d * 0.62, cy - d * 0.62);
            ctx.lineTo(cx - d * 0.62, cy + d * 0.62); ctx.stroke();
            break;
        }
    }

    return new THREE.CanvasTexture(canvas);
}

/**
 * Cria um ícone no minimap na posição de mundo (wx, wz).
 * Devolve o mesh — guardar a referência para poder removê-lo depois.
 */
function createMinimapIcon(wx, wz, type) {
    const tex = _makeIconTexture(type);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(wx, 9.5, wz);
    mesh.layers.set(1);
    cena.add(mesh);
    _minimapMarkerMeshes.push(mesh);
    return mesh;
}

/**
 * Remove um ícone individual do minimap e liberta memória.
 * @param {THREE.Mesh|null} mesh - devolvido por createMinimapIcon()
 */
function removeMinimapIcon(mesh) {
    if (!mesh) return;
    cena.remove(mesh);
    if (mesh.material.map) mesh.material.map.dispose();
    mesh.material.dispose();
    const idx = _minimapMarkerMeshes.indexOf(mesh);
    if (idx !== -1) _minimapMarkerMeshes.splice(idx, 1);
}

/**
 * Marcador de inimigo morto — desaparece automaticamente após 15 segundos.
 */
function addMinimapMarker(wx, wz) {
    const mesh = createMinimapIcon(wx, wz, 'enemy_dead');
    _deadMarkers.push({ mesh, timeLeft: 15 });
}

/**
 * Remove todos os marcadores do minimap da cena e liberta memória.
 * Chamado em carregarMapa() para limpar marcadores do mapa anterior.
 */
function clearMinimapMarkers() {
    for (const m of _minimapMarkerMeshes) {
        cena.remove(m);
        if (m.material.map) m.material.map.dispose();
        m.material.dispose();
    }
    _minimapMarkerMeshes = [];
    _deadMarkers.length = 0;
}

// ---------------------------------------------------------------
// MINIMAP VISIBILITY HELPER + LEGEND (tecla Ç)
// ---------------------------------------------------------------
const _elMinimap = document.getElementById('minimap-container');
const _elLegendHint = document.getElementById('minimap-legend-hint');
const _elLegendPanel = document.getElementById('minimap-legend');

/** Mostra/esconde o minimap, o hint de tecla e fecha a legenda ao esconder. */
function setMinimapVisible(v) {
    const d = v ? 'block' : 'none';
    _elMinimap.style.display = d;
    _elLegendHint.style.display = d;
    if (!v) _elLegendPanel.style.display = 'none';
}

// Tecla Ç — toggle legenda (funciona com rato capturado pelo Pointer Lock)
document.addEventListener('keydown', (e) => {
    if (e.key === 'ç' || e.key === 'Ç') {
        if (_elMinimap.style.display !== 'block') return; // só quando o mapa está visível
        _elLegendPanel.style.display =
            _elLegendPanel.style.display === 'block' ? 'none' : 'block';
    }
});

// ---------------------------------------------------------------
// PROGRESSION / PORTAL STATE
// ---------------------------------------------------------------
// salaAtual codifica em que secção do jogo o jogador está:
//   0 = hub, 1 = sala 1 (nível 1), 2 = sala 2 (nível 2), 3/4 = deathmatch
let salaAtual = 0;
let portalInstance = null;   // referência ao modelo GLB do portal de saída
let portalUnlocked = false;  // true quando todos os inimigos do nível atual estão mortos
/** RoomActivator do Level 3 — null noutros mapas. Declarado cedo porque carregarMapa() é chamada antes da secção de optimizações. */
let roomActivator = null;

// Posições de spawn padrão; atualizadas depois do mapa ser carregado via layout.
let sala1Spawn = new THREE.Vector3(0, 3, 0);
let level2Spawn = new THREE.Vector3(140, 3, 0);
let portalPosSala1 = new THREE.Vector3(0, 0, 50);

// Mixer principal para animações de objetos (portas, objetos animados em geral)
let mixer = null;

const gltfLoader = new GLTFLoader();

// ── Modelo RPG persistente para câmara (fallback quando não há pickup no mapa) ─
// visible=true = ainda não desbloqueado; visible=false = desbloqueado (apanhado ou admin).
// _unlockRPG() muda para false; resetRunAndResume() repõe para true.
const _rpgCamModel = createRPGModel();
_rpgCamModel.visible = true; // bloqueado por defeito — jogador precisa apanhar ou usar admin

let crateModelGLTF = null; // modelo de caixa pré-carregado para o deathmatch

const renderer = new THREE.WebGLRenderer({ antialias: false }); // antialias desligado → menos carga GPU
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(1); // fixar a 1 — ecrãs retina renderizavam a 4× os pixels sem ganho visível
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // sombras suaves (melhor qualidade visual)
document.body.appendChild(renderer.domElement);
renderer.domElement.style.position = 'absolute';
renderer.domElement.style.top = '0';
renderer.domElement.style.left = '0';
renderer.domElement.style.pointerEvents = 'none';

// -------------------------------------------------------------------
// 1.1 AUDIO
// -------------------------------------------------------------------
const listener = new THREE.AudioListener();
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

// musicaMenu usa loader inline para poder chamar _tryPlayMenuMusic assim que o buffer carrega.
// Os outros sons usam carregarSom genérico porque não precisam de auto-play.
const musicaMenu = new THREE.Audio(listener);
audioLoader.load('./Sounds/musicamenuinicial.mp3', (buf) => {
    musicaMenu.setBuffer(buf);
    musicaMenu.setLoop(true);
    musicaMenu.setVolume(0.5);
    // Tenta tocar imediatamente (funciona se o AudioContext já foi resumido pelo utilizador)
    if (typeof _tryPlayMenuMusic === 'function') _tryPlayMenuMusic();
}, undefined, (err) => console.warn('Erro ao carregar musica do menu:', err));
const somTiroRPG = carregarSom('./Sounds/firerpg2.wav', false, 0.7);
const somAmmo = carregarSom('./Sounds/pickammo.wav', false, 0.9);
const somMorte = carregarSom('./Sounds/deathenmies.wav', false, 0.8);
const somTiroShotgun = carregarSom('./Sounds/shotgunsound.wav', false, 0.7);
const somReload = carregarSom('./Sounds/reloadshotgun.wav', false, 0.6);

// -------------------------------------------------------------------
// 2. WORLD / MAP MANAGEMENT
// -------------------------------------------------------------------
// Estas listas são populadas por carregarMapa() e consumidas pelo loop de jogo.
// São limpas/reconstruídas a cada transição de mapa.
let objetosAnimados = [];  // pickups e objetos que rodam/animam no loop
let colliders = [];  // meshes sólidos usados em deteção de colisão (Box3)
let portas = [];  // objetos com userData.isOpen + animação de Y
let elevadores = [];  // plataformas móveis com userData.isUp
let tetos = [];  // malhas de teto — excluídas do raio descendente (_rayDown) para o jogador não aterrar no teto
let boss = null;       // instância única de Boss; null quando não há boss no mapa
let bossRobot = null;       // instância única de BossRobot (apenas no nível 2); null se não há robot
let bossGnome = null;       // instância única de BossGnome (boss final Nível 3 Sala 5)
let bossGnomeModelGLTF = null;  // GLTF pré-carregado do gnomo
let bossGnomeSpawnPos = null;   // Vector3 spawn do gnomo
let bossGnomeDoorRef = null;    // porta da arena do gnomo
let bossGnomeArenaMessageShown = false; // mensagem de aviso (uma vez)
let bossGnomeArenaClosingTimer = -1;    // timer de fecho da porta
let bossGnomeDefeated = false;  // true após matar o boss gnome (evita re-trigger)
// Pré-criação de recursos do raio do boss Mentiroso para evitar freeze de compilação de shader durante a batalha
const gnomeBeamGeom = new THREE.CylinderGeometry(0.8, 0.8, 80, 8);
const gnomeBeamMat = new THREE.MeshBasicMaterial({
    color: 0x00ff44,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide
});
// Luz global do raio pré-adicionada para evitar re-compilação dinâmica de shaders
const gnomeFlashLight = new THREE.PointLight(0x00ff44, 0, 60);
cena.add(gnomeFlashLight);
// Mesh dummy pré-renderizada para forçar a GPU a compilar o material do raio no arranque
const dummyBeam = new THREE.Mesh(gnomeBeamGeom, gnomeBeamMat);
dummyBeam.position.set(0, -9999, 0);
cena.add(dummyBeam);
let bossDoorRef = null;       // referência à porta da arena do boss (para abrir/fechar)
let keyDoorRef2 = null;       // referência à porta-chave do nível 2
let keyCarrierEnemy = null;       // inimigo que carrega a chave (escolhido aleatoriamente)
let keyMesh = null;       // mesh GLB da chave visível na cena
let keyCollected = false;      // true depois do jogador apanhar a chave
let keyModelGLTF = null;       // GLB carregado da chave (template para clone)
let keyMarker = null;       // ícone do minimap para a chave
// Lava parkour (nível 2 — sala de extensão)
let lavaTexture = null;       // THREE.Texture para UV scroll (chão de lava animado)
let lavaGeysers = [];         // array de { mesh, phase, speed, baseY } — géiseres animados
let lavaZone = null;       // { zMin, zMax } — zona onde a lava causa dano
let lavaDamTimer = 0;          // acumulador de tempo entre pulsos de dano da lava
let geyserDamTimer = 0;          // acumulador de tempo entre pulsos de dano dos géiseres
let lavaHealthPickups = [];       // { mesh, active, respawnTimer } — pacotes de vida nas plataformas de lava
let breakableCrates   = [];       // { hitbox, mesh, broken } — caixas quebráveis do mapa
let crateDebris       = [];       // { mesh, vel, life, maxLife } — fragmentos de caixa partida
let bossSpawnPos = null;       // Vector3 com o ponto de spawn do boss
let bossModelGLTF = null;       // GLTF pré-carregado do modelo do boss (partilhado entre mapas)
let bossRobotSpawnPos = null;       // Vector3 com o ponto de spawn do robot (nível 2)
let bossRobotModelGLTF = null;       // GLTF pré-carregado do robot (nível 2)
let gruntModelGLTF = null;       // GLTF pré-carregado do mutant_grunt (partilhado com deathmatch)
let deathmatchManager = null;     // instância do DeathmatchManager (ativo só no modo deathmatch)
let lavaDMCorners = [];           // zonas de lava nos cantos da arena deathmatch
let bossArenaMessageShown = false; // garante que a mensagem de aviso só aparece uma vez
let bossArenaClosingTimer = -1;    // segundos até a porta da arena fechar após abrir
// Robot boss door (nível 2 — sala do boss acima da salinha)
let bossRobotDoorRef = null;          // referência à porta da arena do robot
let bossRobotArenaMessageShown = false; // mensagem de aviso do robot (uma vez)
let bossRobotArenaClosingTimer = -1;    // timer de fecho da porta do robot
let bossRobotPortalActive = false;      // true quando portal pós-robot aparece (destino: nível 3)
let bossRobotPhase2Enemies = [];        // inimigos invocados na fase 2 do robot (morrem com o boss)
let returnTriggerRef = null;  // trigger de regresso à superfície (sala secreta subterrânea)
let torchTriggerRef = null;  // hitbox da tocha da spawn room → teleporte backrooms
let torchLights = [];  // { light, baseIntensity, flameMesh?, emberMesh?, iFlame?, iEmber?, idx?, flameWX?, flameWY?, flameWZ?, rotY? }
let torchesEnabled = true; // estado persistente do toggle de tochas (sincronizado com guiParams['Tochas'])
let shadowsEnabled = false; // sombras começam desligadas — ativar nas Definições
// _flickerFrame removido — flickering desativado para FPS estável
// Object3D reutilizável para compor matrizes de InstancedMesh de chamas (evita alloc por frame)
const _flameDummy    = new THREE.Object3D();
const _needsMatUpd   = new Set(); // InstancedMesh que precisam instanceMatrix.needsUpdate = true
// Referências a ícones individuais do minimap — permitem removê-los ao apanhar o item
let markerWeapon = null;
let markerAmmoRPG = null;
let markerAmmoSG = null;
let markerPortal = null;

let pendulums = [];  // pivotGroups dos pêndulos — animados com Math.sin no loop
let pendulumHitCooldown = 0;  // evita dano repetido a cada frame (segundos)
let spikeTrapZones = [];  // zonas XZ de picos no chão — dano se estaNoChao
let spikeDamageCooldown = 0;  // cooldown anti-spam picos
let layout = null;         // objeto de layout do mapa atual (posições de salas, spawn, etc.)
const groundColliders = [];   // coliders do chão usados em snapObjectToFloor
const colliderBoxes = [];   // cache de Box3 correspondentes a colliders[] (para evitar recalcular)
let hubPortals = [];   // clones do portal para o hub (Modo História, Seleção, Deathmatch)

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
// Configuração do Fog of War por mapa — worldSize cobre toda a área jogável,
// centerX/centerZ é o centro geográfico do mapa, revealRadius em píxeis do canvas.
const FOG_MAP_CONFIG = {
    hub:        { worldSize: 340, centerX: -100, centerZ:   30, revealRadius:  65 },
    story:      { worldSize: 380, centerX:  150, centerZ:  -65, revealRadius:  60 },
    // Nível 2: arena (Z:34→-24), lava (Z:-24→-84), sala de escadas (Z:-84→-145),
    // backrooms (Z:-180→-370), portal de regresso (Z:-260). Centro ≈ (140, -168).
    level2:     { worldSize: 440, centerX:  140, centerZ: -168, revealRadius:  60 },
    level3:     { worldSize: 560, centerX:    0, centerZ: -230, revealRadius:  55 },
    deathmatch: { worldSize: 200, centerX:    0, centerZ:    0, revealRadius:  80 },
};

// Drops soltos na cena (munições, armas). Declarado antes de carregarMapa
// porque a função limpa este array na inicialização do hub.
const extraAmmoPickups = [];

function carregarMapa(mapId) {
    worldManager.unload();

    // Configurar fog do novo mapa ANTES do reset, para que o canvas use as coords correctas
    const fogCfg = FOG_MAP_CONFIG[mapId] ?? FOG_MAP_CONFIG.hub;
    fowSystem.configure(fogCfg.worldSize, fogCfg.centerX, fogCfg.centerZ);
    fowSystem.revealRadius = fogCfg.revealRadius;

    resetFogOfWar();
    clearMinimapMarkers();  // limpar marcadores do mapa anterior

    // Parar o deathmatch manager quando sair do modo deathmatch
    if (deathmatchManager) { deathmatchManager.stop(); deathmatchManager = null; }
    lavaDMCorners = [];

    // Limpar todas as referências do mapa anterior (length = 0 reutiliza o mesmo array)
    objetosAnimados.length = 0;
    colliders.length = 0;
    portas.length = 0;
    elevadores.length = 0;
    tetos.length = 0;
    bossDoorRef = null;
    bossSpawnPos = null;
    bossArenaMessageShown = false;
    bossArenaClosingTimer = -1;
    bossRobotDoorRef = null;
    bossRobotArenaMessageShown = false;
    bossRobotArenaClosingTimer = -1;
    bossRobotPortalActive = false;
    bossRobotPhase2Enemies = [];
    returnTriggerRef = null;
    torchTriggerRef = null;
    if (boss) { cena.remove(boss.container); boss = null; }
    if (bossRobot) { cena.remove(bossRobot.container); bossRobot = null; }
    if (bossGnome) { cena.remove(bossGnome.container); bossGnome = null; }
    bossGnomeSpawnPos = null;
    bossGnomeDoorRef = null;
    bossGnomeArenaMessageShown = false;
    bossGnomeArenaClosingTimer = -1;
    bossGnomeDefeated = false;
    bossRobotSpawnPos = null;
    torchLights.length = 0;
    resetTorchLightBudget(); // repõe o budget de PointLights antes de construir o novo mundo
    pendulums.length = 0;
    pendulumHitCooldown = 0;
    spikeTrapZones.length = 0;
    spikeDamageCooldown = 0;
    markerWeapon = null;
    markerAmmoRPG = null;
    markerAmmoSG = null;
    markerPortal = null;
    colliderBoxes.length = 0;
    lavaGeysers = [];
    lavaTexture = null;
    lavaZone = null;
    lavaDamTimer = 0;
    geyserDamTimer = 0;
    lavaHealthPickups = [];
    breakableCrates.length = 0;
    crateDebris.length = 0;

    // Remover da cena todos os drops soltos (munições, armas) do mapa anterior.
    // São adicionados a cena diretamente (não ao worldGroup) por isso não são
    // destruídos automaticamente pelo worldManager.unload().
    for (const p of extraAmmoPickups) {
        if (p && p.parent) p.parent.remove(p);
    }
    extraAmmoPickups.length = 0;

    const data = worldManager.load(mapId);
    if (!data) return;

    // Reset do RoomActivator do Level 3 (null para outros mapas)
    roomActivator = null;

    // Preencher as listas globais com os dados do novo mapa
    if (data.objetosAnimados) {
        objetosAnimados.push(...data.objetosAnimados);

        // Ícones no minimap para pickups do mapa story (nível 1 + nível 2 juntos)
        // Ordem de objetosAnimados: [0]=weapon(RPG), [1]=ammoRPG, [2]=ammoShotgun
        if (mapId === 'story') {
            const picks = data.objetosAnimados;
            if (picks[0]?.position) markerWeapon = createMinimapIcon(picks[0].position.x, picks[0].position.z, 'weapon');
            if (picks[1]?.position) markerAmmoRPG = createMinimapIcon(picks[1].position.x, picks[1].position.z, 'ammo_rpg');
            if (picks[2]?.position) markerAmmoSG = createMinimapIcon(picks[2].position.x, picks[2].position.z, 'ammo_sg');
            // Nível 2 é carregado dentro do mapa 'story' (worldManager combina os dois)
            if (data.layout?.breakableCrates) {
                for (const crate of data.layout.breakableCrates) {
                    createMinimapIcon(crate.px, crate.pz, 'ammo_sg');
                }
            }
            if (data.layout?.lavaHealthPickups) {
                for (const hp of data.layout.lavaHealthPickups) {
                    if (hp.mesh?.position) createMinimapIcon(hp.mesh.position.x, hp.mesh.position.z, 'medkit');
                }
            }
            if (data.layout?.returnTrigger?.position) {
                createMinimapIcon(data.layout.returnTrigger.position.x, data.layout.returnTrigger.position.z, 'portal');
            }
        }

        // ── Ícones no minimap para o nível 3 ────────────────────────────────────
        if (mapId === 'level3') {
            // Arma: Blaster (objetosAnimados[0] = blasterPickupGroup)
            const blasterGroup = data.objetosAnimados?.find(o => o?.userData?.isBlasterPickup);
            if (blasterGroup?.position) {
                markerWeapon = createMinimapIcon(blasterGroup.position.x, blasterGroup.position.z, 'weapon');
            }
            // Caixas destruíveis → ícone laranja (munição potencial)
            if (data.layout?.breakableCrates) {
                for (const crate of data.layout.breakableCrates) {
                    createMinimapIcon(crate.px, crate.pz, 'ammo_sg');
                }
            }
        }
    }
    if (data.colliders) colliders.push(...data.colliders);
    if (data.portas) portas.push(...data.portas);
    if (data.elevadores) elevadores.push(...data.elevadores);
    if (data.tetos) tetos.push(...data.tetos);
    if (data.bossDoor) bossDoorRef = data.bossDoor;
    if (data.bossRobotDoor) bossRobotDoorRef = data.bossRobotDoor;
    if (data.layout?.keyDoor) keyDoorRef2 = data.layout.keyDoor;
    if (data.layout?.lavaTexture) lavaTexture = data.layout.lavaTexture;
    if (data.layout?.lavaGeysers) lavaGeysers = data.layout.lavaGeysers;
    if (data.layout?.lavaZone) lavaZone = data.layout.lavaZone;
    if (data.layout?.lavaHealthPickups) lavaHealthPickups = data.layout.lavaHealthPickups;
    if (data.layout?.breakableCrates)   breakableCrates.push(...data.layout.breakableCrates);
    if (data.bossSpawn) bossSpawnPos = data.bossSpawn;

    if (data.bossSpawn) {
        const sp = data.bossSpawn;
        boss = new Boss(sp.x, sp.y, sp.z, cena);
        boss.floorY = sp.y;
        boss.container.visible = false; // permanece invisível até o jogador entrar na arena
        // Se o modelo GLTF já terminou de carregar, aplica imediatamente
        if (bossModelGLTF) boss.setModel(bossModelGLTF);
    }
    
    // Robot do nível 2 (salinha final com laser)
    if (data.bossRobotSpawn) {
        bossRobotSpawnPos = data.bossRobotSpawn;
        const sp = data.bossRobotSpawn;
        bossRobot = new BossRobot(sp.x, sp.y, sp.z, cena);
        bossRobot.floorY = sp.y;
        bossRobot.container.visible = false; // invisível até o jogador entrar
        // Se o modelo já terminou de carregar, aplica imediatamente
        if (bossRobotModelGLTF) bossRobot.setModel(bossRobotModelGLTF);
    }
    
    if (data.torchLights) {
        torchLights.push(...data.torchLights);
        // Aplicar o estado atual do toggle de tochas às novas tochas carregadas
        // (garante persistência do estado entre transições de nível)
        if (!torchesEnabled) {
            const _seen = new Set();
            data.torchLights.forEach(t => {
                if (t.light) t.light.visible = false;
                if (t.flameMesh) t.flameMesh.visible = false;
                if (t.emberMesh) t.emberMesh.visible = false;
                if (t.iFlame && !_seen.has(t.iFlame)) { t.iFlame.visible = false; _seen.add(t.iFlame); }
                if (t.iEmber && !_seen.has(t.iEmber)) { t.iEmber.visible = false; _seen.add(t.iEmber); }
            });
        }
    }
    if (data.layout) layout = data.layout;

    // ── Boss Gnome (Sala 5, Nível 3) ─────────────────────────────────────────
    if (data.bossGnomeDoor) bossGnomeDoorRef = data.bossGnomeDoor;
    if (data.layout?.bossGnomeSpawn) {
        bossGnomeSpawnPos = data.layout.bossGnomeSpawn;
        const sp = bossGnomeSpawnPos;
        bossGnome = new BossGnome(sp.x, sp.y, sp.z, cena);
        bossGnome.floorY = sp.y;
        bossGnome.container.visible = false; // invisível até o jogador entrar
        if (bossGnomeModelGLTF) bossGnome.setModel(bossGnomeModelGLTF);
        // Definir closedY para a porta (posição actual quando fechada)
        if (bossGnomeDoorRef) {
            bossGnomeDoorRef.userData.closedY = bossGnomeDoorRef.position.y;
            bossGnomeDoorRef.userData.animSpeed = 6;
        }
    }

    // ── Lazy Loading: RoomActivator do Level 3 ────────────────────────────────
    if (data.layout?.roomActivator) {
        roomActivator = data.layout.roomActivator;
        // Activar todas as salas inicialmente (jogador começa na Sala 1)
        // O activator irá desactivar as distantes no primeiro update do loop
        roomActivator.activateAll(colliders);
        console.log(`[LazyLevel] RoomActivator pronto: ${roomActivator.totalCount} salas.`);
    }

    // ── Spatial Hash — reconstruir após carregar todos os colliders ───────────
    // Feito num setTimeout(0) para não bloquear o frame de carregamento;
    // o hash estará pronto no próximo frame (colisões continuam a funcionar
    // via o array global entretanto).
    setTimeout(() => {
        spatialHash.rebuild(colliders, colliderBoxes);
        // Portas são colisores físicos para inimigos (bloqueiam quando fechadas).
        // Não nullificar — o pathfinding já as exclui (colliders.filter isDoor).
    }, 0);

    // ── Path Grid — reconstruir para o novo mapa ──────────────────────────────
    setTimeout(() => {
        // Excluir portas da grelha de pathfinding para que inimigos possam
        // navegar através de corredores com portas (abertas ou fechadas).
        const pathColliders = colliders.filter(c => !c?.userData?.isDoor);
        pathGrid = buildPathGrid(mapId, pathColliders);
    }, 50); // 50ms depois do spatial hash para não sobrecarregar o mesmo frame

    Bus.emit('map:loaded', { mapId });

    // Trigger de regresso da sala secreta — guardado para deteção no loop
    if (layout?.returnTrigger) returnTriggerRef = layout.returnTrigger;
    // Hitbox da tocha da spawn room → teleporte backrooms
    if (layout?.torchTrigger) torchTriggerRef = layout.torchTrigger;
    if (layout?.pendulums) pendulums.push(...layout.pendulums);
    if (layout?.spikeTrapZones) spikeTrapZones.push(...layout.spikeTrapZones);
    if (layout?.lavaDMCorners) lavaDMCorners.push(...layout.lavaDMCorners);

    // Ícones fixos de armadilhas no minimap (não desaparecem — as armadilhas são permanentes)
    if (layout?.pendulums) {
        for (const pg of layout.pendulums) {
            createMinimapIcon(pg.position.x, pg.position.z, 'trap_pendulum');
        }
    }
    if (layout?.spikeTrapZones) {
        for (const zone of layout.spikeTrapZones) {
            const mx = (zone.minX + zone.maxX) / 2;
            const mz = (zone.minZ + zone.maxZ) / 2;
            createMinimapIcon(mx, mz, 'trap_spike');
        }
    }

    // Iniciar DeathmatchManager quando o mapa é 'deathmatch'
    if (mapId === 'deathmatch') {
        _dmCrateSpawnIdx = 0; // repor rotação dos pontos de spawn de caixas
        deathmatchManager = new DeathmatchManager(cena, colliders, gruntModelGLTF);
        // Callback chamado no fim de cada wave — spawna 4 caixas destruíveis
        deathmatchManager._onWaveComplete = () => spawnDeathmatchCrates(4);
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
    const box = new THREE.Box3().setFromObject(portalInstance);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // Profundidade reduzida (35% do Z real) para evitar bloqueio do jogador ao passar pelo portal
    const depth = Math.max(0.4, Math.min(1.0, size.z * 0.35));

    if (portalCollider.geometry) portalCollider.geometry.dispose();
    portalCollider.geometry = new THREE.BoxGeometry(size.x, size.y, depth);
    portalCollider.position.copy(center);
    portalCollider.rotation.set(0, portalInstance.rotation.y, 0);
    portalCollider.updateMatrixWorld(true);
}

// Sync spawn/portal positions with actual world layout
if (layout) {
    if (layout.room1) sala1Spawn.set(layout.room1.x, 3, layout.room1.z);
    if (layout.room2) portalPosSala1.set(layout.room2.x, 0, layout.room2.z + layout.room2.d / 2 - 2.5);
    if (layout.level2) level2Spawn.set(layout.level2.x, 3, layout.level2.z);
}

// --- PORTAL LOAD ---
gltfLoader.load('./ObjetosExportados/portal.glb', (gltf) => {
    portalInstance = gltf.scene;
    portalInstance.traverse((child) => {
        if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; }
    });

    portalInstance.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(portalInstance);
    const size = box.getSize(new THREE.Vector3());
    const targetH = (layout?.roomHeight ?? 7) * 0.9;
    const s = (size.y > 0.0001) ? (targetH / size.y) : 1.0;
    portalInstance.scale.setScalar(THREE.MathUtils.clamp(s, 0.05, 6.0));

    portalInstance.position.copy(portalPosSala1);
    portalInstance.rotation.y = Math.PI;
    colocarNoChaoPorBBox(portalInstance);
    portalPosSala1.y = portalInstance.position.y;

    atualizarPortalColliderFromPortal();
    portalCollider.userData.active = false;

    portalInstance.userData = { isPortal: true, interactDistance: 3.0 };
    portalInstance.visible = false;
    cena.add(portalInstance);

    // Create HUB portals
    if (layout && layout.hub) {
        const hx = layout.hub.x;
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

// Esfera de colisão do jogador usada em colideComMundo().
// Raio pequeno (0.3 u) para que o jogador passe em corredores estreitos.
const jogadorRaio = 0.3;
const eixoY = new THREE.Vector3(0, 1, 0); // vetor constante reutilizado para cross products
const jogadorSphere = new THREE.Sphere(new THREE.Vector3(), jogadorRaio);

// ── Objectos Three.js pré-alocados para evitar alocações por frame ──────────
// Reutilizados com .set() / .copy() / .crossVectors() dentro do loop de animação
// e em funções chamadas a cada frame (colideComMundo, sector check do boss, etc.).
// Nunca guardar referências externas a estes objectos — são partilhados e sobrescritos.
const _tmpVec3A = new THREE.Vector3();
const _tmpVec3B = new THREE.Vector3();
const _tmpVec3C = new THREE.Vector3();
const _tmpVec3D = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();

// Raycaster descendente para deteção de chão.
// Aponta para baixo (0,-1,0) e ignora objetos com skipGroundRay=true (portais, tetos)
// para que o jogador não "aterrasse" no tecto ao passar por baixo de uma plataforma.
const _rayDown = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 100);
const _vecDown = new THREE.Vector3(0, -1, 0);
// Aponta para cima (0,1,0) — usado para detetar colisão com tetos e travar o salto.
const _rayUp   = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,  1, 0), 0, 6);
const _vecUp   = new THREE.Vector3(0, 1, 0);

// --- ENEMIES ---
const inimigos = [
    new Enemy(0, 0, 45, cena, 1, 4.0),
    new Enemy(4, 0, 45, cena, 2, 7.0),
    new Enemy(-4, 0, 129, cena, 1, 4.5),
    new Enemy(4, 0, 133, cena, 3, 0),
    // Nível 2 — arena 48×48 centrada em (140,0,0)
    // 4 atiradores estáticos (aiType=3, speed=0) nos cantos das plataformas
    // ±19 do centro → posição intermédia nas plataformas 12×12 (que estão em ±18)
    new Enemy(level2Spawn.x - 19, 3.0, level2Spawn.z - 19, cena, 3, 0), // canto noroeste
    new Enemy(level2Spawn.x + 19, 3.0, level2Spawn.z - 19, cena, 3, 0), // canto nordeste
    new Enemy(level2Spawn.x - 19, 3.0, level2Spawn.z + 19, cena, 3, 0), // canto sudoeste
    new Enemy(level2Spawn.x + 19, 3.0, level2Spawn.z + 19, cena, 3, 0), // canto sudeste
    new StoneSentinel(level2Spawn.x, 0, level2Spawn.z + 12, cena, 1, 3.8), // arena sul
    new StoneSentinel(level2Spawn.x - 10, 0, level2Spawn.z - 12, cena, 1, 3.8), // arena norte
    new StoneSentinel(154, 0, -104, cena, 1, 3.2), // guarda da prisão — cela nordeste da salinha
    // Nível 3 — Masmorra Infernal
    new Enemy(-30, 3, -124, cena, 3, 0), // Sniper lava esquerda
    new Enemy(30, 3, -124, cena, 3, 0),  // Sniper lava direita
    new Enemy(0, 5, -124, cena, 3, 0),   // Sniper lava centro
    new StoneSentinel(0, 0, -170, cena, 1, 4.0),  // Melee corredor 2
    new StoneSentinel(-15, 0, -210, cena, 1, 4.0), // Melee sala 3
    new StoneSentinel(15, 0, -210, cena, 1, 4.0),  // Melee sala 3
    new Enemy(-10, 3.0, -259, cena, 3, 0), // Sniper corredor 3 ponte esquerda
    new Enemy(10, 3.0, -259, cena, 3, 0),  // Sniper corredor 3 ponte direita
    new StoneSentinel(-8, 3.0, -299, cena, 1, 4.0), // Sala 4 Sentinela 1
    new StoneSentinel(8, 3.0, -299, cena, 1, 4.0),  // Sala 4 Sentinela 2
    new StoneSentinel(0, 3.0, -309, cena, 1, 4.2),  // Sala 4 Sentinela 3
    new StoneSentinel(-20, 3.0, -404, cena, 1, 4.5), // Sala 5 Sentinela 4
    new StoneSentinel(20, 3.0, -404, cena, 1, 4.5),  // Sala 5 Sentinela 5
    // Nível 4 — deathmatch
    new Enemy(-15, 0, -15, cena, 3, 5.0),
    new Enemy(15, 0, -15, cena, 2, 6.0),
    new Enemy(0, 0, 15, cena, 1, 5.5),
    new Enemy(-10, 0, 10, cena, 3, 7.0),
    new Enemy(10, 0, 10, cena, 1, 5.2),
];

for (let i = 0; i < inimigos.length; i++) {
    const ini = inimigos[i];
    if (i < 4) ini.container.userData.level = 1;
    else if (i < 11) ini.container.userData.level = 2; // 7 inimigos (4 snipers + 3 sentinels)
    else if (i < 24) ini.container.userData.level = 3; // 13 inimigos no total do Nível 3 (índices 11 a 23)
    else ini.container.userData.level = 4; // deathmatch
}

for (const ini of inimigos) {
    if (ini?.container?.userData?.level > 1) {
        ini.container.visible = false;
        ini.state = 'DEAD';
    }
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

// Caixa destruível — pré-carregada para o deathmatch (spawnar após cada wave)
gltfLoader.load('./ObjetosExportados/psx_style_low_poly_crate_1.glb', (gltf) => {
    gltf.scene.traverse(child => {
        if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; }
    });
    crateModelGLTF = gltf;
}, undefined, () => { /* ignorar erro — caixa fica sem modelo visual */ });

// Chave do nível 2 — carregada para ser clonada quando o portador morre
gltfLoader.load('./ObjetosExportados/rust_key_level2.glb', (gltf) => {
    gltf.scene.traverse(child => {
        if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; }
    });
    keyModelGLTF = gltf;
    console.log('[SASUTAD] Chave GLB carregada.');
}, undefined, err => console.warn('[SASUTAD] Falha ao carregar rust_key_level2.glb:', err));

gltfLoader.load('./Models/skeleton_-_low_tier_enemy.glb', (gltf) => {
    bossModelGLTF = gltf;
    if (boss) boss.setModel(gltf);
    console.log('Boss model (skeleton) carregado!');
}, undefined, (err) => console.warn('Erro ao carregar boss GLB:', err));

gltfLoader.load('./Models/enemy_robot_with_laser.glb', (gltf) => {
    bossRobotModelGLTF = gltf;
    if (bossRobot) bossRobot.setModel(gltf);
    console.log('Boss Robot model (laser) carregado!');
}, undefined, (err) => console.warn('Erro ao carregar robot GLB:', err));

gltfLoader.load('./Models/the_green_wizard_gnome_n64_style.glb', (gltf) => {
    bossGnomeModelGLTF = gltf;
    if (bossGnome) bossGnome.setModel(gltf);
    console.log('[BossGnome] Modelo do Mentiroso carregado!');
}, undefined, (err) => console.warn('[BossGnome] Erro ao carregar gnome GLB:', err));

gltfLoader.load('./Models/patan_dhoka_lion_-_nepal_heritage.glb', (gltf) => {

    const lionL = gltf.scene;
    lionL.traverse((child) => {
        if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; }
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

    // O spatialHash foi construído durante carregarMapa() antes deste callback asíncrono disparar.
    // Reconstruir agora para incluir os leões — caso contrário colideComMundo() ignora-os.
    spatialHash.rebuild(colliders, colliderBoxes);
    console.log('Modelos Leão carregados nas fontes!');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './Models/patan_dhoka_lion_-_nepal_heritage.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (patan_dhoka_lion_-_nepal_heritage.glb)', 5.0);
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
let kills = 0;
let gameOverAtivo = false;
let levelCompleteAtivo = false;
let levelSelectAtivo = false;
let levelStartTime = 0;


// ── Sistemas globais de optimização ──────────────────────────────────────────
/** Spatial Hash para colisões — reconstruído em carregarMapa(). */
const spatialHash = new SpatialHash(12);

// Reconstruir o spatialHash quando um GLB assíncrono adicionar novos colliders
// (ex: backrooms GLB carrega depois do hash inicial ter sido construído)
Bus.on('colliders:rebuilt', () => spatialHash.rebuild(colliders, colliderBoxes));

/** PathGrid para IA de inimigos — reconstruído em carregarMapa(). */
let pathGrid = null;

/** ObjectPool para projéteis de inimigos (fireballs) — reutiliza meshes. */
const _fireballPool = new ObjectPool(
    () => {
        const mesh = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.35, 0),
            new THREE.MeshBasicMaterial({ color: 0x44aa44 })
        );
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.position.set(0, -9999, 0);
        cena.add(mesh);
        return mesh;
    },
    (mesh) => {
        mesh.visible = false;
        mesh.position.set(0, -9999, 0);
    },
    40
);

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
    const dy = chaoY - box.min.y;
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
    if (salaAtual < 1 || salaAtual > 3) return null;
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
        removeMinimapIcon(markerPortal);
        markerPortal = createMinimapIcon(portalInstance.position.x, portalInstance.position.z, 'portal');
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
        removeMinimapIcon(markerPortal);
        markerPortal = createMinimapIcon(portalInstance.position.x, portalInstance.position.z, 'portal');
    }
}

function checkPortalUnlockSala2() {
    if (portalUnlocked) return;
    if (salaAtual !== 2) return;
    // No nível 2 o portal é gerido por onBossRobotDefeated — não desbloquear enquanto o boss existir
    if (bossRobot && bossRobot.state !== 'DEAD') return;
    const inimigosNivel2 = inimigos.filter(e => e?.container?.userData?.level === 2);
    if (inimigosNivel2.length === 0) return;
    if (inimigosNivel2.every(e => e && e.state === 'DEAD')) unlockPortalSala2();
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
        colocarNoChaoPorBBox(portalInstance, bossFloorY);
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
        portalUnlocked = true;
        removeMinimapIcon(markerPortal);
        markerPortal = createMinimapIcon(portalInstance.position.x, portalInstance.position.z, 'portal');
        showBossMessage('USA O PORTAL PARA IR AO NÍVEL 2!', 4.0);
    }, 2500);
}

/**
 * Chamado quando o Boss Gnome (Sala 5, Nível 3) é derrotado.
 * Mostra ecrã de FIM DO JOGO (nível concluído) com opção de voltar ao menu.
 */
function onBossGnomeDefeated() {
    if (bossGnomeDefeated) return;
    bossGnomeDefeated = true;

    showBossMessage('⚠ O GNOMO FOI DESTRUÍDO! ⚠', 3.5);
    bossHpBar.style.display = 'none';

    // Eliminar os sentinelas guardas da arena do boss gnome (Sala 5, Z < -380).
    // São os dois StoneSentinel a Z≈-404 que acompanham o boss — devem morrer com ele.
    for (const e of [...inimigos]) {
        if (!(e instanceof StoneSentinel)) continue;
        if (e.container.position.z > -380) continue;
        e.state = 'DEAD';
        e.container.visible = false;
        if (e.container.parent) e.container.parent.remove(e.container);
        const idx = inimigos.indexOf(e);
        if (idx !== -1) inimigos.splice(idx, 1);
    }

    // Abrir a porta da arena para o jogador sair
    if (bossGnomeDoorRef) {
        bossGnomeDoorRef.userData.locked = false;
        bossGnomeDoorRef.userData.isOpen = true;
    }

    // Após 3 s: mostrar portal de fim de jogo no centro da arena
    setTimeout(() => {
        if (!portalInstance || !bossGnomeSpawnPos) return;
        const floorY = bossGnomeSpawnPos.y;
        // Portal no centro-sul da arena (entre spawn do boss e entrada)
        portalInstance.position.set(bossGnomeSpawnPos.x, floorY, bossGnomeSpawnPos.z + 25);
        portalInstance.rotation.y = 0;
        colocarNoChaoPorBBox(portalInstance, floorY);
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
        portalUnlocked = true;
        removeMinimapIcon(markerPortal);
        markerPortal = createMinimapIcon(portalInstance.position.x, portalInstance.position.z, 'portal');
        showBossMessage('🏆 PARABÉNS! USA O PORTAL PARA TERMINAR! 🏆', 6.0);
    }, 3000);

    Bus.emit('boss:defeated');
    Bus.emit('level:completed', { level: 3, kills, time: relogio?.elapsedTime - levelStartTime });
}

/**
 * Quando o robot do nível 2 é derrotado, aparecer o portal para o nível 3.
 */
function onBossRobotDefeated() {
    showBossMessage('ROBOT DESTRUÍDO!', 2.5);
    bossHpBar.style.display = 'none';
    bossRobotPortalActive = true;

    // Reabrir a porta da arena — jogador pode sair livremente após vitória
    if (bossRobotDoorRef) {
        bossRobotDoorRef.userData.locked = false;
        bossRobotDoorRef.userData.isOpen = true;
    }

    // Matar e remover permanentemente os inimigos invocados na fase 2
    for (const e of bossRobotPhase2Enemies) {
        if (!e) continue;
        // Marcar como morto e esconder
        e.state = 'DEAD';
        e.container.visible = false;
        // Remover da cena (container foi adicionado directamente à cena pelo constructor)
        if (e.container.parent) e.container.parent.remove(e.container);
        // Remover do array global de inimigos para que não ressuscitem num retry
        const idx = inimigos.indexOf(e);
        if (idx !== -1) inimigos.splice(idx, 1);
    }
    bossRobotPhase2Enemies = [];   // portal leva ao nível 3 (placeholder), não ao deathmatch

    setTimeout(() => {
        if (!portalInstance || !bossRobotSpawnPos) return;
        const robotFloorY = bossRobotSpawnPos.y;   // bossFloorY=6, o chão real da sala
        // Colocar o portal no centro da sala (à frente do spawn do robot)
        portalInstance.position.set(bossRobotSpawnPos.x, robotFloorY, bossRobotSpawnPos.z + 20);
        portalInstance.rotation.y = 0;
        colocarNoChaoPorBBox(portalInstance, robotFloorY);
        portalInstance.visible = true;
        atualizarPortalColliderFromPortal();
        portalCollider.userData.active = true;
        portalUnlocked = true;
        removeMinimapIcon(markerPortal);
        markerPortal = createMinimapIcon(portalInstance.position.x, portalInstance.position.z, 'portal');
        showBossMessage('USA O PORTAL PARA IR AO NÍVEL 3!', 4.0);
    }, 2500);
}

/**
 * Define um inimigo melee do nível 2 como portador da chave (sempre o primeiro StoneSentinel).
 * Reseta o estado da chave (drop, mesh, minimap, porta).
 */
function pickKeyCarrier() {
    keyCarrierEnemy = null;
    keyCollected = false;
    if (keyMesh) { cena.remove(keyMesh); keyMesh = null; }
    removeMinimapIcon(keyMarker); keyMarker = null;
    if (keyDoorRef2) { keyDoorRef2.userData.isOpen = false; keyDoorRef2.userData.locked = true; }

    // Candidatos: inimigos nível 2 de combate corpo-a-corpo (aiType=1 ou StoneSentinel)
    const candidates = inimigos.filter(e =>
        e?.container?.userData?.level === 2 && e.aiType === 1
    );
    if (candidates.length > 0) {
        // Sempre escolher o primeiro candidato (robô fixo da primeira sala)
        keyCarrierEnemy = candidates[0];
        console.log('[SASUTAD] Portador da chave:', keyCarrierEnemy.constructor.name,
            '@', keyCarrierEnemy.container.position.toArray().map(v => v.toFixed(1)));
    }
}

function avancarSala() {
    if (salaAtual === 1) {
        Bus.emit('level:completed', { level: 1, kills, time: relogio.elapsedTime - levelStartTime });
        salaAtual = 2;
        // Usar a sala de spawn dedicada se existir; caso contrário, centro da arena
        const spawnL2 = layout?.level2PlayerSpawn ?? (layout?.level2 ? new THREE.Vector3(layout.level2.x, 3, layout.level2.z) : level2Spawn);
        camara.position.copy(spawnL2);
        velocidadeVertical = 0;
        estaNoChao = false;
        levelStartTime = relogio.elapsedTime;
        Bus.emit('level:started', { level: 2 });

        // Repor fog of war ao entrar no nível 2 (nova área, deve começar completamente coberta)
        resetFogOfWar();

        if (portalInstance) portalInstance.visible = false;
        portalCollider.userData.active = false;
        portalUnlocked = false;

        // Dar ambas as armas ao entrar no nível 2 (transição normal)
        municaoRPG = Math.max(municaoRPG, 15); // garantir munição mínima de RPG
        // Esconder pickup do RPG para desbloquear arma 2
        if (weaponPickupModel) weaponPickupModel.visible = false;
        removeMinimapIcon(markerWeapon); markerWeapon = null;

        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 2) ini.reset();
        }
        pickKeyCarrier();
    } else if (salaAtual === 2) {
        Bus.emit('level:completed', { level: 2, kills, time: relogio.elapsedTime - levelStartTime });
        if (bossRobotPortalActive) {
            // Portal pós-robot → Nível 3
            carregarMapa('level3');
            atualizarReferenciasPickups();  // ← ADICIONADO: atualizar pickups incluindo blaster
            salaAtual = 3;
            Bus.emit('level:started', { level: 3 });
            const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, 4);
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 3) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
            // Dar ambas as armas ao entrar no nível 3
            municaoShotgun = 50;
            municaoRPG = 20;
            if (weaponPickupModel) weaponPickupModel.visible = false;
            trocarArma(1);
        } else {
            // Portal normal nível 2 → Deathmatch (pit room)
            carregarMapa('deathmatch');
            salaAtual = 4;
            const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 4) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
            // Dar arsenal completo ao entrar no Deathmatch
            municaoShotgun = Math.max(municaoShotgun, 50);
            municaoRPG     = Math.max(municaoRPG,     20);
            municaoBlaster = Math.max(municaoBlaster, 100);
            _unlockRPG();
            trocarArma(1);
        }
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
    }

    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    setMinimapVisible(true);
    document.getElementById('crosshair').style.display = 'block';
    document.getElementById('fps-counter').style.display = 'block';
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

window.startLevel = function (level) {
    levelSelectAtivo = false;
    document.getElementById('level-select-overlay').style.display = 'none';

    playerHP = 100;
    kills = 0;
    municaoShotgun = 30;
    municaoRPG = 0;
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
        } else {
            salaAtual = 2;
            const spawn = layout?.level2PlayerSpawn ?? (layout?.level2 ? new THREE.Vector3(layout.level2.x, 3, layout.level2.z) : level2Spawn);
            camara.position.copy(spawn);
            for (const ini of inimigos) {
                if (ini?.container?.userData?.level === 2) ini.reset();
                else { ini.container.visible = false; ini.state = 'DEAD'; }
            }
            // Dar ambas as armas ao entrar no nível 2 via seleção de níveis
            municaoShotgun = 30;
            municaoRPG = 15;
            // Esconder o pickup do RPG (simula que já foi apanhado) para desbloquear arma 2
            if (weaponPickupModel) weaponPickupModel.visible = false;
            removeMinimapIcon(markerWeapon); markerWeapon = null;
            // Equipar shotgun por padrão; jogador pode trocar para RPG com scroll
            trocarArma(1);
            pickKeyCarrier();
        }

        // Nível 2 via seleção: pickup já escondido acima; nível 1: tornar visível normalmente
        if (salaAtual !== 2) {
            if (weaponPickupModel) weaponPickupModel.visible = true;
        }

    } else if (level === 3) {
        carregarMapa('level3');
        atualizarReferenciasPickups();  // ← essencial para ammoBlasterModel ser encontrado
        salaAtual = 3;
        const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, 4);
        camara.position.copy(spawn);
        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 3) ini.reset();
            else { ini.container.visible = false; ini.state = 'DEAD'; }
        }
        // Armas dos níveis anteriores: shotgun + RPG (nível 1 e 2)
        // O Jak Blaster NÃO é concedido aqui — o jogador tem de o apanhar do pedestal no nível 3
        municaoShotgun = 50;
        municaoRPG = 20;
        municaoBlaster = 0;
        // Desbloquear RPG (simula pickup feito no nível 1)
        _unlockRPG();
        // Garantir que o pickup do blaster está visível (pedestal no nível 3)
        if (ammoBlasterModel) ammoBlasterModel.visible = true;
        trocarArma(1);
    } else if (level === 4) {
        carregarMapa('deathmatch');
        salaAtual = 4;
        const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
        camara.position.copy(spawn);
        for (const ini of inimigos) {
            if (ini?.container?.userData?.level === 4) ini.reset();
            else { ini.container.visible = false; ini.state = 'DEAD'; }
        }
        // Arsenal completo no Deathmatch
        municaoShotgun = Math.max(municaoShotgun, 50);
        municaoRPG     = Math.max(municaoRPG,     20);
        municaoBlaster = Math.max(municaoBlaster, 100);
        _unlockRPG();
        trocarArma(1);
    }

    camara.rotation.set(0, Math.PI, 0);
    mouseLook.yaw = Math.PI;
    mouseLook.pitch = 0;
    velocidadeJogador.set(0, 0, 0);
    levelStartTime = relogio.elapsedTime;
    jogoIniciado = true;
    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    setMinimapVisible(true);
    document.getElementById('crosshair').style.display = 'block';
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

    gameOverAtivo = false;
    levelCompleteAtivo = false;
    playerHP = 100;
    kills = 0;
    levelStartTime = relogio.elapsedTime;

    salaAtual = 0;
    portalUnlocked = false;

    carregarMapa('hub');
    const spawn = layout?.hub ? new THREE.Vector3(layout.hub.x, layout.hub.y || 3, layout.hub.z) : new THREE.Vector3(-150, 3, 0);
    camara.position.copy(spawn);
    camara.rotation.set(0, Math.PI, 0);
    mouseLook.yaw = Math.PI;
    mouseLook.pitch = 0;

    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    if (modeloArmaCamera) { weaponCamera.remove(modeloArmaCamera); modeloArmaCamera = null; }
    if (weaponPickupModel) weaponPickupModel.visible = true;
    _rpgCamModel.visible = true; // repor estado de bloqueio do RPG (admin unlock limpa-se no reset)
    // Limpar inimigos invocados dinamicamente na fase 2 do boss robot
    for (const e of bossRobotPhase2Enemies) {
        if (e?.container) cena.remove(e.container);
        const idx = inimigos.indexOf(e);
        if (idx !== -1) inimigos.splice(idx, 1);
    }
    bossRobotPhase2Enemies = [];

    for (const inimigo of inimigos) {
        inimigo.reset();
        // Repor o estado inicial: inimigos de níveis futuros ficam ocultos/mortos
        // (igual ao setup inicial após carregarMapa) — inimigos do nível 1 ficam activos
        const lvl = inimigo.container?.userData?.level ?? 1;
        if (lvl > 1) {
            inimigo.container.visible = false;
            inimigo.state = 'DEAD';
        }
    }

    if (portalInstance) {
        portalInstance.visible = false;
        portalInstance.position.copy(portalPosSala1);
    }
    portalCollider.userData.active = false;

    portas.forEach(porta => {
        porta.userData.isOpen = false;
        porta.position.y = porta.userData.closedY;
    });

    for (const p of extraAmmoPickups) {
        if (!p) continue;
        p.userData.active = true;
        p.userData.respawnTimer = 0;
        p.visible = true;
    }

    atualizarHUD();
    document.getElementById('quake-hud').style.display = 'flex';
    setMinimapVisible(true);
    jogoIniciado = true;
    renderer.domElement.requestPointerLock();
}

// -------------------------------------------------------------------
// DROPS (Medkit)
// -------------------------------------------------------------------
let modeloMedkit = null;
const medkitsNoChao = [];
const MEDKIT_HEAL = 25;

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
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0), 0, 200);
    // Excluir portais e outros objetos com skipGroundRay para não aterrar em colisores fantasma
    const hits = ray.intersectObjects([...colliders.filter(o => !o?.userData?.skipGroundRay && !o?.userData?.isCeiling), ...groundColliders], true);
    const y = hits.length > 0 ? hits[0].point.y : 0;

    obj.position.set(x, y, z);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const extraOffset = 0.12; // margem para evitar z-fighting com a superfície do chão
    obj.position.y += (y - box.min.y) + extraOffset;
}

function criarInstanciaMedkit() {
    if (modeloMedkit) {
        const mk = modeloMedkit.clone(true);
        mk.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = false;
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
    // Fallback
    const geom = new THREE.BoxGeometry(0.5, 0.25, 0.35);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
}

/**
 * Cria um drop de munição para o blaster (célula de energia amarela/azul).
 * Usada por inimigos mortos com o blaster e por caixas quebráveis no Nível 3.
 */
/**
 * Drop de munição do blaster — célula de energia complexa multi-primitiva.
 *
 * Satisfaz o requisito do professor:
 *   • Construção com primitivas básicas (Cylinder, Box, Sphere, Torus, Cone, Plane)
 *   • Materiais nativos Three.js (MeshStandardMaterial com metalness/roughness/emissive)
 *   • Textura importada (robot_panel.png) aplicada ao corpo principal
 */
/**
 * criarDropBlaster — Pickup de munição do Blaster (cápsula de energia sci-fi).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ÍNDICE — onde está cada coisa nesta função
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  SECÇÃO               LINHA    O QUE É
 *  ─────────────────────────────────────────────────────────────────────────
 *  Textura importada    +10      TextureLoader carrega robot_panel.png
 *  matBody              +20      Material do corpo (textura + azul metálico)
 *  matCore              +28      Material do núcleo (emissivo ciano, brilha)
 *  matRing              +38      Material dos anéis (metal espelho)
 *  matConnector         +44      Material dos conectores (dourado brilhante)
 *  matCap               +52      Material das tampas (azul escuro)
 *  matWarn              +58      Material do aviso (laranja brilhante)
 *  body                 +72      GEOMETRIA 1 — CylinderGeometry (corpo)
 *  capFront / capBack   +82      GEOMETRIA 2-3 — BoxGeometry (tampas)
 *  core                 +92      GEOMETRIA 4 — SphereGeometry (núcleo)
 *  ring ×2              +100     GEOMETRIA 5-6 — TorusGeometry (anéis)
 *  conn ×4              +110     GEOMETRIA 7 — ConeGeometry (conectores)
 *  warnPlane            +122     GEOMETRIA 8 — PlaneGeometry (painel aviso)
 *  vent ×6              +130     GEOMETRIA 9 — BoxGeometry (ventilações)
 *  g.scale              +142     TAMANHO GERAL do modelo inteiro
 *  objetosAnimados      +150     Entra na lista de animação do loop
 *
 * ════════════════════════════════════════════════════════════════════════════
 * REQUISITOS CUMPRIDOS
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  REQUISITO 1 — Objetos 3D com primitivas + texturas
 *    → 9 primitivas Three.js diferentes (Cylinder, Box, Sphere, Torus, Cone, Plane)
 *    → Material nativo:   MeshStandardMaterial em todas as peças
 *    → Textura importada: robot_panel.png no corpo principal (matBody.map)
 *
 *  REQUISITO 5 — Animação repetível
 *    → objetosAnimados.push(g) no final desta função
 *    → No loop principal (~linha 3600): rotation.y += delta (roda para sempre)
 *    → Para "repetir": recarregar o mapa reinicia todos os pickups
 *
 * ════════════════════════════════════════════════════════════════════════════
 * REQUISITO 1 — Construção de objetos 3D complexos com primitivas Three.js
 *   Este objeto é construído INTEIRAMENTE com primitivas básicas (sem GLB).
 *   Usa DOIS tipos de materiais conforme o requisito:
 *     a) Material nativo     → MeshStandardMaterial (cor, metalness, roughness)
 *     b) Textura importada   → robot_panel.png aplicada no corpo principal
 *
 *   Primitivas usadas (8 no total):
 *     1. CylinderGeometry → corpo principal horizontal (cápsula)
 *     2. BoxGeometry      → tampa frontal
 *     3. BoxGeometry      → tampa traseira
 *     4. SphereGeometry   → núcleo de energia (emissivo, brilha no escuro)
 *     5. TorusGeometry    → anel de contenção esquerdo
 *     6. TorusGeometry    → anel de contenção direito
 *     7. ConeGeometry ×4  → conectores de alimentação nos 4 cantos
 *     8. PlaneGeometry    → painel de aviso de perigo (laranja)
 *     9. BoxGeometry ×6   → grelhas de ventilação em redor do corpo
 *
 * REQUISITO 5 — Animação
 *   O grupo 'g' é adicionado a objetosAnimados[].
 *   No loop principal (app.js ~linha 3600), todos os objetos nesse array
 *   rodam continuamente no eixo Y (rotation.y += delta).
 *   A animação repete indefinidamente — o jogador pode sair e voltar à sala
 *   e o pickup continua a rodar.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * @param {number} x  — posição X no mundo
 * @param {number} z  — posição Z no mundo
 */
function criarDropBlaster(x, z) {
    const g = new THREE.Group();

    // ════════════════════════════════════════════════════════════════════════
    // TEXTURA IMPORTADA (Requisito 1b)
    // Carrega robot_panel.png do disco e aplica no corpo principal.
    // Para usar outra textura: mudar o caminho './Images/robot_panel.png'
    // ════════════════════════════════════════════════════════════════════════
    const _tl = new THREE.TextureLoader();
    const texPanel = _tl.load('./Images/robot_panel.png');
    texPanel.wrapS = texPanel.wrapT = THREE.RepeatWrapping; // textura repete-se
    texPanel.repeat.set(1, 1); // 1×1 = sem repetição; 2×2 = repete 2 vezes em cada eixo

    // ════════════════════════════════════════════════════════════════════════
    // MATERIAIS NATIVOS (Requisito 1a)
    // MeshStandardMaterial usa iluminação PBR (Physically Based Rendering).
    //
    // Propriedades que podes alterar:
    //   color: 0xRRGGBB         → cor da superfície (ex: 0xff0000 = vermelho)
    //   metalness: 0.0 a 1.0    → 0 = plástico fosco, 1 = espelho metálico
    //   roughness: 0.0 a 1.0    → 0 = liso brilhante, 1 = rugoso sem reflexo
    //   emissive: 0xRRGGBB      → cor da luz que o objeto emite (brilha no escuro)
    //   emissiveIntensity: N    → intensidade do brilho (0 = sem brilho, 5 = muito intenso)
    //   transparent: true       → ativa transparência
    //   opacity: 0.0 a 1.0      → 0 = invisível, 1 = sólido
    // ════════════════════════════════════════════════════════════════════════

    // Corpo principal: textura robot_panel.png + tinte azul metálico
    const matBody = new THREE.MeshStandardMaterial({
        map:       texPanel,   // ← textura importada aplicada aqui
        color:     0x66aaff,   // COR DO CORPO ← alterar (0x66aaff=azul claro, 0xff0000=vermelho)
        metalness: 0.85,       // muito metálico
        roughness: 0.25,       // superfície quase lisa
    });

    // Núcleo de energia central: brilha com luz própria (emissivo)
    const matCore = new THREE.MeshStandardMaterial({
        color:             0xaaffff,                  // COR DO NÚCLEO ← alterar
        emissive:          new THREE.Color(0x00eeff), // COR DO BRILHO ← alterar (0x00eeff=ciano)
        emissiveIntensity: 3.0,   // BRILHO DO NÚCLEO ← 0=apagado, 3=intenso, 6=muito intenso
        roughness: 0.05,
        metalness: 0.9,
        transparent: true,
        opacity:   0.92,          // ligeiramente translúcido
    });

    // Anéis de contenção: metal quase espelho
    const matRing = new THREE.MeshStandardMaterial({
        color:     0x88aadd,  // COR DOS ANÉIS ← alterar
        metalness: 0.95,      // quase espelho
        roughness: 0.1,
    });

    // Conectores de alimentação: dourado com brilho quente
    const matConnector = new THREE.MeshStandardMaterial({
        color:             0xffee55,                  // COR DOS CONECTORES ← alterar
        emissive:          new THREE.Color(0xffcc00), // BRILHO DOS CONECTORES ← alterar (0xffcc00=dourado)
        emissiveIntensity: 1.8,   // INTENSIDADE ← aumentar para brilhar mais
        metalness: 0.7,
        roughness: 0.3,
    });

    // Tampas das extremidades: metal azul mais escuro
    const matCap = new THREE.MeshStandardMaterial({
        color:     0x99aacc,  // COR DAS TAMPAS ← alterar
        metalness: 0.6,
        roughness: 0.6,
    });

    // Painel de aviso: laranja brilhante translúcido
    const matWarn = new THREE.MeshStandardMaterial({
        color:             0xff7733,                  // COR DO AVISO ← alterar (0xff7733=laranja)
        emissive:          new THREE.Color(0xff4400), // BRILHO DO AVISO ← alterar
        emissiveIntensity: 2.2,   // INTENSIDADE ← aumentar para brilhar mais
        side:        THREE.DoubleSide, // visível dos dois lados
        transparent: true,
        opacity:     0.85,
    });

    // ════════════════════════════════════════════════════════════════════════
    // GEOMETRIAS — PRIMITIVAS THREE.JS (Requisito 1)
    //
    // Como alterar tamanhos:
    //   CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
    //   BoxGeometry(LARGURA, ALTURA, PROFUNDIDADE)
    //   SphereGeometry(RAIO, segmentosLargura, segmentosAltura)
    //   TorusGeometry(RAIO, espessura, segTubo, segAnel)
    //   ConeGeometry(RAIO, ALTURA, nrFaces)
    //   PlaneGeometry(LARGURA, ALTURA)
    //
    // NOTA: o tamanho GERAL de todo o modelo é controlado por
    //       g.scale.setScalar() no final desta função ↓
    // ════════════════════════════════════════════════════════════════════════

    // 1. CORPO PRINCIPAL — cilindro horizontal (a cápsula de energia)
    //    CylinderGeometry(raioTopo, raioBase, COMPRIMENTO, nrFaces)
    //    Aumentar 0.38 → cápsula mais comprida | Aumentar 0.14 → mais grossa
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.38, 10),
        matBody
    );
    body.rotation.z = Math.PI / 2; // roda 90° para ficar deitado (horizontal)
    g.add(body);

    // 2-3. TAMPAS — caixas quadradas nas duas extremidades do cilindro
    //      BoxGeometry(ESPESSURA, largura, altura)
    //      capFront.position.x = 0.225 → distância ao centro (metade do comprimento + metade da espessura)
    const capFront = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.26), matCap);
    capFront.position.x =  0.225; // extremidade direita
    g.add(capFront);
    const capBack  = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 0.26), matCap);
    capBack.position.x  = -0.225; // extremidade esquerda
    g.add(capBack);

    // 4. NÚCLEO DE ENERGIA — esfera brilhante no centro do cilindro
    //    SphereGeometry(RAIO, segmentosLargura, segmentosAltura)
    //    Aumentar 0.10 → núcleo maior (não pode exceder o raio do corpo: 0.14)
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.10, 10, 8),
        matCore
    );
    g.add(core); // fica no centro do grupo (position 0,0,0)

    // 5. ANÉIS DE CONTENÇÃO — dois torus que abraçam o cilindro
    //    TorusGeometry(RAIO_DO_ANEL, espessura, segTubo, segAnel)
    //    Dois anéis a ±0.10 do centro (um de cada lado do núcleo)
    for (const ox of [-0.10, 0.10]) {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.15, 0.022, 8, 16),
            matRing
        );
        ring.rotation.y = Math.PI / 2; // orienta o anel perpendicular ao eixo do cilindro
        ring.position.x = ox;          // afasta do centro
        g.add(ring);
    }

    // 6. CONECTORES DE ALIMENTAÇÃO — 4 cones nos cantos (cima-frente, cima-trás, baixo-frente, baixo-trás)
    //    ConeGeometry(raio, ALTURA, nrFaces)
    //    [sy, sz]: sy=+1 → cima, sy=-1 → baixo | sz=+1 → frente, sz=-1 → trás
    for (const [sy, sz] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        const conn = new THREE.Mesh(
            new THREE.ConeGeometry(0.025, 0.10, 6),
            matConnector
        );
        conn.position.set(0, sy * 0.135, sz * 0.135); // 0.135 = distância ao centro
        conn.rotation.z = sy > 0 ? -Math.PI / 2 : Math.PI / 2; // ponta para fora
        g.add(conn);
    }

    // 7. PAINEL DE AVISO — plano laranja no topo (etiqueta de perigo)
    //    PlaneGeometry(LARGURA, ALTURA)
    //    Aumentar 0.22 → painel mais largo | Aumentar 0.10 → painel mais alto
    const warnPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.10),
        matWarn
    );
    warnPlane.rotation.y  = Math.PI / 2; // vira para a frente (eixo Z)
    warnPlane.position.set(0, 0.16, 0);  // ligeiramente acima do centro
    g.add(warnPlane);

    // 8. GRELHAS DE VENTILAÇÃO — 6 caixas finas distribuídas em anel à volta do cilindro
    //    BoxGeometry(COMPRIMENTO, espessura, espessura)
    //    6 ventilações a 60° de intervalo (360° / 6 = 60°)
    const matVent = new THREE.MeshStandardMaterial({
        color:     0x001133, // COR DAS VENTILAÇÕES ← alterar (0x001133=azul escuro)
        metalness: 0.9,
        roughness: 0.1,
    });
    for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2; // 0°, 60°, 120°, 180°, 240°, 300°
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.025), matVent);
        vent.rotation.z = angle;
        vent.position.set(0, Math.cos(angle) * 0.125, Math.sin(angle) * 0.125);
        g.add(vent);
    }

    // ════════════════════════════════════════════════════════════════════════
    // TAMANHO GERAL DO MODELO
    // Altera o tamanho de TODAS as peças ao mesmo tempo (escala uniforme).
    //   1.0 = tamanho original das geometrias acima
    //   1.5 = 50% maior
    //   2.0 = dobro (valor atual — bom para ser visível no chão)
    //   0.5 = metade do tamanho
    // ════════════════════════════════════════════════════════════════════════
    g.scale.setScalar(2.0); // TAMANHO GERAL ← alterar aqui

    // Posicionar no mundo: cola ao chão e levanta 0.6 unidades (fica a flutuar)
    snapObjectToFloor(g, x, z);
    g.position.y += 0.6; // ALTURA DO FLOAT ← 0.6 = flutua perto do chão

    // Metadados para o sistema de pickups e animação
    g.userData = {
        active:        true,          // visível e apanhável
        pickupType:   'blaster',      // tipo de pickup (usado em colideComPickups)
        respawnTimer:  0,             // timer de reaparecimento após apanhar
        isExtraPickup: true,          // é um drop extra (não o pickup original do nível)
        level:         3,             // nivel onde este drop aparece
        isDrop:        true,          // foi largado por um inimigo
    };

    cena.add(g);
    objetosAnimados.push(g); // ← REQUISITO 5: entra na lista de animação (roda no loop)
    extraAmmoPickups.push(g);
}

/**
 * Drop de munição de shotgun — usa o modelo exportado shotgunshells.glb (shellsModel).
 * Chamado pelos drops de caixas destruíveis quando ammoShotgunModel não está disponível.
 */
function criarDropShotgunAmmo(x, z) {
    const g = new THREE.Group();
    if (shellsModel) {
        const clone = shellsModel.clone(true);
        clone.position.y = 0.1;
        g.add(clone);
    } else {
        // ── MATERIAL — cor e aparência da shell de espingarda ────────────────
        const mat = new THREE.MeshStandardMaterial({
            color:     0xffcc00,  // COR DA SHELL (amarelo dourado)  ← alterar aqui
            metalness: 0.7,       // brilho metálico (0 = plástico, 1 = espelho)  ← alterar aqui
            roughness: 0.3,       // rugosidade (0 = liso, 1 = fosco)  ← alterar aqui
        });
        // ── CORPO DA SHELL — CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces) ──
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(
            0.04,   // raio do topo  ← alterar aqui
            0.04,   // raio da base (igual = cilindro reto; maior = cónico)  ← alterar aqui
            0.18,   // ALTURA DA SHELL  ← alterar aqui
            8       // nrFaces (8 = octógono, 16 = mais redondo)  ← alterar aqui
        ), mat);
        g.add(shell);
    }
    snapObjectToFloor(g, x, z);
    g.position.y += 0.6;
    g.userData = { active: true, pickupType: 'shotgun', respawnTimer: 0, isExtraPickup: true, level: salaAtual, isDrop: true };
    cena.add(g);
    extraAmmoPickups.push(g);
}

/**
 * Drop de munição de RPG — geometria idêntica ao createAmmoCrate de world_story.js
 * (foguete verde-escuro com cone vermelho e 3 aletas), criado de forma autónoma.
 */
function criarDropAmmoRPG(x, z) {
    const g = new THREE.Group();
    // Tentar usar um clone do modelo da história se disponível
    const base = ammoRPGModel ?? savedAmmoRPGModel;
    if (base) {
        const clone = base.clone(true);
        g.add(clone);
    } else {
        // Recriar geometria idêntica ao createAmmoCrate de world_story.js

        // ── MATERIAIS — cor e aparência de cada parte do foguete ────────────────
        const matBody = new THREE.MeshStandardMaterial({
            color: 0x3a5f1a,  // COR DO CORPO DO FOGUETE (verde escuro)  ← alterar aqui
            roughness: 0.6,
            metalness: 0.4
        });
        const matNose = new THREE.MeshStandardMaterial({
            color:            0xcc2200,                // COR DA OGIVA (vermelho)  ← alterar aqui
            emissive:         new THREE.Color(0x661100), // COR DO BRILHO DA OGIVA  ← alterar aqui
            emissiveIntensity: 0.6                     // INTENSIDADE DO BRILHO (0 = sem brilho, 1+ = brilhante)  ← alterar aqui
        });
        const matFin = new THREE.MeshStandardMaterial({
            color: 0x1e3a0a,  // COR DAS ALETAS (verde muito escuro)  ← alterar aqui
            roughness: 0.8
        });
        const matNozzle = new THREE.MeshStandardMaterial({
            color:     0x222222, // COR DO BOCAL (metal escuro)  ← alterar aqui
            metalness: 0.9,
            roughness: 0.2
        });

        // ── CORPO — cilindro principal do foguete ────────────────────────────────
        // CylinderGeometry(raioTopo, raioBase, COMPRIMENTO, nrFaces)
        const body = new THREE.Mesh(new THREE.CylinderGeometry(
            0.06,  // raio do topo    ← alterar
            0.07,  // raio da base    ← alterar
            0.45,  // COMPRIMENTO DO CORPO  ← alterar aqui
            10
        ), matBody);
        body.position.y = 0; g.add(body);

        // ── OGIVA — cone na ponta do foguete ─────────────────────────────────────
        // ConeGeometry(RAIO, ALTURA, nrFaces)
        const nose = new THREE.Mesh(new THREE.ConeGeometry(
            0.06,  // RAIO DA BASE DA OGIVA  ← alterar aqui
            0.15,  // ALTURA DA OGIVA  ← alterar aqui
            10
        ), matNose);
        nose.position.y = 0.30; g.add(nose);

        // ── BOCAL — cilindro na cauda do foguete ─────────────────────────────────
        // CylinderGeometry(raioTopo, raioBase, ALTURA, nrFaces)
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(
            0.04,   // raio do topo   ← alterar
            0.055,  // raio da base   ← alterar
            0.06,   // ALTURA DO BOCAL  ← alterar aqui
            8
        ), matNozzle);
        nozzle.position.y = -0.255; g.add(nozzle);

        // ── ALETAS — 3 caixas em volta da cauda (distribuídas 120° entre si) ────
        // BoxGeometry(ESPESSURA, ALTURA, PROFUNDIDADE)
        for (let i = 0; i < 3; i++) {
            const fin = new THREE.Mesh(new THREE.BoxGeometry(
                0.025, // ESPESSURA DA ALETA  ← alterar aqui
                0.10,  // ALTURA DA ALETA     ← alterar aqui
                0.08   // PROFUNDIDADE DA ALETA ← alterar aqui
            ), matFin);
            const angle = (i / 3) * Math.PI * 2;
            fin.position.set(Math.cos(angle) * 0.07, -0.17, Math.sin(angle) * 0.07);
            fin.rotation.y = -angle;
            g.add(fin);
        }
    }

    // ── TAMANHO GERAL DO PICKUP DE MUNIÇÃO DO RPG ────────────────────────────────
    // Alterar o número abaixo para mudar o tamanho do modelo inteiro:
    //   1.0 = tamanho original | 1.5 = 50% maior | 2.0 = dobro do tamanho
    g.scale.setScalar(2.0); // TAMANHO DO RPG AMMO PICKUP ← alterar aqui

    snapObjectToFloor(g, x, z);
    g.position.y += 0.6;
    g.userData = { active: true, pickupType: 'rpg', respawnTimer: 0, isExtraPickup: true, level: salaAtual, isDrop: true };
    cena.add(g);
    extraAmmoPickups.push(g);
}

function droparMedkit(enemy) {
    if (!enemy || !enemy.container) return;
    const mk = criarInstanciaMedkit();
    if (!mk) return;
    snapObjectToFloor(mk, enemy.container.position.x, enemy.container.position.z);
    mk.position.y += 0.6; // flutuar acima do chão/plataforma
    mk.userData.isMedkit = true;
    mk.userData.minimapMarker = createMinimapIcon(mk.position.x, mk.position.z, 'medkit');
    cena.add(mk);
    medkitsNoChao.push(mk);
}

function onEnemyKilled(enemy, weaponKilled) {
    kills++;
    // Sincronizar com GameState (addKill usa o seu próprio contador interno;
    // aqui sincronizamos apenas o record e emitimos o evento)
    Bus.emit('enemy:killed', { kills });
    atualizarHUD();
    if (somMorte.buffer) {
        if (somMorte.isPlaying) somMorte.stop();
        somMorte.play();
    }
    // Todos os inimigos dropam vida (medkit)
    droparMedkit(enemy);

    // Marcador vermelho no minimap onde o inimigo caiu
    // Útil para localizar drops de munição que o inimigo largou
    if (enemy?.container?.position) {
        addMinimapMarker(enemy.container.position.x, enemy.container.position.z, 0xff2200);
    }

    if (weaponKilled) {
        const ex = enemy.container.position.x + 1.2;
        const ez = enemy.container.position.z + 1.2;

        if (weaponKilled === 1) {
            // Munição shotgun — modelo da história (shells) ou fallback procedural
            if (ammoShotgunModel ?? savedAmmoShotgunModel) {
                const base = ammoShotgunModel ?? savedAmmoShotgunModel;
                const clone = base.clone(true);
                snapObjectToFloor(clone, ex, ez);
                clone.position.y += 0.6;
                clone.visible = true;
                clone.userData = { active: true, pickupType: 'shotgun', respawnTimer: 0, isExtraPickup: true, level: enemy.container.userData.level || salaAtual, isDrop: true };
                cena.add(clone);
                objetosAnimados.push(clone);
                extraAmmoPickups.push(clone);
            } else {
                // Nível 3: modelo de shotgun não carregado — usar drop procedural
                criarDropShotgunAmmo(ex, ez);
            }

        } else if (weaponKilled === 2) {
            // Munição RPG — foguete do nivel 1 (model salvo) ou recriado igual ao nivel 1
            if (ammoRPGModel) {
                const clone = ammoRPGModel.clone(true);
                snapObjectToFloor(clone, ex, ez);
                clone.position.y += 0.6;
                clone.visible = true;
                clone.userData = { active: true, pickupType: 'rpg', respawnTimer: 0, isExtraPickup: true, level: enemy.container.userData.level || salaAtual, isDrop: true };
                cena.add(clone);
                objetosAnimados.push(clone);
                extraAmmoPickups.push(clone);
            } else {
                // Deathmatch: recriar foguete verde igual ao nivel 1
                criarDropAmmoRPG(ex, ez);
            }

        } else if (weaponKilled === 3 && salaAtual !== 4) {
            // Blaster — célula de energia; NÃO dropar no deathmatch (caixas fazem isso)
            criarDropBlaster(ex, ez);
        }
    }

    // Drop da chave se este era o portador
    if (enemy === keyCarrierEnemy && !keyCollected && salaAtual === 2) {
        keyCarrierEnemy = null;
        const dropPos = enemy.container.position;
        if (keyModelGLTF) {
            const keyClone = keyModelGLTF.scene.clone(true);
            keyClone.scale.setScalar(0.10);
            keyClone.position.set(dropPos.x, 0.6, dropPos.z);
            keyClone.userData.isKey = true;
            cena.add(keyClone);
            keyMesh = keyClone;
            keyMarker = createMinimapIcon(dropPos.x, dropPos.z, 'medkit');
        }
        showBossMessage('CHAVE ENCONTRADA! Encontra a porta a norte!', 4.0);
    }

    checkPortalUnlockSala1();
    checkPortalUnlockSala2();
}

function atualizarHUD() {
    const hudHp         = document.getElementById('hud-hp');
    const hudAmmo       = document.getElementById('hud-ammo');
    const hudKill       = document.getElementById('hud-kills');
    // Ícone de arma — texto atualizado conforme a arma ativa
    // Para mudar os rótulos: alterar as strings 'SG', 'RPG', 'LZR' abaixo
    // Para mudar cor/tamanho do ícone: ver #hud-weapon-icon no CSS do index.html
    const hudWeaponIcon = document.getElementById('hud-weapon-icon');

    // ── Saúde ────────────────────────────────────────────────────────────
    if (hudHp) {
        hudHp.textContent = Math.max(0, playerHP);
        // Classe 'low' ativa quando HP ≤ 30 → muda cor para vermelho (ver .hud-number.low no CSS)
        hudHp.classList.toggle('low', playerHP <= 30);
    }

    // ── Munição ───────────────────────────────────────────────────────────
    // Todas as armas usam o mesmo tamanho (32px via .hud-number) para consistência visual
    if (hudAmmo) {
        hudAmmo.classList.remove('hud-number-xl');   // garante que nunca fica com tamanho xl
        if (armaAtual === 1) {
            hudAmmo.textContent = municaoShotgun;
        } else if (armaAtual === 2) {
            hudAmmo.textContent = municaoRPG;
        } else if (armaAtual === 3) {
            hudAmmo.textContent = municaoBlaster;
        } else {
            hudAmmo.textContent = '0';
            hudAmmo.classList.remove('hud-number-xl');
        }
    }

    // ── Ícone de arma (canto direito do HUD) ─────────────────────────────
    // Cor por arma: SG = laranja, RPG = vermelho, LZR = ciano  ← alterar classes no CSS
    if (hudWeaponIcon) {
        hudWeaponIcon.classList.remove('weapon-sg', 'weapon-rpg', 'weapon-lzr');
        if      (armaAtual === 1) { hudWeaponIcon.textContent = 'SG';  hudWeaponIcon.classList.add('weapon-sg');  }
        else if (armaAtual === 2) { hudWeaponIcon.textContent = 'RPG'; hudWeaponIcon.classList.add('weapon-rpg'); }
        else if (armaAtual === 3) { hudWeaponIcon.textContent = 'LZR'; hudWeaponIcon.classList.add('weapon-lzr'); }
        else                      { hudWeaponIcon.textContent = '—'; }
    }

    // ── Kills ────────────────────────────────────────────────────────────
    if (hudKill) hudKill.textContent = kills;
}

// -------------------------------------------------------------------
// WEAPON / AMMO STATE
// -------------------------------------------------------------------
let temArma = false;
let municaoShotgun = 30;
let municaoRPG = 0;
let municaoBlaster = 0;
const AMMO_RESPAWN_TIME = 10.0;
// extraAmmoPickups declarado antes de carregarMapa (linha ~519) para evitar TDZ.
let extraPickupsCriados = false;

let modeloArmaCamera = null;

let weaponPickupModel = null;
let ammoRPGModel = null;
let ammoShotgunModel = null;
let ammoBlasterModel = null;
let shellsModel = null;
let modeloBlaster = null;
// Referências persistentes que sobrevivem à troca de mapa
let savedWeaponPickup  = null; // lança-mísseis (weapon1 do nivel 1)
let savedAmmoRPGModel  = null; // munição RPG (rocket do nivel 1)
let savedAmmoShotgunModel = null; // munição shotgun (shells do nivel 1)

function atualizarReferenciasPickups() {
    // Não usar índices fixos — no nível 3 objetosAnimados[0] é o blasterPickupGroup
    // e não o weaponPickupModel (RPG). Filtrar por exclusão.
    const nonBlaster = objetosAnimados.filter(o => !o?.userData?.isBlasterPickup);
    weaponPickupModel   = nonBlaster.length > 0 ? nonBlaster[0] : null;
    // Guardar referências persistentes para usar no deathmatch (sobrevivem à troca de mapa)
    if (weaponPickupModel) savedWeaponPickup = weaponPickupModel;
    ammoRPGModel        = nonBlaster.length > 1 ? nonBlaster[1] : null;
    ammoShotgunModel    = nonBlaster.length > 2 ? nonBlaster[2] : null;
    if (ammoRPGModel)     savedAmmoRPGModel      = ammoRPGModel;
    if (ammoShotgunModel) savedAmmoShotgunModel  = ammoShotgunModel;
    
    // Blaster pickup em level 3 (índice diferente dependendo do mapa)
    // Procura primeiro item com userData.isBlasterPickup
    ammoBlasterModel = null;
    for (const obj of objetosAnimados) {
        if (obj?.userData?.isBlasterPickup) {
            ammoBlasterModel = obj;
            console.log('[✓ BLASTER] Pickup encontrado em Level 3!');
            break;
        }
    }
    
    if (ammoRPGModel) ammoRPGModel.userData = { active: true };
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

let ammoRPGRespawnTimer = 0;
let ammoShotgunRespawnTimer = 0;

function criarExtraAmmoPickupsSala2() {
    if (extraPickupsCriados) return;
    if (!ammoRPGModel || !ammoShotgunModel) return;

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
        child.material.depthTest = true;
        child.material.depthWrite = true;
        child.frustumCulled = false;
        child.castShadow = false;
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
    } else if (armaAtual === 3) {
        // Blaster rifle — modelo tem unidades grandes (scale reduzido ao mínimo para 1ª pessoa)
        modeloArmaCamera.position.set(0.18, -0.22, -0.40);
        modeloArmaCamera.rotation.set(0, -Math.PI / 2, 0);
        modeloArmaCamera.scale.set(0.004, 0.004, 0.004);
    }

    camara.add(modeloArmaCamera);
}

let armaAtual = 0;
let modeloShotgun = null;

gltfLoader.load('./ObjetosExportados/shotgun.glb', (gltf) => {
    modeloShotgun = gltf.scene;
    console.log('Shotgun carregada com sucesso.');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './ObjetosExportados/shotgun.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (shotgun.glb)', 5.0);
});

gltfLoader.load('./ObjetosExportados/shotgunshells.glb', (gltf) => {
    const shells = gltf.scene;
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

gltfLoader.load('./ObjetosExportados/jak_blaster_gun.glb', (gltf) => {
    modeloBlaster = gltf.scene;
    modeloBlaster.scale.setScalar(0.08);  // Reduzir escala do modelo original
    console.log('Blaster carregada com sucesso.');
}, undefined, (err) => {
    console.error('[SASUTAD] Falha ao carregar modelo:', './ObjetosExportados/jak_blaster_gun.glb', err);
    showBossMessage('⚠ Erro ao carregar modelo (jak_blaster_gun.glb)', 5.0);
});

gltfLoader.load('./ObjetosExportados/medical_container.glb', (gltf) => {
    modeloMedkit = gltf.scene;
    modeloMedkit.traverse((child) => {
        if (child.isMesh) { child.castShadow = false; child.receiveShadow = true; child.frustumCulled = false; }
    });
    console.log('Medkit (medical_container.glb) carregado.');
}, undefined, (err) => console.warn('Erro ao carregar medical_container.glb', err));

// ── WeaponManager: instanciado após as variáveis de munição estarem definidas ──
const wm = new WeaponManager({
    camara: weaponCamera,
    getModelos: () => ({
        shotgun:      modeloShotgun,
        // No deathmatch (salaAtual===4) usar o RPG da história como fallback,
        // depois o modelo de câmara procedural. Noutros níveis é o pickup normal.
        // _rpgCamModel é o fallback universal: visible=true (bloqueado) ou visible=false (desbloqueado).
        // Funciona em todos os mapas incluindo o hub onde weaponPickupModel é null.
        weaponPickup: weaponPickupModel ?? savedWeaponPickup ?? _rpgCamModel,
        blaster:      modeloBlaster,
    }),
    getAmmo: () => ({
        shotgun: municaoShotgun,
        rpg:     municaoRPG,
        blaster: municaoBlaster,
    }),
    setAmmo: (type, value) => {
        if      (type === 'shotgun') municaoShotgun = value;
        else if (type === 'rpg')    municaoRPG     = value;
        else if (type === 'blaster') municaoBlaster = value;
    },
    onHudUpdate: atualizarHUD,
});

/**
 * Esconde o modelo de RPG para que o WeaponManager o reconheça como "apanhado".
 * Usa o pickup real da história se disponível; caso contrário o modelo de câmara.
 * Usado nos níveis 3 e 4 (entrada directa via seleção de níveis).
 */
function _unlockRPG() {
    const ref = weaponPickupModel ?? savedWeaponPickup ?? _rpgCamModel;
    if (ref) ref.visible = false;
}

/** Thin wrapper — mantém variáveis locais sincronizadas com o WeaponManager. */
function trocarArma(id) {
    wm.trocar(id);
    // Sincronizar estado local para código legado que lê directamente estas vars
    armaAtual       = wm.armaAtual;
    temArma         = wm.temArma;
    modeloArmaCamera = wm.modeloCamera;
    // Re-actualizar HUD com o armaAtual já sincronizado (wm.trocar dispara onHudUpdate
    // antes desta sincronização, pelo que a contagem de munição ficava da arma anterior)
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
    getInimigos: () => salaAtual === 4 && deathmatchManager ? deathmatchManager.enemies : inimigos,
    getBoss: () => boss,
    getBossRobot: () => bossRobot,
    getBossGnome: () => bossGnome,
    onEnemyKilled,
    onBossDefeated,
    onBossRobotDefeated,
    onBossGnomeDefeated,
    levarDano,
    onCrateHit: (hitboxMesh) => destroyCrate(hitboxMesh),
});

// ═══════════════════════════════════════════════════════════════════════════════
// REQUISITO 4 — INTERAÇÃO COM A CENA (rato + teclado)
//   Rato:
//     mousemove  → rotação da câmara (yaw/pitch) via Pointer Lock API
//     wheel      → ciclar armas (scroll up/down)
//     mousedown  → disparar (botão esquerdo); acção context. (botão direito)
//   Teclado:
//     W/A/S/D    → movimento Quake-style (câmara-relativo, com aceleração/atrito)
//     Space      → salto (impulso vertical + gravidade)
//     Shift      → correr (velocidade ×1.8 + head-bob mais rápido)
//     E          → interagir (portais, elevadores, portas, chave)
//     I          → abrir/fechar menu de configurações (lil-gui + Definições)
//     Escape     → pausa / libertar pointer lock
//     1/2/3      → selecionar arma diretamente
//     8/9        → toggle luz direcional / luzes de ponto (atalho admin)
// ═══════════════════════════════════════════════════════════════════════════════
// Weapon scroll — cicla por todos os slots desbloqueados com a roda do rato
document.addEventListener('wheel', (e) => {
    if (!jogoIniciado || !isLocked || !wm.temArma) return;
    if (e.deltaY !== 0) {
        wm.cycleWeapon(Math.sign(e.deltaY));
        armaAtual        = wm.armaAtual;
        temArma          = wm.temArma;
        modeloArmaCamera = wm.modeloCamera;
        // Re-sincronizar HUD após actualizar vars locais (igual a trocarArma)
        atualizarHUD();
    }
});

// Fire
document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !jogoIniciado || !isLocked || !wm.temArma) return;

    // consumirBala() verifica cooldown, decrementa munição e inicia recoil no WeaponManager
    if (!wm.consumirBala()) return;

    // Detetar disparo na tocha da spawn room → teleporte para as backrooms
    if (salaAtual === 2 && torchTriggerRef) {
        const _torchRay = new THREE.Raycaster();
        const _torchDir = new THREE.Vector3();
        camara.getWorldDirection(_torchDir);
        _torchRay.set(camara.position, _torchDir);
        const _torchHits = _torchRay.intersectObject(torchTriggerRef, false);
        if (_torchHits.length > 0 && _torchHits[0].distance < 15) {
            const dest = layout?.backroomsSpawn;
            if (dest) {
                camara.position.copy(dest);
                velocidadeJogador.set(0, 0, 0);
                velocidadeVertical = 0;
                estaNoChao = false;
                torchTriggerRef = null; // desativar após a primeira utilização
            }
        }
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
        if (hitPoint) combat.spawnShotgunShards(hitPoint, direction);
        else if (worldImpact) combat.spawnShotgunShards(worldImpact, worldDir);

    } else if (armaAtual === 2) {
        // RPG
        if (somTiroRPG.buffer) {
            if (somTiroRPG.isPlaying) somTiroRPG.stop();
            somTiroRPG.play();
        }
        combat.dispararRPG();
    } else if (armaAtual === 3) {
        // BLASTER — laser rápido amarelo
        if (somTiroRPG.buffer) {  // usa o mesmo som do RPG (temporário)
            if (somTiroRPG.isPlaying) somTiroRPG.stop();
            somTiroRPG.play();
        }
        combat.dispararBlaster();
    }
});

atualizarHUD();

/**
 * Destroys a breakable crate, spawns wood debris and a random loot drop.
 * Called by combat.js via the _onCrateHit callback.
 */
function destroyCrate(hitboxMesh) {
    const entry = hitboxMesh?.userData?.crateEntry;
    if (!entry || entry.broken) return;
    entry.broken = true;
    hitboxMesh.userData.broken = true;

    // Remover hitbox dos colliders e da cena
    const idx = colliders.indexOf(hitboxMesh);
    if (idx !== -1) colliders.splice(idx, 1);
    if (hitboxMesh.parent) hitboxMesh.parent.remove(hitboxMesh);

    // Esconder o visual GLB
    if (entry.mesh) entry.mesh.visible = false;

    // Fragmentos de madeira (8 cubos pequenos)
    const pos = new THREE.Vector3(entry.px, entry.py + 0.5, entry.pz);
    const matDebris = new THREE.MeshBasicMaterial({ color: 0x8B5E3C });
    for (let i = 0; i < 8; i++) {
        const geom = new THREE.BoxGeometry(
            0.08 + Math.random() * 0.14,
            0.05 + Math.random() * 0.10,
            0.06 + Math.random() * 0.12
        );
        const m = new THREE.Mesh(geom, matDebris);
        m.position.copy(pos).add(new THREE.Vector3(
            (Math.random() - 0.5) * 0.4,
            Math.random() * 0.3,
            (Math.random() - 0.5) * 0.4
        ));
        m.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        cena.add(m);
        const maxLife = 0.7 + Math.random() * 0.4;
        crateDebris.push({
            mesh: m,
            vel: new THREE.Vector3(
                (Math.random() - 0.5) * 5,
                2 + Math.random() * 4,
                (Math.random() - 0.5) * 5
            ),
            life: maxLife,
            maxLife,
        });
    }

    // Loot aleatório — 5 resultados com ~20% de probabilidade cada:
    //   0–20%: medkit | 20–40%: shotgun | 40–60%: RPG | 60–80%: blaster | 80–100%: nada
    // Usa sempre modelos 3D reais: shotgunshells.glb, rocket do nivel 1, cyan energy cell.
    const roll = Math.random();
    setTimeout(() => {
        if (roll < 0.20) {
            // Medkit (medical_container.glb via droparMedkit)
            const fakeEnemy = { container: { position: pos.clone() } };
            droparMedkit(fakeEnemy);
        } else if (roll < 0.40) {
            // Munição Shotgun — modelo shotgunshells.glb (criarDropShotgunAmmo)
            if (ammoShotgunModel) {
                // Se o modelo do nivel 1 estiver na cena, clonar diretamente
                const clone = ammoShotgunModel.clone(true);
                clone.position.set(pos.x, pos.y + 0.6, pos.z);
                clone.visible = true;
                clone.userData = { active: true, pickupType: 'shotgun', respawnTimer: 0, isExtraPickup: true, level: salaAtual, isDrop: true };
                cena.add(clone);
                extraAmmoPickups.push(clone);
            } else {
                // Standalone: usa shellsModel (sempre disponível após arranque)
                criarDropShotgunAmmo(pos.x, pos.z);
            }
        } else if (roll < 0.60) {
            // Munição RPG — foguete verde do nivel 1 (criarDropAmmoRPG)
            if (ammoRPGModel) {
                const clone = ammoRPGModel.clone(true);
                clone.position.set(pos.x, pos.y + 0.6, pos.z);
                clone.visible = true;
                clone.userData = { active: true, pickupType: 'rpg', respawnTimer: 0, isExtraPickup: true, level: salaAtual, isDrop: true };
                cena.add(clone);
                extraAmmoPickups.push(clone);
            } else {
                // Standalone: recria geometria do foguete (idêntica ao nivel 1)
                criarDropAmmoRPG(pos.x, pos.z);
            }
        } else if (roll < 0.80) {
            // Munição Blaster — célula de energia ciano; só no nivel 3 e deathmatch
            if (salaAtual === 3 || salaAtual === 4) {
                criarDropBlaster(pos.x, pos.z);
            } else {
                // Story (nivel 1/2): mais shotgun em vez de blaster
                criarDropShotgunAmmo(pos.x, pos.z);
            }
        }
        // else (20%): nada
    }, 0);
}

/**
 * Spawna `count` caixas destruíveis na arena do deathmatch após cada wave.
 * Posições fixas perto dos pilares internos, fora da lava e da plataforma central.
 */
const _DM_CRATE_POSITIONS = [
    [15, 0, 15], [-15, 0, 15], [15, 0, -15], [-15, 0, -15],
    [25, 0,  0], [-25, 0,  0], [ 0, 0,  25], [  0, 0, -25],
];
let _dmCrateSpawnIdx = 0;
function spawnDeathmatchCrates(count = 4) {
    if (salaAtual !== 4) return;

    // Escala baseada no modelo original (igual ao level 3)
    const scale = 0.85;
    const HW = 0.7;

    for (let c = 0; c < count; c++) {
        const [px, py, pz] = _DM_CRATE_POSITIONS[_dmCrateSpawnIdx % _DM_CRATE_POSITIONS.length];
        _dmCrateSpawnIdx++;

        // Hitbox invisível (colisão imediata)
        const hitbox = new THREE.Mesh(
            new THREE.BoxGeometry(HW * 2, HW * 2, HW * 2),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        hitbox.position.set(px, py + HW, pz);
        hitbox.userData.isBreakableCrate = true;
        hitbox.userData.broken = false;
        const entry = { hitbox, mesh: null, broken: false, px, py, pz, rotY: Math.random() * Math.PI * 2 };
        hitbox.userData.crateEntry = entry;
        cena.add(hitbox);
        colliders.push(hitbox);
        breakableCrates.push(entry);

        // Modelo visual (assíncrono — pode aparecer um frame depois)
        if (crateModelGLTF) {
            const mesh = crateModelGLTF.scene.clone(true);
            mesh.scale.setScalar(scale);
            mesh.updateMatrixWorld(true);
            const bbox0 = new THREE.Box3().setFromObject(mesh);
            const sz    = bbox0.getSize(new THREE.Vector3());
            const yOff  = -bbox0.min.y;
            mesh.position.set(px, py + yOff, pz);
            mesh.rotation.y = entry.rotY;
            mesh.traverse(ch => {
                if (ch.isMesh) { ch.castShadow = false; ch.receiveShadow = true; ch.frustumCulled = false; }
            });
            cena.add(mesh);
            entry.mesh = mesh;
            // Afinar hitbox ao tamanho real
            hitbox.geometry.dispose();
            hitbox.geometry = new THREE.BoxGeometry(sz.x, sz.y, sz.z);
            hitbox.position.set(px, py + sz.y / 2, pz);
        }
    }
}

function levarDano(dano) {
    if (gameOverAtivo) return;
    if (godMode) return;
    if (modoViagemAtivo) return;
    playerHP -= dano;
    playerHP = Math.max(0, playerHP);
    Bus.emit('player:damaged', { amount: dano, hp: playerHP });
    atualizarHUD();

    dmgFlash.style.opacity = '0.5';
    setTimeout(() => { dmgFlash.style.opacity = '0'; }, 200);

    if (playerHP <= 0) {
        gameOverAtivo = true;
        jogoIniciado = false;
        isLocked = false;
        document.exitPointerLock();

        document.getElementById('quake-hud').style.display = 'none';
        setMinimapVisible(false);
        document.getElementById('crosshair').style.display = 'none';

        // Animação de morte: câmara inclina e cai durante 1.2 segundos
        // antes de mostrar o game-over — dá sensação de corpo a cair
        const _deathStartY = camara.position.y;
        const _deathTargetY = _deathStartY - 1.4;
        const _deathDuration = 1.2;
        let _deathElapsed = 0;
        let _lastDeathTime = performance.now();

        function _animateDeath() {
            const now = performance.now();
            _deathElapsed += (now - _lastDeathTime) / 1000;
            _lastDeathTime = now;

            const t = Math.min(_deathElapsed / _deathDuration, 1.0);
            const eased = t * t;   // ease-in: começa devagar, acelera na queda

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

    // Usar spatial hash para candidatos próximos (O(1) em vez de O(n) sobre todos os colliders)
    const candidates = spatialHash.query(x, z, jogadorRaio + 1.5);
    for (const { collider: c, box } of candidates) {
        if (c?.userData?.active === false) continue;
        // Portas e elevadores movem-se — recalcular a box em tempo real para não usar valor cacheado
        const testBox = (c.userData.isOpen !== undefined || c.userData.isElevator)
            ? new THREE.Box3().setFromObject(c)
            : box;
        if (testBox.intersectsSphere(jogadorSphere)) return true;
    }

    // Fallback: se o spatial hash ainda não foi construído, usar array completo
    if (candidates.length === 0 && colliders.length > 0) {
        for (let i = 0; i < colliders.length; i++) {
            const c = colliders[i];
            if (c?.userData?.active === false) continue;
            if (!colliderBoxes[i]) colliderBoxes[i] = new THREE.Box3();
            colliderBoxes[i].setFromObject(c);
            if (colliderBoxes[i].intersectsSphere(jogadorSphere)) return true;
        }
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
                const distNova = jogadorSphere.center.distanceTo(inimigo.colliderSphere.center);
                if (distNova < distVelha) return true;
            }
        }
    }

    // Deathmatch enemies collision
    if (salaAtual === 4 && deathmatchManager) {
        for (const inimigo of deathmatchManager.enemies) {
            if (inimigo.state !== 'DEAD') {
                inimigo.colliderSphere.center.set(
                    inimigo.container.position.x,
                    inimigo.container.position.y + (inimigo.colliderOffsetY ?? 1.0),
                    inimigo.container.position.z
                );
                if (jogadorSphere.intersectsSphere(inimigo.colliderSphere)) {
                    const posVelha = new THREE.Vector3(camara.position.x, camara.position.y - 0.8, camara.position.z);
                    const distVelha = posVelha.distanceTo(inimigo.colliderSphere.center);
                    const distNova = jogadorSphere.center.distanceTo(inimigo.colliderSphere.center);
                    if (distNova < distVelha) return true;
                }
            }
        }
    }

    return false;
}

let alturaChao = 3;   // Y do chão detetado pelo raio descendente (atualizado cada frame)
const gravidade = 24;  // aceleração gravitacional em u/s² (≈ 2.5× a terrestre — sensação arcade)
const impulsoSalto = 9;   // velocidade vertical inicial do salto em u/s
let velocidadeVertical = 0; // aceleração vertical acumulada (positivo = subir, negativo = cair)
let estaNoChao = true; // falso durante o ar; impede salto duplo

// ═══════════════════════════════════════════════════════════════════════════════
// REQUISITO 3 — CONFIGURAÇÃO DE LUZES
//   • AmbientLight      → iluminação base global (0.2 intensity) — toggle: 'Luz Ambiente'
//   • DirectionalLight  → luz solar com sombras (castShadow toggleável) — toggle: 'Luz Direcional'
//                         segue a câmara para manter sombras nítidas à volta do jogador
//   • PointLight × 2    → luzes de ponto warm/cool para atmosfera — toggle: 'Luzes de Ponto'
//   • PointLight × N    → tochas (1 por tocha, budget limitado) — toggle: 'Tochas'
// Controlos:  menu admin (tecla I > Iluminação) desliga cada tipo individualmente
//             menu Definições (tecla I > Lighting) tem toggles: Torches + Shadows
// ═══════════════════════════════════════════════════════════════════════════════
const luzAmbiente = new THREE.AmbientLight(0xffffff, 0.2);
cena.add(luzAmbiente);

const luzDirecional = new THREE.DirectionalLight(0xffffff, 0.5);
luzDirecional.position.set(10, 20, 10);
luzDirecional.castShadow = false; // começa desligado — ativar nas Definições (I)
luzDirecional.shadow.mapSize.width  = 2048; // resolução do shadow map (mais = mais nítido)
luzDirecional.shadow.mapSize.height = 2048;
luzDirecional.shadow.camera.near   = 0.5;
luzDirecional.shadow.camera.far    = 60;   // alcance das sombras à volta do jogador
luzDirecional.shadow.camera.left   = -25;  // frustum centrado no jogador (via loop)
luzDirecional.shadow.camera.right  =  25;
luzDirecional.shadow.camera.top    =  25;
luzDirecional.shadow.camera.bottom = -25;
luzDirecional.shadow.bias = -0.001;        // evita shadow acne (artefactos nas superfícies)
cena.add(luzDirecional);
cena.add(luzDirecional.target); // target precisa de estar na cena para seguir a câmara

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
let isLocked = false;
let ignorarProximoMouseMove = false;
let jogoIniciado = false;

const mouseLook = {
    sensitivity: 0.0015,
    maxDelta: 320,
    pitchLimit: Math.PI / 2 - 0.05,
    yaw: 0,
    pitch: 0,
};

camara.rotation.order = 'YXZ';
camara.rotation.y = Math.PI;
mouseLook.yaw = camara.rotation.y;
mouseLook.pitch = camara.rotation.x;

function getPortaPerto() {
    let candidata = null;
    let menorDist = Infinity;
    for (const porta of portas) {
        if (porta.userData.locked) continue;
        const dx = camara.position.x - porta.position.x;
        const dz = camara.position.z - porta.position.z;
        const distancia = Math.hypot(dx, dz);
        const alcance = porta.userData.interactDistance ?? 3;
        if (distancia < alcance && distancia < menorDist) { candidata = porta; menorDist = distancia; }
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
        mouseLook.yaw = Math.PI;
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

// Tenta reproduzir a música. O AudioContext começa sempre "suspended" nos browsers modernos —
// é obrigatório chamar context.resume() após uma interação do utilizador antes de play().
function _tryPlayMenuMusic() {
    if (!musicaMenu.buffer || musicaMenu.isPlaying) return;
    const ctx = listener.context;
    if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
            if (!musicaMenu.isPlaying) musicaMenu.play();
        }).catch(() => {});
    } else {
        musicaMenu.play();
    }
}
document.addEventListener('click',   _tryPlayMenuMusic);
document.addEventListener('keydown', _tryPlayMenuMusic);

const startBtn = document.getElementById('start-btn');
const menuContainer = document.getElementById('menu-container');
const pauseMenu = document.getElementById('pause-menu');

startBtn.addEventListener('click', () => {
    menuContainer.classList.add('hidden');
    controlsModal.style.display = 'none';
    pauseMenu.style.display = 'none';

    renderer.domElement.style.pointerEvents = 'auto';

    jogoIniciado = true;
    levelStartTime = relogio.elapsedTime;

    municaoShotgun = 30;
    municaoRPG = 0;
    trocarArma(1);

    document.getElementById('quake-hud').style.display = 'flex';
    setMinimapVisible(true);
    document.getElementById('fps-counter').style.display = 'block';
    atualizarHUD();

    renderer.domElement.requestPointerLock();

    // Remove os listeners de auto-play (música continua em loop durante o jogo)
    document.removeEventListener('click',   _tryPlayMenuMusic);
    document.removeEventListener('keydown', _tryPlayMenuMusic);
});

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

settingsBtn.addEventListener('click', () => settingsModal.style.display = 'flex');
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
const volMusic = document.getElementById('vol-music');
const volSfx = document.getElementById('vol-sfx');
const sensMouse = document.getElementById('sens-mouse');

volMaster.addEventListener('input', (e) => listener.setMasterVolume(parseFloat(e.target.value)));
volMusic.addEventListener('input', (e) => musicaMenu.setVolume(parseFloat(e.target.value)));
volSfx.addEventListener('input', (e) => {
    const scale = parseFloat(e.target.value);
    somTiroRPG.setVolume(0.7 * scale);
    somAmmo.setVolume(0.9 * scale);
    somMorte.setVolume(0.8 * scale);
    somTiroShotgun.setVolume(0.7 * scale);
    somReload.setVolume(0.6 * scale);
});
sensMouse.addEventListener('input', (e) => { mouseLook.sensitivity = parseFloat(e.target.value); });

// FOV e Neblina (secção VIDEO do Settings)
const settingsFov = document.getElementById('settings-fov');
const settingsFovVal = document.getElementById('settings-fov-val');
const settingsFog = document.getElementById('settings-fog');
const settingsFogVal = document.getElementById('settings-fog-val');
settingsFov.addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    camara.fov = v;
    camara.updateProjectionMatrix();
    settingsFovVal.textContent = v;
});
settingsFog.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    nevoeiroOriginal.density = v;
    settingsFogVal.textContent = v.toFixed(3);
});

// Toggle de tochas no painel de Settings
// Sincronizado com o guiParams['Tochas'] do painel admin para consistência
const settingsTorches = document.getElementById('settings-torches');
settingsTorches.addEventListener('change', (e) => {
    const v = e.target.checked;
    torchesEnabled = v;
    guiParams['Tochas'] = v;
    // Aplicar a todas as tochas da cena atual
    const _seen = new Set();
    torchLights.forEach(t => {
        if (t.light) t.light.visible = v;
        if (t.flameMesh) t.flameMesh.visible = v;
        if (t.emberMesh) t.emberMesh.visible = v;
        if (t.iFlame && !_seen.has(t.iFlame)) { t.iFlame.visible = v; _seen.add(t.iFlame); }
        if (t.iEmber && !_seen.has(t.iEmber)) { t.iEmber.visible = v; _seen.add(t.iEmber); }
    });
});

const settingsShadows = document.getElementById('settings-shadows');
settingsShadows.addEventListener('change', (e) => {
    shadowsEnabled = e.target.checked;
    luzDirecional.castShadow = shadowsEnabled;
    if (guiParams) guiParams['Sombras'] = shadowsEnabled;
});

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
let godMode = false;
let hitboxHelpers = [];

function rebuildHitboxHelpers(show) {
    hitboxHelpers.forEach(h => h.parent?.remove(h));
    hitboxHelpers = [];
    if (!show) return;
    const addSphere = (parent, radius, offsetY, color) => {
        const geo = new THREE.SphereGeometry(radius, 10, 10);
        const mat = new THREE.MeshBasicMaterial({ color, wireframe: true, opacity: 0.75, transparent: true });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = offsetY;
        parent.add(mesh);
        hitboxHelpers.push(mesh);
    };
    for (const ini of inimigos) {
        if (!ini?.container) continue;
        addSphere(ini.container, ini.colliderSphere?.radius ?? 0.8, ini.colliderOffsetY ?? 1.0, 0xff2222);
    }
    // boss 1 usa cilindro — sem helper de esfera
}

const guiParams = {
    'Luz Ambiente': true,
    'Luz Direcional': true,
    'Luzes de Ponto': true,
    'Tochas': true,
    'FOV': 75,
    'Neblina': 0.02,
    'Hitboxes': false,
    'Mostrar Coordenadas': false,
    'Modo Deus': false,
    'Noclip': false,
    'Matar Todos': () => {
        // Modo Deathmatch: usar o gestor dedicado para matar todos e avançar para a próxima wave
        if (salaAtual === 4 && deathmatchManager) {
            deathmatchManager.killAllEnemies();
            return;
        }
        // Restantes modos: matar inimigos normais e boss do nível actual
        for (const ini of inimigos) {
            if (!ini || ini.state === 'DEAD') continue;
            if ((ini?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
            const eraVivo = ini.state !== 'DEAD';
            ini.takeDamage(99999);
            if (eraVivo && ini.state === 'DEAD') onEnemyKilled(ini, armaAtual);
        }
        if (boss && boss.state !== 'DEAD' && boss.isActive) {
            boss.takeDamage(99999);
            onBossDefeated();
        }
        if (bossRobot && bossRobot.state !== 'DEAD' && bossRobot.isActive) {
            bossRobot.takeDamage(99999);
            onBossRobotDefeated();
        }
        if (bossGnome && bossGnome.state !== 'DEAD' && bossGnome.isActive) {
            bossGnome.takeDamage(99999);
            // morte tratada pelo loop via 'explode'
        }
    },
    'Teleporte Boss': () => {
        if (!bossSpawnPos) return;
        const bossFloorY = bossSpawnPos.y - 1;
        camara.position.set(bossSpawnPos.x, bossFloorY + 3, bossSpawnPos.z - 6);
        mouseLook.yaw = 0;
        mouseLook.pitch = 0;
        velocidadeJogador.set(0, 0, 0);
        velocidadeVertical = 0;
        estaNoChao = false;
    },
    'Teleporte Gnomo': () => {
        // Teleporta para a arena do boss gnome (Sala 5, Nível 3)
        const gnomeArenaZ = -404; // centro da arena
        camara.position.set(0, 4, gnomeArenaZ + 40); // entrada sul da arena
        mouseLook.yaw = Math.PI;  // virado para norte (interior da arena)
        mouseLook.pitch = 0;
        velocidadeJogador.set(0, 0, 0);
        velocidadeVertical = 0;
        estaNoChao = false;
        // Ativar boss se ainda não ativo
        if (bossGnome && !bossGnome.isActive) {
            bossGnome.isActive = true;
            bossGnome.container.visible = true;
            bossGnomeArenaMessageShown = true;
            bossGnome.arenaBounds = layout?.arenaBounds5 ?? { minX: -46, maxX: 46, minZ: -452, maxZ: -357 };
        }
    },
    'Munição Máxima': () => { municaoShotgun = 999; municaoRPG = 99; municaoBlaster = 999; atualizarHUD(); },
    'HP Máximo': () => { playerHP = 100; atualizarHUD(); },
    'Desbloquear Armas': () => {
        // Desbloquear RPG (simula pickup — funciona em qualquer mapa incluindo o hub)
        _unlockRPG();
        // Desbloquear Jak Blaster (esconde o pedestal do pickup e garante munição mínima)
        if (ammoBlasterModel) ammoBlasterModel.visible = false;
        if (municaoBlaster <= 0) municaoBlaster = 30;
        // Garantir munição mínima para o RPG se ainda estiver a 0
        if (municaoRPG <= 0) municaoRPG = 10;
        atualizarHUD();
    },
};

const gui = new GUI({ title: 'SASUTAD Config' });
gui.hide();

const fIlum = gui.addFolder('Iluminação');
fIlum.add(guiParams, 'Luz Ambiente').onChange(v => luzAmbiente.visible = v);
fIlum.add(guiParams, 'Luz Direcional').onChange(v => luzDirecional.visible = v);
fIlum.add(guiParams, 'Luzes de Ponto').onChange(v => { luzPonto1.visible = v; luzPonto2.visible = v; });
fIlum.add(guiParams, 'Tochas').onChange(v => {
    torchesEnabled = v; // sincronizar com a variável persistente
    const _seen = new Set();
    torchLights.forEach(t => {
        if (t.light) t.light.visible = v;
        if (t.flameMesh) t.flameMesh.visible = v;
        if (t.emberMesh) t.emberMesh.visible = v;
        // InstancedMesh: um mesmo mesh partilhado por várias entradas — só definir uma vez
        if (t.iFlame && !_seen.has(t.iFlame)) { t.iFlame.visible = v; _seen.add(t.iFlame); }
        if (t.iEmber && !_seen.has(t.iEmber)) { t.iEmber.visible = v; _seen.add(t.iEmber); }
    });
});

// FOV e Neblina movidos para o menu Settings (ESC → Settings)

const fDebug = gui.addFolder('Debug');
fDebug.add(guiParams, 'Hitboxes').onChange(v => rebuildHitboxHelpers(v));
fDebug.add(guiParams, 'Mostrar Coordenadas');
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
fAdmin.add(guiParams, 'Desbloquear Armas');

function syncGuiLighting() {
    guiParams['Luz Ambiente'] = luzAmbiente.visible;
    guiParams['Luz Direcional'] = luzDirecional.visible;
    guiParams['Luzes de Ponto'] = luzPonto1.visible;
    gui.controllersRecursive().forEach(c => c.updateDisplay());
}

const resumeBtn = document.getElementById('resume-btn');
resumeBtn.addEventListener('click', () => {
    pauseMenu.style.display = 'none';
    controlsModal.style.display = 'none';
    renderer.domElement.requestPointerLock();
});

document.addEventListener('mousemove', (e) => {
    if (!isLocked) return;
    if (ignorarProximoMouseMove) { ignorarProximoMouseMove = false; return; }

    const dx = THREE.MathUtils.clamp(e.movementX, -mouseLook.maxDelta, mouseLook.maxDelta);
    const dy = THREE.MathUtils.clamp(e.movementY, -mouseLook.maxDelta, mouseLook.maxDelta);
    mouseLook.yaw -= dx * mouseLook.sensitivity;
    mouseLook.pitch -= dy * mouseLook.sensitivity;
    mouseLook.pitch = THREE.MathUtils.clamp(mouseLook.pitch, -mouseLook.pitchLimit, mouseLook.pitchLimit);
}, false);

const estadoTeclas = { w: false, a: false, s: false, d: false };

// -------------------------------------------------------------------
// NOCLIP (modo viagem / spectator)
// ──────────────────────────────────────────────────────────────────────
// Em modo viagem: sem gravidade, sem colisões, movimento livre em 6 graus.
// Ativado com 'V' ou pelo painel debug. Mantido sincronizado com guiParams['Noclip'].
// -------------------------------------------------------------------
let modoViagemAtivo = false;
const velocidadeModoViagem = 22.0;  // velocidade horizontal em noclip (u/s)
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
                            title: 'BOSS DERROTADO!',
                            killsText: `${kills} inimigos eliminados`,
                            mode: 'nextLevel',
                            buttonText: 'IR PARA O NÍVEL 2',
                            onNextLevel: avancarSala,
                            elapsedTime: relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => {
                            levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display = 'none';
                            setMinimapVisible(false);
                            document.getElementById('crosshair').style.display = 'none';
                        }
                    );
                } else if (salaAtual === 1) {
                    const inimigosNivel1 = inimigos.filter(en => en?.container?.userData?.level === 1);
                    mostrarLevelComplete(
                        {
                            title: 'FINAL DO NÍVEL 1',
                            killsText: `${inimigosNivel1.filter(en => en && en.state === 'DEAD').length}/${inimigosNivel1.length}`,
                            mode: 'nextLevel',
                            buttonText: 'IR PARA O NÍVEL 2',
                            onNextLevel: avancarSala,
                            elapsedTime: relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => {
                            levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display = 'none';
                            setMinimapVisible(false);
                            document.getElementById('crosshair').style.display = 'none';
                        }
                    );
                } else if (salaAtual === 2) {
                    const inimigosNivel2 = inimigos.filter(en => en?.container?.userData?.level === 2);
                    mostrarLevelComplete(
                        {
                            title: bossRobotPortalActive ? 'ROBOT DESTRUÍDO!' : 'FINAL DO NÍVEL 2',
                            killsText: `${inimigosNivel2.filter(en => en && en.state === 'DEAD').length}/${inimigosNivel2.length}`,
                            mode: 'nextLevel',
                            buttonText: bossRobotPortalActive ? 'IR PARA O NÍVEL 3' : 'IR PARA O FOSSO (NÍVEL 3)',
                            onNextLevel: avancarSala,
                            elapsedTime: relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => {
                            levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display = 'none';
                            setMinimapVisible(false);
                            document.getElementById('crosshair').style.display = 'none';
                        }
                    );
                } else if (salaAtual === 3 && bossGnomeDefeated) {
                    // Boss gnome derrotado — mostrar ecrã de fim de jogo (vitória)
                    mostrarLevelComplete(
                        {
                            title: '🏆 PARABÉNS — JOGO CONCLUÍDO! 🏆',
                            killsText: `O Mentiroso foi derrotado! ${kills} inimigos eliminados no total.`,
                            mode: 'nextLevel',
                            buttonText: 'VOLTAR AO MENU PRINCIPAL',
                            contText: 'CLICA NO BOTÃO PARA VOLTAR AO MENU PRINCIPAL',
                            onNextLevel: resetRunAndResume,
                            elapsedTime: relogio.elapsedTime,
                            levelStartTime: levelStartTime,
                        },
                        () => {
                            levelCompleteAtivo = true; jogoIniciado = false; isLocked = false; document.exitPointerLock();
                            document.getElementById('quake-hud').style.display = 'none';
                            setMinimapVisible(false);
                            document.getElementById('crosshair').style.display = 'none';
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
        case 'KeyW': estadoTeclas.w = true; break;
        case 'KeyS': estadoTeclas.s = true; break;
        case 'KeyA': estadoTeclas.a = true; break;
        case 'KeyD': estadoTeclas.d = true; break;
        case 'ShiftLeft': estadoTeclas.shift = true; break;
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
        case 'Digit7': luzAmbiente.visible = !luzAmbiente.visible; syncGuiLighting(); break;
        case 'Digit8': luzDirecional.visible = !luzDirecional.visible; syncGuiLighting(); break;
        case 'Digit9':
            luzPonto1.visible = !luzPonto1.visible;
            luzPonto2.visible = !luzPonto2.visible;
            syncGuiLighting();
            break;
        case 'Digit0': {
            const firstLight = torchLights.find(t => t.light);
            const torchesOn = firstLight ? firstLight.light.visible : true;
            const novoEstado = !torchesOn;
            const _seen0 = new Set();
            torchLights.forEach(t => {
                if (t.light) t.light.visible = novoEstado;
                if (t.flameMesh) t.flameMesh.visible = novoEstado;
                if (t.emberMesh) t.emberMesh.visible = novoEstado;
                if (t.iFlame && !_seen0.has(t.iFlame)) { t.iFlame.visible = novoEstado; _seen0.add(t.iFlame); }
                if (t.iEmber && !_seen0.has(t.iEmber)) { t.iEmber.visible = novoEstado; _seen0.add(t.iEmber); }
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
        case 'KeyW': estadoTeclas.w = false; break;
        case 'KeyS': estadoTeclas.s = false; break;
        case 'KeyA': estadoTeclas.a = false; break;
        case 'KeyD': estadoTeclas.d = false; break;
        case 'ShiftLeft': estadoTeclas.shift = false; break;
        case 'ControlLeft':
        case 'ControlRight': estadoTeclas.down = false; break;
        case 'Space': estadoTeclas.up = false; break;
    }
});

const relogio = new THREE.Clock();

const velocidadeBase = 12.0;
const aceleracao = 80.0;
const velocidadeJogador = new THREE.Vector3();

// -------------------------------------------------------------------
// 5. GAME LOOP
// -------------------------------------------------------------------
window.addEventListener('resize', () => {
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();
    weaponCamera.aspect = window.innerWidth / window.innerHeight;
    weaponCamera.updateProjectionMatrix();

    const aspetoNovo = window.innerWidth / window.innerHeight;
    camaraOrtografica.left = -tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.right = tamanhoMapa * aspetoNovo / 2;
    camaraOrtografica.top = tamanhoMapa / 2;
    camaraOrtografica.bottom = -tamanhoMapa / 2;
    camaraOrtografica.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
}, false);

let _fpsFrames = 0;
let _fpsLastTime = performance.now();

function loop() {
    requestAnimationFrame(loop);

    const delta = Math.min(relogio.getDelta(), 0.05);

    // FPS counter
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

    // Mostrar coordenadas do jogador
    if (guiParams['Mostrar Coordenadas']) {
        let coordsDiv = document.getElementById('coords-display');
        if (!coordsDiv) {
            coordsDiv = document.createElement('div');
            coordsDiv.id = 'coords-display';
            coordsDiv.style.cssText = 'position: fixed; top: 50px; left: 10px; color: #00ff00; font-family: monospace; font-size: 12px; text-shadow: 0 0 6px rgba(0,255,0,0.5); pointer-events: none; z-index: 100;';
            document.body.appendChild(coordsDiv);
        }
        coordsDiv.style.display = 'block';
        const x = camara.position.x.toFixed(2);
        const y = camara.position.y.toFixed(2);
        const z = camara.position.z.toFixed(2);
        coordsDiv.textContent = `X: ${x} Y: ${y} Z: ${z}`;
    } else {
        const coordsDiv = document.getElementById('coords-display');
        if (coordsDiv) coordsDiv.style.display = 'none';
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
        const frente = _tmpVec3B;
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
            const novoX = camara.position.x + movimento.x;
            // Resolver colisão eixo X separado de Z → permite deslizar ao longo das paredes
            if (!colideComMundo(novoX, camara.position.z)) camara.position.x = novoX;
            else velocidadeJogador.x = 0;

            const novoZ = camara.position.z + movimento.z;
            if (!colideComMundo(camara.position.x, novoZ)) camara.position.z = novoZ;
            else velocidadeJogador.z = 0;

            // ── REQUISITO 5 — ANIMAÇÃO: head-bobbing do jogador ──────────────
            // Oscilação sinusoidal na câmara para simular o balanço ao caminhar.
            // Head bobbing: sinusoide no Y da câmara sincronizada com a velocidade de andar
            if (inputDir.lengthSq() > 0 && estaNoChao) {
                const freq = estadoTeclas.shift ? 12 : 8;  // mais rápido a correr
                const amp = estadoTeclas.shift ? 0.15 : 0.08;
                camara.position.y += Math.sin(relogio.elapsedTime * freq) * amp * delta * 10;
            }
        } else {
            // Noclip: movimento direto sem aceleração nem colisões
            const multiAcel = estadoTeclas.shift ? 1.8 : 1.0;
            const v = velocidadeModoViagem * multiAcel;
            camara.position.x += inputDir.x * v * delta;
            camara.position.z += inputDir.z * v * delta;
            if (estadoTeclas.up) camara.position.y += velocidadeVerticalModoViagem * delta;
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
        const intersects = _rayDown.intersectObjects(objectsToCheck, false);
        // alturaChao = Y do ponto de interseção + 3 u (altura dos olhos acima do chão)
        alturaChao = intersects.length > 0 ? intersects[0].point.y + 3 : 3;

        // Colisão com teto — verificar ANTES de aplicar o movimento vertical.
        // Limita a velocidadeVertical ao espaço disponível até à face inferior do teto,
        // impedindo que o jogador atravesse tetos independentemente da velocidade de salto.
        if (velocidadeVertical > 0 && tetos.length > 0) {
            _rayUp.set(camara.position, _vecUp);
            const ceilHits = _rayUp.intersectObjects(tetos, false);
            if (ceilHits.length > 0) {
                const espaço = ceilHits[0].distance - 0.05; // margem de 5cm abaixo do teto
                const movimentoFrame = velocidadeVertical * delta;
                if (movimentoFrame > espaço) {
                    // Limitar velocidade ao espaço restante — o jogador toca no teto e para
                    velocidadeVertical = Math.max(0, espaço / delta);
                }
            }
        }

        // Gravidade: integração Euler explícita simples (suficiente para um FPS arcade)
        velocidadeVertical -= gravidade * delta;
        camara.position.y += velocidadeVertical * delta;

        // Ao tocar no chão, parar a velocidade vertical e marcar estaNoChao=true
        if (camara.position.y <= alturaChao) {
            camara.position.y = alturaChao;
            velocidadeVertical = 0;
            estaNoChao = true;
        }
    }

    // Update player body mesh
    playerMesh.position.copy(camara.position);
    playerMesh.position.y -= 0.8;
    _tmpEuler.setFromQuaternion(camara.quaternion, 'YXZ');
    playerMesh.rotation.y = _tmpEuler.y;

    // ── FOG OF WAR PERSISTENTE ────────────────────────────────────────────────
    // Revelar área em torno do jogador e mover o fogPlane para o seguir.
    // O FogOfWar stampa pixels visitados num canvas separado que nunca é apagado,
    // garantindo que salas exploradas permanecem visíveis no minimap.
    if (jogoIniciado) {
        fowSystem.reveal(camara.position.x, camara.position.z);
        fowSystem.syncTexture();
        // O fogPlane fica fixo no centro do mapa (configure() posicionou-o)
        // followPlayer não é chamado — coordenadas fixas garantem persistência correcta
    }

    // ── LAZY LOADING — actualizar visibilidade de salas do Level 3 ───────────
    // O RoomActivator desactiva salas a > 130u do jogador (em Z) e
    // remove/readiciona os seus colliders do array global — reduz draw calls e
    // colisões de O(n_total) para O(n_próximas).
    if (salaAtual === 3 && roomActivator) {
        roomActivator.update(camara.position.z, colliders);
    }

    // ── PATH GRID — actualizar timer interno do A* ────────────────────────────
    if (pathGrid && jogoIniciado) pathGrid.tick(delta);

    // --- PICKUPS AND COMBAT ---
    if (jogoIniciado && isLocked) {
        // Weapon recoil — delegado ao WeaponManager
        wm.update(delta);

        // ── REQUISITO 5 — ANIMAÇÃO: objetos pickup ────────────────────────────
        // Todos os pickups (armas, munições, medkits) rodam continuamente no eixo Y.
        // Armas também rodam em X para dar sensação 3D.
        // Repetem indefinidamente (não há estado "parado") — o jogador pode sair
        // e voltar à sala e a animação continua desde onde ficou.
        // Para "rever" a animação: carregar o mapa reinicia todos os objetos animados.
        for (const obj of objetosAnimados) {
            if (obj && obj.visible && (obj.userData.active !== false)) {
                obj.rotation.y += 1 * delta;
                // Só rodar em X se não for ammo ou blaster (evitar entrar na estrutura)
                if (obj !== ammoRPGModel && obj !== ammoShotgunModel && !obj.userData.isBlasterPickup) {
                    obj.rotation.x += 0.5 * delta;
                }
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
                    camara.position.z -= 5;
                } else if (portal.userData.mode === 'deathmatch') {
                    carregarMapa('deathmatch');
                    const spawn = layout?.spawn ? layout.spawn.clone() : new THREE.Vector3(0, 3, -25);
                    camara.position.copy(spawn);
                    camara.rotation.set(0, Math.PI, 0);
                    mouseLook.yaw = Math.PI;
                    mouseLook.pitch = 0;
                    velocidadeJogador.set(0, 0, 0);
                    salaAtual = 4;
                    // Arsenal completo no Deathmatch
                    municaoShotgun = Math.max(municaoShotgun, 50);
                    municaoRPG     = Math.max(municaoRPG,     20);
                    municaoBlaster = Math.max(municaoBlaster, 100);
                    _unlockRPG();
                    trocarArma(1);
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

        // ── Trigger de regresso da sala secreta subterrânea para o nível 2 ──────────
        // A entrada é física (escadaria real), por isso não há trigger de entrada.
        // O trigger de regresso teleporta o jogador de volta ao centro do nível 2
        // quando toca no plano azul emissivo na parede do fundo da sala secreta.
        if (salaAtual === 2 && returnTriggerRef) {
            const rBox = new THREE.Box3().setFromObject(returnTriggerRef);
            if (rBox.containsPoint(camara.position)) {
                const dest = layout?.returnSpawn;
                if (dest) {
                    camara.position.copy(dest);
                    velocidadeJogador.set(0, 0, 0);
                    velocidadeVertical = 0;
                    estaNoChao = false;
                }
            }
        }

        // Pickup: weapon (excluir blasterPickupGroup — tem handler próprio)
        if (weaponPickupModel && weaponPickupModel.visible && !weaponPickupModel.userData?.isBlasterPickup) {
            if (distanciaHorizontal(camara.position, weaponPickupModel.position) < 2.6) {
                weaponPickupModel.visible = false;
                removeMinimapIcon(markerWeapon); markerWeapon = null;
                trocarArma(2);
            }
        }

        // Pickup: blaster (nível 3 pedestal)
        if (ammoBlasterModel && ammoBlasterModel.userData?.isBlasterPickup && ammoBlasterModel.userData?.active) {
            if (distanciaHorizontal(camara.position, ammoBlasterModel.position) < 3.5) {  // raio maior para detectar modelo pequeno
                console.log('[✓ APANHADO] Blaster Adquirido/Recarregado!');
                ammoBlasterModel.userData.active = false;
                ammoBlasterModel.visible = false;
                if (ammoBlasterModel.parent) ammoBlasterModel.parent.remove(ammoBlasterModel);
                removeMinimapIcon(markerWeapon); markerWeapon = null; // remove ícone do minimap ao apanhar
                if (municaoBlaster > 0) {
                    // Jogador já tem a arma — só recarregar munição (não forçar troca)
                    municaoBlaster = Math.min(municaoBlaster + 50, 200);
                    atualizarHUD();
                    if (somAmmo.buffer) somAmmo.play();
                    showBossMessage('⚡ MUNIÇÃO DO BLASTER RECARREGADA! ⚡', 2.0);
                } else {
                    // Primeira aquisição — atribuir arma e mudar automaticamente
                    municaoBlaster = 50;
                    temArma = true;
                    trocarArma(3);
                    atualizarHUD();
                    if (somAmmo.buffer) somAmmo.play();
                    showBossMessage('⭐ JAK BLASTER ADQUIRIDO! ⭐', 3.0);
                }
            }
        }

        // Pickup: RPG ammo
        if (ammoRPGModel) {
            if (!ammoRPGModel.userData.active) {
                ammoRPGRespawnTimer -= delta;
                if (ammoRPGRespawnTimer <= 0) {
                    ammoRPGModel.userData.active = true;
                    ammoRPGModel.visible = true;
                    markerAmmoRPG = createMinimapIcon(ammoRPGModel.position.x, ammoRPGModel.position.z, 'ammo_rpg');
                }
            } else if (distanciaHorizontal(camara.position, ammoRPGModel.position) < 2.6) {
                municaoRPG += 5;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                ammoRPGModel.userData.active = false;
                ammoRPGRespawnTimer = AMMO_RESPAWN_TIME;
                ammoRPGModel.visible = false;
                removeMinimapIcon(markerAmmoRPG); markerAmmoRPG = null;
            }
        }

        // Pickup: shotgun ammo
        if (ammoShotgunModel) {
            if (!ammoShotgunModel.userData.active) {
                ammoShotgunRespawnTimer -= delta;
                if (ammoShotgunRespawnTimer <= 0) {
                    ammoShotgunModel.userData.active = true;
                    ammoShotgunModel.visible = true;
                    markerAmmoSG = createMinimapIcon(ammoShotgunModel.position.x, ammoShotgunModel.position.z, 'ammo_sg');
                }
            } else if (distanciaHorizontal(camara.position, ammoShotgunModel.position) < 2.6) {
                municaoShotgun += 15;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                ammoShotgunModel.userData.active = false;
                ammoShotgunRespawnTimer = AMMO_RESPAWN_TIME;
                ammoShotgunModel.visible = false;
                removeMinimapIcon(markerAmmoSG); markerAmmoSG = null;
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
            // Distância XZ + Y: evita apanhar pickups de outras alturas mas é generoso
            // porque o modelo do jogador flutua (~0.6u acima do chão)
            if (distanciaHorizontal(camara.position, p.position) < 2.6
                && Math.abs(camara.position.y - p.position.y) < 3.5) {
                if (p.userData.pickupType === 'shotgun') municaoShotgun += 15;
                else if (p.userData.pickupType === 'blaster') municaoBlaster += 10;
                else municaoRPG += 5;
                atualizarHUD();
                if (somAmmo.buffer) somAmmo.play();
                p.userData.active = false;
                p.visible = false;
                // Drops eliminados permanentemente; pickups fixos reiniciam timer de respawn
                if (p.userData.isDrop) { p.userData.isExtraPickup = false; cena.remove(p); }
                else p.userData.respawnTimer = AMMO_RESPAWN_TIME;
            }
        }

        // Pickup: medkits
        for (let i = medkitsNoChao.length - 1; i >= 0; i--) {
            const mk = medkitsNoChao[i];
            if (!mk) { medkitsNoChao.splice(i, 1); continue; }
            if (distanciaHorizontal(camara.position, mk.position) < 2.2) {
                playerHP = Math.min(100, playerHP + MEDKIT_HEAL);
                Bus.emit('player:healed', { amount: MEDKIT_HEAL });
                atualizarHUD();
                removeMinimapIcon(mk.userData.minimapMarker);
                cena.remove(mk);
                medkitsNoChao.splice(i, 1);
            }
        }

        // Pickup: pacotes de vida nas plataformas de parede da lava (nível 2)
        for (const hp of lavaHealthPickups) {
            if (!hp || !hp.mesh) continue;
            if (!hp.active) {
                hp.respawnTimer -= delta;
                if (hp.respawnTimer <= 0) {
                    hp.active = true;
                    hp.mesh.visible = true;
                    createMinimapIcon(hp.mesh.position.x, hp.mesh.position.z, 'medkit');
                }
                continue;
            }
            if (distanciaHorizontal(camara.position, hp.mesh.position) < 2.5) {
                if (playerHP < 100) {
                    playerHP = Math.min(100, playerHP + 30);
                    Bus.emit('player:healed', { amount: 30 });
                    atualizarHUD();
                    if (somAmmo.buffer) { if (somAmmo.isPlaying) somAmmo.stop(); somAmmo.play(); }
                    hp.active = false;
                    hp.respawnTimer = 20;
                    hp.mesh.visible = false;
                }
            }
        }

        // Pickup: chave da sala de extensão (nível 2)
        if (keyMesh && !keyCollected) {
            keyMesh.rotation.y += delta * 2.2; // rotação suave enquanto no chão
            if (distanciaHorizontal(camara.position, keyMesh.position) < 2.0) {
                keyCollected = true;
                cena.remove(keyMesh); keyMesh = null;
                removeMinimapIcon(keyMarker); keyMarker = null;
                if (keyDoorRef2) keyDoorRef2.userData.isOpen = true;
                showBossMessage('PORTA DESBLOQUEADA! A sala a norte foi aberta.', 4.0);
            }
        }

        // ── REQUISITO 5 — ANIMAÇÃO: UV Scroll da Lava ────────────────────────────
        // Move o offset UV da textura de lava a cada frame → ilusão de lava a fluir.
        // Velocidade diagonal (X + Y) para movimento mais orgânico.
        // ── Lava parkour (nível 2 sala de extensão) ──────────────────────────────
        // UV scroll da textura de lava (cria ilusão de lava a fluir)
        if (lavaTexture) {
            lavaTexture.offset.x = (lavaTexture.offset.x + delta * 0.04) % 1;
            lavaTexture.offset.y = (lavaTexture.offset.y + delta * 0.025) % 1;
        }

        // Animar géiseres: sin² dá pulsos suaves (0→pico→0)
        for (const g of lavaGeysers) {
            g.phase += delta * g.speed;
            const t = Math.pow(Math.max(0, Math.sin(g.phase)), 2.5);
            g.t = t;                                // guardar para deteção de dano
            const altura = t * 4.0;                          // máx 4u de altura
            g.mesh.scale.set(1 + t * 0.5, Math.max(0.02, altura), 1 + t * 0.5);
            g.mesh.position.y = g.baseY + altura * 0.5;
            if (g.mesh.material) {
                g.mesh.material.emissiveIntensity = 0.4 + t * 1.2;
                g.mesh.material.opacity = 0.3 + t * 0.65;
            }
        }

        // 4.5. Lava & Geysers Damage (Nível 2 e Nível 3)
        let onLava = false;
        if (salaAtual === 3) {
            const pz = camara.position.z;
            const px = camara.position.x;
            const py = camara.position.y;
            
            // Zona 1: Lava Parkour original (Z: -84 a -164, altura Y < 3.05)
            if (pz > -164 && pz < -84 && py < 3.05) {
                onLava = true;
            }
            // Zona 2: Corredor 3 Lava (Z: -234 a -284, altura Y < 3.05)
            else if (pz > -284 && pz < -234 && py < 3.05) {
                onLava = true;
            }
            // Zona 3: Cantos da Arena do Boss (Z: -354 a -454, |X| > 35, altura Y < 6.05)
            else if (pz > -454 && pz < -354 && py < 6.05) {
                const inCornerTL = px > -50 && px < -35 && pz > -454 && pz < -439;
                const inCornerTR = px > 35 && px < 50 && pz > -454 && pz < -439;
                const inCornerBL = px > -50 && px < -35 && pz > -369 && pz < -354;
                const inCornerBR = px > 35 && px < 50 && pz > -369 && pz < -354;
                if (inCornerTL || inCornerTR || inCornerBL || inCornerBR) {
                    onLava = true;
                }
            }
        } else if (salaAtual === 2 && lavaZone) {
            const pz = camara.position.z;
            onLava = pz < lavaZone.zMax && pz > lavaZone.zMin && camara.position.y < 3.05;
        } else if (salaAtual === 4 && lavaDMCorners.length > 0) {
            // Deathmatch: cantos com lava nos 4 ângulos da arena
            const px = camara.position.x;
            const pz = camara.position.z;
            const py = camara.position.y;
            for (const zone of lavaDMCorners) {
                if (px > zone.minX && px < zone.maxX && pz > zone.minZ && pz < zone.maxZ && py < zone.maxY) {
                    onLava = true; break;
                }
            }
        }

        if (onLava) {
            // Dano direto: ao tocar lava o dano é imediato; repete a cada 0.5s
            if (lavaDamTimer <= 0) {
                lavaDamTimer = 0.5;
                levarDano(12);
            } else {
                lavaDamTimer -= delta;
            }
        } else {
            lavaDamTimer = 0; // repor a zero → próximo contacto causa dano imediatamente
        }

        // Dano dos géiseres: verifica se o jogador está dentro do cilindro em erupção
        if ((salaAtual === 2 || salaAtual === 3) && lavaGeysers.length > 0) {
            const px = camara.position.x;
            const pz2 = camara.position.z;
            const pyFeet = camara.position.y - 3; // pés do jogador (olhos − altura olho)
            let inGeyser = false;
            for (const g of lavaGeysers) {
                if (!g.t || g.t < 0.3) continue;            // géiser inativo — ignorar
                const dx = px - g.mesh.position.x;
                const dz = pz2 - g.mesh.position.z;
                const dist2 = dx * dx + dz * dz;
                // raio efetivo do cilindro (base 0.55 × escala) + margem de corpo do jogador (0.5)
                const r = 0.55 * (1 + g.t * 0.5) + 0.5;
                const topY = g.t * 4.0;                      // topo do géiser em Y world
                if (dist2 < r * r && topY > pyFeet) {
                    inGeyser = true;
                    break;
                }
            }
            geyserDamTimer += delta;
            if (inGeyser && geyserDamTimer >= 0.35) {
                geyserDamTimer = 0;
                levarDano(12); // géiser dói mais que o chão de lava (toca e sai depressa)
            } else if (!inGeyser) {
                geyserDamTimer = 0;
            }
        }

        // Combat: update projectiles, explosions, particles
        combat.atualizarProjeteis(delta);
        combat.atualizarExplosoes(delta);
        combat.atualizarParticulas(delta);

        // Crate debris animation (gravidade + fade out)
        for (let i = crateDebris.length - 1; i >= 0; i--) {
            const d = crateDebris[i];
            d.life -= delta;
            if (d.life <= 0) {
                cena.remove(d.mesh);
                crateDebris.splice(i, 1);
                continue;
            }
            d.vel.y -= 12 * delta; // gravidade
            d.mesh.position.addScaledVector(d.vel, delta);
            d.mesh.rotation.x += d.vel.x * delta * 2;
            d.mesh.rotation.z += d.vel.z * delta * 2;
            if (d.mesh.material) d.mesh.material.opacity = d.life / d.maxLife;
            if (!d.mesh.material?.transparent) { if(d.mesh.material) d.mesh.material.transparent = true; }
        }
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
    const portaPerto = (!portalPerto && isLocked) ? getPortaPerto() : null;
    const elevPerto = (!portalPerto && !portaPerto && isLocked) ? getElevadorPerto() : null;
    const alvo = portalPerto || portaPerto || elevPerto;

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

    // ── Dead marker timeout — desaparecem 15 s após morte do inimigo ───────────────
    for (let i = _deadMarkers.length - 1; i >= 0; i--) {
        _deadMarkers[i].timeLeft -= delta;
        if (_deadMarkers[i].timeLeft <= 0) {
            removeMinimapIcon(_deadMarkers[i].mesh);
            _deadMarkers.splice(i, 1);
        }
    }

    // t é partilhado por pêndulos, geysers e outras animações abaixo — deve ficar fora do if.
    const t = relogio.elapsedTime;

    // Torch flickering desativado — luzes estáticas para FPS estável.
    // (Para reativar o efeito de piscar, restaurar o bloco de animação aqui.)

    // ── REQUISITO 5 — ANIMAÇÃO: Pêndulos ────────────────────────────────────────
    // Animação sinusoidal contínua (Math.sin) em pivotGroups hierárquicos:
    //   - O pivot está no teto; a haste e a lâmina são filhos → herdam a rotação.
    //   - Frequência e fase diferente por pêndulo → evita sincronismo visual.
    //   - Animação repetida indefinidamente; dano ao jogador se distância < 2.3 u.
    // ── PÊNDULOS — animação sinusoidal + dano letal ao toque ────────────────────────
    // Cada pivotGroup roda em X com Math.sin(t * freq + phase) * amplitude (PI/2.8 ≈ 64°).
    // Estrutura hierárquica: a lâmina (filho) herda a rotação do grupo pai (pivot no teto).
    pendulumHitCooldown -= delta;
    for (const pg of pendulums) {
        // Eixo de oscilação definido por swingAxis no userData:
        //   'x' → frente/trás (nível 1 — corredor estreito, evita clippar paredes laterais)
        //   'z' → lado a lado (nível 3 — sala aberta, pêndulo varre lateralmente)
        const swingAxis = pg.userData.swingAxis || 'z';
        pg.rotation[swingAxis] = Math.sin(t * pg.userData.freq + pg.userData.phase) * pg.userData.amplitude;
        if (jogoIniciado && isLocked && pendulumHitCooldown <= 0) {
            const bladePos = new THREE.Vector3();
            pg.userData.blade.getWorldPosition(bladePos);
            if (bladePos.distanceTo(camara.position) < 2.3) {
                levarDano(150); // dano letal — falhar = morrer imediatamente
                pendulumHitCooldown = 1.5; // cooldown para não repetir a cada frame
            }
        }
    }

    // ── PICOS NO CHÃO — Animação e Dano ──────────────────────────────────────────
    spikeDamageCooldown -= delta;
    const px = camara.position.x;
    const py = camara.position.y;
    const pz = camara.position.z;

    for (const zone of spikeTrapZones) {
        // 1. Animar Picos
        const isWallSpike = zone.sideGroups && zone.sideGroups.length > 0;
        if (zone.state) {
            zone.timer -= delta;
            if (zone.timer <= 0) {
                switch (zone.state) {
                    case 'hidden':
                        zone.state = 'warning';
                        zone.timer = 0.5;
                        break;
                    case 'warning':
                        zone.state = 'thrust';
                        zone.timer = 1.0;
                        if (isWallSpike) {
                            // Espetos de parede: mover para posição de ataque em X
                            for (const sg of zone.sideGroups) sg.mesh.position.x = sg.thrustPos;
                        } else {
                            const fy = zone.floorY ?? 0;
                            for (const g of zone.meshes) g.position.y = fy; // Sobe ao nível do chão
                        }
                        break;
                    case 'thrust':
                        zone.state = 'retract';
                        zone.timer = 0.5;
                        break;
                    case 'retract':
                        zone.state = 'hidden';
                        zone.timer = 1.5;
                        if (isWallSpike) {
                            for (const sg of zone.sideGroups) sg.mesh.position.x = sg.hiddenPos;
                        } else {
                            const fy = zone.floorY ?? 0;
                            for (const g of zone.meshes) g.position.y = fy - 3.0; // Esconde abaixo do chão
                        }
                        break;
                }
            }

            // Animação contínua de aviso e retração
            if (isWallSpike) {
                if (zone.state === 'warning') {
                    // Tremor horizontal suave antes de disparar
                    for (const sg of zone.sideGroups) {
                        sg.mesh.position.x = sg.hiddenPos + (Math.random() * 0.15);
                    }
                } else if (zone.state === 'retract') {
                    // Retração suave de volta à parede
                    for (const sg of zone.sideGroups) {
                        const dir = sg.thrustPos > sg.hiddenPos ? -1 : 1;
                        sg.mesh.position.x += dir * 7.0 * delta;
                        if (dir < 0 && sg.mesh.position.x < sg.hiddenPos) sg.mesh.position.x = sg.hiddenPos;
                        if (dir > 0 && sg.mesh.position.x > sg.hiddenPos) sg.mesh.position.x = sg.hiddenPos;
                    }
                }
            } else {
                const fy = zone.floorY ?? 0;
                if (zone.state === 'warning') {
                    for (const g of zone.meshes) {
                        g.position.y = (fy - 3.0) + (Math.random() * 0.2); // Tremor suave debaixo do chão
                    }
                } else if (zone.state === 'retract') {
                    for (const g of zone.meshes) {
                        g.position.y -= 6.0 * delta;
                        if (g.position.y < fy - 3.0) g.position.y = fy - 3.0;
                    }
                }
            }
        }

        // 2. Dano (apenas no chão, se estiver em 'thrust' ou for estática)
        // Verificar também Y: jogador deve estar perto do floorY da zona (não numa plataforma acima)
        if (jogoIniciado && isLocked && estaNoChao && spikeDamageCooldown <= 0) {
            const isThrusting = !zone.state || zone.state === 'thrust';
            const floorThreshold = (zone.floorY ?? 0) + 4.0; // câmara a ~1.7u do chão + margem de salto
            if (isThrusting && py < floorThreshold &&
                px > zone.minX && px < zone.maxX && pz > zone.minZ && pz < zone.maxZ) {
                levarDano(150);
                spikeDamageCooldown = 1.0;
            }
        }
    }

    // --- DEATHMATCH MANAGER UPDATE ---
    if (jogoIniciado && isLocked && salaAtual === 4 && deathmatchManager) {
        deathmatchManager.update(delta);
    }


    // --- ENEMY AI ---
    if (jogoIniciado && isLocked) {
        // Deathmatch enemies — actualizados pelo DeathmatchManager array
        if (salaAtual === 4 && deathmatchManager) {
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
                    const dir = new THREE.Vector3().subVectors(target, origin).normalize();

                    // ObjectPool: reutilizar fireball
                    const fireball = _fireballPool.get();
                    fireball.position.copy(origin);
                    fireball.visible = true;

                    combat.projeteis.push({
                        mesh: fireball,
                        velocity: dir.multiplyScalar(12),
                        lifetime: 5.0,
                        type: 'enemy_fireball',
                        damage: result.damage,
                        _pool: _fireballPool,
                    });
                }
            }
        }

        for (const inimigo of inimigos) {
            if ((inimigo?.container?.userData?.level ?? salaAtual) !== salaAtual) continue;
            // Passar pathGrid ao inimigo para que possa usar A* se disponível
            const result = inimigo.update(delta, camara.position, colliderBoxes, inimigos, pathGrid);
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

                // ── ObjectPool: reutilizar fireball em vez de criar novo Mesh ──
                const fireball = _fireballPool.get();
                fireball.position.copy(origin);
                fireball.visible = true;

                combat.projeteis.push({
                    mesh: fireball,
                    velocity: dir.multiplyScalar(12),
                    lifetime: 5.0,
                    type: 'enemy_fireball',
                    damage: result.damage,
                    _pool: _fireballPool,  // referência para release no impacto
                });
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
        // Fase 1 — Abertura automática da porta:
        //   Só abre quando o jogador está no 2º andar (y > 6) e a menos de 7 u da porta.
        //   Não mostra nenhuma mensagem nem inicia timers — apenas abre a porta para o jogador passar.
        if (bossDoorRef && !bossDoorRef.userData.isOpen && !bossDoorRef.userData.locked && camara.position.y > 6) {
            bossDoorRef.getWorldPosition(_tmpVec3A);
            if (camara.position.distanceTo(_tmpVec3A) < 7) {
                bossDoorRef.userData.isOpen = true;
                // Sem timer de fecho automático aqui — a porta fecha apenas quando o jogador
                // entrar na arena (Fase 3), evitando que feche com o jogador ainda no corredor.
            }
        }

        // Fase 2 — Timer de fecho pós-entrada na arena (arrancado pela Fase 3):
        //   Após o boss ser ativado, a porta fecha 2.5 s depois para não fechar de imediato
        //   na cara do jogador assim que entra na arena.
        if (bossArenaClosingTimer > 0) {
            bossArenaClosingTimer -= delta;
            if (bossArenaClosingTimer <= 0) {
                if (bossDoorRef) { bossDoorRef.userData.isOpen = false; bossDoorRef.userData.locked = true; }
                bossArenaClosingTimer = -1;
            }
        }

        // Fase 3 — Ativação do boss quando o jogador entra na arena:
        //   Só aqui se mostra a mensagem "PREPARE-TE" e se inicia o timer de fecho da porta.
        //   A verificação de bossArenaMessageShown garante que só acontece uma vez.
        if (!boss.isActive && !bossArenaMessageShown) {
            const arenaCenter = bossDoorRef?.userData.arenaCenter;
            if (arenaCenter && camara.position.distanceTo(arenaCenter) < 18) {
                bossArenaMessageShown = true;
                boss.isActive = true;
                boss.container.visible = true;
                if (bossSpawnPos) {
                    boss.arenaBounds = {
                        minX: bossSpawnPos.x - 25, maxX: bossSpawnPos.x + 25,
                        minZ: bossSpawnPos.z - 25, maxZ: bossSpawnPos.z + 25,
                    };
                }
                // Fechar a porta 2.5 s após o jogador entrar (não de imediato)
                bossArenaClosingTimer = 2.5;
                showBossMessage('⚠ PREPARE-TE — NÃO HÁ SAÍDA! ⚠', 3.5);
            }
        }

        const bossResult = boss.update(delta, camara.position, colliderBoxes);
        if (bossResult) {
            if (bossResult.type === 'melee') {
                // Shockwave melee do boss — onda circular completa (360°), raio 6.5 u.
                // O boss faz um swing da espada em roda, logo qualquer jogador dentro
                // do raio é atingido independentemente da direção — sem sector check.
                const swRaio = 6.5;

                // VFX: anel no chão que expande com o sistema de explosões
                const swGeom = new THREE.RingGeometry(0.2, swRaio, 40);
                const swMat = new THREE.MeshBasicMaterial({ color: 0xff4400, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
                const sw = new THREE.Mesh(swGeom, swMat);
                sw.rotation.x = -Math.PI / 2;
                sw.position.set(boss.container.position.x, boss.floorY + 0.12, boss.container.position.z);
                cena.add(sw);
                combat.explosioes.push({ mesh: sw, scale: 0.1, maxScale: 1.0, lifetime: 0.5, totalLifetime: 0.5 });

                // Dano: distância XZ ao boss ≤ swRaio — sem verificação de ângulo
                const distPlayerBoss = Math.hypot(
                    camara.position.x - boss.container.position.x,
                    camara.position.z - boss.container.position.z
                );
                if (distPlayerBoss <= swRaio) levarDano(bossResult.damage);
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
                combat.projeteis.push({ mesh: fb, velocity: dir.multiplyScalar(14), lifetime: 4.0, type: 'enemy_fireball', damage: bossResult.damage });
            }
        }
    } else if (jogoIniciado && boss) {
        boss.update(delta, camara.position, colliderBoxes);
    }

    // ─ Robot do nível 2 — porta + ativação (espelho da bossDoor do nível 1) ─────────
    if (jogoIniciado && isLocked && bossRobot && bossRobot.state !== 'DEAD') {
        // Fase 1 — Porta abre quando jogador sobe as escadas e está a <7u
        // (y > 8 garante que o jogador já está ao nível do boss room, não nas escadas abaixo)
        if (bossRobotDoorRef && !bossRobotDoorRef.userData.isOpen && !bossRobotDoorRef.userData.locked && camara.position.y > 8) {
            bossRobotDoorRef.getWorldPosition(_tmpVec3A);
            if (camara.position.distanceTo(_tmpVec3A) < 7) {
                bossRobotDoorRef.userData.isOpen = true;
            }
        }

        // Fase 2 — Timer de fecho da porta (arrancado pela fase 3)
        if (bossRobotArenaClosingTimer > 0) {
            bossRobotArenaClosingTimer -= delta;
            if (bossRobotArenaClosingTimer <= 0) {
                if (bossRobotDoorRef) { bossRobotDoorRef.userData.isOpen = false; bossRobotDoorRef.userData.locked = true; }
                bossRobotArenaClosingTimer = -1;
            }
        }

        // Fase 3 — Ativar robot quando o jogador entra na arena (dist ao centro < 25u)
        if (!bossRobot.isActive && !bossRobotArenaMessageShown) {
            const arenaCenter = bossRobotDoorRef?.userData.arenaCenter;
            if (arenaCenter && camara.position.distanceTo(arenaCenter) < 25) {
                bossRobotArenaMessageShown = true;
                bossRobot.isActive = true;
                bossRobot.container.visible = true;
                bossRobot.arenaBounds = layout?.bossRobotArenaBounds ?? {
                    minX: bossRobotSpawnPos.x - 28, maxX: bossRobotSpawnPos.x + 28,
                    minZ: bossRobotSpawnPos.z - 10, maxZ: bossRobotSpawnPos.z + 50,
                };
                bossRobotArenaClosingTimer = 2.5;
                showBossMessage('⚠ CAPOTO ⚠', 3.5);
            }
        }
    }

    if (jogoIniciado && bossRobot) {
        const robotResult = bossRobot.update(delta, camara.position, colliderBoxes);
        if (robotResult) {
            if (robotResult === 'phase2') {
                const sx = bossRobot.container.position.x;
                const sz = bossRobot.container.position.z;
                const sy = bossRobot.floorY || 0;

                // Nascem no centro da sala (posição do boss ± offset pequeno) para não saírem da arena
                const robo1 = new StoneSentinel(sx - 4, sy, sz, cena, 1, 5.0);
                robo1.container.userData.level = salaAtual;
                inimigos.push(robo1);
                bossRobotPhase2Enemies.push(robo1);

                const robo2 = new StoneSentinel(sx + 4, sy, sz, cena, 1, 5.0);
                robo2.container.userData.level = salaAtual;
                inimigos.push(robo2);
                bossRobotPhase2Enemies.push(robo2);

                showBossMessage('⚠️ SISTEMAS CRÍTICOS: REFORÇOS ATIVADOS! ⚠️', 3.5);
            } else if (robotResult.type === 'melee') {
                // Soco do robot — onda de impacto pequena
                const punchRaio = 7.0;
                const punchGeom = new THREE.RingGeometry(0.2, punchRaio, 32);
                const punchMat = new THREE.MeshBasicMaterial({ color: 0xff6600, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
                const punchVfx = new THREE.Mesh(punchGeom, punchMat);
                punchVfx.rotation.x = -Math.PI / 2;
                punchVfx.position.set(bossRobot.container.position.x, bossRobot.floorY + 0.1, bossRobot.container.position.z);
                cena.add(punchVfx);
                combat.explosioes.push({ mesh: punchVfx, scale: 0.05, maxScale: 1.0, lifetime: 0.4, totalLifetime: 0.4 });

                // Dano: distância XZ ao robot ≤ punchRaio
                const distPlayerRobot = Math.hypot(
                    camara.position.x - bossRobot.container.position.x,
                    camara.position.z - bossRobot.container.position.z
                );
                if (distPlayerRobot <= punchRaio) levarDano(robotResult.damage);
            } else if (robotResult.type === 'projectile') {
                // Laser do robot — projétil vermelho
                // Calcular posição do canhão com base na rotação do robot (braço direito, mais alto e à frente)
                const cannonOffset = new THREE.Vector3(3.0, bossRobot.colliderOffsetY + 2.5, 4.0);
                cannonOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), bossRobot.container.rotation.y);
                
                const origin = new THREE.Vector3(
                    bossRobot.container.position.x + cannonOffset.x,
                    bossRobot.container.position.y + cannonOffset.y,
                    bossRobot.container.position.z + cannonOffset.z
                );
                const target = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                const dir = new THREE.Vector3().subVectors(target, origin).normalize();
                const geom = new THREE.OctahedronGeometry(0.4, 0);
                const mat = new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff0000, emissiveIntensity: 1.0 });
                const laser = new THREE.Mesh(geom, mat);
                laser.position.copy(origin);
                cena.add(laser);
                combat.projeteis.push({ mesh: laser, velocity: dir.multiplyScalar(35), lifetime: 4.0, type: 'robot_laser', damage: robotResult.damage });
            }
        }
    }

    // ─ Boss Gnome (Sala 5, Nível 3) — porta + ativação + update ────────────────
    if (jogoIniciado && isLocked && bossGnome && bossGnome.state !== 'DEAD' && !bossGnomeDefeated) {
        // Fase 1 — Abrir porta quando o jogador se aproxima (z < -350)
        if (bossGnomeDoorRef && !bossGnomeDoorRef.userData.isOpen && !bossGnomeDoorRef.userData.locked
            && camara.position.z < -350) {
            bossGnomeDoorRef.getWorldPosition(_tmpVec3A);
            if (camara.position.distanceTo(_tmpVec3A) < 10) {
                bossGnomeDoorRef.userData.isOpen = true;
            }
        }

        // Fase 2 — Timer de fecho automático da porta após o jogador entrar
        if (bossGnomeArenaClosingTimer > 0) {
            bossGnomeArenaClosingTimer -= delta;
            if (bossGnomeArenaClosingTimer <= 0) {
                if (bossGnomeDoorRef) {
                    bossGnomeDoorRef.userData.isOpen = false;
                    bossGnomeDoorRef.userData.locked = true;
                }
                bossGnomeArenaClosingTimer = -1;
            }
        }

        // Fase 3 — Ativar boss quando jogador entra na arena (z < -356)
        if (!bossGnome.isActive && !bossGnomeArenaMessageShown && camara.position.z < -356) {
            const arenaCenter = bossGnomeDoorRef?.userData.arenaCenter;
            if (arenaCenter && camara.position.distanceTo(arenaCenter) < 60) {
                bossGnomeArenaMessageShown = true;
                bossGnome.isActive = true;
                bossGnome.container.visible = true;
                bossGnome.arenaBounds = layout?.arenaBounds5 ?? {
                    minX: -46, maxX: 46, minZ: -452, maxZ: -357,
                };
                bossGnomeArenaClosingTimer = 2.5;
                showBossMessage('⚠ MENTIROSO ACORDA — SEM SAÍDA! ⚠', 3.5);
            }
        }
    }

    if (jogoIniciado && bossGnome) {
        const gnomeResult = bossGnome.update(delta, camara.position, colliderBoxes);

        if (gnomeResult === 'explode') {
            // ── Explosão de morte do Gnomo ────────────────────────────────────
            const ex = bossGnome.container.position;
            const expGeom = new THREE.SphereGeometry(1, 12, 12);
            const expMat  = new THREE.MeshBasicMaterial({ color: 0x44ff44, transparent: true, opacity: 0.9 });
            const expMesh = new THREE.Mesh(expGeom, expMat);
            expMesh.position.set(ex.x, ex.y + bossGnome.colliderOffsetY, ex.z);
            cena.add(expMesh);
            combat.explosioes.push({ mesh: expMesh, scale: 1.0, maxScale: 18.0, lifetime: 1.2, totalLifetime: 1.2 });

            // Anel de shockwave no chão
            const swGeom = new THREE.RingGeometry(0.5, 18, 48);
            const swMat  = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
            const sw = new THREE.Mesh(swGeom, swMat);
            sw.rotation.x = -Math.PI / 2;
            sw.position.set(ex.x, bossGnome.floorY + 0.15, ex.z);
            cena.add(sw);
            combat.explosioes.push({ mesh: sw, scale: 0.05, maxScale: 1.0, lifetime: 0.9, totalLifetime: 0.9 });

            // Dano de shockwave (raio 15u, 60 HP)
            const distExplosao = Math.hypot(
                camara.position.x - ex.x,
                camara.position.z - ex.z
            );
            if (distExplosao <= 15) levarDano(60);

            onBossGnomeDefeated();

        } else if (gnomeResult && typeof gnomeResult === 'object') {
            if (gnomeResult.type === 'melee') {
                // Hit melee do gnomo — anel de impacto verde
                const hitRaio = 14.0;
                const hGeom = new THREE.RingGeometry(0.2, hitRaio, 32);
                const hMat  = new THREE.MeshBasicMaterial({ color: 0x22cc22, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
                const hVfx  = new THREE.Mesh(hGeom, hMat);
                hVfx.rotation.x = -Math.PI / 2;
                hVfx.position.set(bossGnome.container.position.x, bossGnome.floorY + 0.1, bossGnome.container.position.z);
                cena.add(hVfx);
                combat.explosioes.push({ mesh: hVfx, scale: 0.05, maxScale: 1.0, lifetime: 0.4, totalLifetime: 0.4 });

                const distMelee = Math.hypot(
                    camara.position.x - bossGnome.container.position.x,
                    camara.position.z - bossGnome.container.position.z
                );
                if (distMelee <= hitRaio) levarDano(gnomeResult.damage);

            } else if (gnomeResult.type === 'projectile') {
                // Projétil curse do gnomo — orbe verde mágico
                const pOrigin = new THREE.Vector3(
                    bossGnome.container.position.x,
                    bossGnome.container.position.y + bossGnome.colliderOffsetY + 0.5,
                    bossGnome.container.position.z
                );
                const pTarget = new THREE.Vector3(camara.position.x, camara.position.y - 0.5, camara.position.z);
                const pDir = new THREE.Vector3().subVectors(pTarget, pOrigin).normalize();
                // Ligeiro spread aleatório para tornar mais interessante
                pDir.x += (Math.random() - 0.5) * 0.12;
                pDir.y += (Math.random() - 0.5) * 0.06;
                pDir.z += (Math.random() - 0.5) * 0.12;
                pDir.normalize();

                const orbGeom = new THREE.DodecahedronGeometry(0.45, 0);
                const orbMat  = new THREE.MeshStandardMaterial({ color: 0x00ff66, emissive: 0x00cc44, emissiveIntensity: 1.5 });
                const orb = new THREE.Mesh(orbGeom, orbMat);
                orb.position.copy(pOrigin);
                cena.add(orb);
                combat.projeteis.push({ mesh: orb, velocity: pDir.multiplyScalar(18), lifetime: 4.0, type: 'enemy_fireball', damage: gnomeResult.damage });

            } else if (gnomeResult.type === 'beam') {
                // ── Raio especial (único, fase 2) — linha larga e rápida ────────
                // O boss aponta para onde o jogador ESTAVA no momento do disparo.
                // O jogador tem ~0.3 s para se desviar (o raio é visual mas aplica dano imediato).
                const bOrigin = new THREE.Vector3(
                    bossGnome.container.position.x,
                    bossGnome.container.position.y + bossGnome.colliderOffsetY + 1.0,
                    bossGnome.container.position.z
                );
                const bDir = gnomeResult.dir;

                // VFX: cilindro longo orientado na direção do raio
                const beamLength = 80;
                const beam = new THREE.Mesh(gnomeBeamGeom, gnomeBeamMat);
                // Posicionar o cilindro ao longo da direção
                const beamCenter = bOrigin.clone().add(bDir.clone().multiplyScalar(beamLength / 2));
                beam.position.copy(beamCenter);
                // Rodar o cilindro para alinhar com bDir (Three.js cilindros são ao longo Y)
                beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bDir);
                cena.add(beam);
                combat.explosioes.push({ mesh: beam, scale: 1.0, maxScale: 1.0, lifetime: 0.55, totalLifetime: 0.55 });

                // Flash ambiental verde (sem re-compilação usando luz global pré-criada)
                gnomeFlashLight.position.copy(bOrigin);
                gnomeFlashLight.intensity = 6;
                setTimeout(() => { gnomeFlashLight.intensity = 0; }, 400);

                // Dano: raio (raycast) ao longo de bDir — aplica dano se o jogador está na linha
                const beamRay = new THREE.Ray(bOrigin, bDir);
                const playerSphere = new THREE.Sphere(camara.position.clone(), 1.2);
                if (beamRay.intersectsSphere(playerSphere)) {
                    levarDano(gnomeResult.damage);
                }
            }
        }
    }

    // Boss HP bar — mostra o boss ativo (nível 1 = O ENTERRADO, nível 2 = ROBOT ASSASSINO, nível 3 = GNOMO VERDE)
    if (boss && boss.isActive && boss.state !== 'DEAD') {
        updateBossHpBar(boss.health, boss.maxHealth, boss.isActive, false, 'O ENTERRADO');
    } else if (bossRobot && bossRobot.isActive && bossRobot.state !== 'DEAD') {
        updateBossHpBar(bossRobot.health, bossRobot.maxHealth, bossRobot.isActive, false, 'O CAPOTO');
    } else if (bossGnome && bossGnome.isActive && bossGnome.state !== 'DEAD') {
        updateBossHpBar(bossGnome.health, bossGnome.maxHealth, bossGnome.isActive, false, 'O MENTIROSO');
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

        // Fog of War — gerido pelo fowSystem (reveal/syncTexture/followPlayer no game loop acima)
    }

    // --- SOMBRAS — luz direcional segue a câmara para manter boa resolução ---
    // O frustum pequeno (±25 unidades) centra-se no jogador → sombras nítidas perto
    luzDirecional.position.set(
        camara.position.x + 10,
        camara.position.y + 20,
        camara.position.z +  5
    );
    luzDirecional.target.position.set(
        camara.position.x,
        camara.position.y,
        camara.position.z
    );
    luzDirecional.target.updateMatrixWorld();

    // --- MAIN RENDER ---
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    renderer.render(cena, camaraAtiva);

    // --- WEAPON RENDER (cena separada, FOV fixo 75°) ---
    // Renderizado após a cena principal com autoClear=false para preservar a imagem.
    // clearDepth garante que a arma aparece sempre à frente da geometria do mundo.
    // Só renderiza quando a câmara activa é a câmara de jogo (não o mapa overhead).
    if (jogoIniciado && camaraAtiva === camara && wm.modeloCamera) {
        weaponCamera.quaternion.copy(camara.quaternion);
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(weaponScene, weaponCamera);
        renderer.autoClear = true;
    }

    // --- MINIMAP RENDER (canto superior direito) ---
    // O minimap é renderizado na mesma canvas do renderer principal usando scissor/viewport.
    // Antes de renderizar, desativamos a neblina e aumentamos a luz ambiente para que
    // o minimap fique sempre iluminado (independentemente das configurações de cena).
    // Após o render, restauramos os valores para a câmara principal.
    if (jogoIniciado) {
        const mmSize = 180;
        const mmX = window.innerWidth - mmSize - 16;
        const mmY = 16;

        // Guardar estado de iluminação/neblina da cena principal
        const fogAntes = cena.fog;
        const ambAntes = luzAmbiente.intensity;
        cena.fog = null;  // sem neblina no minimap — toda a área visível
        luzAmbiente.intensity = 1.5;   // iluminação plena para boa leitura

        // Render do minimap em sub-janela (scissor = área de clip, viewport = área de desenho)
        renderer.setScissorTest(true);
        renderer.setScissor(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.setViewport(mmX, window.innerHeight - mmY - mmSize, mmSize, mmSize);
        renderer.render(cena, camaraOrtografica);
        renderer.setScissorTest(false);

        // Restaurar estado para o próximo frame da câmara principal
        cena.fog = fogAntes;
        luzAmbiente.intensity = ambAntes;
        renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    }
}

loop();
