/**
 * hud.js — Elementos de HUD e feedback visual do jogo SASUTAD.
 *
 * Este módulo cria os seus próprios elementos DOM e adiciona-os ao document.body.
 * Não depende de Three.js nem da cena 3D — pode ser importado de forma isolada.
 *
 * NOTA sobre z-index:
 *   O renderer Three.js gera uma <canvas> com position:absolute, top:0, left:0.
 *   Todos os elementos HUD também precisam de position:absolute para ficarem sobre a canvas.
 *   Os z-index são definidos explicitamente porque o stacking context do DOM pode variar:
 *     z-index 50 — elementos de HUD normais (barra de boss, dicas de interação)
 *     z-index 60 — mensagens de boss (devem sobrepor a barra de HP)
 *   Sem estes valores, alguns elementos ficariam atrás da canvas do renderer.
 *
 * Exporta (named exports):
 *   bossHpBar, bossMessageDiv, dicaInteracao  — referências DOM
 *   updateBossHpBar()    — atualizar barra de HP do boss
 *   showBossMessage()    — mostrar mensagem flash do boss
 *   showHitmarker()      — piscar o hitmarker da mira
 *   mostrarAvisoCorredo() — aviso de portal no corredor do hub
 *   mostrarLevelComplete() — modal de nível completo com countdown/botão
 */

// -------------------------------------------------------------------
// BOSS HP BAR
// ──────────────────────────────────────────────────────────────────────
// Barra de HP do boss centrada no topo do ecrã.
// z-index:50 garante que fica sobre a canvas do renderer mas abaixo das mensagens flash.
// -------------------------------------------------------------------
export const bossHpBar = document.createElement('div');
bossHpBar.id = 'boss-hp-bar';
bossHpBar.style.cssText = `
    position:absolute;
    top:18px;
    left:50%;
    transform:translateX(-50%);
    width:520px;
    display:none;
    pointer-events:none;
    text-align:center;
    z-index:50;
`;
bossHpBar.innerHTML = `
    <div style="
        font-family:'Courier New',monospace;
        font-size:11px;
        letter-spacing:6px;
        color:#aa3300;
        text-transform:uppercase;
        margin-bottom:3px;
        text-shadow:0 0 6px #440000;
    ">&#9632;&#9632;&#9632; BOSS &#9632;&#9632;&#9632;</div>
    <div id="boss-hp-name" style="
        font-family:'Courier New',monospace;
        font-size:22px;
        font-weight:bold;
        letter-spacing:5px;
        color:#ff2200;
        text-shadow:0 0 16px #ff0000, 0 0 32px #880000;
        margin-bottom:7px;
    ">BOSS</div>
    <div style="
        background:rgba(5,0,0,0.92);
        border:2px solid #aa0000;
        border-radius:3px;
        height:22px;
        width:100%;
        box-sizing:border-box;
        box-shadow:0 0 12px #880000 inset, 0 0 8px #000 inset;
        overflow:hidden;
    ">
        <div id="boss-hp-fill" style="
            background:linear-gradient(90deg,#660000,#cc0000,#ff3300);
            height:100%;
            width:100%;
            transition:width 0.1s linear;
            border-radius:2px;
            box-shadow:0 0 6px #ff2200;
        "></div>
    </div>
`;
document.body.appendChild(bossHpBar);

/**
 * Update the boss HP bar fill percentage.
 * @param {number} health - current health
 * @param {number} maxHealth - maximum health
 * @param {boolean} isActive - whether the boss is active
 * @param {boolean} isDead - whether the boss is dead
 */
export function updateBossHpBar(health, maxHealth, isActive, isDead, bossName = 'BOSS') {
    const bossHpFill = document.getElementById('boss-hp-fill');
    const bossHpName = document.getElementById('boss-hp-name');
    if (isActive) {
        bossHpBar.style.display = isDead ? 'none' : 'block';
        if (bossHpFill) bossHpFill.style.width = (health / maxHealth * 100) + '%';
        if (bossHpName) bossHpName.textContent = bossName;
    } else {
        bossHpBar.style.display = 'none';
    }
}

// -------------------------------------------------------------------
// BOSS MESSAGE FLASH
// ──────────────────────────────────────────────────────────────────────
// Mensagem flash centrada a 28% do topo — acima da barra de HP do boss.
// z-index:60 (> 50 da barra) para nunca ficar oculta.
// pointer-events:none para não interferir com cliques do jogador.
// -------------------------------------------------------------------
export const bossMessageDiv = document.createElement('div');
bossMessageDiv.id = 'boss-message';
bossMessageDiv.style.cssText = 'position:absolute;top:28%;left:50%;transform:translate(-50%,-50%);font-family:monospace;font-size:30px;font-weight:bold;color:#ff0000;text-align:center;text-shadow:0 0 20px #ff0000,0 0 40px #ff0000;display:none;pointer-events:none;letter-spacing:4px;z-index:60;';
document.body.appendChild(bossMessageDiv);

