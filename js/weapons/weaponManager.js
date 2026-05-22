/**
 * weaponManager.js — Gestão centralizada de armas (WeaponManager).
 *
 * Extrai de app.js toda a lógica de:
 *  - Troca de arma (trocarArma)
 *  - Estado de munição por arma
 *  - Criação do modelo de 1ª pessoa (criarArmaPrimeiraPessoa)
 *  - Recuo (recoil) animado
 *  - Cooldown de disparo
 *  - Scroll / teclas de selecção de arma
 *
 * Uso em app.js:
 *   import { WeaponManager } from './weaponManager.js';
 *   const wm = new WeaponManager({ camara, cena, getModelos, onShoot });
 *   wm.trocar(1);        // shotgun
 *   wm.consumirBala();   // decrementa e devolve false se sem munição
 *   wm.update(delta);    // animação de recoil
 *
 * Definição de armas:
 *   id 0 = Nenhuma
 *   id 1 = Shotgun
 *   id 2 = RPG Launcher
 *   id 3 = Jak Blaster
 */

import * as THREE from 'three';
import { Bus } from '../eventBus.js';

/** Configuração estática de cada arma (posição, escala, rotação em 1ª pessoa). */
const WEAPON_CONFIG = {
    1: { // Shotgun
        pos:    [0, -0.3, -0.6],
        rot:    [0, Math.PI / 2, 0],
        scale:  [0.6, 0.6, 0.6],
        recoilKick: 0.06,
        recoilTime: 120,
        cooldown:   800,
        baseZ:      -0.6,
        name:       'Shotgun',
    },
    2: { // RPG
        pos:    [0, -0.3, -0.8],
        rot:    [0, Math.PI, 0],
        scale:  [0.45, 0.45, 0.45],
        recoilKick: 0.22,
        recoilTime: 180,
        cooldown:   1200,
        baseZ:      -0.8,
        name:       'RPG',
    },
    3: { // Blaster
        pos:    [0.18, -0.22, -0.40],
        rot:    [0, -Math.PI / 2, 0],
        scale:  [0.0028, 0.0028, 0.0028],
        recoilKick: 0.04,
        recoilTime: 60,
        cooldown:   60,
        baseZ:      -0.40,
        name:       'Blaster',
    },
};

export class WeaponManager {
    /**
     * @param {object} opts
     * @param {THREE.Camera}   opts.camara
     * @param {Function}       opts.getModelos   - () => { shotgun, rpg, blaster, weaponPickup }
     * @param {Function}       opts.getAmmo      - () => { shotgun, rpg, blaster }
     * @param {Function}       opts.setAmmo      - (type, value) => void
     * @param {Function}       opts.onHudUpdate  - () => void
     */
    constructor({ camara, getModelos, getAmmo, setAmmo, onHudUpdate }) {
        this.camara      = camara;
        this.getModelos  = getModelos;
        this.getAmmo     = getAmmo;
        this.setAmmo     = setAmmo;
        this.onHudUpdate = onHudUpdate;

        /** Arma activa (0=nenhuma, 1=sg, 2=rpg, 3=blaster). */
        this.armaAtual = 0;
        /** true se o jogador tem pelo menos uma arma equipada. */
        this.temArma   = false;
        /** Modelo de 1ª pessoa actualmente adicionado à câmara. */
        this.modeloCamera = null;

        // Recoil state
        this._recoilCurrent = 0;
        this._recoilTarget  = 0;

        // Cooldown state
        this._canShoot = true;
        this._cooldownTimer = null;
    }

    // ── TROCA DE ARMA ─────────────────────────────────────────────────────────────

    /**
     * Tenta equipar a arma com o id dado.
     * Verifica pré-condições (munição disponível, modelo carregado, RPG apanhado).
     * @param {number} id  0–3
     * @returns {boolean}  true se a arma foi trocada com sucesso
     */
    trocar(id) {
        const modelos = this.getModelos();
        const ammo    = this.getAmmo();

        let sourceModel = null;

        if (id === 1 && modelos.shotgun) {
            sourceModel = modelos.shotgun;
        } else if (id === 2 && modelos.weaponPickup && !modelos.weaponPickup.visible) {
            // RPG só disponível se o pickup foi apanhado (invisível)
            sourceModel = modelos.weaponPickup;
        } else if (id === 3 && modelos.blaster && ammo.blaster > 0) {
            sourceModel = modelos.blaster;
        }

        if (!sourceModel && id !== 0) {
            // Não tem a arma — não trocar
            return false;
        }

        if (id === 0 || !sourceModel) {
            this.armaAtual = 0;
            this.temArma   = false;
            this._removerModelo();
        } else {
            this.armaAtual = id;
            this.temArma   = true;
            this._criarModeloCamera(sourceModel, id);
        }

        this.onHudUpdate();
        Bus.emit('weapon:changed', { weaponId: this.armaAtual });
        return true;
    }

