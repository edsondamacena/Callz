# Arquitetura

```
 navegador / app Electron / app Android (WebView)
        │  HTTPS (site, API)            │  WebRTC (voz e tela)
        ▼                               ▼
   Caddy ───────────/rtc──────────► LiveKit :7880 (sinalização)
        │                          UDP 50000-60000, UDP 3478, TCP 7881 (mídia)
        └─resto──► opencall-server :8080 ──API admin──► LiveKit
                         │
                      SQLite (/var/lib/opencall/opencall.db)
```

- **opencall-server** (Go, `server/`): contas, sessões, salas, regras e o app web embutido
  (`//go:embed web`). Não passa mídia: só emite tokens do LiveKit com as permissões certas e chama
  a API administrativa do LiveKit (listar, mutar, remover, apagar sala).
- **LiveKit**: SFU WebRTC. Cada sala do Callz é uma sala `ch-<id>` no LiveKit; a identidade de
  cada pessoa é `u<id do usuário>`.
- **App web** (`server/web/`): JavaScript puro, sem build. Usa `livekit-client` (UMD em
  `web/vendor/`). Tudo servido pelo próprio servidor (CSP `script-src 'self'`: nada de script ou
  estilo inline, nem recursos de fora; a fonte Outfit fica em `web/fonts/`).

## Servidor (`server/`)

| Arquivo | O que tem |
|---|---|
| `main.go` | Config por variáveis de ambiente, bootstrap (admins gerais, salas fixas), CLI |
| `handlers.go` | Rotas HTTP, arquivos estáticos (com versão e ETag), login, cabeçalhos de segurança |
| `auth.go` | Senhas (bcrypt), validação, limite de tentativas por IP |
| `db.go` | SQLite: usuários, sessões, salas; migrações por `ALTER TABLE` |
| `rooms.go` | Listagem, criar/renomear/apagar sala, entrar, tela (vaga única), moderação, assistindo, som desligado |
| `rooms_cleanup.go` | Apaga salas próprias vazias (checa o LiveKit a cada 5 s; vazia por 20 s) |
| `livekit.go` | Tokens JWT do LiveKit e chamadas à API (Twirp) com cache curto |
| `presence.go` | Quem está online (chamou a API há pouco) e `GET /api/state` |
| `version.go` | Versão do app web (hash dos arquivos) e `GET /api/version` |

### Estado em memória (`moderation`)

Reinicia do zero quando o servidor reinicia (as chamadas no LiveKit continuam):

- `screen`: quem tem a vaga de transmissão em cada sala (com 30 s de tolerância para escolher a tela).
- `muted`: quem foi silenciado por um admin.
- `watching`: quem está assistindo a live de qual sala (para o "N assistindo").
- `deaf`: quem desligou o som (para o ícone de fone cortado).
- `afkRoom`: a sala AFK. O token de quem entra nela não permite publicar nada.

### Salas

- Tabela `channels` com `permanent` e `afk`. Na inicialização, `ensureFixedRooms` garante a sala
  fixa **Geral** e a **AFK - Ausente** (renomeando as antigas quando preciso).
- Cada usuário pode ter uma sala própria (`maxRoomsPerUser = 1`).
- Salas fixas não podem ser apagadas; as próprias somem vazias (`rooms_cleanup.go`). Se o LiveKit
  não responder, nada é apagado (um 404 do LiveKit conta como vazia: ele esquece salas sem ninguém).

### API

Todas em JSON, autenticadas por `Authorization: Bearer <token>` (exceto login, registro, versão).
`admin` = só administradores.

| Rota | Faz |
|---|---|
| `POST /api/login`, `POST /api/register`, `POST /api/logout` | Sessão e pedido de acesso |
| `GET /api/me`, `POST /api/me/password` | Conta |
| `POST /api/me/deaf` | Informa se a pessoa desligou o som |
| `GET /api/state` | Salas com participantes + membros (o app consulta a cada 4 s; 15 s em segundo plano) |
| `GET /api/channels` | Salas com participantes |
| `POST /api/channels`, `PATCH`/`DELETE /api/channels/{id}` | Criar, renomear/reordenar, apagar sala |
| `POST /api/channels/{id}/join` | Token do LiveKit para entrar |
| `POST /api/channels/{id}/screen/claim` e `/screen/release` | Pegar e soltar a vaga da transmissão |
| `POST /api/channels/{id}/watching` | Informa se a pessoa está assistindo |
| `POST /api/channels/{id}/stop-screen`, `/mute`, `/move`, `/kick` | Moderação (admin) |
| `GET/POST /api/admin/users`, `PATCH`/`DELETE /api/admin/users/{id}` | Usuários (admin) |
| `GET /api/version` | `{web, apps}`: versão do site e dos apps publicados |
| `GET /healthz` | `ok` |

