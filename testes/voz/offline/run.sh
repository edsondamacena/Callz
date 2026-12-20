set -e
cd /t
[ -d node_modules/playwright ] || (npm init -y >/dev/null && npm i --no-audit --no-fund playwright@1.56.0 >/dev/null 2>&1)
(cd /t/www && python3 -m http.server 8099 --bind 127.0.0.1 >/dev/null 2>&1 &)
sleep 1
node /t/$1 "$2"
