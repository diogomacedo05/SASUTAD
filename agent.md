# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais

- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/worldManager.js` — Gestor dinâmico de mundos: carrega/destrói mapas ao entrar em portais
- `js/worlds/world_hub.js` — Sala inicial (Quake-style Hub com leões, fontes e 3 corredores coloridos)
- `js/worlds/world_story.js` — Sala 1 + Corredor + Sala 2 + Nível 2 (Modo História)
- `js/worlds/world_level3.js` — Nível 3 completo (5 salas + 4 corredores, ~450u de comprimento)
- `js/worlds/world_deathmatch.js` — Arena Deathmatch
- `js/boss_gnome.js` — Classe BossGnome: IA do boss Mentiroso (final do Nível 3, Sala 5), com IA avançada de duas fases, movimentação para o centro, ataques mistos e raio concentrado sem freezes.
- `js/enemy.js` — Classe Enemy: máquina de estados (IDLE/PATROL/CHASE/ATTACK/DEAD), IA, A* pathfinding
- `js/combat.js` — Sistema de combate: shotgun, RPG, blaster, projéteis, partículas
- `js/eventBus.js` — Pub/sub singleton (`Bus`) para comunicação desacoplada entre módulos
- `js/gameState.js` — Estado global centralizado (`GS`) + sistema de saves em localStorage
- `js/weaponManager.js` — Gestão de armas: troca, munição, modelo 1ª pessoa, recoil
- `js/spatialHash.js` — Spatial hashing 2D para colisões O(1) em vez de O(n)
- `js/objectPool.js` — Object pooling para projéteis e partículas (evita GC spikes)
- `js/pathfinding.js` — Pathfinding A* para IA de inimigos (PathGrid + cache TTL=2s)
- `js/fogOfWar.js` — Fog of War persistente (stampCanvas + fogCanvas, coordenadas fixas por mapa)
- `js/lazyLevel.js` — Lazy loading de salas do Level 3 (RoomActivator, toggle visibility + colliders)

---

## Arquitetura de Módulos

### EventBus (`js/eventBus.js`)
Singleton `Bus` com on/off/once/emit. Eventos usados:
- `enemy:killed`, `boss:defeated`, `player:damaged`, `player:died`, `player:healed`
- `weapon:changed`, `ammo:pickup`, `level:started`, `level:completed`
- `map:loaded`, `key:collected`, `portal:unlocked`, `save:requested`, `save:loaded`

### GameState (`js/gameState.js`)
Singleton `GS`. Variáveis centrais: `playerHP`, `kills`, `armaAtual`, `temArma`, `municaoShotgun/RPG/Blaster`, `salaAtual`, `portalUnlocked`, `keyCollected`, `highestLevel`, `bestKills`.

**Auto-save** em: `level:completed`, `key:collected`, `map:loaded` (se salaAtual > 0).

**Save key localStorage**: `sasutad_v1_save`. Formato: JSON com version=1.

As variáveis locais em app.js (`playerHP`, `kills`, etc.) continuam a existir; o GS é sincronizado nos pontos de mutação (`levarDano`, `onEnemyKilled`, heals, transições de nível, resets).

### WeaponManager (`js/weaponManager.js`)
`wm = new WeaponManager({ camara, getModelos, getAmmo, setAmmo, onHudUpdate })`.
- `wm.trocar(id)` — troca arma (verifica modelos/ammo)
- `wm.toggleRPG()` — scroll wheel
- `wm.consumirBala()` — verifica cooldown, decrementa ammo, inicia recoil
- `wm.update(delta)` — anima recoil (lerp)
- `trocarArma(id)` em app.js é um wrapper thin que delega a `wm` e sincroniza vars locais

WEAPON_CONFIG por id: `{ pos, rot, scale, recoilKick, recoilTime, cooldown, baseZ, name }`

### SpatialHash (`js/spatialHash.js`)
`spatialHash = new SpatialHash(12)`. Reconstruído em `carregarMapa()` via `setTimeout(..., 0)` (assíncrono para não bloquear o load).

`colideComMundo()` usa `spatialHash.query(x, z, r)` → devolve `{collider, box}[]`.  
**CRÍTICO**: Portas e elevadores têm box recalculada em tempo real (stale cache):
```js
const testBox = (c.userData.isOpen !== undefined || c.userData.isElevator)
    ? new THREE.Box3().setFromObject(c)
    : box;
