import { buildHub }         from './worlds/world_hub.js';
import { buildLevel1 }      from './worlds/world_level1.js';
import { buildLevel2 }      from './worlds/world_level2.js';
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
                case 'story': {
                    const l1 = buildLevel1(this.scene);
                    const l2 = buildLevel2(this.scene);
                    result = {
                        worldGroup:   l1.worldGroup,
                        _extraGroup:  l2.worldGroup,
                        colliders:    [...l1.colliders,    ...l2.colliders],
                        tetos:        [...l1.tetos,        ...l2.tetos],
                        torchLights:  [...l1.torchLights,  ...l2.torchLights],
                        portas:       [...l1.portas,       ...l2.portas],
                        elevadores:   [...(l1.elevadores ?? []), ...(l2.elevadores ?? [])],
                        bossDoor:     l1.bossDoor,
                        bossRobotDoor: l2.bossRobotDoor,
                        bossSpawn:    l1.bossSpawn,
                        bossRobotSpawn: l2.bossRobotSpawn,
                        objetosAnimados: [...l1.objetosAnimados, ...l2.objetosAnimados],
                        layout: { ...l1.layout, ...l2.layout },
                    };
                    break;
                }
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
        const { worldGroup, _extraGroup, torchLights } = this.currentResult;
        if (worldGroup) {
            worldGroup.traverse((obj) => {
                // skipDispose: meshes de tochas usam geometrias/materiais partilhados a nível
                // de módulo — não devem ser disposed, caso contrário o próximo mapa recebe
                // recursos já destruídos (causa freeze/invisibilidade após transição de portal).
                if (obj.isMesh && !obj.userData.skipDispose) {
                    obj.geometry.dispose();
                    if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
                    else if (obj.material) obj.material.dispose();
                }
            });
            this.scene.remove(worldGroup);
        }
        if (_extraGroup) {
            _extraGroup.traverse((obj) => {
                if (obj.isMesh && !obj.userData.skipDispose) {
                    obj.geometry.dispose();
                    if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
                    else if (obj.material) obj.material.dispose();
                }
            });
            this.scene.remove(_extraGroup);
        }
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
