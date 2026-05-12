# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais

- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/worldManager.js` — **NOVO** Gestor dinâmico de mundos: carrega/destrói mapas ao entrar em portais
- `js/worlds/world_hub.js` — **NOVO** Sala inicial (Quake-style Hub com leões, fontes e 3 corredores coloridos)
- `js/worlds/world_story.js` — **NOVO** Sala 1 + Corredor + Sala 2 + Nível 2 (Modo História)
- `js/worlds/world_deathmatch.js` — **NOVO** Arena Deathmatch (arena com obstáculos e tochas azuis)
- `js/world.js` — *(Legado — mantido como referência; substituído pelo WorldManager)*
- `js/enemy.js` — Classe Enemy: máquina de estados, IA, colisões, animação de morte

---

## Arquitetura de Mundos (WorldManager)

O sistema de mundos foi refatorado para **carregamento dinâmico**. Em vez de todos os mapas existirem no mesmo espaço world-space em simultâneo (o que causava lag), o `WorldManager` carrega apenas o mapa necessário e destrói o anterior ao mudar.

### Fluxo

```
Jogo inicia → WorldManager.load('hub')
↓
Jogador entra no corredor vermelho → WorldManager.unload() → WorldManager.load('story')
↓
Jogador entra no corredor azul   → WorldManager.unload() → WorldManager.load('deathmatch')
```

### WorldManager API

| Método          | Descrição                                              |
|-----------------|--------------------------------------------------------|
| `load(mapId)`   | Carrega um mapa (`'hub'`, `'story'`, `'deathmatch'`)   |
| `unload()`      | Destrói o mapa atual e liberta memória (dispose)       |
| `getCurrent()`  | Retorna o resultado atual sem recarregar               |
| `mapId`         | Getter com o ID do mapa atual                          |

### Retorno de cada módulo de mapa

Cada `buildXxx()` devolve:
```js
{
  worldGroup,       // THREE.Group — toda a geometria do mapa
  colliders,        // Array de meshes para deteção de colisão
  tetos,            // Array de tetos para esconder no minimap
  torchLights,      // Array de { light, flameMesh, emberMesh } para flickering
  portas,           // Array de meshes de portas (world_story.js)
  objetosAnimados,  // Array de meshes que rodam por frame (world_story.js)
  layout            // Objeto com coordenadas de spawn e dimensões
}
```

---

## Fase 1: Base do Inimigo (Concluído)

- [X] Criar a classe base do Inimigo (`enemy.js`)
- [X] Implementar Máquina de Estados (IDLE, CHASE, ATTACK, DEAD)
- [X] Implementar sistema de navegação e colisões (sliding nas paredes)
- [X] Colisão Inimigo-Inimigo e Inimigo-Jogador
- [X] Adicionar representação visual (Grunt — `Models/grunt.glb`)
- [X] Suporte a modelos rigados (clone via `SkeletonUtils` para `SkinnedMesh`)
- [X] Corrigir "hit feedback" no inimigo certo (materiais clonados por inimigo)
- [X] Hitbox dinâmica por inimigo (raio/offset calculados pelo tamanho real do modelo)
- [X] Integrar os inimigos no ficheiro principal (`app.js`)
- [X] Adicionar sistema de vida (HP) ao jogador e dano causado pelo inimigo

## Fase 2: Inteligência Artificial (Concluído)

- [X] Suporte a múltiplos cérebros (aiType) e velocidades personalizadas
- [X] Inimigo 1 (Grunt Normal): Patrulha aleatória + Raycasting para Linha de Visão
- [X] Inimigo 2 (Grunt Veloz): Predição de velocidade do jogador (Emboscada/Flanking)
- [X] Separação entre inimigos para não se sobreporem

## Fase 3: Sistema de Combate e Novas Armas (Concluído)

- [X] Apanhar Lança-Mísseis do chão (viewmodel colado à câmara)
- [X] **NOVA ARMA: Shotgun** (Modelo `.glb` importado)
  - [X] Hitscan com múltiplos pellets (spread leve) + oclusão por paredes
  - [X] Sons dedicados (`shotgunsound.wav` e `reloadshotgun.wav`)
  - [X] Perspetiva centrada Quake-style
- [X] Munições separadas: `municaoShotgun` (30) e `municaoRPG` (0)
- [X] Modelos de munição diferenciados (Crate para RPG, `shotgunshells.glb` para Shotgun)
- [X] **Muzzle Flash:** Clarão de luz dinâmico ao disparar qualquer arma
- [X] **Weapon Bobbing:** Movimento sinusoidal da arma ao caminhar
- [X] Disparar Projéteis Físicos (RPG) e Splash Damage em área
- [X] Inimigos caem para o chão ao morrer e perdem colisão

### Balanceamento atual (rápido)

- Shotgun: pensada para matar um inimigo (~100 HP) em ~6 tiros (depende do spread/distância)
- RPG: pensado para matar em ~2 hits em cheio ou ~3 no raio de explosão

## Fase 4: Mundo e Cenário (Concluído + Refatorado)

- [X] Sala 1 (40×40) + Corredor (6×15) + Sala 2 (30×20)
- [X] **HUB Principal Quake-style:** Sala inicial com leões nas fontes, degraus de spawn, 3 corredores coloridos (verde/vermelho/azul) e portais de seleção de modo
- [X] **Sistema WorldManager:** Carregamento dinâmico de mapas para eliminar lag
- [X] **Modelos Decorativos:** Leões (`patan_dhoka_lion`) sobre fontes de água/lava, Gaiolas com Esqueleto (`low_poly_skeleton_in_cage`) na Sala 1
- [X] **Nova Arena Deathmatch:** Arena isolada (60x60) com obstáculos e tochas azuis
- [X] Bloco de Nível 2 (80x80) com teto elevado
- [X] Texturas importadas: `wall_stone.png`, `floor.png`, `ammunition.png`, `porta.svg`
- [X] **OBJETOS COMPLEXOS:** Lança-mísseis, Caixa de Munições, Tocha de Parede, Pilares
- [X] Tochas com cores dinâmicas por corredor (Verde=Níveis, Vermelho=História, Azul=Deathmatch)
- [X] Aviso de UI ao entrar em cada corredor (texto colorido no ecrã)
- [X] Teto mais claro para melhor visibilidade

## Fase 5: Câmaras e Luzes (Concluído)

- [X] Câmara Perspetiva (FPS) + Câmara Ortográfica (Minimap)
- [X] Sistema interativo de luzes: teclas 7/8/9/0 (Luzes de sala e tochas)
- [X] lil-gui (tecla I): Controlo de iluminação e mundo

## Fase 6: UI e Feedback ao Jogador (Concluído)

- [X] Ecrã de entrada "CLICK TO ENTER"
- [X] Menu principal, Pausa (ESC) e Game Over
- [X] HUD Quake: `HP | KILLS | AMMO` (cor laranja retro)
- [X] HUD dinâmico: mostra a munição da arma que tens na mão
- [X] **Overlay de Seleção de Nível:** Menu integrado ativado ao entrar no portal verde
- [X] **Aviso de corredor:** Texto colorido aparece ao entrar em cada corredor do Hub

## Fase 7: Áudio (Concluído)

- [X] Música de menu (para ao iniciar o jogo)
- [X] Sons de disparo (RPG e Shotgun), reload, pickup e morte
- [X] Helper `carregarSom()` para gestão de memória

## Fase 8: Física e Movimento (Concluído)

- [X] Movimento Quake: aceleração, fricção, inércia
- [X] Deteção de chão dinâmica: funciona em modelos importados e geometrias nativas
- [X] Gravidade e Salto (Space)

---

## Critério Académico: "Construção de Objetos 3D Complexos"

| Objeto              | Geometrias                              | Material Nativo               | Textura Importada          |
| ------------------- | --------------------------------------- | ----------------------------- | -------------------------- |
| Lança-mísseis       | Box + Cylinder + Cylinder               | ✅ metal, dark red            | ❌                         |
| Caixa de Munições   | Box + 4× Box edges                      | ✅ metal edges                | ✅ ammunition.png          |
| Tocha de Parede     | Box + Cyl + Cyl + Torus + Cone + Sphere | ✅ iron, emissive flame/ember | ✅ wall_stone.png no cup   |
| Pilar de Pedra      | Cylinder × 3 (base + fuste + capitel)   | ✅ dark capital               | ✅ wall_stone.png no fuste |
| Modelos importados  | Shotgun, Inimigos, Portal, Leões, Gaiola| —                             | ✅ texturas embutidas      |

---

## Próximos Passos (Sugestões)

- [ ] Integrar WorldManager no `app.js` (substituir imports do `world.js` legado)
- [ ] Lógica de vitória (Ex: "Chega ao Slipgate para vencer")
- [ ] Partículas de sangue/impacto ao atingir inimigos com a Shotgun
- [ ] Hitmarker no crosshair (flash branco/"X") + som curtinho ao acertar
- [ ] Pickups de vida/armadura
- [ ] Dificuldade escalável (mais inimigos, mais HP, mais speed conforme kills)
