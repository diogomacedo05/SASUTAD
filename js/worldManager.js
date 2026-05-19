import { buildHub }         from './worlds/world_hub.js';
import { buildStoryMap }    from './worlds/world_story.js';
import { buildDeathmatch }  from './worlds/world_deathmatch.js';
import { buildLevel3 }      from './worlds/world_level3.js';

/**
 * WorldManager — Gere o carregamento e destruição dinâmica de mundos.
 *
 * Uso:
 *   const wm = new WorldManager(scene);
 *   const hubResult = wm.load('hub');
 *   // Quando entrar no portal:
 *   wm.unload();
 *   const storyResult = wm.load('story');
 */
export class WorldManager {
    constructor(scene) {
        this.scene = scene;
        this.currentMapId  = null;
        this.currentResult = null; // O objecto retornado pelo buildXxx()
    }

    /**
     * Carrega um mapa e devolve o resultado (colliders, portas, layout, ...).
     * @param {'hub'|'story'|'deathmatch'|'level3'} mapId
     */
    load(mapId) {
        if (this.currentMapId === mapId) return this.currentResult; // Já carregado

        // Garante que o mapa anterior está destruído
        this.unload();

        let result;
        try {
            switch (mapId) {
                case 'hub':
                    result = buildHub(this.scene);
                    break;
                case 'story':
                    result = buildStoryMap(this.scene);
                    break;
                case 'deathmatch':
                    result = buildDeathmatch(this.scene);
                    break;
                case 'level3':
                    result = buildLevel3(this.scene);
                    break;
                case 'placeholder': // legacy fallback
                    result = buildLevel3(this.scene);
                    break;
                default:
                    console.error(`WorldManager: mapa desconhecido "${mapId}"`);
                    return null;
            }
        } catch (err) {
            console.error(`[WorldManager] ERRO ao carregar mapa "${mapId}":`, err);
            return null;
        }

        this.currentMapId  = mapId;
        this.currentResult = result;
        console.log(`[WorldManager] Mapa "${mapId}" carregado.`);
        return result;
    }

    /**
     * Destrói o mapa atual: remove da cena e liberta memória (dispose).
     */
    unload() {
        if (!this.currentResult) return;

        const { worldGroup, torchLights } = this.currentResult;

        // 1. Remover grupo de geometria da cena
        if (worldGroup) {
            worldGroup.traverse((obj) => {
                if (obj.isMesh) {
                    obj.geometry.dispose();
                    if (Array.isArray(obj.material)) {
                        obj.material.forEach(m => m.dispose());
                    } else if (obj.material) {
                        obj.material.dispose();
                    }
                }
            });
            this.scene.remove(worldGroup);
        }

        // 2. Remover luzes das tochas da cena (null-safe: tochas sem PointLight têm light=null)
        if (torchLights) {
            for (const { light } of torchLights) {
                if (light) this.scene.remove(light);
            }
        }

        console.log(`[WorldManager] Mapa "${this.currentMapId}" descarregado.`);
        this.currentMapId  = null;
        this.currentResult = null;
    }

    /** Retorna os dados do mapa atual sem recarregar */
    getCurrent() {
        return this.currentResult;
    }

    get mapId() {
        return this.currentMapId;
    }
}
