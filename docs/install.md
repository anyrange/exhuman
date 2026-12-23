# Install

## Requirements

- **Node.js 24** (the version in [`.node-version`](../.node-version)); 22.18 or later works.
- **Git** for the source installer or a checkout.
- **Google Chrome**. The daemon runs the engine in headless Chrome.
- About **800 MB** of disk for the character files.
- macOS on Apple silicon (Metal) is the main platform. Linux works with a GPU or with SwiftShader.

## npm

```sh
npm install -g @anyrange/exhuman
exh setup
```

The package includes the CLI, daemon, MCP server and prebuilt web UI. Character files are
downloaded separately after you review and accept the terms. To update, run
`npm install -g @anyrange/exhuman@latest`.

## The installer

```sh
curl -fsSL https://raw.githubusercontent.com/anyrange/exhuman/main/install.sh | sh
```

[`install.sh`](../install.sh) checks Git and Node.js, clones the repository into
`~/.local/share/exhuman` (or updates it with `git pull --ff-only` when it is already there),
installs the dependencies and links `exh` into `~/.local/bin`. It uses
[Vite+](https://viteplus.dev) (`vp install`) when `vp` is on your `PATH`, and otherwise the pnpm
version that `package.json` pins, through corepack or `npm exec`. Run it again to update.

| Variable | Default | What it sets |
| --- | --- | --- |
| `EXH_INSTALL_DIR` | `~/.local/share/exhuman` | Where the checkout goes |
| `EXH_BIN_DIR` | `~/.local/bin` | Where `exh` is linked |
| `EXH_INSTALL_REPO` | `https://github.com/anyrange/exhuman` | The Git repository to clone |
| `EXH_INSTALL_REF` | the default branch | A branch or tag to install |

The installer does not download the character files and never accepts their terms.

## From a checkout

```sh
git clone https://github.com/anyrange/exhuman && cd exhuman
vp install
ln -s "$PWD/apps/server/bin/exh.mjs" ~/.local/bin/exh   # or: alias exh="node $PWD/apps/server/bin/exh.mjs"
```

There is no build step for the CLI: Node runs its TypeScript directly. `exh ui` builds the web UI
on first use.

## Character files

```sh
exh setup                 # prints the publisher terms; downloads nothing yet
exh setup --accept-terms  # a person runs this after reading them
exh doctor
```

`exh setup` downloads the character files from the publishers' own servers and converts them on
your machine into `~/.exhuman/assets` (about two minutes). The body, head, rig, materials, grooms
and motion come from Epic Games' MetaHuman and Unreal Engine content under the **Unreal Engine
EULA**. Setup prints those terms and downloads nothing until a person accepts them
(`--accept-terms`, or typing `yes`). No MCP tool or HTTP route can accept them. If setup is stopped or the
connection breaks, run it again: finished groups are kept and a download continues where it stopped.

- `exh setup --check` reports what is installed.
- `exh setup --optional` adds the optional add-ons: the BodyParts3D skull and a lip relief
  scan.
- `exh doctor` checks Node.js, the character files, Chrome, the GPU mode and the daemon, and says how
  to fix what is missing.

## Where things live

| Variable | Default | What it sets |
| --- | --- | --- |
| `EXH_HOME` | `~/.exhuman` | State root: sessions, renders, exports, the daemon's port and token |
| `EXH_ASSETS_DIR` | `$EXH_HOME/assets` | The character files |
| `EXH_SESSION` | `default` | The session a command uses without `--session` |
| `EXH_AGENT` | | The agent name a command uses without `--as` |
| `EXH_PORT`, `EXH_ENGINE_PORT` | 5880 and 5890 for the default home, free ports otherwise | The daemon's port and the engine page's |
| `EXH_GPU` | `metal` on macOS | `metal`, `gl`, `swiftshader` or `default` |
| `EXH_CHROME_CHANNEL`, `EXH_CHROME_PATH`, `EXH_CHROME_ARGS` | | Which Chrome runs the engine, and extra flags |
| `EXH_SESSION_IDLE`, `EXH_DAEMON_IDLE` | 1800 and 1200 seconds | Idle time before a session parks and before the daemon stops |
| `EXH_ALLOWED_ORIGINS` | | Comma-separated origins of other web clients the daemon accepts |