```

### ObjectPool (`js/objectPool.js`)
`_fireballPool` pré-aloca 40 meshes para projéteis de inimigos. Em `combat.js`, ao expirar ou impactar: `if (p._pool) p._pool.release(p.mesh)`.

### PathGrid / A* (`js/pathfinding.js`)
`pathGrid = buildPathGrid(mapId, colliders)` — reconstruído em `carregarMapa()` via `setTimeout(..., 50)`.

`enemy.update(delta, playerPos, colliderBoxes, todosInimigos, pathGrid)` — em CHASE, aiType 1/3 usa `pathGrid.findPath()` para o próximo waypoint. Cache de 2s por par (origem, destino).

### Fog of War (`js/fogOfWar.js`)
**Arquitetura de dois canvas:**
- `stampCanvas` — acumula áreas visitadas (nunca apagado entre frames, só em `reset()`)
- `fogCanvas` — reconstruído a partir de stampCanvas via `_composeFog()` (`destination-out`)

**CRÍTICO — Coordenadas fixas por mapa:**  
`_worldToPixel` usa `centerX/centerZ` fixos (não a posição do jogador):
```js
px = ((wx - this.centerX) / this.worldSize + 0.5) * this.canvasSize
py = ((wz - this.centerZ) / this.worldSize + 0.5) * this.canvasSize
```
O fogPlane fica **estático** no centro do mapa (não segue o jogador).  
A câmara ortográfica segue o jogador e faz zoom na porção visível do fogPlane.

**Configuração por mapa** (em `carregarMapa()`):
```js
const FOG_MAP_CONFIG = {
    hub:        { worldSize: 340, centerX: -100, centerZ:  30, revealRadius: 100 },
    story:      { worldSize: 380, centerX:  150, centerZ: -65, revealRadius:  90 },
    level3:     { worldSize: 560, centerX:    0, centerZ:-230, revealRadius:  80 },
    deathmatch: { worldSize: 160, centerX:    0, centerZ: -15, revealRadius: 120 },
};
fowSystem.configure(fogCfg.worldSize, fogCfg.centerX, fogCfg.centerZ);
fowSystem.revealRadius = fogCfg.revealRadius;
```

### Lazy Loading (`js/lazyLevel.js`)
`RoomActivator` com `activationRadius=130u`. `addRoom(id, group, colliders, {zMin, zMax})`.  
`update(playerZ, colliders)` — ativa/desativa por proximidade Z: alterna `group.visible` e adiciona/remove colliders do array global.  
Chamado em `app.js` game loop: `if (salaAtual === 3 && roomActivator) roomActivator.update(...)`.

---

## Arquitetura de Mundos (WorldManager)

### Fluxo
```
Jogo inicia → carregarMapa('hub')        [salaAtual = 0]
↓
Hub corredor vermelho → carregarMapa('story')    [salaAtual = 1]
avancarSala() → salaAtual = 2                    [mesmo mapa 'story']
avancarSala() → carregarMapa('level3')   [salaAtual = 3]
             → carregarMapa('deathmatch')  [salaAtual = 4, via portal normal]
