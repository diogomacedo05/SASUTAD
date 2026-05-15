/**
 * deathmatch.js — Sistema de waves para o modo Deathmatch de SASUTAD.
 *
 * Exporta DeathmatchManager, responsável por:
 *  - Gerir waves de inimigos (spawn, fila, remoção ao morrer).
 *  - Manter contagem de score e número de wave.
 *  - Criar e atualizar o HUD de wave/score/inimigos.
 *  - Apresentar countdown entre waves.
 *
 * Não importa de app.js — evita dependências circulares.
 * O modelo GLB do grunt é passado via construtor e aplicado em cada spawn.
 */

import * as THREE from 'three';
import { Enemy } from './enemy.js';

// 8 pontos fixos nas bordas da arena (±20 em X ou Z)
const SPAWN_POINTS = [
    new THREE.Vector3( 20, 0,   0),
    new THREE.Vector3(-20, 0,   0),
    new THREE.Vector3(  0, 0,  20),
    new THREE.Vector3(  0, 0, -20),
    new THREE.Vector3( 20, 0,  20),
    new THREE.Vector3(-20, 0,  20),
    new THREE.Vector3( 20, 0, -20),
    new THREE.Vector3(-20, 0, -20),
];

const MAX_ALIVE      = 8;    // máximo de inimigos vivos em simultâneo
const BASE_SPEED     = 3.5;  // velocidade base dos inimigos
const BETWEEN_WAVES  = 4;    // segundos de pausa entre waves

export class DeathmatchManager {
    /**
     * @param {THREE.Scene} scene       - cena Three.js ativa
     * @param {Array}       colliders   - array de colliders do mapa (referência viva)
     * @param {object|null} gruntGLTF   - GLTF pré-carregado do mutant_grunt (pode ser null)
     */
    constructor(scene, colliders, gruntGLTF) {
        this._scene     = scene;
        this._colliders = colliders;
        this._gruntGLTF = gruntGLTF;  // pode ser null se o load ainda não terminou

        this._enemies      = [];   // inimigos atualmente vivos/a morrer na cena
        this._spawnQueue   = 0;    // inimigos desta wave ainda por spawnar
        this._wave         = 0;
        this._score        = 0;
        this._active       = false;

        this._betweenTimer = 0;    // countdown entre waves (0 = não está em pausa)
        this._inBetween    = false;

        this._spawnIndex   = 0;    // rotação dos pontos de spawn

        this._buildHUD();
        this._buildCountdownDiv();
    }

    // ----------------------------------------------------------------
    // PUBLIC API
    // ----------------------------------------------------------------

    /** Inicia (ou reinicia) o modo deathmatch. */
    start() {
        this._clearEnemies();
        this._wave    = 0;
        this._score   = 0;
        this._active  = true;
        this._inBetween = false;
        this._hudDiv.style.display = 'block';
        this._startNextWave();
    }

    /**
     * Deve ser chamado a cada frame.
     * @param {number} delta - tempo em segundos desde o frame anterior
     */
    update(delta) {
        if (!this._active) return;

        // --- Countdown entre waves ---
        if (this._inBetween) {
            this._betweenTimer -= delta;
            const secs = Math.ceil(this._betweenTimer);
            this._countdownDiv.textContent = `PRÓXIMA WAVE EM ${secs}…`;
            if (this._betweenTimer <= 0) {
                this._inBetween = false;
                this._countdownDiv.style.display = 'none';
                this._startNextWave();
            }
            return;
        }

        // --- Remover inimigos mortos cujo timer expirou + incrementar score ---
        for (let i = this._enemies.length - 1; i >= 0; i--) {
            const e = this._enemies[i];
            if (e.state === 'DEAD' && e.deathTimer !== undefined && e.deathTimer <= 0) {
                this._scene.remove(e.container);
                this._enemies.splice(i, 1);
                this._score++;
                this._updateHUD();
            }
        }

        // --- Spawnar da fila se ainda há espaço ---
        const alive = this._enemies.filter(e => e.state !== 'DEAD').length;
        if (this._spawnQueue > 0 && alive < MAX_ALIVE) {
            const toSpawn = Math.min(this._spawnQueue, MAX_ALIVE - alive);
            for (let i = 0; i < toSpawn; i++) {
                this._spawnEnemy();
            }
            this._spawnQueue -= toSpawn;
            this._updateHUD();
        }

        // --- Verificar conclusão da wave ---
        if (this._spawnQueue === 0 && this._enemies.length === 0 && !this._inBetween) {
            this._beginBetweenWaves();
        }

        this._updateHUD();
    }

    /** Para o manager e limpa tudo (chamado ao sair do deathmatch). */
    stop() {
        this._active = false;
        this._clearEnemies();
        // Remove do DOM completamente para evitar leaks ao trocar de mapa
        if (this._hudDiv)       { this._hudDiv.remove();       this._hudDiv       = null; }
        if (this._countdownDiv) { this._countdownDiv.remove(); this._countdownDiv = null; }
        this._inBetween  = false;
        this._wave       = 0;
        this._score      = 0;
        this._spawnQueue = 0;
    }

