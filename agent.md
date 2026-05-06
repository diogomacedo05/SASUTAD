# SASUTAD — Estado do Projeto (FPS estilo Quake / Three.js)

## Ficheiros Principais
- `index.html` — Menu, HUD CSS, modais (controlos, luzes, pausa, game over)
- `js/app.js` — Lógica principal: cena, câmaras, luzes, jogador, combate, loop
- `js/world.js` — Construção do mundo: salas, corredores, materiais, texturas, objetos complexos
- `js/enemy.js` — Classe Enemy: máquina de estados, IA, colisões, animação de morte

---

## Fase 1: Base do Inimigo (Concluído)
- [x] Criar a classe base do Inimigo (`enemy.js`)
- [x] Implementar Máquina de Estados (IDLE, CHASE, ATTACK, DEAD)
- [x] Implementar sistema de navegação e colisões (sliding nas paredes)
- [x] Colisão Inimigo-Inimigo e Inimigo-Jogador
- [x] Adicionar representação visual (Sackboy.glb)
- [x] Integrar os inimigos no ficheiro principal (`app.js`)
- [x] Adicionar sistema de vida (HP) ao jogador e dano causado pelo inimigo

## Fase 2: Inteligência Artificial (Concluído)
- [x] Suporte a múltiplos cérebros (aiType) e velocidades personalizadas
- [x] Inimigo 1 (Sackboy): Patrulha aleatória + Raycasting para Linha de Visão
- [x] Inimigo 2 (Gangnam): Predição de velocidade do jogador (Emboscada/Flanking)
- [x] Separação entre inimigos para não se sobreporem

## Fase 3: Sistema de Combate (Concluído)
- [x] Apanhar Lança-Mísseis do chão (viewmodel colado à câmara)
- [x] Apanhar Munições (+10 balas por caixa, respawn em 10s)
- [x] Disparar Projéteis Físicos (cilindros laranjas, 30m/s)
- [x] Efeito de coice visual na arma ao disparar
- [x] Colisão míssil com paredes, chão e inimigos
- [x] Splash Damage em área (raio 4m): 60 dano direto, 30 dano de onda
- [x] Shockwave visual (esfera amarela expansiva)
- [x] Partículas de Explosão: 25 esferas coloridas com física (gravidade, fade, shrink)
- [x] Inimigos caem para o chão ao morrer e perdem colisão

## Fase 4: Mundo e Cenário (Concluído)
- [x] Sala 1 (40×40) + Corredor (6×15) + Sala 2 (30×20)
- [x] Texturas importadas: `wall_stone.png`, `floor.png`, `ammunition.png`, `porta.svg`
- [x] Materiais nativos: teto (DoubleSide, cor cinzenta), capitel dos pilares, suportes das tochas
- [x] Porta animada (abre para cima via `MathUtils.damp`) com sistema de interação (tecla E)
- [x] **OBJETO COMPLEXO 1** — Lança-mísseis: Box + Cylinder + Cylinder (materiais nativos)
- [x] **OBJETO COMPLEXO 2** — Caixa de Munições: Box + 4× Box edges (textura + nativo)
- [x] **OBJETO COMPLEXO 3** — Tocha de Parede: Box + Cylinder + Cylinder + Torus + Cone + Sphere
  - Material nativo metálico (suporte), textura wall_stone (cup), emissivo (chama + brasa)
  - PointLight dinâmica por tocha; 8 tochas espalhadas pelo mapa
  - Flickering animado no game loop (intensidade + escala da chama)
- [x] **OBJETO COMPLEXO 4** — Pilares de Pedra: Cylinder (base) + Cylinder (fuste) + Cylinder (capitel)
  - Fuste com textura wall_stone; base e capitel com material nativo escuro
  - 4 pilares na Sala 1 com colisão ativa
- [x] Modelos 3D importados: `Samba Dancing.fbx`, `sackboy.glb`, `gangnam_style_sackboy.glb`

