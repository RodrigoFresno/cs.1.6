# CS 1.6 — protótipo web pro iPhone (só engine + casca)

Casca landscape que roda Counter-Strike 1.6 no navegador com a engine aberta
Xash3D FWGS (WebAssembly) + cs16-client. **Nenhum arquivo do jogo da Valve
está neste pacote**: o jogador seleciona uma vez o ZIP com as pastas
`valve/` e `cstrike/` da cópia dele, e o ZIP fica guardado só no aparelho
(IndexedDB). Fluxo no iPhone: abrir o link no Safari → Compartilhar →
Adicionar à Tela de Início → abrir pelo ícone → selecionar o ZIP uma vez →
depois é só tocar em Jogar.

## Arquivos

- `index.html`, `main.js` — casca, seleção do ZIP, IndexedDB, boot da engine
- `touch.cfg` — perfil de toque nativo da engine (esquerda anda, direita mira,
  atirar/alt/pular/agachar/recarregar/usar/comprar/time/placar/console/bots),
  baseado no perfil padrão do cs16-client; o editor visual da engine
  (`touch_enableedit`, botão de engrenagem) permite rearranjar no aparelho
- `sw.js`, `manifest.webmanifest` — cache só da casca+engine, tela cheia landscape
- `icon-512.png`, `icon-180.png` — arte oficial do próprio jogo
  (`cstrike/cstrike.ico`, maior quadro 256×256, ampliado pra 512; 180 exato)
- `engine/xash3d-fwgs/` — pacote npm `xash3d-fwgs@1.2.1` (engine WASM, renderer
  WebGL2, extras de toque/fonte); imports relativos corrigidos com `.js`
  pra rodar sem bundler
- `engine/cs16-client/` — `cs16-client@0.1.2`: client/menu/server/YaPB WASM +
  `touch-extras.pk3` (só arquivos de toque/menu do cliente aberto, 144
  arquivos; sons/mapas do extras original ficaram fora de propósito)
- `engine/fflate.js` — `fflate@0.8.2`, descompacta o ZIP no navegador
- `peer.js` — PeerJS 1.5.5 (MIT), só a sinalização WebRTC do multiplayer
  P2P; a partida roda direta entre os dois aparelhos, sem servidor de jogo
- `*.b64` — binários da engine (WASM/PK3) e ícones em base64, porque o conector do GitHub só grava texto; a casca decodifica no navegador e entrega os bytes originais pra engine

## Reproduzir as dependências

Os nomes com escopo do spike (`@yohimik/...`) não existem mais no npm. Hoje:
`xash3d-fwgs@1.2.1` e `fflate@0.8.2` estão no npm (o primeiro marcado como
deprecated); `cs16-client@0.1.2` foi despublicado do npm em 2026-09-08 e só
foi encontrado no espelho npmmirror. Por isso os WASM já vão copiados em
`engine/` — o pacote é estático e não precisa de build nem Docker.

## Licenças

Engine Xash3D FWGS e cs16-client são projetos abertos (GPL); manter os
avisos e o código-fonte correspondente ao redistribuir. Os arquivos do jogo
(mapas/modelos/sons da Valve) nunca entram no pacote, no Space ou no GitHub —
ficam no ZIP do jogador, no aparelho dele.

## Limites conhecidos do protótipo

- Toque/multitouch/FPS/memória no Safari só o iPhone do Rodrigo prova.
- Descompactar 254,7 MiB de ZIP na memória a cada abertura pode pesar;
  medir no aparelho.
- Multiplayer: P2P WebRTC entre dois aparelhos pelo mesmo link (criar sala
  com código / entrar com código, bots completam o 5x5). A sinalização usa
  o broker público gratuito do PeerJS; cada jogador precisa do ZIP guardado
  no próprio aparelho.
