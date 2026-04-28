# Tarefas do Sistema de Inimigos (DOOM/Quake style)

## Fase 1: Base (Concluído)
- [x] Criar a classe base do Inimigo (`enemy.js`)
- [x] Implementar Máquina de Estados (IDLE, CHASE, ATTACK)
- [x] Implementar sistema de navegação e colisões (deslizar nas paredes existentes)
- [x] Colisão Inimigo-Inimigo e Inimigo-Jogador
- [x] Adicionar representação visual (Sackboy)
- [x] Integrar os inimigos no ficheiro principal (`app.js`)
- [x] Adicionar sistema de vida (HP) ao jogador e dano causado pelo inimigo

## Fase 2: Inteligência Artificial (Concluído)
- [x] Adicionar suporte a múltiplos cérebros (aiType) e velocidades personalizadas
- [x] Inimigo 1: Implementar sistema de Patrulha (andar aleatoriamente num raio curto)
- [x] Inimigo 1: Implementar Raycasting para Linha de Visão (só persegue se não houver paredes)
- [x] Inimigo 2: Implementar Predição de Velocidade do Jogador (Emboscada/Flanking)
- [x] Atualizar o `app.js` com a nova configuração

## Fase 3: Sistema de Combate (Concluído)
- [x] Apanhar Lança-Mísseis do chão (colar ao ecrã do jogador)
- [x] Apanhar Munições (+10 balas por caixa)
- [x] Respawn de Munições (transparente durante 10 segundos)
- [x] Disparar Projéteis Físicos (amarelos brilhantes, 40m/s de velocidade)
- [x] Dar dano aos Inimigos (2 tiros para morrerem)
- [x] Inimigos caem para o chão ao morrer e perdem colisão
