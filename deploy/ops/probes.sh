#!/bin/bash
# Restricted control for scheduled relay probes. Never starts or stops OP / public feed sync.
set -euo pipefail
exec 9>/run/lock/ob-op.lock
flock 9
cd /etc/officialbench
units=(ob-worker@control ob-worker@runner ob-worker@runner2)
case "${1:-}" in
  pause)
    rm -f control.enabled runner.enabled runner2.enabled
    systemctl stop "${units[@]}"
    echo '已暂停中转站探测，后台与公开数据同步仍在运行。'
    ;;
  resume)
    touch control.enabled runner.enabled runner2.enabled
    systemctl start "${units[@]}"
    echo '已恢复中转站探测，将继续处理待执行任务。'
    ;;
  status)
    systemctl is-active "${units[@]}" || true
    ;;
  *) exit 2 ;;
esac
