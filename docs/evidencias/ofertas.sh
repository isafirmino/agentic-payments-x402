#!/usr/bin/env bash
set -euo pipefail
: "${SELLER_URL:?Defina SELLER_URL com o endereço do seller, sem a barra do fim.}"
hoje=$(TZ=America/Sao_Paulo date +%F)
for rota in \
  "/agenda/cotacoes?data=$hoje&tipo=barco" \
  "/bilheteria/cotacoes?tipo=barco&pessoas=4" \
  "/mobilidade/tempo-de-trajeto?origem=museu-historico&destino=barco-baia&saida=14:00"; do
  resposta=$(curl -si "$SELLER_URL$rota")
  printf 'GET %s\nHTTP %s\n' "${rota%%\?*}" "$(awk 'NR==1{print $2}' <<<"$resposta")"
  awk 'tolower($1)=="payment-required:"{print $2}' <<<"$resposta" | tr -d '\r' | base64 -d |
    jq -c '.accepts[] | {scheme, network, amount, asset, payTo, maxTimeoutSeconds}'
done
