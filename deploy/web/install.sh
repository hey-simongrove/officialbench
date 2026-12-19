#!/bin/bash
# Run as root from the deployment directory on Debian after installing Node and nginx.
set -euo pipefail
etc=/etc/officialbench
root=/srv/officialbench
install -d -m 755 "$root" "$root/releases" "$root/static"
install -d -m 755 "$root/media"
if [ -L "$root/blue" ] || [ -L "$root/green" ]; then
  for media in "$root"/static/*/media; do
    [ ! -d "$media" ] || cp -Rn "$media/." "$root/media/"
  done
fi
install -m 644 ob-web@.service /etc/systemd/system/
install -m 755 release.py /usr/local/sbin/ob-release
install -m 644 nginx.conf /etc/nginx/sites-available/officialbench
printf 'PORT=3101\n' > "$etc/blue.env"
printf 'PORT=3102\n' > "$etc/green.env"
if [ ! -f "$etc/active.conf" ]; then
  echo 'map $host $current_version { default pending; }
map $http_x_deployment_id $web_port { default 3101; }' > "$etc/active.conf"
fi
ln -sfn /etc/nginx/sites-available/officialbench /etc/nginx/sites-enabled/officialbench
if [ "$(readlink /etc/nginx/sites-enabled/default || :)" = /etc/nginx/sites-available/default ]; then
  unlink /etc/nginx/sites-enabled/default
fi
nginx -t
systemctl daemon-reload
systemctl enable nginx
systemctl reload nginx
install -d -o root -g root -m 755 /home/ob-deploy/.ssh
chown root:root /home/ob-deploy
chmod 755 /home/ob-deploy
printf '%s %s\n' 'restrict,command="sudo -n /usr/local/sbin/ob-release \"$SSH_ORIGINAL_COMMAND\""' "$(cat "$etc/release.pub")" > /home/ob-deploy/.ssh/authorized_keys
chmod 644 /home/ob-deploy/.ssh/authorized_keys
echo 'ob-deploy ALL=(root) NOPASSWD: /usr/local/sbin/ob-release' > /etc/sudoers.d/ob-deploy
chmod 440 /etc/sudoers.d/ob-deploy
visudo -cf /etc/sudoers.d/ob-deploy
