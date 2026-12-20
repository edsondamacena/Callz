# Funcionalidades

O que o Callz faz, do ponto de vista de quem usa. Vale para o site e para os apps
(o app de computador e o Android abrem o mesmo site).

## Conta

- **Entrar**: usuário e senha criados por um admin. Sem conta: **Solicitar acesso** cria um pedido
  que um admin aprova no painel.
- Contas criadas por admin com senha provisória pedem uma senha nova no primeiro login.
- **Configurações → Conta**: trocar a senha, sons de entrar/sair, live em janela flutuante ao
  minimizar, pop-up como janela livre.

## Salas

- **Geral**: sala fixa, onde todo mundo se encontra.
- **AFK - Ausente**: sala fixa de espera. Ninguém fala nem transmite lá (bloqueado no servidor).
- **Salas próprias**: o **+** ao lado de "Salas de voz" cria uma sala (uma por pessoa) e já entra
  nela. Ela some sozinha uns 20 segundos depois de ficar vazia.
- Trocar de sala é instantâneo: a tela troca na hora e o microfone já aberto passa para a sala nova.
- **Sair** leva para a AFK. Na AFK o botão vira **Desconectar**, que sai da voz de vez.

## Na chamada

Barra de baixo (computador): **Transmitir tela**, **Parar de assistir** (só quando está vendo uma
live) e **Sair**. Microfone, som e configurações ficam no canto inferior esquerdo. No celular a barra
também tem microfone, som e configurações, porque o menu da esquerda fica escondido no ☰.

Ao lado de cada pessoa (lista de salas e cards):

| Ícone | Significa |
|---|---|
| Microfone cortado (vermelho) | Microfone desligado (ou silenciado por um admin) |
| Fone cortado (vermelho) | A pessoa desligou o som: não está ouvindo ninguém |
| Fone cinza | Normal. **Acende em verde e pulsa enquanto a pessoa fala** |

Botão direito em uma pessoa: volume só para você (0–200%), silenciar só para você e, para admins,
silenciar para todos, encerrar live, mover para outra sala e remover da sala.
Admins também arrastam pessoas de uma sala para outra na lista.

Topo: botão para **esconder as salas** (computador) e o de membros (quem está online fora das salas
e quem está offline).

## Transmitir a tela

**Transmitir tela** → escolher a qualidade → escolher a tela:

- **Normal**: 720p, 30 fps. Leve e fluido. Padrão.
- **Máxima qualidade**: 1080p, 60 fps. Para jogos e vídeos.

Marque **"Transmitir o som do computador"** para enviar o som junto. Atenção ao navegador:

- **Chrome/Edge no Windows**: o som só vai se escolher **Tela inteira** e marcar
  **"Compartilhar áudio do sistema"** (ou uma aba com "Compartilhar áudio da guia").
  Escolhendo **Janela**, vai sem som.
- **App Callz no Windows**: envia o som do computador sozinho, sem a voz da chamada.
- **Linux**: o navegador só envia som ao compartilhar uma **aba**.

Se a live sair sem som, quem transmite recebe o aviso "Sua live está sem som" e quem assiste
vê o selo **SEM SOM** ao lado do AO VIVO.

Uma live por sala: se alguém já está transmitindo, os outros esperam.

## Assistir uma live

A live não é baixada até a pessoa clicar em **Assistir** (economiza internet).

- Enquanto assiste, os cards das pessoas somem e a live ocupa o espaço.
- No alto da live: **AO VIVO**, quem transmite e **"N assistindo"**. Passe o mouse para ver quem.
- Controles (aparecem ao mexer o mouse): volume da live, preencher a tela (corta as bordas),
  pop-up, modo foco, tela cheia e parar de assistir.
- **Tarjas pretas** da imagem são detectadas e cortadas automaticamente.
- **Modo foco**: esconde salas, membros, cards e barra; só a live. Os botões de salas e membros
  continuam abrindo as laterais.
- **Janela pequena**: a live vai para dentro do card de quem transmite, sem parar.
- Teclas: **F** tela cheia, **P** pop-up, **Esc** sai do foco/pop-up.

### Pop-up

O botão de pop-up tira a live para uma janela separada (Chrome/Edge):

- **Sempre por cima**: fica por cima de todas as janelas, mas o navegador limita o tamanho.
- **Janela livre**: janela normal, de qualquer tamanho; dá para maximizar na segunda tela
  (botão de maximizar) ou pôr em tela cheia (F). Não fica por cima das outras.

O botão **Janela livre** troca de uma para a outra; a escolha fica salva
(Configurações → Conta → "Pop-up como janela livre"). Na janela principal aparece
"Trazer de volta". No app de computador, o pop-up é a janela flutuante só com o vídeo.

## Atualizações

Ninguém precisa baixar nada:

- **Site e apps**: recarregam sozinhos em até 1 minuto quando sai versão nova. Numa chamada,
  aparece **"Atualizar agora"** (recarrega e volta para a mesma sala, assistindo se estava).
- **App de computador**: baixa a versão nova e instala sozinho quando não está em chamada.
- **Android**: baixa e instala sozinho (Android 12+, a partir da versão 1.2; da 1.1 para cima
  pede uma confirmação única). Precisa da permissão "instalar apps" uma vez.
- **Configurações → Atualizações** mostra as versões e tem "Procurar atualizações".

## Painel de administração (`/admin/`)

- **Usuários**: criar (com senha gerada ou escolhida), renomear, nova senha, tornar/tirar admin,
  desativar, apagar; aprovar ou recusar pedidos de acesso. Em telas estreitas vira cartões.
- **Canais**: ver as salas e quem está nelas, reordenar, renomear e apagar salas próprias.
  As salas fixas não podem ser apagadas.
