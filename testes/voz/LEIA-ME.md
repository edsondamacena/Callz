# Testes da voz

Tudo roda em containers podman (Playwright/Chromium, Go 1.27, LiveKit 1.13.11). Nada é instalado no PC.
A pasta de trabalho fica fora do Syncthing: `~/.cache/oc-voz-teste`.

```
testes/voz/testar.sh offline    # ~2 min
testes/voz/testar.sh tela       # ~3 min, gera voz.png
testes/voz/testar.sh chamada    # ~5 min
```

## Os áudios (`audio/`, 48 kHz mono)

| Arquivo | O que é |
|---|---|
| `speech.flac` | Só voz (−21 dB), 20 s |
| `mix.flac` | Voz + "TV" alta (vozes limpas, −36 dB) + ruído rosa. Caso difícil: TV quase no volume da voz |
| `mix2.flac` | Caso real: voz + TV com eco de sala (−44 dB) + ruído rosa (−58 dB) |
| `soft.flac` | Voz normal, uma tosse forte aos 3 s, e a 2ª metade 12 dB mais baixa (testa se o gate automático corta quem fala baixo) |
| `back.flac`, `pinkonly.flac` | Só o fundo, só ruído rosa |

## O que cada teste faz

- **offline**: monta o mesmo caminho do app (RNNoise, IA forte, gate) num `OfflineAudioContext` e mede a TV que sobra e o volume da voz. O 2º argumento troca as configurações (JSON: `ns` = none/rnnoise/dfn, `auto`, `level`, `gate` = auto ou dB, `input`, `save`).
- **tela**: sobe o servidor compilado de `server/`, entra com um usuário de teste e um microfone falso tocando `mix2`, e testa Configurações > Voz em cada modo, "Ouvir meu microfone" e a barra de intensidade.
- **chamada**: LiveKit local + 2 navegadores na mesma sala. A pessoa A fala com `mix2`; a B mede o que recebe (já passado pelo Opus) em cada modo, e A sai e entra de novo.

## Resultado de 15/12/2026

| Modo (call real) | TV entre as falas | Voz |
|---|---|---|
| Do navegador | −51 dB | −19 dB |
| IA leve | −52 dB | −19 dB |
| IA forte | −95 dB | −21 dB |
| IA forte + gate automático | silêncio (−112 dB) | −20 dB |

Gate automático com voz 12 dB mais baixa depois de uma tosse: 98% da fala passa.