## Fase 5: Câmaras e Luzes (Concluído)
- [x] Câmara Perspetiva (FPS) — câmara principal
- [x] Câmara Ortográfica — minimap sempre visível no canto superior direito (setScissor/setViewport)
  - Tecla M alterna para modo mapa fullscreen (fog desligado, ambient max)
- [x] AmbientLight (0.2) + DirectionalLight (sombras) + 2× PointLight por sala
- [x] Tochas: 8 PointLights dinâmicas com flickering sinusoidal
- [x] Sistema interativo de luzes: teclas 1/2/3/4 e Lighting Settings modal
  - 1: Ambient | 2: Directional | 3: Point Lights | 4: Wall Torches
- [x] lil-gui (tecla I): Lighting / Character / World folders

## Fase 6: UI e Feedback ao Jogador (Concluído)
- [x] Ecrã de entrada "CLICK TO ENTER" (para ativar áudio no browser)
- [x] Menu principal com título flickering (animação CSS)
- [x] Modal de Controlos + Modal de Lighting Settings
- [x] Menu de Pausa (ESC) com Resume, Lighting, Controls, Quit
- [x] Crosshair circular vermelho (visível só em jogo)
- [x] HUD: `HP: X | AMMO: X | KILLS: X` (Courier New, canto inferior esquerdo)
- [x] Flash vermelho ao receber dano
- [x] Dica de interação "Prime E para abrir/fechar porta"
- [x] **Ecrã de Game Over** com animação pulse-red, kills da sessão, botões PLAY AGAIN / QUIT
  - PLAY AGAIN reseta tudo sem reload (HP, ammo, kills, inimigos, arma, câmara)
- [x] Kill Counter: incrementa quando inimigo morre, exibido no HUD e no Game Over

## Fase 7: Áudio (Concluído)
- [x] `THREE.Audio` + `THREE.AudioListener` na câmara
- [x] `music.mp3` em loop: volume 0.5 no menu, 0.25 durante o jogo
- [x] Ecrã de entrada necessário para ativar contexto de áudio (política do browser)

## Fase 8: Física e Movimento (Concluído)
- [x] Movimento FPS estilo Quake: aceleração, fricção, inércia (`lerp`)
- [x] Sliding em paredes (separação X e Z independente)
- [x] Gravidade + Salto (Space) + deteção de chão
- [x] Head Bobbing ao andar/correr (Shift para sprint)
- [x] Nevoeiro exponencial (`FogExp2`) para feeling retro

---

## Critério Académico: "Construção de Objetos 3D Complexos"

| Objeto | Geometrias | Material Nativo | Textura Importada |
|---|---|---|---|
| Lança-mísseis | Box + Cylinder + Cylinder | ✅ metal, dark red | ❌ |
| Caixa de Munições | Box + 4× Box edges | ✅ metal edges | ✅ ammunition.png |
| Tocha de Parede | Box + Cyl + Cyl + Torus + Cone + Sphere | ✅ iron, emissive flame/ember | ✅ wall_stone.png no cup |
| Pilar de Pedra | Cylinder × 3 (base + fuste + capitel) | ✅ dark capital | ✅ wall_stone.png no fuste |
| Modelos importados | GLB × 2 + FBX × 1 | — | ✅ texturas embutidas |

**Total: 4 objetos complexos com primitivas + 3 modelos importados ✅**

---

## Melhorias Possíveis (Futuro)
- [ ] Sons de jogo: tiro, pickup, morte de inimigo (PositionalAudio 3D)
- [ ] Sala 3 / área secreta atrás da Sala 2
- [ ] Barra de saúde por cima dos inimigos (Sprite)
- [ ] Crosshair vermelho quando aponta para inimigo (Raycaster)
- [ ] Sistema de ondas (inimigos fazem respawn após todos morrerem)
- [ ] Inimigo Boss com mais vida e comportamento diferente
