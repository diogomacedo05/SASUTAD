# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais

- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/world.js` — Construção do mundo: salas, corredores, materiais, texturas, objetos complexos
- `js/enemy.js` — Classe Enemy: máquina de estados, IA, colisões, animação de morte

---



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

## Fase 4: Mundo e Cenário (Concluído)

- [X] Sala 1 (40×40) + Corredor (6×15) + Sala 2 (30×20)
- [X] **Novo HUB Principal:** Área gigante inicial com 3 corredores e portais de teleporte (`portal.glb`).
- [X] **Modelos Decorativos no Hub:** Importação dos modelos `patan_dhoka_lion_-_nepal_heritage.glb` e `retro.glb`, com colisões físicas aplicadas.
- [X] **Nova Arena Deathmatch:** Sala isolada (50x50) preparada com spawn de inimigos.
- [X] Bloco de Nível 2 (80x80) com teto elevado para maior grandiosidade.
- [X] **Nível 3 (Pit Room):** Sala massiva (100x100) com profundidade (`y=-20`), plataformas em degraus e pilares como obstáculos de cobertura.
- [X] Texturas importadas: `wall_stone.png`, `floor.png`, `ammunition.png`, `porta.svg`
- [X] **OBJETOS COMPLEXOS:** Lança-mísseis, Caixa de Munições, Tocha de Parede, Pilares.
- [X] 8 tochas com flickering animado e PointLights dinâmicas
- [X] Sistema de colisão adaptado a todos os tetos das salas.

## Fase 5: Câmaras e Luzes (Concluído)

- [X] Câmara Perspetiva (FPS) + Câmara Ortográfica (Minimap)
- [X] Sistema interativo de luzes: teclas 7/8/9/0 (Luzes de sala e tochas)
- [X] lil-gui (tecla I): Controlo de iluminação e mundo (limpo de opções obsoletas)

## Fase 6: UI e Feedback ao Jogador (Concluído)

- [X] Ecrã de entrada "CLICK TO ENTER"
- [X] Menu principal, Pausa (ESC) e Game Over
- [X] HUD Quake: `HP | KILLS | AMMO` (cor laranja retro)
- [X] HUD dinâmico: mostra a munição da arma que tens na mão no momento
- [X] **Overlay de Seleção de Nível:** Menu integrado (UI) ativado ao entrar num portal, permite reiniciar estado e saltar para os mapas (Nível 1, 2 e Pit Room).
- [X] Lógica dinâmica de interação de portais com texto contextual conforme a sala (e.g. descida ao fosso).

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
| Modelos importados  | Shotgun, Inimigos, Portal               | —                             | ✅ texturas embutidas      |

---

## Próximos Passos (Sugestões)

- [ ] Lógica de vitória (Ex: "Chega ao Slipgate para vencer")
- [ ] Mais salas importadas ou ligar melhor os corredores
- [ ] Partículas de sangue/impacto ao atingir inimigos com a Shotgun
- [ ] Hitmarker no crosshair (flash branco/"X") + som curtinho ao acertar
- [ ] Pickups de vida/armadura (melhora pacing e aumenta tempo de jogo)
- [ ] Pequeno "telegraph" do ataque do inimigo (som/anim mais evidente antes de dar dano)
- [ ] Dificuldade escalável (mais inimigos, mais HP, mais speed conforme kills)
