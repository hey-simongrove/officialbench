#!/bin/bash
# Bootstrap once as root after provisioning accounts, node, env files and keys.
set -euo pipefail
etc=/etc/officialbench
root=/srv/officialbench
install -d -m755 "$root" "$root/releases" "$root/static" "$root/media"
touch "$root/base.tar"
install -m644 ob-*.service /etc/systemd/system/
install -Dm644 runner.conf /etc/systemd/system/ob-worker@runner.service.d/entry.conf
install -Dm644 runner2.conf /etc/systemd/system/ob-worker@runner2.service.d/entry.conf
install -m755 release.py /usr/local/sbin/ob-release
install -m755 probes.sh /usr/local/sbin/ob-probes
install -m755 feed.py /usr/local/bin/ob-feed
install -m644 nginx.conf /etc/nginx/sites-available/officialbench
printf 'PORT=3211\n' > "$etc/blue.env"
printf 'PORT=3212\n' > "$etc/green.env"
if [ ! -f "$etc/active.conf" ]; then
  echo 'map $host $current_version { default pending; }
map $http_x_deployment_id $op_port { default 3211; }' > "$etc/active.conf"
fi
origin=$(sed -n 's|^OP_ORIGIN=https://||p' "$etc/op.env")
test -n "$origin"
echo "set \$op_host $origin;" > "$etc/origin.conf"
ln -sfn /etc/nginx/sites-available/officialbench /etc/nginx/sites-enabled/officialbench
nginx -t
systemctl daemon-reload
systemctl enable nginx
systemctl reload-or-restart nginx
install -d -o root -g root -m755 /home/ob-deploy/.ssh
chown root:root /home/ob-deploy
chmod 755 /home/ob-deploy
printf '%s %s\n' 'restrict,command="sudo -n /usr/local/sbin/ob-release \"$SSH_ORIGINAL_COMMAND\""' "$(cat "$etc/ci.pub")" > /home/ob-deploy/.ssh/authorized_keys
chmod 644 /home/ob-deploy/.ssh/authorized_keys
echo 'ob-deploy ALL=(root) NOPASSWD: /usr/local/sbin/ob-release' >/etc/sudoers.d/ob-deploy
chmod 440 /etc/sudoers.d/ob-deploy
visudo -cf /etc/sudoers.d/ob-deploy
