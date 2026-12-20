# Callz

*(antes OpenCall. Os nomes técnicos internos, como o pacote `opencall` e a pasta de dados, continuam iguais para as atualizações seguirem.)*

Voz e transmissão de tela para um grupo de amigos, no estilo Discord, auto-hospedado.
Sem chat de texto. No navegador em **https://automationz.ddns.net/callz_web**, página e downloads em https://automationz.ddns.net/callz, app para Windows, Linux e Android.

## Documentação

| Documento | Para quê |
|---|---|
| [docs/funcionalidades.md](docs/funcionalidades.md) | O que o Callz faz, do ponto de vista de quem usa |
| [docs/arquitetura.md](docs/arquitetura.md) | Como funciona por dentro: servidor, LiveKit, app web, apps nativos, API |
| [docs/desenvolvimento.md](docs/desenvolvimento.md) | Compilar, testar localmente e convenções do código |

## Em uma página

- **`server/`**: `opencall-server`, binário Go único. Login, regras das salas, painel `/admin/`
  e o app web (`server/web/`, embutido no binário).
- **LiveKit** (auto-hospedado): o servidor de mídia WebRTC que leva voz e tela entre as pessoas.
- **`desktop/`**: app de computador (Electron) para Windows (.exe) e Linux (.AppImage e .rpm).
- **`android-app/`**: app Android (Capacitor). Voz e assistir lives.
- **`deploy/`**: instalação no servidor (`setup-server.sh`), publicação dos apps

Os apps abrem o site do servidor. Por isso **toda mudança em `server/web/` chega a todo mundo
sem reinstalar nada**: site e apps recarregam sozinhos. Só é preciso gerar app novo quando muda
o código nativo (`desktop/src`, `android-app/android`) ou o ícone.

## Regras principais

- Só entra quem tem usuário (criado no painel ou pedido de acesso aprovado por um admin).
- Salas fixas: **Geral** e **AFK - Ausente**. Cada pessoa pode criar **uma** sala a mais,
  que some sozinha ~20 s depois de ficar vazia.
- **Sair** de uma sala leva para a AFK, onde ninguém fala nem transmite; lá o botão vira **Desconectar**.
- Uma transmissão de tela por sala; quem pedir primeiro fica com a vez (garantido no servidor).
- Só admins: silenciar para todos, mover, remover da sala, encerrar live (botão direito na pessoa).
- Administradores gerais (`ADMIN_USERS`) não podem ser rebaixados, desativados nem apagados.
