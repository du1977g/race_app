#!/bin/bash
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo: Nginx and certificates require root.' >&2; exit 1; }
domain=${1:?Usage: sudo bash deploy/configure-https.sh DOMAIN EMAIL}
email=${2:?Supply the certificate contact email}
[[ $domain =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && $domain == *.* && $domain != *..* ]] || exit 1
[[ $email == *@* && $email != -* ]] || exit 1
available=/etc/nginx/sites-available/course-race
enabled=/etc/nginx/sites-enabled/course-race
# Do not overwrite an existing virtual host, including a previous installation.
[[ ! -e $available && ! -L $available && ! -e $enabled && ! -L $enabled ]] || {
    echo 'course-race Nginx configuration exists. Review and back it up before updating.' >&2; exit 1;
}
if nginx -T 2>&1 | awk '$1 == "server_name" {print}' | grep -Fw -- "$domain"; then
    echo 'Domain already has a virtual host; review it manually.' >&2; exit 1
fi
curl -fsS http://127.0.0.1:18080/ -o /dev/null
backup=/var/backups/course-race/nginx-$(date -u +%Y%m%dT%H%M%S)-$$
install -d -m 0700 "$backup"
tar -C /etc -czf "$backup/nginx.tar.gz" nginx
nginx -T > "$backup/nginx-effective.txt" 2>&1
install -d -m 0755 /var/www/course-race-acme
rollback() {
    rm -f "$enabled" "$available"
    nginx -t && systemctl reload nginx
    echo "New virtual host removed after failure. Backup: $backup" >&2
}
trap rollback ERR
cat > "$available" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $domain;
    location ^~ /.well-known/acme-challenge/ { root /var/www/course-race-acme; }
    location / { return 301 https://$domain\$request_uri; }
}
EOF
ln -s "$available" "$enabled"
nginx -t
systemctl reload nginx
# Run only after the domain's DNS points to this VPS and public port 80 is reachable.
certbot certonly --webroot -w /var/www/course-race-acme -d "$domain" --email "$email" --agree-tos --non-interactive --deploy-hook '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx'
cat >> "$available" <<EOF
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $domain;
    ssl_certificate /etc/letsencrypt/live/$domain/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    location / {
        proxy_pass http://127.0.0.1:18080;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF
nginx -t
systemctl reload nginx
trap - ERR
echo "Published: https://$domain/ ; backup: $backup"
echo 'Check certbot.timer and run certbot renew --dry-run separately.'
