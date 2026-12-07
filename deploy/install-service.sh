#!/bin/bash
set -euo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo: dedicated user and system service require root.' >&2; exit 1; }
source_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
[[ $(/usr/bin/node -p 'Number(process.versions.node.split(".")[0])') -ge 22 ]]
stamp=$(date -u +%Y%m%dT%H%M%S)-$$
backup=/var/backups/course-race/$stamp
release=/opt/course-race/releases/$stamp
install -d -m 0700 "$backup"
if [[ -e /etc/systemd/system/course-race.service ]]; then
    cp -a /etc/systemd/system/course-race.service "$backup/course-race.service"
fi
readlink /opt/course-race/current > "$backup/previous-release" || true
if ! getent passwd course-race >/dev/null; then
    useradd --system --user-group --home-dir /opt/course-race --shell /usr/sbin/nologin course-race
fi
[[ $(id -u course-race) != 0 ]]
install -d -m 0755 /opt/course-race/releases
install -d -o course-race -g course-race -m 0755 "$release" "$release/images"
for file in wind-renderer.js server.js race-engine.js online.js scoring.js index.html version.js images/icon.png images/cpu.png images/online.png package.json package-lock.json; do
    install -o course-race -g course-race -m 0644 "$source_dir/$file" "$release/$file"
done
runuser -u course-race -- env npm_config_cache="$release/.npm-cache" npm --prefix "$release" ci --omit=dev
chown -R root:root "$release"
ln -s "$release" /opt/course-race/current.new
mv -Tf /opt/course-race/current.new /opt/course-race/current
install -m 0644 "$source_dir/deploy/course-race.service" /etc/systemd/system/course-race.service
systemctl daemon-reload
systemctl enable course-race.service
systemctl restart course-race.service
for attempt in {1..20}; do
    if curl -fsS http://127.0.0.1:18080/ -o /dev/null; then
        echo "Service ready. Backup: $backup ; release: $release"
        exit 0
    fi
    sleep 1
done
echo "Startup failed; inspect journalctl -u course-race. Previous unit/release: $backup" >&2
exit 1
