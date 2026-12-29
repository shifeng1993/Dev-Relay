#!/bin/sh
# Uses the isolated LDAP/browser fixture in web/smoke.mjs.
set -eu
cd "$(dirname "$0")/.."
testdir=$(mktemp -d)
trap 'rm -rf "$testdir"' EXIT
umask 077
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
  -addext subjectAltName=IP:127.0.0.1 -keyout "$testdir/key.pem" -out "$testdir/fullchain.pem"
export NODE_EXTRA_CA_CERTS="$testdir/fullchain.pem"
export PATROL_SMOKE_SPKI="$(openssl x509 -in "$testdir/fullchain.pem" -noout -pubkey | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64)"
export PATROL_SMOKE_NGINX="${NGINX:-nginx}"
unset NGINX
node web/smoke.mjs
