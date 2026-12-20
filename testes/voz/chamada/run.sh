set -e
cd /t
[ -d node_modules/playwright ] || (npm init -y >/dev/null && npm i --no-audit --no-fund playwright@1.56.0 >/dev/null 2>&1)
rm -f /t/oc.db*
export DB_PATH=/t/oc.db
echo "Senha-Inicial-123" | /t/oc create-admin teste "Teste" >/dev/null
LISTEN_ADDR=127.0.0.1:8088 LIVEKIT_API_KEY=testkey LIVEKIT_API_SECRET=0123456789abcdef0123456789abcdef PUBLIC_URL=http://127.0.0.1:8088 /t/oc > /t/server.log 2>&1 &
sleep 2
node /t/e2e.mjs
