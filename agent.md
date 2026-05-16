# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais

- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/worldManager.js` — Gestor dinâmico de mundos: carrega/destrói mapas ao entrar em portais
- `js/worlds/world_hub.js` — Sala inicial (Quake-style Hub com leões, fontes e 3 corredores coloridos)
- `js/worlds/world_story.js` — Sala 1 + Corredor + Sala 2 + Nível 2 (Modo História)
- `js/worlds/world_deathmatch.js` — Arena Deathmatch (arena com obstáculos e tochas azuis)
- `js/worlds/world_placeholder.js` — Placeholder Nível 3 (sala simples com cubo azul, "EM BREVE")
- `js/world.js` — *(Legado — mantido como referência; substituído pelo WorldManager)*
- `js/enemy.js` — Classe Enemy: máquina de estados, IA, colisões, animação de morte

---

## Arquitetura de Mundos (WorldManager)

O sistema de mundos usa **carregamento dinâmico**. Em vez de todos os mapas existirem em simultâneo no world-space, o `WorldManager` carrega apenas o mapa necessário e destrói o anterior ao mudar de nível.

### Fluxo

```
Jogo inicia → carregarMapa('hub')        [salaAtual = 0]
↓
Corredor vermelho → carregarMapa('story')        [salaAtual = 1 ou 2]
Corredor azul     → carregarMapa('deathmatch')   [salaAtual = 3]
Level Select:
  startLevel(1) → carregarMapa('story')          [salaAtual = 1]
  startLevel(2) → carregarMapa('story')          [salaAtual = 2]
  startLevel(3) → carregarMapa('placeholder')    [salaAtual = 3] — EM BREVE
  startLevel(4) → carregarMapa('deathmatch')     [salaAtual = 3] — hub portal
