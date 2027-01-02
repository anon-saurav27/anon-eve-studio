#!/usr/bin/env bash
set -euo pipefail

REPO="${ANON_EVE_REPO:-anon-saurav27/anon-eve-studio}"
BRANCH="${ANON_EVE_BRANCH:-main}"
BACKUP="/root/anon-eve-studio-backup-orig.tar.gz"
STAGE="/tmp/anon-eve-stage"
FETCH_DIR=""

cleanup() {
    rm -rf "$STAGE"
    if [[ -n "$FETCH_DIR" && -d "$FETCH_DIR" ]]; then
        rm -rf "$FETCH_DIR"
    fi
}
trap cleanup EXIT

if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: Please run as root (use sudo bash install.sh)." >&2
    exit 1
fi

if [[ ! -d "/opt/unetlab/html" || ! -d "/opt/unetlab/wrappers" ]]; then
    echo "ERROR: EVE-NG Community installation not found in /opt/unetlab." >&2
    exit 1
fi

EVE_VER="$(dpkg-query -W -f='${Version}\n' eve-ng 2>/dev/null || echo 'unknown')"
echo "Detected EVE-NG package version: ${EVE_VER}"
if [[ "$EVE_VER" != 6.2.* ]]; then
    echo "WARNING: Tested on EVE-NG Community 6.2.x (detected: ${EVE_VER}). Dry-run patch checks will protect /opt/unetlab if anything differs."
fi

if ! command -v patch >/dev/null 2>&1; then
    echo "Installing 'patch' utility..."
    apt-get update -qq && apt-get install -y -qq patch
fi

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [[ -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/patches" && -d "$SCRIPT_DIR/src" ]]; then
    PKG_DIR="$SCRIPT_DIR"
else
    echo "Downloading ${REPO} (${BRANCH})..."
    FETCH_DIR="$(mktemp -d /tmp/anon-eve-dl.XXXXXX)"
    TAR_URL="https://codeload.github.com/${REPO}/tar.gz/refs/heads/${BRANCH}"
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$TAR_URL" -o "${FETCH_DIR}/repo.tar.gz"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "${FETCH_DIR}/repo.tar.gz" "$TAR_URL"
    else
        echo "ERROR: curl or wget is required to download anon-eve-studio." >&2
        exit 1
    fi
    tar -xzf "${FETCH_DIR}/repo.tar.gz" -C "$FETCH_DIR"
    PKG_DIR="$(find "$FETCH_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
fi

if [[ ! -f "$BACKUP" ]]; then
    echo "Creating untouched backup at $BACKUP ..."
    tar -czf "$BACKUP" -C /opt/unetlab html wrappers
else
    echo "Keeping existing backup at $BACKUP"
fi

rm -rf "$STAGE"
mkdir -p "$STAGE"

TARGET_FILES=(
    "html/includes/__lab.php"
    "html/includes/cli.php"
    "wrappers/unl_wrapper"
    "html/includes/api_nodes.php"
    "html/includes/api_networks.php"
    "html/themes/default/index.html"
    "html/themes/default/js/actions.js"
    "html/themes/default/js/functions.js"
)

echo "Staging clean target files ..."
BACKUP_EXTRACT_DIR=""
if [[ -f "$BACKUP" ]]; then
    BACKUP_EXTRACT_DIR="$(mktemp -d /tmp/anon-eve-bak.XXXXXX)"
    tar -xzf "$BACKUP" -C "$BACKUP_EXTRACT_DIR" "${TARGET_FILES[@]}" "html/api.php" 2>/dev/null || true
fi
for rel in "${TARGET_FILES[@]}"; do
    mkdir -p "$STAGE/$(dirname "$rel")"
    if [[ -n "$BACKUP_EXTRACT_DIR" && -f "$BACKUP_EXTRACT_DIR/$rel" ]]; then
        cp -a "$BACKUP_EXTRACT_DIR/$rel" "$STAGE/$rel"
    else
        cp -a "/opt/unetlab/$rel" "$STAGE/$rel"
    fi
done
if [[ -n "$BACKUP_EXTRACT_DIR" && -f "$BACKUP_EXTRACT_DIR/html/api.php" ]]; then
    echo "Restoring untouched stock html/api.php (required for QEMU nodes) ..."
    mkdir -p "$STAGE/html"
    cp -a "$BACKUP_EXTRACT_DIR/html/api.php" "$STAGE/html/api.php"
fi
if [[ -n "$BACKUP_EXTRACT_DIR" ]]; then
    rm -rf "$BACKUP_EXTRACT_DIR"
fi

echo "Applying unified diffs ..."
for pfile in "$PKG_DIR"/patches/*.patch; do
    pname="$(basename "$pfile")"
    if patch -d "$STAGE" -p1 -R --dry-run --silent < "$pfile" >/dev/null 2>&1; then
        echo "  [skip] $pname (already applied)"
    else
        echo "  [apply] $pname"
        if ! patch -d "$STAGE" -p1 --forward --fuzz=3 --batch < "$pfile"; then
            echo "ERROR: Patch $pname failed on this EVE-NG version. Nothing in /opt/unetlab was modified." >&2
            exit 1
        fi
    fi
done

echo "Copying anon-eve-studio original files ..."
cp -a "$PKG_DIR/src/." "$STAGE/"

echo "Running PHP syntax checks (php -l) on staged files ..."
while IFS= read -r -d '' f; do
    php -l "$f"
done < <(find "$STAGE" -type f \( -name '*.php' -o -path '*/wrappers/unl_wrapper' \) -print0)

echo "Installing into /opt/unetlab ..."
cp -a "$STAGE/." /opt/unetlab/
chmod 755 /opt/unetlab/wrappers/unl_wrapper
chown root:root /opt/unetlab/wrappers/unl_wrapper

echo "Fixing permissions and reloading Apache ..."
/opt/unetlab/wrappers/unl_wrapper -a fixpermissions
systemctl reload apache2 || service apache2 reload

echo ""
echo "Installed anon-eve-studio successfully!"
echo "Hard-refresh your browser (Ctrl+Shift+R) on your EVE-NG lab."
echo "To uninstall anytime: sudo bash uninstall.sh (or restore $BACKUP)"
