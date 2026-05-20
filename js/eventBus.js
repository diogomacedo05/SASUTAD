/**
 * eventBus.js — Sistema de eventos global (Pub/Sub) para o SASUTAD.
 *
 * Permite que diferentes módulos comuniquem sem dependências diretas.
 * Em vez de onEnemyKilled() chamar diretamente lógica de UI, drops e
 * portais, emite um evento e cada subsistema ouve de forma independente.
 *
 * Uso:
 *   import { Bus } from './eventBus.js';
 *   Bus.on('enemy:killed', ({ enemy, weapon }) => { ... });
 *   Bus.emit('enemy:killed', { enemy, weapon: 2 });
 *
 * Eventos usados no jogo:
 *   'enemy:killed'         { enemy, weapon }
 *   'boss:defeated'        { bossType: 'skeleton'|'robot' }
 *   'player:damaged'       { amount, source }
 *   'player:died'          {}
 *   'player:healed'        { amount }
 *   'weapon:changed'       { weaponId }
 *   'ammo:pickup'          { type, amount }
 *   'level:started'        { level }
 *   'level:completed'      { level, kills, time }
 *   'map:loaded'           { mapId }
 *   'key:collected'        {}
 *   'portal:unlocked'      {}
 *   'save:requested'       {}
 *   'save:loaded'          { data }
 */

class EventBus {
    constructor() {
        /** @type {Map<string, Set<Function>>} */
        this._listeners = new Map();
        /** @type {Map<string, Set<Function>>} */
        this._onceListeners = new Map();
    }

    /**
     * Subscreve um evento. O listener é chamado a cada emissão.
     * @param {string} event
     * @param {Function} fn
     * @returns {Function} fn (para guardar referência para off())
     */
    on(event, fn) {
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event).add(fn);
        return fn;
    }

    /**
     * Subscreve um evento. O listener é removido automaticamente após a primeira chamada.
     * @param {string} event
     * @param {Function} fn
     */
    once(event, fn) {
        const wrapper = (data) => {
            fn(data);
            this.off(event, wrapper);
        };
        if (!this._onceListeners.has(event)) this._onceListeners.set(event, new Set());
        this._onceListeners.get(event).add(wrapper);
        this.on(event, wrapper);
    }

    /**
     * Remove um listener.
     * @param {string} event
     * @param {Function} fn
     */
    off(event, fn) {
        this._listeners.get(event)?.delete(fn);
        this._onceListeners.get(event)?.delete(fn);
    }

    /**
     * Emite um evento com dados opcionais.
     * Os listeners são chamados de forma síncrona na ordem de registo.
     * @param {string} event
     * @param {*} [data]
     */
    emit(event, data) {
        const listeners = this._listeners.get(event);
        if (!listeners || listeners.size === 0) return;
        // Iterar sobre cópia para permitir que listeners se removam a si próprios
        for (const fn of [...listeners]) {
            try {
                fn(data);
            } catch (err) {
                console.error(`[EventBus] Erro no listener de '${event}':`, err);
            }
        }
    }

    /**
     * Remove todos os listeners de um evento (ou todos os eventos se omitido).
     * @param {string} [event]
     */
    clear(event) {
        if (event) {
            this._listeners.delete(event);
            this._onceListeners.delete(event);
        } else {
            this._listeners.clear();
            this._onceListeners.clear();
        }
    }

    /**
     * Devolve a lista de eventos com listeners registados (para debug).
     * @returns {string[]}
     */
    listEvents() {
        return [...this._listeners.keys()].filter(k => this._listeners.get(k)?.size > 0);
    }
}

/** Instância singleton partilhada por todo o jogo. */
export const Bus = new EventBus();
export { EventBus };
