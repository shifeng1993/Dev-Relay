#!/bin/sh
# Run locally as an ordinary user. Does not install anything or change trust stores.
set -eu
umask 077
cd "$(dirname "$0")"
ip=${1:-}
if ! printf '%s\n' "$ip" | awk -F. '
  NF==4 && ($1==10 || ($1==172 && $2>=16 && $2<=31) || ($1==192 && $2==168)) {
    for(i=1;i<=4;i++) if ($i !~ /^(0|[1-9][0-9]?[0-9]?)$/ || $i>255) exit 1
    ok=1
  }
  END {if(!ok || NR!=1)exit 1}'; then
  echo '用法  sh issue-ip.sh 10.0.0.20  （请换成内网服务器 IPv4）' >&2
  exit 1
fi
command -v openssl >/dev/null
mkdir -p private
if [ ! -f private/root.crt ]; then
  if [ -e private/root.key ]; then echo '已有根私钥，请先恢复配套根证书，停止操作。' >&2;exit 1;fi
  cat > private/root.cnf <<'CA'
[req]
prompt = no
distinguished_name = issuer
x509_extensions = ca
[issuer]
CN = Patrol Internal Test CA
[ca]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
CA
  echo '为根私钥设置独立的强口令。随后签发服务器证书时需再输入一次。'
  openssl genrsa -aes256 -out private/root.key 3072
  openssl req -new -x509 -key private/root.key -sha256 -days 1825 -config private/root.cnf -out private/root.crt
fi
test -s private/root.key && test -s private/root.crt
out=$(mktemp -d ./server.XXXXXXXX)
cat > "$out/server.cnf" <<CERT
[server]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:$ip
authorityKeyIdentifier=keyid,issuer
subjectKeyIdentifier=hash
CERT
openssl genrsa -out "$out/patrol.key" 2048
openssl req -new -key "$out/patrol.key" -subj "/CN=$ip" -out "$out/server.csr"
openssl x509 -req -in "$out/server.csr" -CA private/root.crt -CAkey private/root.key \
  -set_serial "0x$(openssl rand -hex 16)" -out "$out/patrol.fullchain.pem" \
  -days 180 -sha256 -extfile "$out/server.cnf" -extensions server
openssl verify -purpose sslserver -CAfile private/root.crt "$out/patrol.fullchain.pem"
openssl x509 -in private/root.crt -outform DER -out Patrol-Root.cer
sed -e "s/patrol.example.com/$ip/g" -e 's/listen 443 ssl;/listen 8443 ssl default_server;/' \
  -e 's/Use a dedicated hostname/Use a dedicated IP endpoint/' patrol-nginx.conf.template > "$out/patrol.conf"
echo "服务器文件夹 $out"
echo "Hub 参数  --public-url https://$ip:8443"
echo '仅将 Patrol-Root.cer 交给经授权的 Windows 用户。通过独立可信渠道核对以下 SHA256。'
openssl dgst -sha256 Patrol-Root.cer
