#!/usr/bin/env bash
set -euo pipefail
bash /opt/softline-forge/deploy/sync-edge.sh
cat > /etc/systemd/system/softline-edge.service <<'EOF'
[Unit]
Description=Restore Softline route after Kley edge container recreation
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/bin/bash /opt/softline-forge/deploy/sync-edge.sh
EOF
cat > /etc/systemd/system/softline-edge.timer <<'EOF'
[Unit]
Description=Keep Softline route in shared Kley Caddy

[Timer]
OnBootSec=30s
OnUnitActiveSec=60s
Unit=softline-edge.service

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now softline-edge.timer
