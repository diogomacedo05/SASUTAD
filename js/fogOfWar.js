/**
 * fogOfWar.js — Sistema de Fog of War persistente com stamps.
 *
 * Problema actual:
 *   O fog-of-war usa `destination-out` sobre o canvas a cada frame para revelar
 *   a área em volta do jogador. Quando a câmara se move para longe, a área
 *   revelada volta a ficar coberta (porque o fogPlane segue o jogador e o
 *   canvas é sempre revelado no centro).
 *
 * Solução:
 *   Manter um segundo canvas "visitado" (stampCanvas) que nunca é apagado.
 *   Cada frame, stamp a posição actual do jogador nesse canvas.
 *   Ao desenhar o fog, compositar: fogCanvas = negro com buracos onde stampCanvas
 *   tem pixels não-nulos → áreas já visitadas ficam sempre reveladas.
 *
 * Arquitectura:
 *   - stampCanvas: acumula áreas visitadas (pixels brancos = revelado)
 *   - fogCanvas:   o canvas final que vai para a THREE.Texture
 *                  = negro onde stampCanvas é preto, transparente onde é branco
 *
 * Coordenadas:
 *   O canvas cobre uma área de `worldSize × worldSize` unidades centrada
 *   em (worldCenterX, worldCenterZ). A conversão mundo→pixel é linear.
 *
 * Uso em app.js (substituição das chamadas inline de fog):
 *   import { FogOfWar } from './fogOfWar.js';
 *   const fow = new FogOfWar({ worldSize: 400, canvasSize: 1024, centerX: 0, centerZ: 0 });
 *   fow.attachToScene(cena, fogPlane); // usa o fogPlane já existente
 *
 *   // No loop — em vez do código inline de fog:
 *   fow.reveal(camara.position.x, camara.position.z, revealRadius);
 *   fow.syncTexture();         // actualiza fogTexture.needsUpdate
 *   fow.followPlayer(camara);  // move o fogPlane
 *
 *   // Ao mudar de mapa:
 *   fow.reset();
 */

import * as THREE from 'three';

export class FogOfWar {
    /**
     * @param {object}  opts
     * @param {number}  opts.worldSize     Largura/altura em unidades do mundo
     * @param {number}  opts.canvasSize    Resolução do canvas em píxeis
     * @param {number}  [opts.centerX=0]   Centro do mundo em X
     * @param {number}  [opts.centerZ=0]   Centro do mundo em Z
     * @param {number}  [opts.revealRadius=60]  Raio de revelação por frame (px)
     * @param {boolean} [opts.persistent=true]  Guardar pixels visitados
     */
    constructor({ worldSize, canvasSize, centerX = 0, centerZ = 0, revealRadius = 60, persistent = true }) {
        this.worldSize    = worldSize;
        this.canvasSize   = canvasSize;
        this.centerX      = centerX;
        this.centerZ      = centerZ;
        this.revealRadius = revealRadius;
        this.persistent   = persistent;

        // ── Canvas principal (fog visível) ────────────────────────────────────────
        this.fogCanvas = document.createElement('canvas');
        this.fogCanvas.width  = canvasSize;
        this.fogCanvas.height = canvasSize;
        this.fogCtx = this.fogCanvas.getContext('2d');

        // ── Canvas de stamps (área visitada — persistente) ────────────────────────
        this.stampCanvas = document.createElement('canvas');
        this.stampCanvas.width  = canvasSize;
        this.stampCanvas.height = canvasSize;
        this.stampCtx = this.stampCanvas.getContext('2d');

        this.reset();

        // ── THREE.Texture ─────────────────────────────────────────────────────────
        this.texture = new THREE.Texture(this.fogCanvas);
        this.texture.needsUpdate = true;

        /** @type {import('three').Mesh|null} fogPlane da cena */
        this.fogPlane = null;
        /** @type {import('three').Camera|null} câmara principal (para followPlayer) */
        this._lastPlayerX = 0;
        this._lastPlayerZ = 0;
    }

    // ── SETUP ─────────────────────────────────────────────────────────────────────

    /**
     * Liga este FogOfWar ao fogPlane existente na cena.
     * Substitui o material do plano pelo novo, com a nossa texture.
     * @param {import('three').Scene} cena
     * @param {import('three').Mesh}  fogPlane
     */
    attachToScene(cena, fogPlane) {
        this.fogPlane = fogPlane;
        if (fogPlane.material && this.texture) {
            fogPlane.material.map = this.texture;
            fogPlane.material.needsUpdate = true;
        }
    }

    // ── LOOP ──────────────────────────────────────────────────────────────────────

    /**
     * Revela a área em torno de (wx, wz) no canvas de stamps e actualiza o fogCanvas.
     * Deve ser chamado uma vez por frame enquanto o jogo está activo.
     * @param {number} wx  posição X do jogador no mundo
     * @param {number} wz  posição Z do jogador no mundo
     * @param {number} [radius]  raio de revelação (substitui o padrão)
     */
    /**
     * Actualiza os bounds do mundo para este FogOfWar (chamado ao mudar de mapa).
     * Reposiciona o fogPlane se estiver ligado.
     * @param {number} worldSize
     * @param {number} centerX
     * @param {number} centerZ
     */
    configure(worldSize, centerX, centerZ) {
        this.worldSize = worldSize;
        this.centerX   = centerX;
        this.centerZ   = centerZ;
        // Reposicionar e redimensionar o fogPlane se existir
        if (this.fogPlane) {
            this.fogPlane.position.x = centerX;
            this.fogPlane.position.z = centerZ;
            // Actualizar a geometria do plano para cobrir o novo worldSize
            this.fogPlane.geometry.dispose();
            this.fogPlane.geometry = new THREE.PlaneGeometry(worldSize, worldSize);
        }
    }