/**
 * Flash a boss message on screen.
 * @param {string} text
 * @param {number} [duration=3.5] - seconds to show
 */
export function showBossMessage(text, duration) {
    bossMessageDiv.textContent = text;
    bossMessageDiv.style.display = 'block';
    setTimeout(() => { bossMessageDiv.style.display = 'none'; }, (duration ?? 3.5) * 1000);
}

// -------------------------------------------------------------------
// HITMARKER
// ──────────────────────────────────────────────────────────────────────
// Adiciona a classe CSS 'hit' à mira por 80 ms quando o jogador acerta num alvo.
// O timer é reiniciado se um segundo hit ocorrer antes dos 80 ms terminarem,
// garantindo que disparos rápidos (shotgun) prolongam o hitmarker corretamente.
// -------------------------------------------------------------------
let _hitmarkerTimer = null;

/**
 * Pisca o hitmarker da mira por 80 ms.
 * Chamado pelo módulo Combat após um hitscan acertar num alvo.
 */
export function showHitmarker() {
    const crosshairEl = document.getElementById('crosshair');
    if (!crosshairEl) return;
    crosshairEl.classList.add('hit');
    // Cancelar timer anterior para evitar que o 'hit' desapareça prematuramente
    if (_hitmarkerTimer) clearTimeout(_hitmarkerTimer);
    _hitmarkerTimer = setTimeout(() => crosshairEl.classList.remove('hit'), 80);
}

// -------------------------------------------------------------------
// CORRIDOR WARNING OVERLAY
// -------------------------------------------------------------------
/**
 * Show or hide the corridor portal warning overlay.
 * @param {{ mode: string }|null} approachingPortal - portal being approached, or null to hide
 */
export function mostrarAvisoCorredo(approachingPortal) {
    const warningDiv = document.getElementById('corridor-warning');
    if (!warningDiv) return;
    if (approachingPortal) {
        let text = '';
        let color = '';
        if (approachingPortal.userData.mode === 'story') {
            text = 'MODO HISTÓRIA';
            color = '#ff3333';
        } else if (approachingPortal.userData.mode === 'deathmatch') {
            text = 'MODO INFINITO';
            color = '#3333ff';
        } else if (approachingPortal.userData.mode === 'levelSelect') {
            text = 'SELEÇÃO DE NÍVEIS';
            color = '#33ff33';
        }
        warningDiv.innerText = text;
        warningDiv.style.color = color;
        warningDiv.style.textShadow = `0 0 10px ${color}`;
        warningDiv.style.display = 'block';
    } else {
        warningDiv.style.display = 'none';
    }
}

// -------------------------------------------------------------------
// INTERACTION HINT (dicaInteracao)
// ──────────────────────────────────────────────────────────────────────
// Texto de ajuda que aparece no centro-inferior quando o jogador está perto
// de uma porta, elevador ou portal. z-index:50 para ficar sobre a canvas.
// O texto é atualizado pelo app.js no loop consoante o objeto próximo.
// -------------------------------------------------------------------
export const dicaInteracao = document.createElement('div');
dicaInteracao.style.cssText = `
    position:absolute;
    bottom:10%;
    width:100%;
    text-align:center;
    color:#ffc06a;
    font-family:'Courier New',monospace;
    font-size:20px;
    display:none;
    pointer-events:none;
    z-index:50;
`;
dicaInteracao.textContent = 'Prime E para abrir/fechar porta';
document.body.appendChild(dicaInteracao);

// -------------------------------------------------------------------
// LEVEL COMPLETE MODAL
// ──────────────────────────────────────────────────────────────────────
// Modal de nível completo com dois modos:
//
//   'nextLevel' — mostra um botão "IR PARA O NÍVEL X" (sem countdown).
//                 Usado quando o próximo nível está imediatamente disponível.
//
//   (padrão)   — countdown de 3 s, depois converte o overlay num clique para continuar.
//                 O click handler é guardado em _levelCompleteClickHandler para poder
//                 ser removido corretamente ao chamar mostrarLevelComplete novamente
//                 (evita acumulação de listeners em chamadas repetidas).
//
// _levelCompleteCountdownId guarda o ID do setInterval para poder ser cancelado
// se o nível terminar enquanto o countdown ainda está em curso.
// -------------------------------------------------------------------
let _levelCompleteCountdownId = null;
let _levelCompleteClickHandler = null;