```

### carregarMapa(mapId) — o que faz
1. `worldManager.unload()` — remove `worldGroup` da cena, faz `dispose()`
2. `fowSystem.configure(...)` — atualiza bounds do fog para o novo mapa
3. `resetFogOfWar()` — limpa stampCanvas e fogCanvas
4. `worldManager.load(mapId)` — executa `buildXxx()`, adiciona `worldGroup` à cena
5. Limpa e repopula: `colliders`, `tetos`, `torchLights`, `portas`, `objetosAnimados`, `layout`
6. Ativa `roomActivator` se level3
7. `setTimeout(() => spatialHash.rebuild(...), 0)` — hash assíncrono
8. `setTimeout(() => pathGrid = buildPathGrid(...), 50)` — A* assíncrono
9. `GS.salaAtual = salaAtual; Bus.emit('map:loaded', { mapId })`

### CRÍTICO — Referências de Pickups
```js
atualizarReferenciasPickups(); // Após qualquer carregarMapa('story')
```
Lê `objetosAnimados` e filtra por `userData.isBlasterPickup`.

### WorldManager API
| Método          | Descrição                                                    |
|-----------------|--------------------------------------------------------------|
| `load(mapId)`   | Carrega mapa (`'hub'`, `'story'`, `'level3'`, `'deathmatch'`)|
| `unload()`      | Destrói mapa atual e liberta memória                         |
| `getCurrent()`  | Retorna resultado atual sem recarregar                       |
| `mapId`         | Getter com ID do mapa atual                                  |

---

## Sistema de Saves

O save usa `localStorage` com a chave `sasutad_v1_save`.

**O que é guardado:** `playerHP`, `kills`, `armaAtual`, `temArma`, `municaoShotgun/RPG/Blaster`, `salaAtual`, `portalUnlocked`, `keyCollected`, `bossRobotPortalActive`, `highestLevel`, `bestKills`, timestamp.

**Quando guarda automaticamente:** sempre que o Bus emite `level:completed`, `key:collected`, ou `map:loaded` (se `salaAtual > 0`).

**Como funciona na prática:**
- O save regista o PROGRESSO (qual nível chegou, kills, etc.) — NÃO é um checkpoint que teletransporta o jogador.
- `GS.hasSaveData()` é verificado ao iniciar — se houver save, é logado no console.
- `GS.load()` pode ser chamado para restaurar o estado; `GS.deleteSave()` para apagar.
- `GS.getSaveSummary()` devolve string legível: `"Nível 2 · 12 kills · HP 80 · 20/05/2026, 15:30"`.
- O save NÃO é usado automaticamente para retomar o jogo — o jogador ainda tem de clicar "Start". Para implementar "continuar jogo" seria necessário chamar `GS.load()` e restaurar o estado na UI.

---

## Layout do world_story.js (Nível 2 — Salinha expandida)

### Constantes chave
```js
const srW = 36, srD = 25         // Salinha expandida
const extN = -48                  // Parede norte da extensão lava
const northWallZ = -24            // Parede norte original da Sala 2
const stairStartZ = -73           // Início das escadas
const bossRoomZS = -85            // Parede sul da sala do boss
const bossFloorY = 6              // Chão da sala do boss
const bossRoomZc = -115           // Centro Z da sala do boss
const bossRoomZN = -145           // Parede norte da sala do boss
const secFloorY = -8              // Chão das backrooms
const glbZ = -130                 // Centro Z do GLB das backrooms
```

### Zonas de dano
```js
lavaZone: { zMin: extN + 3.5,  zMax: northWallZ - 2.0 }
// Camera threshold: camara.position.y < 3.05
```

---

## Layout do world_level3.js (Nível 3 — Dungeon)

5 salas + 4 corredores, ~450u de comprimento total (Z: +20 a -454).

### Lazy Loading — Room Bounds
| ID | zMin | zMax | Conteúdo |
|----|------|------|----------|
| sala1 | -24 | +20 | Sala inicial, pedestais, tochas |
| corredor1 | -84 | -24 | Penduluns × 3 |
| sala2 | -164 | -84 | Sala grande com inimigos |
| corredor2 | -194 | -164 | Corredor espetos |
| sala3 | -234 | -194 | Sala média |
| corredor3 | -284 | -234 | Corredor lava |
| sala4 | -314 | -284 | Sala com boss menor |
| corredor4 | -354 | -314 | Corredor com penduluns |
| sala5 | -454 | -354 | Sala final com poços de lava |

### CRÍTICO — world_level3.js
Toda a geometria usa `_getTarget()` em vez de `worldGroup.add()` directamente:
- `_getTarget()` devolve `_activeRoom ?? worldGroup`
- `_addCollider(mesh)` regista no array global E no `_roomGroups[id].ownColliders`
- Funções assíncronas (`loadBreakableCrate`, `loadCeilingProp`) capturam o target no momento da chamada:
  ```js
  const targetGroup = _getTarget(); // capturado antes do callback async
  ```
- O `roomActivator` é exportado no `layout` para `app.js` o registar

---

## Portas — Regras de Colisão

Portas têm `userData.isOpen` (boolean). Quando abertas, movem-se para `userData.openY`.

**CRÍTICO**: O spatial hash guarda boxes estáticas calculadas em `rebuild()` (porta fechada).  
A `colideComMundo()` recalcula a box em tempo real para portas e elevadores:
```js
const testBox = (c.userData.isOpen !== undefined || c.userData.isElevator)
    ? new THREE.Box3().setFromObject(c)
    : box;
