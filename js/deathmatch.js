/**
 * deathmatch.js — Sistema de waves para o modo Deathmatch de SASUTAD.
 *
 * Waves:
 *   - Waves normais: mix crescente de aiType 1 (melee), 2 (ranged), 3 (sniper).
 *   - Waves de boss (múltiplos de 5): spawn de 1 "elite" com HP×3 + velocidade×1.4
 *     mais 4 grunts normais como suporte.
 *   - MAX_ALIVE aumenta 1 por cada 3 waves (cap: 14).
 *   - Velocidade base cresce +7%/wave.
 *
 * HUD: wave | score | enemies restantes.
 * Countdown azul entre waves; anúncio vermelho nas waves de boss.
 */

import * as THREE from 'three';
import { Enemy } from './enemies/enemy.js';

// Pontos de spawn nas bordas da arena ampliada (80×80 → spawns a ±30u do centro)
const SPAWN_POINTS = [
    new THREE.Vector3( 30, 0,   0),
    new THREE.Vector3(-30, 0,   0),
    new THREE.Vector3(  0, 0,  30),
    new THREE.Vector3(  0, 0, -30),
    new THREE.Vector3( 28, 0,  28),
    new THREE.Vector3(-28, 0,  28),
    new THREE.Vector3( 28, 0, -28),
    new THREE.Vector3(-28, 0, -28),
    new THREE.Vector3( 30, 0,  15),
    new THREE.Vector3(-30, 0, -15),
    new THREE.Vector3( 15, 0,  30),
    new THREE.Vector3(-15, 0, -30),
];

const BASE_SPEED     = 3.5;
const BETWEEN_WAVES  = 5;   // segundos entre waves (ligeiramente mais para o jogador respirar)
const BOSS_WAVE_INTERVAL = 5; // cada N waves é uma wave de boss

/** Retorna { total, isBoss } para a wave dada. */
function waveConfig(wave) {
    const isBoss = (wave % BOSS_WAVE_INTERVAL) === 0;
    // Ondas normais crescem: 4 + wave*2; boss wave: 5 normais + 1 elite
    const total  = isBoss ? 6 : 4 + wave * 2;
    return { total, isBoss };
}

/** Retorna aiType baseado na wave e no índice do inimigo no spawn. */
function pickAiType(wave, idx, isBossWave) {
    if (isBossWave && idx === 0) return 1; // elite sempre melee para intimidar
    // Mix completo desde a wave 1: melee (1), flanker (2), sniper (3) em rotação
    return (idx % 3) + 1;
}

export class DeathmatchManager {
    /**
     * @param {THREE.Scene} scene
     * @param {Array}       colliders
     * @param {object|null} gruntGLTF
     */
    constructor(scene, colliders, gruntGLTF) {
        this._scene     = scene;
        this._colliders = colliders;
        this._gruntGLTF = gruntGLTF;

        this._enemies      = [];
        this._spawnQueue   = [];   // array de { aiType, isElite }
        this._wave         = 0;
        this._score        = 0;
        this._active       = false;

        this._betweenTimer = 0;
        this._inBetween    = false;
        this._isBossWave   = false;

        this._spawnIndex   = 0;
        this._maxAlive     = 8;

        this._buildHUD();
        this._buildCountdownDiv();
        this._buildBossWarningDiv();
    }

    // ----------------------------------------------------------------
    // PUBLIC API
    // ----------------------------------------------------------------

    start() {
        this._clearEnemies();
        this._wave    = 0;
        this._score   = 0;
        this._active  = true;
        this._inBetween = false;
        this._hudDiv.style.display = 'block';
        this._startNextWave();
    }