    reveal(wx, wz, radius) {
        // Guardar última posição do jogador (usado apenas em followPlayer)
        this._lastPlayerX = wx;
        this._lastPlayerZ = wz;

        const r = radius ?? this.revealRadius;
        const { px, py } = this._worldToPixel(wx, wz);

        if (this.persistent) {
            // Stamp: desenhar um círculo branco no stampCanvas (nunca apagado)
            const sCtx = this.stampCtx;
            const grad = sCtx.createRadialGradient(px, py, 0, px, py, r);
            grad.addColorStop(0,   'rgba(255,255,255,1)');
            grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
            grad.addColorStop(1,   'rgba(255,255,255,0)');
            sCtx.fillStyle = grad;
            sCtx.beginPath();
            sCtx.arc(px, py, r, 0, Math.PI * 2);
            sCtx.fill();

            // Compor fogCanvas a partir de stampCanvas
            this._composeFog();
        } else {
            // Modo simples (não persistente): apagar directo no fogCanvas
            const ctx = this.fogCtx;
            const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
            grad.addColorStop(0,   'rgba(0,0,0,1)');
            grad.addColorStop(0.7, 'rgba(0,0,0,0.9)');
            grad.addColorStop(1,   'rgba(0,0,0,0)');
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
        }
    }

    /**
     * Marca a textura para actualização na GPU.
     * Chamado depois de reveal() no mesmo frame.
     */
    syncTexture() {
        if (this.texture) this.texture.needsUpdate = true;
    }

    /**
     * Move o fogPlane para seguir o jogador (necessário para mapas grandes).
     * @param {import('three').Camera} camara
     */
    followPlayer(camara) {
        if (this.fogPlane) {
            this.fogPlane.position.x = camara.position.x;
            this.fogPlane.position.z = camara.position.z;
        }
    }

    // ── RESET / SAVE ─────────────────────────────────────────────────────────────

    /**
     * Limpa completamente ambos os canvas (novo mapa ou restart).
     */
    reset() {
        // Fog: tudo negro e opaco
        this.fogCtx.globalCompositeOperation = 'source-over';
        this.fogCtx.fillStyle = 'rgba(0,0,0,1)';
        this.fogCtx.fillRect(0, 0, this.canvasSize, this.canvasSize);

        // Stamps: tudo limpo
        this.stampCtx.clearRect(0, 0, this.canvasSize, this.canvasSize);

        if (this.texture) this.texture.needsUpdate = true;
    }

    /**
     * Serializa o stampCanvas para DataURL (para guardar em localStorage).
     * @returns {string} dataURL PNG
     */
    exportStamps() {
        return this.stampCanvas.toDataURL('image/png');
    }

    /**
     * Restaura stamps a partir de DataURL guardado.
     * @param {string} dataURL
     */
    importStamps(dataURL) {
        const img = new Image();
        img.onload = () => {
            this.stampCtx.drawImage(img, 0, 0);
            this._composeFog();
            if (this.texture) this.texture.needsUpdate = true;
        };
        img.src = dataURL;
    }

    // ── CONVERSÃO DE COORDENADAS ──────────────────────────────────────────────────

    /**
     * Converte coordenadas do mundo para píxeis no canvas.
     * @param {number} wx
     * @param {number} wz
     * @returns {{ px: number, py: number }}
     */
    _worldToPixel(wx, wz) {
        // Coordenadas fixas do mapa — independentes da posição actual do jogador.
        // O canvas representa sempre a área [centerX±worldSize/2, centerZ±worldSize/2].
        const px = ((wx - this.centerX) / this.worldSize + 0.5) * this.canvasSize;
        const py = ((wz - this.centerZ) / this.worldSize + 0.5) * this.canvasSize;
        return { px, py };
    }

    // ── COMPOSIÇÃO ────────────────────────────────────────────────────────────────

    /**
     * Reconstrói o fogCanvas a partir do stampCanvas.
     * fogCanvas = negro mas transparente onde stampCanvas tem pixels brancos.
     * Executado após cada stamp (apenas píxeis novos são actualizados pelo browser).
     */
    _composeFog() {
        const ctx  = this.fogCtx;
        const size = this.canvasSize;

        // 1. Preencher tudo de negro opaco
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.fillRect(0, 0, size, size);

        // 2. Apagar (tornar transparente) onde o stamper tem branco
        //    destination-out usa o alpha do stampCanvas como máscara
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(this.stampCanvas, 0, 0);

        ctx.globalCompositeOperation = 'source-over';
    }

    // ── HELPER: Revelar posição absoluta (para âncora no mapa, não no player) ────

    /**
     * Versão de reveal que usa coordenadas absolutas do mundo (não relativas ao jogador).
     * Usada para revelar salas ao entrar, não apenas a posição do jogador.
     * @param {number} wx  posição X absoluta
     * @param {number} wz  posição Z absoluta
     * @param {number} [radius]
     */
    revealAbsolute(wx, wz, radius) {
        const r = radius ?? this.revealRadius;
        // Usa as mesmas coordenadas fixas de _worldToPixel
        const { px, py } = this._worldToPixel(wx, wz);

        const sCtx = this.stampCtx;
        const grad = sCtx.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0,   'rgba(255,255,255,1)');
        grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
        grad.addColorStop(1,   'rgba(255,255,255,0)');
        sCtx.fillStyle = grad;
        sCtx.beginPath();
        sCtx.arc(px, py, r, 0, Math.PI * 2);
        sCtx.fill();

        this._composeFog();
        if (this.texture) this.texture.needsUpdate = true;
    }
}