O servidor avisa clientes por mensagens de dados do LiveKit (tópico `opencall`): movido de sala,
removido, silenciado.

## App web (`server/web/`)

- `index.html`: telas de login/cadastro, layout (salas | chamada | membros), diálogos.
- `app.js`: dividido em seções (`// ---------- nome ----------`): estado, API, salas e membros,
  entrar/sair, eventos do LiveKit, microfone, volumes, configurações, transmissão, **live (stage)**,
  cards, controles, painéis, sessão, atualizações.
- `audio.js`: pipeline do microfone (supressão de ruído, troca de dispositivos de "loopback").
- `admin/`: painel de administração. `baixar.html`: página de downloads.

Pontos importantes:

- **Trocar de sala**: o token da sala nova é pedido junto com o desligamento da antiga
  (`hangUp`), que acontece em segundo plano. O microfone aberto é reaproveitado (`mic.carry`).
  Eventos de uma sala que já foi deixada são ignorados (`bindRoom` só repassa eventos de `S.room`).
- **Live**: só é assinada ao clicar em Assistir. O quadro usa `--ar` (proporção do vídeo) e
  container queries para não ter bordas; tarjas pretas são medidas num canvas e cortadas com
  `object-view-box`. Em janela pequena (largura < 560 ou altura < 430) o quadro vai para o card de
  quem transmite. O pop-up usa Document Picture-in-Picture (ou `window.open` na "janela livre"):
  o próprio elemento do quadro é movido para a outra janela, sem recriar o vídeo.
- **Som da live**: só toca enquanto `S.watching`; ao parar de assistir fica mudo na hora e a
  assinatura é cancelada.
- **Atualização do site**: `<meta name="oc-version">` com o hash da versão; o app consulta
  `/api/version` a cada minuto e recarrega quando muda (numa chamada, pergunta antes).
- **Áreas seguras**: no app Android, que desenha sob as barras do sistema, o Capacitor informa
  `--safe-area-inset-*`; o CSS reserva esse espaço.

## App de computador (`desktop/`)

Electron que abre `https://opencall.ddns.net`. `src/main.js`:

- Seletor de tela próprio (`picker.html`) e, no Windows, som do computador ("loopback") sem a voz
  da chamada.
- Bandeja, atalho global **Ctrl+Shift+M** para mutar, fecha para a bandeja.
- Ao minimizar, a live vai para a janela flutuante (`window.ocAutoPip`).
- `preload.js` expõe `window.OpenCallDesktop` (versão, atualizações, estado da chamada) só para a
  página do Callz.
- Atualização: `electron-updater` lendo `latest.yml`/`latest-linux.yml` em `/downloads/`;
  baixa sozinho e instala quando não está em chamada.

## App Android (`android-app/`)

Capacitor 8 que abre o site. Código nativo em `android/app/src/main/java/net/ddns/opencall/`:

- `CallService`: serviço em primeiro plano que mantém a chamada com a tela apagada.
- `OpenCallPlugin`: início/fim de chamada (rota de áudio, fone Bluetooth), versão do app,
  permissão de instalar e **instalação silenciosa** da atualização (PackageInstaller; só aceita
  APK de `https://opencall.ddns.net/downloads/`).
- `UpdateReceiver`: resultado da instalação e reabertura do app depois de atualizar.

## Versões

- **Site**: hash de 12 caracteres dos arquivos de `web/` (muda a cada publicação).
- **Apps**: `desktop/package.json` → `version`; Android → `versionCode`/`versionName` em
  `android-app/android/app/build.gradle`. As publicadas ficam em `versions.json` no servidor
  (lido por `/api/version`).