    update(delta) {
        if (!this._active) return;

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

        // Remover mortos + score
        for (let i = this._enemies.length - 1; i >= 0; i--) {
            const e = this._enemies[i];
            if (e.state === 'DEAD' && e.deathTimer !== undefined && e.deathTimer <= 0) {
                this._scene.remove(e.container);
                this._enemies.splice(i, 1);
                this._score++;
                this._updateHUD();
            }
        }

        // Spawnar da fila
        const alive = this._enemies.filter(e => e.state !== 'DEAD').length;
        const maxNow = Math.min(8 + Math.floor(this._wave / 3), 14);
        if (this._spawnQueue.length > 0 && alive < maxNow) {
            const toSpawn = Math.min(this._spawnQueue.length, maxNow - alive);
            for (let i = 0; i < toSpawn; i++) {
                const cfg = this._spawnQueue.shift();
                this._spawnEnemy(cfg.aiType, cfg.isElite);
            }
            this._updateHUD();
        }

        // Wave completa?
        if (this._spawnQueue.length === 0 && this._enemies.length === 0 && !this._inBetween) {
            this._beginBetweenWaves();
        }

        this._updateHUD();
    }

    stop() {
        this._active = false;
        this._clearEnemies();
        if (this._hudDiv)       { this._hudDiv.remove();           this._hudDiv           = null; }
        if (this._countdownDiv) { this._countdownDiv.remove();     this._countdownDiv     = null; }
        if (this._bossWarning)  { this._bossWarning.remove();      this._bossWarning      = null; }
        this._inBetween  = false;
        this._wave       = 0;
        this._score      = 0;
        this._spawnQueue = [];
    }

    /**
     * Mata todos os inimigos da wave actual e força o início da contagem para a próxima wave.
     * Usado pelo botão "Matar Todos" no painel de administração.
     */
    killAllEnemies() {
        if (!this._active || this._inBetween) return;

        // Matar todos os inimigos ainda na cena e remover imediatamente
        for (const e of this._enemies) {
            if (e.state !== 'DEAD') e.takeDamage(99999);
            this._scene.remove(e.container);
        }
        this._enemies.length = 0;
        this._spawnQueue     = [];

        // Iniciar contagem para a próxima wave
        this._beginBetweenWaves();
    }

    get enemies()   { return this._enemies; }
    get wave()      { return this._wave; }
    get score()     { return this._score; }
    get isActive()  { return this._active; }

    // ----------------------------------------------------------------
    // INTERNAL
    // ----------------------------------------------------------------

    _startNextWave() {
        this._wave++;
        const { total, isBoss } = waveConfig(this._wave);
        this._isBossWave = isBoss;
        this._waveTotal  = total;

        // Construir fila: nas boss waves o idx=0 é o elite
        this._spawnQueue = [];
        for (let i = 0; i < total; i++) {
            const isElite = isBoss && i === 0;
            this._spawnQueue.push({ aiType: pickAiType(this._wave, i, isBoss), isElite });
        }

        if (isBoss) {
            this._showBossWarning();
        }
        this._updateHUD();
    }

    _beginBetweenWaves() {
        this._inBetween    = true;
        this._betweenTimer = BETWEEN_WAVES;
        this._countdownDiv.style.display = 'block';
        this._countdownDiv.textContent   = `PRÓXIMA WAVE EM ${BETWEEN_WAVES}…`;
        // Notificar app.js para spawnar caixas destruíveis
        if (typeof this._onWaveComplete === 'function') this._onWaveComplete();
    }

    _spawnEnemy(aiType, isElite = false) {
        const pt = SPAWN_POINTS[this._spawnIndex % SPAWN_POINTS.length];
        this._spawnIndex++;

        // Velocidade escalonada por wave (+7% por wave, cap ×3)
        const speedMult  = Math.min(Math.pow(1.07, this._wave - 1), 3.0);
        const speed      = BASE_SPEED * speedMult * (isElite ? 1.4 : 1.0);

        const enemy = new Enemy(pt.x, pt.y, pt.z, this._scene, aiType, speed);
        enemy.container.userData.isDeathmatch = true;

        // Deathmatch: aggro cobre toda a arena (80u) e inimigos começam a perseguir de imediato
        enemy.aggroRange = 60;
        enemy.state = 'CHASE';

        if (isElite) {
            // Elite escala com a wave: wave < 10 → mini-boss, wave ≥ 10 → mega-boss
            const isMega = this._wave >= 10;
            enemy.health  = isMega ? 600 : 300;
            enemy.damage  = isMega ? 30  : 20;
            enemy.container.scale.setScalar(isMega ? 2.0 : 1.5);
            enemy.container.userData.isElite = true;
            enemy.container.userData.isMega  = isMega;
        }

        if (this._gruntGLTF) enemy.setModel(this._gruntGLTF);

        // setModel() calcula a hitbox do modelo base (escala 1.4).
        // Para elites, o container está escalado 1.5× ou 2×, mas a hitbox fica
        // com o tamanho de um grunt normal — escalar manualmente para corresponder.
        if (isElite) {
            const eliteScale = this._wave >= 10 ? 2.0 : 1.5;
            enemy.colliderSphere.radius *= eliteScale;
            enemy.colliderOffsetY       *= eliteScale;
        }

        this._enemies.push(enemy);
    }

