#!/usr/bin/env bash
# Testes da voz do OpenCall (sem instalar nada: tudo em containers podman).
#
#   testes/voz/testar.sh offline   # processamento puro (RNNoise, IA forte, gate) sobre áudios de teste
#   testes/voz/testar.sh tela      # app real com microfone falso: Configurações > Voz, "Ouvir meu microfone"
#   testes/voz/testar.sh chamada   # call real: LiveKit local, pessoa A fala com TV de fundo, pessoa B mede
#
# Trabalha numa pasta fora do Syncthing (~/.cache/oc-voz-teste). Usa server/web do repositório.
set -euo pipefail
cd "$(dirname "$0")"
HERE=$PWD
REPO=$(cd ../.. && pwd)
WEB=$REPO/server/web
W=${OC_TESTE_DIR:-$HOME/.cache/oc-voz-teste}
PW=mcr.microsoft.com/playwright:v1.56.0-noble
mkdir -p "$W"

# Áudios: FLAC no repositório -> float32 cru (offline) e WAV 16 bits (microfone falso).
for f in audio/*.flac; do
  n=$(basename "$f" .flac)
  [ -f "$W/$n.f32" ] || ffmpeg -loglevel error -y -i "$f" -f f32le -ar 48000 -ac 1 "$W/$n.f32"
  [ -f "$W/$n.wav" ] || ffmpeg -loglevel error -y -i "$f" -ar 48000 -ac 1 -c:a pcm_s16le "$W/$n.wav"
done
[ -f "$W/silence.wav" ] || ffmpeg -loglevel error -y -f lavfi -i anullsrc=r=48000:cl=mono -t 5 -c:a pcm_s16le "$W/silence.wav"

build_server() {
  podman run --rm -v "$REPO/server":/s:ro,z -v "$W":/o:Z -v opencall-gocache:/root/.cache -w /s \
    docker.io/library/golang:1.27 bash -c 'CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /o/oc .'
}

case "${1:-}" in
  offline)
    # offline.html roda o MicPipeline num OfflineAudioContext. Configs em JSON (ns, gate, input, save...).
    cp offline/offline.html offline/offline.mjs offline/run.sh offline/soft.py "$W/"
    mkdir -p "$W/www"
    cp -a "$WEB/." "$W/www/"
    ln -sf ../offline.html "$W/www/offline.html"
    for f in "$W"/*.f32; do ln -sf "../$(basename "$f")" "$W/www/"; done
    CFG=${2:-'[{"ns":"none","input":"mix2.f32"},{"ns":"rnnoise","input":"mix2.f32"},{"ns":"dfn","auto":true,"input":"mix2.f32"},{"ns":"dfn","auto":true,"gate":"auto","input":"mix2.f32"},{"ns":"none","gate":"auto","input":"speech.f32"},{"ns":"none","gate":"auto","input":"soft.f32","save":"soft"}]'}
    podman run --rm -v "$W":/t:Z $PW bash /t/run.sh offline.mjs "$CFG" | grep '^{'
    [ -f "$W/out-soft.f32" ] && (cd "$W" && python3 soft.py soft)
    ;;
  tela)
    build_server
    cp chamada/e2e.mjs chamada/run.sh "$W/"
    podman run --rm -v "$W":/t:Z $PW bash /t/run.sh
    echo "captura da tela: $W/voz.png"
    ;;
  chamada)
    build_server
    cp chamada/call.mjs chamada/callrun.sh "$W/"
    podman rm -f oc-lk-teste >/dev/null 2>&1 || true
    podman run -d --name oc-lk-teste --network host docker.io/livekit/livekit-server:v1.13.11 \
      --dev --bind 127.0.0.1 --keys "testkey: 0123456789abcdef0123456789abcdef" >/dev/null
    trap 'podman rm -f oc-lk-teste >/dev/null 2>&1 || true' EXIT
    sleep 3
    podman run --rm --network host -v "$W":/t:Z $PW bash /t/callrun.sh
    ;;
  *) sed -n 2,8p "$0"; exit 1 ;;
esac
