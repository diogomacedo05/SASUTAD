# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais

- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/world.js` — Construção do mundo: salas, corredores, materiais, texturas, objetos complexos
- `js/enemy.js` — Classe Enemy: máquina de estados, IA, colisões, animação de morte

---

## NOTA IMPORTANTE (Teste de Mapas)
**O mapa inicial `start.glb` está atualmente ativo apenas para testes de importação.**
- As salas originais (`world.js`) **ainda existem** e estão posicionadas à frente da área de início.
- O jogador começa agora no mapa importado para validar a escala e iluminação.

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
- [X] **MAPA IMPORTADO: `start.glb`** (Área de introdução clássica)
  - [X] Centramento dinâmico via Bounding Box
  - [X] **Snap-to-floor dinâmico:** Raycasting deteta a altura do chão automaticamente
- [X] Texturas importadas: `wall_stone.png`, `floor.png`, `ammunition.png`, `porta.svg`
- [X] **OBJETOS COMPLEXOS:** Lança-mísseis, Caixa de Munições, Tocha de Parede, Pilares.
- [X] 8 tochas com flickering animado e PointLights dinâmicas

## Fase 5: Câmaras e Luzes (Concluído)

- [X] Câmara Perspetiva (FPS) + Câmara Ortográfica (Minimap)
- [X] Sistema interativo de luzes: teclas 7/8/9/0 (Luzes de sala e tochas)
- [X] lil-gui (tecla I): Controlo de iluminação e mundo (limpo de opções obsoletas)

## Fase 6: UI e Feedback ao Jogador (Concluído)

- [X] Ecrã de entrada "CLICK TO ENTER"
- [X] Menu principal, Pausa (ESC) e Game Over
- [X] HUD Quake: `HP | KILLS | AMMO` (cor laranja retro)
- [X] HUD dinâmico: mostra a munição da arma que tens na mão no momento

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
| Modelos importados  | Shotgun, StartMap, Inimigos             | —                             | ✅ texturas embutidas      |

---

## Próximos Passos (Sugestões)

- [ ] Lógica de vitória (Ex: "Chega ao Slipgate para vencer")
- [ ] Mais salas importadas ou ligar melhor os corredores
- [ ] Partículas de sangue/impacto ao atingir inimigos com a Shotgun
- [ ] Hitmarker no crosshair (flash branco/"X") + som curtinho ao acertar
- [ ] Pickups de vida/armadura (melhora pacing e aumenta tempo de jogo)
- [ ] Pequeno "telegraph" do ataque do inimigo (som/anim mais evidente antes de dar dano)
- [ ] Dificuldade escalável (mais inimigos, mais HP, mais speed conforme kills)