```
Sem isto, portas abertas continuam a bloquear o jogador (box cacheada desatualizada).

---

## Regras de Arquitetura (aprendidas com bugs)

| Regra | Motivo |
|---|---|
| Torch groups → `worldGroup.add()`, NUNCA `scene.add()` | Não são removidos no `unload()` se na scene directamente |
| Pisos → adicionar a `colliders` em `createFloor()` | O raycaster de chão usa `colliders` |
| Tetos → `BoxGeometry(w, 0.25, d)` + `skipGroundRay = true` | Colisão sólida sem artifacts |
| Portas/elevadores → box recalculada em tempo real em `colideComMundo()` | Box cacheada do spatial hash fica stale quando o objeto se move |
| `let roomActivator` → declarado ANTES de `carregarMapa()` ser chamada | TDZ error se declarado depois da chamada top-level |
| `fogOfWar.js` → `import * as THREE from 'three'` | `window.THREE` é undefined em ES modules |
| Fog plane → fixo no centro do mapa, NÃO segue o jogador | Seguir o jogador invalida os stamps anteriores |
| `_worldToPixel` → usa `centerX/centerZ` fixos | Usar posição do jogador dá sempre pixel (512,512) |
| `startLevel()` → sempre chamar `carregarMapa()` primeiro | Hub continua carregado sem isto |
| Prison bars GLB → `rotation.y = Math.PI/2` | Modelo tem largura no eixo Z |
| Collider invisível síncrono para props GLB críticos | GLB carrega async; sem collider síncrono o jogador pode escapar |

---

## Assets

### `ObjetosExportados/`
| Ficheiro | Uso |
|---|---|
| `shotgun.glb` | Viewmodel da Shotgun (arma 1) |
| `jak_blaster_gun.glb` | Viewmodel do Blaster (arma 3) |
| `shotgunshells.glb` | Pickup visual de munição da Shotgun |
| `medical_container.glb` | Drop de medkit dos inimigos |
| `total_horror_v2_extremly_hd_graphic.glb` | Modelo do Boss |
| `portal.glb` | Portais no Hub |
| `deathmatch.glb` | Decoração da arena deathmatch |
| `low_poly_skeleton_in_cage.glb` | Decoração Sala 1 |
| `dungeonprison_bars__door.glb` | Grades da prisão na salinha |
| `psx_style_low_poly_crate_1.glb` | Caixas quebráveis no Level 3 |
| `rust_key_level2.glb` | Chave do nível 2 |
| `the_green_wizard_gnome_n64_style.glb` | Modelo do Boss Mentiroso (final do Level 3) |

---

## Fases Concluídas

- ✅ Inimigos: Enemy class, 3 aiTypes (Grunt/Flanker/Atirador), A* pathfinding
- ✅ Combate: Shotgun hitscan, RPG físico, Blaster laser, partículas
- ✅ Mundos: Hub, Story (Nível 1+2), Level 3 (5 salas + 4 corredores), Deathmatch
- ✅ Boss Fight: total_horror_v2, HP bar, arena com porta, portal de vitória
- ✅ Boss Robot: Nível 2, portal pós-vitória para Level 3
- ✅ Boss Mentiroso: Nível 3 (Mentiroso), IA de duas fases, movimentação para o centro, ataques mistos (melee/curse) e raio concentrado sem freezes
- ✅ Câmaras: FPS + Minimap ortográfico
- ✅ Áudio: música menu, sons de disparo/reload/pickup/morte
- ✅ Física: movimento Quake, gravidade, salto, raycaster de chão
- ✅ UI: menu, pausa, game over, HUD Quake, Level Select

### Fase 9: Arquitectura Avançada ✅
- ✅ GameState centralizado (GS singleton + localStorage saves)
- ✅ EventBus (Bus singleton pub/sub)
- ✅ WeaponManager (wm: troca/ammo/recoil encapsulados)
- ✅ Spatial Hashing (O(1) colisões)
- ✅ Object Pooling (fireballs sem GC spikes)
- ✅ Lazy Loading Level 3 (RoomActivator)
- ✅ A* Pathfinding (PathGrid com cache)
- ✅ Sistema de Saves (auto-save em eventos)
- ✅ Fog of War Persistente (stamps com coordenadas fixas por mapa)

---

## Próximos Passos

- [ ] Implementar "Continuar Jogo" na UI usando `GS.load()`
- [ ] Hitmarker no crosshair (flash branco/"X") + som ao acertar
- [ ] Pickups de armadura
- [ ] Dificuldade escalável (mais inimigos, mais HP conforme kills)
- [ ] Inimigos na sala do boss antes de o boss aparecer
