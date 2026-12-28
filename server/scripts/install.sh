#!/bin/bash
# Installs the journal server on a Raspberry Pi (or another Linux computer with
# systemd), or updates one this script installed before:
#
#   ./scripts/install.sh
#
# An update replaces only the program. The journals and photos (data/) and the
# settings (.env) stay as they are.
set -euo pipefail
cd "$(dirname "$0")/.."

INSTALL_DIR="${INSTALL_DIR:-/opt/journal_server}"

echo "=== Custom Journal Server Installer ==="

NODE_VERSION=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$NODE_VERSION" -lt 20 ]; then
  echo "ERROR: Node.js 20+ is required. Current: $(node -v 2>/dev/null || echo 'not installed')"
  echo "Install with: curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
  exit 1
fi
echo "Node.js $(node -v) detected"

# For building it, and for the copy of the database an upgrade starts with.
FREE_MB=$(df -Pm "$(dirname "${INSTALL_DIR}")" | awk 'NR == 2 { print $4 }')
if [ "$FREE_MB" -lt 300 ]; then
  echo "ERROR: Only ${FREE_MB} MB are free here, and this needs about 300. Nothing has been changed."
  exit 1
fi

if ! id journal &>/dev/null; then
  echo "Creating the 'journal' system user the server runs as..."
  sudo useradd --system --no-create-home --shell /bin/false journal
fi

echo "Installing to ${INSTALL_DIR}..."
sudo mkdir -p "${INSTALL_DIR}/data" "${INSTALL_DIR}/logs"
if [ "$(pwd -P)" != "$(cd "${INSTALL_DIR}" && pwd -P)" ]; then
  # Copy the program only. This folder may hold its own data/ or .env (from
  # trying the server out), which must never land on top of the installed ones.
  sudo rm -rf "${INSTALL_DIR}/src" "${INSTALL_DIR}/dist"
  tar --exclude=./data --exclude=./logs --exclude=./.env --exclude=./node_modules --exclude=./dist -cf - . |
    sudo tar -xf - -C "${INSTALL_DIR}"
fi
cd "${INSTALL_DIR}"

# Building needs the TypeScript compiler, which running the server doesn't: it's
# installed for the build and removed again afterwards.
echo "Installing npm dependencies and building..."
sudo npm ci
sudo npm run build
sudo npm prune --omit=dev

if ! sudo test -f .env; then
  echo "Creating .env with a random JWT_SECRET..."
  JWT_SECRET=$(node -p 'require("crypto").randomBytes(32).toString("hex")')
  sudo cp .env.example .env
  sudo sed -i "s/change-me-to-random-64-char-string/${JWT_SECRET}/" .env
fi

sudo chown -R journal:journal "${INSTALL_DIR}"
sudo chmod 600 .env

echo "Starting the systemd service..."
sudo cp scripts/journal_server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable journal_server
sudo systemctl restart journal_server

# The first start after an update can take a moment: the database may be backed up and upgraded.
PORT=$(sudo sed -n 's/^PORT=\([0-9]*\).*/\1/p' .env)
PORT="${PORT:-3377}"
if ! curl -fsS --retry 60 --retry-delay 1 --retry-connrefused "http://localhost:${PORT}/api/health"; then
  echo
  echo "ERROR: The server was installed but isn't answering. Its log says why:"
  echo "  sudo journalctl -u journal_server -n 50"
  exit 1
fi

echo
echo "=== The server is running ==="
echo "Server URL, for the apps' Settings: http://$(hostname -I | awk '{print $1}'):${PORT}"
echo
echo "Useful commands:"
echo "  sudo systemctl status journal_server"
echo "  sudo systemctl restart journal_server    # after editing ${INSTALL_DIR}/.env"
echo "  sudo journalctl -u journal_server -f     # follow its log"
