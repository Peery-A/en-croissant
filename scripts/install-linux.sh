#!/usr/bin/env bash
# Builds this fork of En Croissant and installs it as a .deb on Debian, Ubuntu
# or Linux Mint. Safe to re-run: it updates the checkout and rebuilds.
#
#   bash install-linux.sh [branch]
#
# Defaults to the feature/blunder-trainer branch of Peery-A/en-croissant.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/Peery-A/en-croissant.git}"
BRANCH="${1:-feature/blunder-trainer}"
SRC_DIR="${SRC_DIR:-$HOME/src/en-croissant}"
NODE_MAJOR=22

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

step "Installing system packages (needs sudo)"
# A broken third-party or mirror list should not stop the install.
sudo apt-get update || echo "Warning: apt-get update reported errors; continuing with the package lists it did get."
sudo apt-get install -y \
    build-essential curl wget file git pkg-config \
    libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev

step "Checking Rust"
if ! command -v cargo >/dev/null 2>&1 && [ ! -x "$HOME/.cargo/bin/cargo" ]; then
    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
fi
# shellcheck disable=SC1091
source "$HOME/.cargo/env"
rustup update stable >/dev/null 2>&1 || true
cargo --version

step "Checking Node.js ${NODE_MAJOR}"
export NVM_DIR="$HOME/.nvm"
node_ok() {
    command -v node >/dev/null 2>&1 &&
        [ "$(node -p 'process.versions.node.split(".")[0]')" -ge "$NODE_MAJOR" ]
}
if ! node_ok; then
    if [ ! -s "$NVM_DIR/nvm.sh" ]; then
        curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
    fi
    # shellcheck disable=SC1091
    source "$NVM_DIR/nvm.sh"
    nvm install "$NODE_MAJOR"
    nvm use "$NODE_MAJOR"
fi
node --version

step "Enabling pnpm"
if ! command -v corepack >/dev/null 2>&1; then
    npm install -g corepack
fi
corepack enable --install-directory "$HOME/.local/bin" 2>/dev/null || corepack enable
export PATH="$HOME/.local/bin:$PATH"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

step "Getting source: ${REPO_URL} (${BRANCH})"
if [ -d "$SRC_DIR/.git" ]; then
    git -C "$SRC_DIR" fetch origin "$BRANCH"
    git -C "$SRC_DIR" checkout -B "$BRANCH" "origin/$BRANCH"
else
    mkdir -p "$(dirname "$SRC_DIR")"
    git clone --branch "$BRANCH" "$REPO_URL" "$SRC_DIR"
fi
cd "$SRC_DIR"

step "Installing JavaScript dependencies"
pnpm install --frozen-lockfile

step "Building the .deb (first build takes 10-20 minutes)"
# Updater artifacts need the upstream signing key, so they are turned off.
pnpm tauri build --bundles deb --config '{"bundle":{"createUpdaterArtifacts":false}}'

DEB="$(ls -t src-tauri/target/release/bundle/deb/*.deb | head -n 1)"
step "Installing ${DEB}"
sudo apt-get install -y --reinstall "./${DEB}"

step "Done"
echo "En Croissant (your fork, branch ${BRANCH}) is installed. Start it from the menu."
echo "Source is in ${SRC_DIR}. Re-run this script to update after new commits."