    /** Array vivo de inimigos — passado ao combat e à deteção de colisão. */
    get enemies()   { return this._enemies; }
    get wave()      { return this._wave; }
    get score()     { return this._score; }
    get isActive()  { return this._active; }

    // ----------------------------------------------------------------
    // INTERNAL
    // ----------------------------------------------------------------

    _startNextWave() {
        this._wave++;
        const total = 3 + this._wave * 2;   // wave 1→5, wave 2→7, …
        this._spawnQueue = total;
        this._waveTotal  = total;
        this._updateHUD();
    }

    _beginBetweenWaves() {
        this._inBetween    = true;
        this._betweenTimer = BETWEEN_WAVES;
        this._countdownDiv.style.display = 'block';
        this._countdownDiv.textContent   = `PRÓXIMA WAVE EM ${BETWEEN_WAVES}…`;
    }

    _spawnEnemy() {
        const pt      = SPAWN_POINTS[this._spawnIndex % SPAWN_POINTS.length];
        this._spawnIndex++;

        const aiType  = ((this._wave - 1) % 3) + 1;           // roda 1→2→3→1…
        const speed   = BASE_SPEED * Math.pow(1.05, this._wave - 1); // +5%/wave

        const enemy   = new Enemy(pt.x, pt.y, pt.z, this._scene, aiType, speed);
        // Inimigos do deathmatch não têm "level" — usamos salaAtual=3 em app.js
        // para filtrar; aqui deixamos level indefinido (colideComMundo usa salaAtual por default)
        enemy.container.userData.isDeathmatch = true;

        if (this._gruntGLTF) enemy.setModel(this._gruntGLTF);

        this._enemies.push(enemy);
    }

    _clearEnemies() {
        for (const e of this._enemies) {
            this._scene.remove(e.container);
        }
        this._enemies.length = 0;
        this._spawnQueue = 0;
    }

    // ----------------------------------------------------------------
    // HUD
    // ----------------------------------------------------------------

    _buildHUD() {
        this._hudDiv = document.createElement('div');
        this._hudDiv.style.cssText = `
            position: absolute;
            top: 20px;
            right: 20px;
            z-index: 50;
            display: none;
            pointer-events: none;
            font-family: 'Courier New', monospace;
            font-size: 16px;
            font-weight: bold;
            color: #3399ff;
            text-shadow: 0 0 8px #3399ff, 0 0 16px #0044aa;
            text-align: right;
            line-height: 1.6;
            letter-spacing: 2px;
            background: rgba(0,0,0,0.55);
            padding: 8px 14px;
            border: 1px solid #3399ff55;
            border-radius: 4px;
        `;
        // Título fixo que identifica o modo
        this._modeLabel    = document.createElement('div');
        this._modeLabel.style.cssText = 'font-size: 11px; letter-spacing: 3px; opacity: 0.75; margin-bottom: 2px;';
        this._modeLabel.textContent   = '— DEATHMATCH —';

        this._waveLabel    = document.createElement('div');
        this._scoreLabel   = document.createElement('div');
        this._enemiesLabel = document.createElement('div');

        this._hudDiv.appendChild(this._modeLabel);
        this._hudDiv.appendChild(this._waveLabel);
        this._hudDiv.appendChild(this._scoreLabel);
        this._hudDiv.appendChild(this._enemiesLabel);
        document.body.appendChild(this._hudDiv);
    }

    _buildCountdownDiv() {
        this._countdownDiv = document.createElement('div');
        this._countdownDiv.style.cssText = `
            position: absolute;
            top: 28%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-family: 'Courier New', monospace;
            font-size: 30px;
            font-weight: bold;
            color: #ff8800;
            text-align: center;
            text-shadow: 0 0 20px #ff8800, 0 0 40px #aa4400;
            display: none;
            pointer-events: none;
            letter-spacing: 4px;
            z-index: 60;
        `;
        document.body.appendChild(this._countdownDiv);
    }

    _updateHUD() {
        const alive   = this._enemies.filter(e => e.state !== 'DEAD').length;
        const spawned = (this._waveTotal ?? 0) - this._spawnQueue;
        const total   = this._waveTotal ?? 0;

        this._waveLabel.textContent    = `WAVE ${this._wave}`;
        this._scoreLabel.textContent   = `SCORE: ${this._score}`;
        this._enemiesLabel.textContent = `ENEMIES: ${alive}/${total}`;
    }

    /** Permite actualizar o modelo GLTF depois de o load terminar. */
    setModel(gltf) {
        this._gruntGLTF = gltf;
        for (const e of this._enemies) e.setModel(gltf);
    }
}
