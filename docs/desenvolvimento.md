# Desenvolvimento

Nada precisa ser instalado na máquina além do **podman**: Go, Node, Electron e o SDK do Android
rodam em containers. Arquivos criados por container podem ficar com dono estranho; corrija com
`podman unshare chown -R 0:0 <pasta>`.

## Servidor

```sh
cd server
podman run --rm -v "$PWD":/src:Z -v oc-gocache:/root/.cache -v oc-gomod:/go/pkg -w /src \
  docker.io/library/golang:1.27 sh -c 'go vet . && go test ./... && CGO_ENABLED=0 go build -buildvcs=false -o opencall-server .'
```

O `go.mod` pede Go 1.27.4. Checar a sintaxe do JavaScript:

```sh
podman run --rm -v "$PWD/web":/w:Z,ro mcr.microsoft.com/playwright:v1.56.0-noble node --check /w/app.js
```

## Rodar localmente

Precisa de um LiveKit e do servidor:

1. `livekit-server` com uma configuração de desenvolvimento (chave/segredo próprios) e
   `rtc.node_ip` = **o IP da sua rede local** (não `127.0.0.1`: o Chrome ignora candidatos
   WebRTC de loopback e a voz não conecta).
2. O Callz apontando para ele:

   ```sh
   LISTEN_ADDR=127.0.0.1:8088 DB_PATH=./dev.db \
   LIVEKIT_URL=ws://127.0.0.1:7880 LIVEKIT_API_URL=http://127.0.0.1:7880 \
   LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=<32+ caracteres> ADMIN_USERS=admin \
   ./opencall-server
   ```

   A senha inicial do `admin` fica em `senhas-iniciais.txt`, ao lado do banco.

### Testes no navegador (Playwright)

Os testes de interface usam a imagem `mcr.microsoft.com/playwright:v1.56.0-noble` com
`--network host`, e o Chromium com `--use-fake-ui-for-media-stream`,
`--use-fake-device-for-media-stream` e `--auto-accept-this-tab-capture` (microfone e tela falsos).
Um roteiro típico abre três contas (uma transmite, duas assistem), mede e tira capturas:

```sh
podman run --rm --network host --ipc host -v "$PWD":/w:Z -w /w \
  mcr.microsoft.com/playwright:v1.56.0-noble node teste.mjs
```

O app de computador pode ser testado com o binário de `desktop/dist/linux-unpacked/opencall`
sob `xvfb-run`, com `--remote-debugging-port` e `chromium.connectOverCDP` do Playwright.

## Apps

### Computador (Electron)

```sh
cd desktop
podman run --rm -v "$PWD":/project:Z -v opencall-ebcache:/root/.cache -w /project \
  docker.io/electronuserland/builder:wine bash -c \
  'npm install && npx electron-builder --linux rpm AppImage --x64 --publish never && npx electron-builder --win nsis --x64 --publish never'
podman unshare chown -R 0:0 dist
# saída: desktop/dist/ (OpenCall-Setup-<v>.exe, .blockmap, .AppImage, .rpm, latest*.yml)
```

Para testar contra o servidor local: `OPENCALL_URL=http://127.0.0.1:8088/ ./opencall`.

### Android (Capacitor)

```sh
cd android-app
podman run --rm -v "$PWD":/w:Z -w /w mcr.microsoft.com/playwright:v1.56.0-noble npm ci   # primeira vez
podman run --rm -v "$PWD":/app:Z -v opencall-gradle:/root/.gradle -w /app/android \
  -v ~/Hdd/Backups/"Backups Geral"/Callz/android-keystore:/keys:ro,Z \
  ghcr.io/cirruslabs/android-sdk:35 ./gradlew assembleRelease
# saída: android/app/build/outputs/apk/release/app-release.apk
```

Sem a pasta da chave montada em `/keys`, o APK sai sem assinatura de release e **não atualiza**
o app instalado.

### Ícones

O logo original fica em `~/Imagens/Callz/logo.jpg` (fone neon em fundo preto). Os ícones são
gerados dele com Python + Pillow: o fundo preto vira transparência pelo brilho de cada pixel
(mantém o brilho neon). Destinos:

- `server/web/img/logo-*.png` (transparente: topo, login, favicon) e `app-*.png` (com fundo:
  manifest, apple-touch). Ao trocar, suba o `?v=` nas referências do HTML/manifest.
- `desktop/build/icon.png` (512, transparente) e `tray.png` (32).
- `android-app/android/app/src/main/res/mipmap-*` (ícone adaptativo, foreground transparente) e
  `drawable*/splash.png`.

## Convenções

- Textos da interface em português, curtos e diretos.
- Nada inline no HTML (CSP): estilos em `.css`, scripts em `.js`; mudanças de estilo pelo JS via
  `element.style`/classes.
- Comentários explicam o porquê, não o quê.
- Commits em português, descrevendo o que muda para quem usa.
- Toda mudança de comportamento: testar com o Playwright antes de publicar.
