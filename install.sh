#!/bin/sh
# Install or update exhuman from GitHub, then link the `exh` command.
#
#   curl -fsSL https://raw.githubusercontent.com/gagrstan/exhuman/main/install.sh | sh
#
# EXH_INSTALL_DIR  where the checkout goes   (default ~/.local/share/exhuman)
# EXH_BIN_DIR      where `exh` is linked     (default ~/.local/bin)
# EXH_INSTALL_REPO the Git repository        (default https://github.com/gagrstan/exhuman)
# EXH_INSTALL_REF  a branch or tag           (default: the repository's default branch)
#
# It does not download the character files and never accepts their terms: run `exh setup` after.
set -eu

dir=${EXH_INSTALL_DIR:-$HOME/.local/share/exhuman}
bin=${EXH_BIN_DIR:-$HOME/.local/bin}
repo=${EXH_INSTALL_REPO:-https://github.com/gagrstan/exhuman}
ref=${EXH_INSTALL_REF:-}

fail() {
  printf 'exhuman: %s\n' "$1" >&2
  exit 1
}

command -v git >/dev/null 2>&1 || fail 'git is missing. Install Git, then run this again.'
command -v node >/dev/null 2>&1 || fail 'Node.js is missing. Install Node.js 22.18 or later (24 recommended), then run this again.'
version=$(node -p 'process.versions.node' 2>/dev/null) || fail 'node does not run. Install Node.js 22.18 or later.'
major=${version%%.*}
minor=${version#*.}
minor=${minor%%.*}
if [ "$major" -lt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -lt 18 ]; }; then
  fail "Node.js $version is too old. exhuman needs 22.18 or later (24 recommended)."
fi

if [ -d "$dir/.git" ]; then
  printf 'Updating %s\n' "$dir"
  if [ -n "$ref" ]; then
    git -C "$dir" fetch --quiet origin "$ref"
    git -C "$dir" checkout --quiet --detach FETCH_HEAD
  else
    git -C "$dir" pull --quiet --ff-only
  fi
else
  [ -e "$dir" ] && fail "$dir exists and is not a Git checkout. Move it away or set EXH_INSTALL_DIR."
  printf 'Cloning %s into %s\n' "$repo" "$dir"
  mkdir -p "$(dirname "$dir")"
  if [ -n "$ref" ]; then
    git clone --quiet --branch "$ref" "$repo" "$dir"
  else
    git clone --quiet "$repo" "$dir"
  fi
fi

printf 'Installing dependencies\n'
if command -v vp >/dev/null 2>&1; then
  (cd "$dir" && vp install --frozen-lockfile)
else
  # The pnpm version the repository pins in package.json ("packageManager": "pnpm@x.y.z").
  pnpm=$(node -p 'require(process.argv[1]).packageManager' "$dir/package.json")
  if command -v corepack >/dev/null 2>&1; then
    (cd "$dir" && corepack "$pnpm" install --frozen-lockfile)
  else
    (cd "$dir" && npm exec --yes -- "$pnpm" install --frozen-lockfile)
  fi
fi

mkdir -p "$bin"
ln -sf "$dir/apps/server/bin/exh.mjs" "$bin/exh"
printf 'Linked %s/exh\n' "$bin"
case ":$PATH:" in
  *":$bin:"*) ;;
  *) printf '\n%s is not on your PATH. Add this line to your shell profile:\n  export PATH="%s:%s"\n' "$bin" "$bin" "\$PATH" ;;
esac

cat <<'EOF'

Next:
  exh setup                 prints the publisher terms; downloads nothing yet
  exh setup --accept-terms  run this yourself after reading them
  exh doctor                checks Node.js, Chrome, the GPU and the character files
EOF