/**
 * Mostra o overlay de nível completo estilo Quake com tempo e kills.
 *
 * @param {{
 *   title?: string,
 *   killsText?: string,
 *   mode?: 'nextLevel'|undefined,
 *   buttonText?: string,
 *   onNextLevel?: Function,
 *   onContinue?: Function,
 *   elapsedTime?: number,
 *   levelStartTime?: number,
 *   kills?: number,
 *   totalEnemies?: number,
 * }} opcoes
 * @param {Function} onLevelCompleteStart - chamada imediatamente antes de mostrar o overlay
 *   (tipicamente: definir flags, fazer exitPointerLock, esconder HUD)
 * @param {Function} [defaultContinue] - fallback para onContinue se não fornecido em opcoes
 */
export function mostrarLevelComplete(opcoes, onLevelCompleteStart, defaultContinue) {
    if (typeof onLevelCompleteStart === 'function') onLevelCompleteStart();

    const overlay = document.getElementById('level-complete-overlay');
    const titleEl = document.getElementById('lc-title');
    const timeEl  = document.getElementById('lc-time');
    const killsEl = document.getElementById('lc-kills');
    const contEl  = document.getElementById('lc-continue');
    const nextBtn = document.getElementById('lc-next-level-btn');

    if (nextBtn) {
        nextBtn.style.display = 'none';
        nextBtn.onclick = null;
    }

    const titulo = (typeof opcoes.title === 'string' && opcoes.title.trim()) ? opcoes.title.trim() : 'COMPLETED!';
    if (titleEl) titleEl.textContent = titulo;

    const totalSeconds = Math.max(0, Math.floor((opcoes.elapsedTime ?? 0) - (opcoes.levelStartTime ?? 0)));
    const m = Math.floor(totalSeconds / 60);
    const r = totalSeconds % 60;
    if (timeEl) timeEl.textContent = `${m}:${String(r).padStart(2, '0')}`;

    if (killsEl) {
        if (typeof opcoes.killsText === 'string') {
            killsEl.textContent = opcoes.killsText;
        } else {
            killsEl.textContent = `${opcoes.kills ?? 0}/${opcoes.totalEnemies ?? 0}`;
        }
    }

    if (overlay) overlay.style.display = 'flex';

    // Limpar countdown/click handler de uma chamada anterior antes de reiniciar
    // (ex.: jogador termina dois níveis seguidos rapidamente)
    if (_levelCompleteCountdownId) {
        clearInterval(_levelCompleteCountdownId);
        _levelCompleteCountdownId = null;
    }
    if (overlay && _levelCompleteClickHandler) {
        overlay.removeEventListener('click', _levelCompleteClickHandler);
        _levelCompleteClickHandler = null;
        overlay.style.cursor = 'default';
    }

    // Modo 'nextLevel': sem countdown — mostra botão diretamente
    if (opcoes.mode === 'nextLevel') {
        const onNextLevel = (typeof opcoes.onNextLevel === 'function') ? opcoes.onNextLevel : null;
        if (contEl) contEl.textContent = (typeof opcoes.contText === 'string' && opcoes.contText.trim())
            ? opcoes.contText.trim()
            : 'CLICA NO BOTÃO PARA CONTINUAR';
        if (nextBtn) {
            nextBtn.textContent = (typeof opcoes.buttonText === 'string' && opcoes.buttonText.trim())
                ? opcoes.buttonText.trim()
                : 'IR PARA O NÍVEL 2';
            nextBtn.style.display = 'block';
            nextBtn.onclick = () => {
                if (overlay) overlay.style.display = 'none';
                if (onNextLevel) onNextLevel();
            };
        }
        return;
    }

    // Modo padrão: countdown de 3 s → depois o overlay fica clicável para continuar.
    // O click handler é registado apenas quando o countdown termina (c <= 0) para
    // evitar que cliques acidentais durante o countdown avancem o jogo.
    const onContinue = (typeof opcoes.onContinue === 'function') ? opcoes.onContinue : (typeof defaultContinue === 'function' ? defaultContinue : () => {});

    let c = 3; // contador inicial em segundos
    if (contEl) contEl.textContent = `CONTINUE IN ${c}...`;
    _levelCompleteCountdownId = setInterval(() => {
        c -= 1;
        if (contEl) contEl.textContent = c > 0 ? `CONTINUE IN ${c}...` : 'CONTINUE...';
        if (c <= 0) {
            clearInterval(_levelCompleteCountdownId);
            _levelCompleteCountdownId = null;

            // Countdown terminou — converter o overlay num alvo clicável
            if (contEl) contEl.textContent = 'CLICA PARA CONTINUAR';
            if (overlay) {
                overlay.style.cursor = 'pointer';
                _levelCompleteClickHandler = () => {
                    if (!overlay) return;
                    overlay.removeEventListener('click', _levelCompleteClickHandler);
                    _levelCompleteClickHandler = null;
                    overlay.style.cursor = 'default';
                    overlay.style.display = 'none';
                    onContinue();
                };
                overlay.addEventListener('click', _levelCompleteClickHandler);
            }
        }
    }, 1000);
}
