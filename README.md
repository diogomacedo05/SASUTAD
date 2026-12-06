# SASUTAD 🎮🔫

Um jogo de tiros na primeira pessoa (FPS) em 3D com estética *retro* inspirado nos clássicos dos anos 90 (*Quake*, *DOOM*, *Unreal* e *Half-Life*), desenvolvido diretamente para o navegador web com **Three.js** e **WebGL**.

Projeto desenvolvido no âmbito da Licenciatura em Engenharia Informática da **Universidade de Trás-os-Montes e Alto Douro (UTAD)**.

---

## ✨ Funcionalidades Principais

* **Motor Gráfico 3D no Browser:** Renderização em tempo real sem necessidade de plugins externos através de WebGL e Three.js.
* **Estética Retro / Low-Poly:** Arquitetura de níveis, texturas e iluminação inspiradas nos FPS clássicos da década de 1990.
* **Sistema de Combate & HUD Clássico:** Interface de utilizador (HUD) integrada com indicadores de vida, munição, mira central e feedback visual de disparo/dano.
* **Controlo em Primeira Pessoa:** Movimentação fluida com suporte para ratos (Pointer Lock API) e teclado.
* **Áudio e Efeitos Sonoros:** Efeitos sonoros espaciais e de ambiente para armas, impactos e interações no cenário.

---

## 🛠️ Tecnologias Utilizadas

* **JavaScript (ES6+)** — Lógica principal do jogo, física básica, gestão de estados e IA dos inimigos.
* **Three.js / WebGL** — Renderização 3D, gestão de câmaras, iluminação, materiais e geometrias.
* **HTML5 & CSS3** — Estrutura da página, *canvas* de renderização e estilização do HUD / menus.

---

## 🚀 Como Executar Localmente

Como o projeto utiliza módulos ES6 e carregamento de recursos externos (texturas, modelos, áudio), deve ser executado através de um servidor web local para evitar bloqueios de CORS do navegador.

### 1. Clonar o repositório
```bash
git clone [https://github.com/diogomacedo05/SASUTAD.git](https://github.com/diogomacedo05/SASUTAD.git)
cd SASUTAD
