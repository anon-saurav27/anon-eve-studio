#!/usr/bin/env bash
set -euo pipefail

PRIMARY_BACKUP="/root/anon-eve-studio-backup-orig.tar.gz"
ALT_BACKUP="/root/eve-backup-orig.tar.gz"

if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: Please run as root (use sudo bash uninstall.sh)." >&2
    exit 1
fi

BACKUP=""
if [[ -f "$PRIMARY_BACKUP" ]]; then
    BACKUP="$PRIMARY_BACKUP"
elif [[ -f "$ALT_BACKUP" ]]; then
    BACKUP="$ALT_BACKUP"
fi

if [[ -z "$BACKUP" ]]; then
    echo "ERROR: No backup found at $PRIMARY_BACKUP or $ALT_BACKUP." >&2
    echo "Cannot automatically restore original files." >&2
    exit 1
fi

echo "Restoring original /opt/unetlab files from $BACKUP ..."
tar -xzf "$BACKUP" -C /opt/unetlab/

echo "Removing anon-eve-studio added files ..."
rm -f /opt/unetlab/html/studio_api.php
rm -f /opt/unetlab/html/includes/api_studio.php
rm -f /opt/unetlab/html/themes/default/js/eve-studio.js
rm -f /opt/unetlab/html/themes/default/css/eve-studio.css

echo "Fixing permissions and reloading Apache ..."
/opt/unetlab/wrappers/unl_wrapper -a fixpermissions
systemctl reload apache2 || service apache2 reload

echo ""
echo "Uninstalled anon-eve-studio and restored stock EVE-NG cleanly!"
echo "Hard-refresh your browser (Ctrl+Shift+R)."