```

### carregarMapa(mapId) — o que faz

1. `worldManager.unload()` — remove `worldGroup` da cena, faz `dispose()` de geometrias/materiais
2. `worldManager.load(mapId)` — executa `buildHub/Story/Deathmatch/Placeholder()`, adiciona `worldGroup` à cena
3. Limpa e repopula: `colliders`, `tetos`, `torchLights`, `portas`, `objetosAnimados`, `layout`
4. Reseta portais, portas e estado de jogo relevante

### CRÍTICO — Referências de Pickups

Os modelos de pickup (`weaponPickupModel`, `ammoRPGModel`, `ammoShotgunModel`) são `let` e **têm de ser atualizados** após cada `carregarMapa('story')` via:

```js
atualizarReferenciasPickups(); // Após qualquer carregarMapa('story')
```

Esta função lê `objetosAnimados[0..2]` e anexa o `shellsModel` (shotgunshells.glb) ao `ammoShotgunModel`.

### WorldManager API

| Método          | Descrição                                                            |
|-----------------|----------------------------------------------------------------------|
| `load(mapId)`   | Carrega um mapa (`'hub'`, `'story'`, `'deathmatch'`, `'placeholder'`)|
| `unload()`      | Destrói o mapa atual e liberta memória (dispose)                     |
| `getCurrent()`  | Retorna o resultado atual sem recarregar                             |
| `mapId`         | Getter com o ID do mapa atual                                        |

### Retorno de cada módulo de mapa

Cada `buildXxx()` devolve:
```js
{
  worldGroup,       // THREE.Group — toda a geometria do mapa
  colliders,        // Array de meshes (paredes, pisos, EXCLUINDO tetos marcados com skipGroundRay)
  tetos,            // Array de tetos para esconder no minimap
  torchLights,      // Array de { light, flameMesh, emberMesh } para flickering
  portas,           // Array de meshes de portas (world_story.js)
  elevadores,       // Array de plataformas de elevador (world_story.js)
  objetosAnimados,  // [weapon1, ammoRPG, ammoShotgun] — rodam por frame (world_story.js)
  bossDoor,         // Mesh da porta do boss (world_story.js) — auto-abre quando jogador se aproxima
  bossSpawn,        // THREE.Vector3 com spawn do boss no centro da arena (world_story.js)
  layout            // Objeto com coordenadas de spawn e dimensões
}
```

---

## Regras de Arquitetura (aprendidas com bugs)

| Regra | Motivo |
|---|---|
| Torch groups → `worldGroup.add()`, NUNCA `scene.add()` | Se adicionados à scene diretamente, não são removidos no `unload()` e persistem em todos os mapas |
| Pisos → adicionar a `colliders` em `createFloor()` | O raycaster de chão (`_rayDown`) usa `colliders` para detetar o chão dinamicamente |
| Tetos → `BoxGeometry(w, 0.25, d)` + `skipGroundRay = true` | BoxGeometry dá colisão sólida (evita artifacts de textura e o jogador atravessa o teto ao saltar) |
| Painéis duplos (teto/chão do 2º andar) → `PlaneGeometry` com `matCeiling` + `DoubleSide`, SEM `skipGroundRay`, adicionado a `colliders` | Servem como teto visível do 1º andar E chão detetável pelo raycaster no 2º andar |
| Elevadores → `worldGroup.add()` + `colliders.push()` + `userData.isElevator` | O raycaster de chão deteta a plataforma automaticamente e empurra o jogador para cima sem código extra |
| Hub portals → `hubPortals[]` na scene, não no worldGroup | Controlados por visibilidade; são tornados invisíveis mas não destruídos ao sair do hub |
| `startLevel()` → sempre chamar `carregarMapa()` primeiro | Sem isto, o jogador é teletransportado mas o hub continua carregado (sem geometria no destino) |
| `layout.spawn` para deathmatch/placeholder, NÃO `layout.deathmatch` | A chave no layout é `spawn: Vector3` |
| `loadDecorProp` só corrige Y | Para GLBs Sketchfab com offsets X/Z, usar loader dedicado com `bbox.getCenter()` para centrar nos 3 eixos |
| Paredes de limite (backrooms) → usar coordenadas Z absolutas explícitas | Fórmulas relativas (ex. `glbZ-40+brBound`) podem colidir com outras salas |
| Prison bars GLB → `rotation.y = Math.PI/2` | O modelo tem a largura no eixo Z; rodar para ficar a bloquear a direção certa |
| Adicionar collider invisível síncrono para props GLB críticos | O GLB carrega de forma assíncrona — sem collider síncrono, o inimigo pode escapar antes do modelo aparecer |

---

## Layout do world_story.js (Nível 2 — Salinha expandida)

### Constantes chave

```js
const srW = 36, srD = 25         // Salinha expandida (era 20×15)
const extN = -48                  // Parede norte da extensão lava
const northWallZ = -24            // Parede norte original da Sala 2
const srN = -73                   // Parede norte da salinha
const stairStartZ = -73           // Início das escadas (junto à parede norte salinha)
const bossRoomZS = -85            // Parede sul da sala do boss
const bossFloorY = 6              // Chão da sala do boss
const bossRoomZc = -115           // Centro Z da sala do boss
const bossRoomZN = -145           // Parede norte da sala do boss
const secFloorY = -8              // Chão das backrooms (underground)
const glbZ = -130                 // Centro Z do GLB das backrooms
```

### Zonas de dano

```js
lavaZone: {
    zMin: extN + 3.5,   // = -44.5 (plataforma de saída não dá dano)
    zMax: northWallZ - 2.0,
}
// Camera threshold: camara.position.y < 3.05 (eye height = floor + 3)
```

### Geyser damage (app.js)

```js
// g.t armazenado por frame no loop de animação
// Raio do geyser: r = 0.55 * (1 + g.t * 0.5) + 0.5
// Dano: 12 HP a cada 0.35s quando dentro do raio E geyser ativo (g.t >= 0.3)
```

### Backrooms — Limites

```js
const brWallH  = Math.abs(secFloorY) + 1   // 9u (y=-8 a y=+1, só underground)
const brSouthZ = glbZ + 50    // z=-80  (NÃO usa fórmula relativa à salinha)
const brNorthZ = glbZ - 120   // z=-250
const brWestX  = stairX - 130 // x=10
const brEastX  = stairX + 130 // x=270
```

### Inimigos (indices em `inimigos[]`)

| Índice | Tipo | Sala | Posição |
|--------|------|------|---------|
| 0–3    | StoneSentinel | Nível 1 | Sala 1 / Labirinto |
| 4–10   | StoneSentinel | Nível 2 | Sala 2 / Labirinto / Salinha |
| 10     | StoneSentinel | Nível 2 | Guarda prisão (154, 0, -68) |
| 11+    | — | Nível 3 | (reservado para boss room) |

---

## Fases Concluídas

### Fase 1: Base do Inimigo ✅
- Classe Enemy, máquina de estados, navegação, colisões, modelos rigados, hitbox dinâmica

### Fase 2: Inteligência Artificial ✅
- aiType: Grunt Normal (patrulha + LoS), Grunt Veloz (flanking), Atirador (projéteis remotos)

### Fase 3: Sistema de Combate e Novas Armas ✅
- Shotgun (hitscan + spread), RPG (projéteis físicos), Muzzle Flash, Weapon Bobbing
- Munições separadas, Pickups de medkit e ammo

### Fase 4: Mundo e Cenário ✅
- Hub Quake-style, WorldManager dinâmico, Sala 1 + Corredor + Sala 2
- Nível 2 completo: labirinto, sala de lava com geysers, salinha com prisão e guarda
- **Escadas** da salinha para a sala do boss (6 degraus, y=0→6, z=-73→-85)
- **Sala do Boss** (60×60×14, chão y=6) — grande, pronta para boss e inimigos
- **Backrooms** (underground, secFloorY=-8) com portal de regresso
- Placeholder Nível 3 (`world_placeholder.js`) — sala simples com cubo azul

### Fase 5: Câmaras e Luzes ✅
- FPS + Minimap ortográfico, teclas 7/8/9/0, lil-gui

### Fase 6: UI e Feedback ✅
- Ecrã de entrada, menu, pausa, game over, HUD Quake
- **Level Select** (portal verde): Level 1, Level 2 (WIP), Level 3 (EM BREVE), Cancel

### Fase 7: Áudio ✅
- Música de menu, sons de disparo/reload/pickup/morte

### Fase 8: Física e Movimento ✅
- Movimento Quake, gravidade, salto, deteção de chão via raycaster

### Fase 9: Boss Fight ✅
- Boss `total_horror_v2`: idle/walk/attack near/attack far/dead
- Arena 24×24 no 2º andar, porta auto-abre, HP bar, portal de vitória após boss morrer

---

## Assets

### `ObjetosExportados/`

| Ficheiro | Uso |
|---|---|
| `shotgun.glb` | Viewmodel da Shotgun (arma 1) |
| `shotgunshells.glb` | Pickup visual de munição da Shotgun |
| `medical_container.glb` | Drop de medkit dos inimigos |
| `total_horror_v2_extremly_hd_graphic.glb` | Modelo do Boss |
| `portal.glb` | Portais no Hub (3 clones) |
| `deathmatch.glb` | Decoração da arena deathmatch |
| `low_poly_skeleton_in_cage.glb` | Decoração Sala 1 (4 cantos, y=5) |
| `dungeonprison_bars__door.glb` | Grades da prisão na salinha (com collider síncrono invisível) |

---

## Critério Académico: "Construção de Objetos 3D Complexos"

| Objeto              | Geometrias                              | Material Nativo               | Textura Importada          |
| ------------------- | --------------------------------------- | ----------------------------- | -------------------------- |
| Lança-mísseis       | Cylinder + Box + Torus + Sphere         | ✅ metal, orange, glow emissive| ❌                         |
| Caixa de Munições (RPG) | 2× Cylinder + Torus + Nozzle caps  | ✅ dark capsule + glow core   | ❌                         |
| Tocha de Parede     | Box + Cyl + Cyl + Torus + Cone + Sphere | ✅ iron, emissive flame/ember | ✅ wall_stone.png no cup   |
| Pilar de Pedra      | Cylinder × 3 (base + fuste + capitel)   | ✅ dark capital               | ✅ wall_stone.png no fuste |
| Modelos importados  | Shotgun, Inimigos, Portal, Leões, Gaiola com Esqueleto, Medkit, Shells, Prison Bars | — | ✅ texturas embutidas |

---

## Próximos Passos

- [ ] Boss real na sala do boss (60×60 acima das escadas da salinha)
- [ ] Inimigos na sala do boss antes de o boss aparecer
- [ ] Hitmarker no crosshair (flash branco/"X") + som curtinho ao acertar
- [ ] Pickups de armadura
- [ ] Dificuldade escalável (mais inimigos, mais HP, mais speed conforme kills)
- [ ] Nível 3 real — substituir placeholder por mapa completo