    /**
     * Cicla pelas armas disponíveis na direcção dada (dir>0 = próxima, dir<0 = anterior).
     * Inclui todos os slots desbloqueados: 1=shotgun, 2=RPG, 3=blaster.
     * Chamado pelo scroll do rato em app.js.
     */
    cycleWeapon(dir) {
        const modelos = this.getModelos();
        const ammo    = this.getAmmo();

        const available = [1]; // shotgun sempre disponível
        if (modelos.weaponPickup && !modelos.weaponPickup.visible) available.push(2);
        if (modelos.blaster && ammo.blaster > 0) available.push(3);

        if (available.length <= 1) return;

        const curIdx = available.indexOf(this.armaAtual);
        const base   = curIdx === -1 ? 0 : curIdx;
        const next   = ((base + (dir > 0 ? 1 : -1)) + available.length) % available.length;
        this.trocar(available[next]);
    }

    // ── DISPARO ───────────────────────────────────────────────────────────────────

    /**
     * Verifica se é possível disparar e consome uma bala.
     * @returns {boolean}  true se tem bala e pode disparar
     */
    consumirBala() {
        if (!this._canShoot || !this.temArma) return false;

        const ammo = this.getAmmo();
        let temBala = false;

        if (this.armaAtual === 1 && ammo.shotgun > 0) {
            this.setAmmo('shotgun', ammo.shotgun - 1);
            temBala = true;
        } else if (this.armaAtual === 2 && ammo.rpg > 0) {
            this.setAmmo('rpg', ammo.rpg - 1);
            temBala = true;
        } else if (this.armaAtual === 3 && ammo.blaster > 0) {
            this.setAmmo('blaster', ammo.blaster - 1);
            temBala = true;
        }

        if (!temBala) return false;

        const cfg = WEAPON_CONFIG[this.armaAtual];
        if (!cfg) return true;

        // Iniciar recoil
        this._recoilTarget = cfg.recoilKick;
        this._canShoot = false;

        // Resetar recoil e cooldown após o tempo da arma
        if (this._cooldownTimer) clearTimeout(this._cooldownTimer);
        this._cooldownTimer = setTimeout(() => {
            this._recoilTarget = 0;
            this._canShoot = true;
        }, cfg.cooldown);

        this.onHudUpdate();
        return true;
    }

    // ── LOOP DE ACTUALIZAÇÃO ──────────────────────────────────────────────────────

    /**
     * Deve ser chamado a cada frame dentro do loop de jogo.
     * Anima o recoil suavemente.
     * @param {number} delta  tempo em segundos desde o último frame
     */
    update(delta) {
        if (!this.modeloCamera) return;

        const cfg = WEAPON_CONFIG[this.armaAtual];
        if (!cfg) return;

        // Lerp do recuo: avança rapidamente, regressa devagar
        const speed = this._recoilTarget > this._recoilCurrent ? 30 : 10;
        this._recoilCurrent = THREE.MathUtils.lerp(
            this._recoilCurrent,
            this._recoilTarget,
            speed * delta
        );

        // Aplicar offset Z ao modelo de câmara
        this.modeloCamera.position.z = cfg.baseZ + this._recoilCurrent;
    }

    // ── PRIVADOS ──────────────────────────────────────────────────────────────────

    /** Remove o modelo de câmara anterior da câmara. */
    _removerModelo() {
        if (this.modeloCamera) {
            this.camara.remove(this.modeloCamera);
            this.modeloCamera = null;
        }
    }

    /**
     * Clona o sourceModel, configura materiais para 1ª pessoa e adiciona à câmara.
     * @param {THREE.Object3D} sourceModel
     * @param {number} id  id da arma
     */
    _criarModeloCamera(sourceModel, id) {
        this._removerModelo();

        const clone = sourceModel.clone(true);
        clone.visible = true;

        clone.traverse((child) => {
            if (!child.isMesh) return;
            const orig = Array.isArray(child.material) ? child.material[0] : child.material;
            if (orig?.clone) child.material = orig.clone();
            else child.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
            child.material.depthTest   = true;
            child.material.depthWrite  = true;
            child.frustumCulled = false;
            child.castShadow    = false;
            child.receiveShadow = false;
        });

        // renderOrder e onBeforeRender/onAfterRender já não são necessários:
        // a arma é renderizada numa cena separada (weaponScene) com a sua própria
        // câmara de FOV fixo; o clearDepth é feito pelo render loop em app.js.

        const cfg = WEAPON_CONFIG[id];
        if (cfg) {
            clone.position.set(...cfg.pos);
            clone.rotation.set(...cfg.rot);
            clone.scale.set(...cfg.scale);
        } else {
            clone.position.set(0.3, -0.3, -0.8);
            clone.rotation.set(0, Math.PI, 0);
            clone.scale.set(0.3, 0.3, 0.3);
        }

        this.modeloCamera = clone;
        this.camara.add(clone);
    }
}