    _clearEnemies() {
        for (const e of this._enemies) this._scene.remove(e.container);
        this._enemies.length = 0;
        this._spawnQueue = [];
    }

    // ----------------------------------------------------------------
    // HUD
    // ----------------------------------------------------------------

    _buildHUD() {
        this._hudDiv = document.createElement('div');
        this._hudDiv.style.cssText = `
            position: absolute; top: 20px; left: 20px; z-index: 50;
            display: none; pointer-events: none;
            font-family: 'Courier New', monospace; font-size: 16px; font-weight: bold;
            color: #3399ff; text-shadow: 0 0 8px #3399ff, 0 0 16px #0044aa;
            text-align: left; line-height: 1.6; letter-spacing: 2px;
            background: rgba(0,0,0,0.55); padding: 8px 14px;
            border: 1px solid #3399ff55; border-radius: 4px;
        `;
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
            position: absolute; top: 28%; left: 50%; transform: translate(-50%,-50%);
            font-family: 'Courier New', monospace; font-size: 30px; font-weight: bold;
            color: #ff8800; text-align: center;
            text-shadow: 0 0 20px #ff8800, 0 0 40px #aa4400;
            display: none; pointer-events: none; letter-spacing: 4px; z-index: 60;
        `;
        document.body.appendChild(this._countdownDiv);
    }

    _buildBossWarningDiv() {
        this._bossWarning = document.createElement('div');
        this._bossWarning.style.cssText = `
            position: absolute; top: 20%; left: 50%; transform: translate(-50%,-50%);
            font-family: 'Courier New', monospace; font-size: 36px; font-weight: bold;
            color: #ff0000; text-align: center;
            text-shadow: 0 0 24px #ff0000, 0 0 50px #880000;
            display: none; pointer-events: none; letter-spacing: 6px; z-index: 65;
        `;
        document.body.appendChild(this._bossWarning);
    }

    _showBossWarning() {
        const isMega = this._wave >= 10;
        this._bossWarning.textContent = isMega
            ? `💀 WAVE ${this._wave} — MEGA-BOSS 💀`
            : `⚠ WAVE ${this._wave} — ELITE ⚠`;
        this._bossWarning.style.display = 'block';
        setTimeout(() => {
            if (this._bossWarning) this._bossWarning.style.display = 'none';
        }, 3500);
    }

    _updateHUD() {
        if (!this._hudDiv) return;
        const alive   = this._enemies.filter(e => e.state !== 'DEAD').length;
        const queued  = this._spawnQueue.length;
        const total   = this._waveTotal ?? 0;
        const done    = total - queued - alive;

        const isMega  = this._isBossWave && this._wave >= 10;
        const waveLbl = this._isBossWave
            ? `WAVE ${this._wave} ${isMega ? '💀 MEGA-BOSS' : '🔴 ELITE'}`
            : `WAVE ${this._wave}`;
        this._waveLabel.textContent    = waveLbl;
        this._scoreLabel.textContent   = `SCORE: ${this._score}`;
        this._enemiesLabel.textContent = `ENEMIES: ${alive + queued} / ${total}`;
    }

    setModel(gltf) {
        this._gruntGLTF = gltf;
        for (const e of this._enemies) e.setModel(gltf);
    }
}
