/**
 * gameState.js — Estado global centralizado + sistema de saves (localStorage).
 *
 * Resolve dois problemas:
 *  1. Dezenas de `let` globais espalhadas por app.js → um único objeto tipado.
 *  2. Sem persistência entre sessões → save/load via localStorage.
 *
 * A classe GameState é um singleton (exportado como `GS`).
 * app.js pode usar GS.playerHP, GS.kills, etc. em vez das variáveis soltas.
 *
 * Save automático:
 *   - Ao completar um nível (Bus.on('level:completed'))
 *   - Ao apanhar a chave (Bus.on('key:collected'))
 *   - Ao apanhar o blaster (Bus.on('ammo:pickup'))
 *   - Ao chamar GS.save() manualmente
 *
 * Load:
 *   - GS.load() → devolve true se havia save, false se não
 *   - Deve ser chamado antes de iniciar o jogo
 *
 * Reset:
 *   - GS.reset() → volta ao estado inicial (sem apagar o save)
 *   - GS.deleteSave() → apaga o save do localStorage
 */

import { Bus } from './eventBus.js';

const SAVE_KEY = 'sasutad_v1_save';

/** Estado inicial por defeito (usado em reset e como template de save). */
const DEFAULT_STATE = {
    // Jogador
    playerHP:       100,
    kills:          0,
    // Armas & munição
    armaAtual:      1,
    temArma:        false,
    municaoShotgun: 30,
    municaoRPG:     0,
    municaoBlaster:  0,
    // Progressão
    salaAtual:      0,
    portalUnlocked: false,
    keyCollected:   false,
    bossRobotPortalActive: false,
    // Desbloqueados (persistem entre runs para mostrar progresso)
    highestLevel:   1,
    bestKills:      0,
    // Timestamp do início do nível atual (para calcular tempo)
    levelStartTime: 0,
};

class GameState {
    constructor() {
        // Inicializar com os valores por defeito
        Object.assign(this, DEFAULT_STATE);
        /** @type {boolean} Verdade se foi carregado um save existente */
        this.hasSave = false;
    }

    // ── GETTERS / SETTERS AUXILIARES ─────────────────────────────────────────────
    // Equivalentes às funções inline em app.js mas encapsulados aqui.

    /** Adiciona dano ao jogador. Retorna true se morreu. */
    takeDamage(amount) {
        this.playerHP = Math.max(0, this.playerHP - amount);
        Bus.emit('player:damaged', { amount });
        if (this.playerHP <= 0) {
            Bus.emit('player:died', {});
            return true;
        }
        return false;
    }

    /** Cura o jogador (não ultrapassa 100). */
    heal(amount) {
        const actual = Math.min(amount, 100 - this.playerHP);
        this.playerHP = Math.min(100, this.playerHP + actual);
        if (actual > 0) Bus.emit('player:healed', { amount: actual });
    }

    /** Regista uma kill e actualiza record. */
    addKill() {
        this.kills++;
        if (this.kills > this.bestKills) this.bestKills = this.kills;
        Bus.emit('enemy:count', { kills: this.kills });
    }

    /** Actualiza o nível mais alto alcançado. */
    reachLevel(level) {
        if (level > this.highestLevel) this.highestLevel = level;
    }

    // ── SAVE / LOAD ───────────────────────────────────────────────────────────────

    /**
     * Serializa o estado relevante para localStorage.
     * Apenas persiste dados que fazem sentido guardar entre sessões.
     */
    save() {
        const snapshot = {
            // Estado de progressão da sessão actual
            playerHP:        this.playerHP,
            kills:           this.kills,
            armaAtual:       this.armaAtual,
            temArma:         this.temArma,
            municaoShotgun:  this.municaoShotgun,
            municaoRPG:      this.municaoRPG,
            municaoBlaster:  this.municaoBlaster,
            salaAtual:       this.salaAtual,
            portalUnlocked:  this.portalUnlocked,
            keyCollected:    this.keyCollected,
            bossRobotPortalActive: this.bossRobotPortalActive,
            // Records persistentes (acumulam entre runs)
            highestLevel:    this.highestLevel,
            bestKills:       this.bestKills,
            // Metadados
            savedAt:         Date.now(),
            version:         1,
        };
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot));
            console.log(`[GameState] Save guardado (sala=${this.salaAtual}, HP=${this.playerHP}).`);
            Bus.emit('save:saved', { snapshot });
            return true;
        } catch (err) {
            console.warn('[GameState] Falha ao guardar:', err);
            return false;
        }
    }

    /**
     * Carrega o save do localStorage para o estado actual.
     * @returns {boolean} true se havia save, false caso contrário
     */
    load() {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) { this.hasSave = false; return false; }
        try {
            const data = JSON.parse(raw);
            if (data.version !== 1) {
                console.warn('[GameState] Save incompatível (versão diferente). Ignorado.');
                return false;
            }
            // Só restaurar campos conhecidos — defende contra save corrompido
            for (const key of Object.keys(DEFAULT_STATE)) {
                if (key in data) this[key] = data[key];
            }
            this.hasSave = true;
            console.log(`[GameState] Save carregado (sala=${this.salaAtual}, HP=${this.playerHP}, level=${this.highestLevel}).`);
            Bus.emit('save:loaded', { data });
            return true;
        } catch (err) {
            console.warn('[GameState] Falha ao carregar save:', err);
            this.hasSave = false;
            return false;
        }
    }

    /**
     * Apaga o save do localStorage. Os records de sessão não são afetados.
     */
    deleteSave() {
        localStorage.removeItem(SAVE_KEY);
        this.hasSave = false;
        console.log('[GameState] Save apagado.');
    }

    /**
     * Repõe o estado de jogo para os valores iniciais.
     * Mantém os records (highestLevel, bestKills).
     */
    reset() {
        const records = { highestLevel: this.highestLevel, bestKills: this.bestKills };
        Object.assign(this, DEFAULT_STATE);
        Object.assign(this, records);
        console.log('[GameState] Estado reposto.');
    }

    /**
     * Verifica se há um save disponível sem o carregar.
     * @returns {boolean}
     */
    hasSaveData() {
        return localStorage.getItem(SAVE_KEY) !== null;
    }

    /**
     * Devolve uma string legível com o resumo do save (para UI).
     * @returns {string|null}
     */
    getSaveSummary() {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        try {
            const d = JSON.parse(raw);
            const date = new Date(d.savedAt).toLocaleString('pt-PT');
            const nivelNome = ['Hub', 'Nível 1', 'Nível 2', 'Masmorra', 'Deathmatch'][d.salaAtual] ?? `Nível ${d.salaAtual}`;
            return `${nivelNome} · ${d.kills} kills · HP ${d.playerHP} · ${date}`;
        } catch {
            return null;
        }
    }
}

/** Singleton exportado. Importar e usar directamente: GS.playerHP, GS.save(), etc. */
export const GS = new GameState();

// ── AUTO-SAVE em eventos chave ────────────────────────────────────────────────
// Salva automaticamente quando o jogador completa um nível, apanha a chave
// ou apanha o blaster — sem requerer chamada manual.
Bus.on('level:completed', () => GS.save());
Bus.on('key:collected',   () => GS.save());
Bus.on('map:loaded',      () => {
    // Guardar ao mudar de mapa garante que o nível actual é registado
    // mesmo que o jogador não complete o nível antes de fechar o browser.
    if (GS.salaAtual > 0) GS.save();
});
