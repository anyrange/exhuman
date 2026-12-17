# Browser hosting and local MCP

This is a working architecture preview. The browser can load a separately installed character pack, open and save projects, and pair with a local assistant. A [shared Mac and Windows companion](companion.md) provides optional native services and a bundled MCP server. Procedural grooming and garment construction through MCP remain future work. Publication is still pending the review described in [LICENSES.md](../LICENSES.md).

```mermaid
flowchart LR
  site["Static HTTPS origin"] -->|HTML, JS, WASM and public assets| editor
  subgraph machine["User's computer"]
    editor["Humanoit tab"] <-->|project store| projects["Projects folder"]
    editor --> worker["Pack service worker"]
    workers["Solver workers"] --> worker
    companion -->|verified package reads| pack
    companion -->|local conversion| cache["Private package cache"]
    worker -->|read only| pack["Character data"]
    editor <-->|approved loopback HTTP| companion["Companion"]
    companion --> native["Local solvers and voice models"]
    editor <-->|paired loopback WebSocket| bridge["Humanoit MCP server"]
    bridge <-->|MCP over stdio| client["Local AI client"]
  end
  companion -->|explicit AI requests| services["Google or Tripo"]
```

## Try it locally

1. Run `npm ci` with Node 22.12 or newer. Run `npm run dev`. Open [the local editor](http://localhost:5848/editor) in desktop Chrome or Edge.
2. Choose **Copy AI instructions** for an assistant that can run commands on this computer, or copy the command into Terminal or PowerShell. Keep Companion running. Connect, approve the exact origin, then [set up editor files](packages.md). Choose a writable Projects folder in **Open** or **Save As**.
3. Open a project. In **Settings → Integrations → AI assistant (MCP)**, optionally check **Allow editor control**. Click **Enable MCP**. If prompted, click **Connect** and approve the editor address. Select **Copy instructions**. Paste the line into a trusted, local MCP-capable assistant. If prompted by the browser, allow local network access for the editor. Close Settings before requesting an edit.
4. If the status says **Connected · Inspect only**, check **Allow editor control** and confirm the prompt to grant control without pairing again. Uncheck it to revoke control immediately. While Settings is open, inspection works and reports the editor as busy. Close Settings to allow edits. Neither Save nor Cancel changes the session permissions.
5. Ask the assistant to inspect the outfit, open Clothing and dye a specific garment. Check the viewport and use Undo as needed. The user decides what to save. Click **MCP** in the top bar or **Disable MCP** in Settings to disconnect. Each new session starts with inspect-only access unless you choose control.

If the bridge is unreachable, check that the assistant called `humanoit_pair` with the current code and the port shown in Settings. Allow local network access in the browser. The editor retries until pairing succeeds, the code expires or you disable MCP.

### Clients with a fixed server configuration

The copied instruction can direct clients that can start their own MCP subprocess. For clients requiring prior configuration, register the server once using the client's stdio settings. Use the command and arguments in the copied line. The example below uses an absolute path in a trusted local checkout with development dependencies installed. Use the exact editor origin shown in the address bar, including a nondefault port and excluding the path. For local development use `http://127.0.0.1:5848` instead of the preview origin below.

```json
{
  "mcpServers": {
    "humanoit": {
      "command": "node",
      "args": ["/absolute/path/to/Humanoit/mcp/server.mjs", "http://localhost:5848"]
    }
  }
}
```

After registration, use the copied pairing line with that server. The code belongs only in the tool call. Never put it in a URL, shell argument or stored configuration. The assistant may retain its conversation, including the short-lived code and any tool results. Cloud-only clients without a local process cannot reach this bridge.

## Architectural decisions

### 1. Separate static hosting from the local editor

NixieFX uses a web build, a browser project gateway, stored handles, and a service worker. Its container serves built output. See the donor's `src/editor/web/webMode.ts`, `webProjectGateway.ts`, `src/webfs/handleStore.ts`, `registerSw.ts`, `virtualBackend.ts`, `Dockerfile` and `server.mjs`. Humanoit follows the same split with a dedicated origin. No donor checkout is required.

| Capability | Explicit developer backend | Localhost and hosted editor |
| --- | --- | --- |
| Project files | Loopback middleware for ~/Humanoit/Projects | User-selected read/write folder |
| Character data | Private pack middleware | Paired Companion through the service worker |
| Browser library, project format, undo | Existing editor | Same editor |
| Native cloth and voice bakes | Local services | [Companion](companion.md) and separate dependencies |
| Provider keys and generation | Local credential store and external APIs | Companion uses the same store and external APIs |
| MCP | Opt-in local stdio process | Opt-in stdio process bundled with Companion |

The build selects the mode even on localhost. The web build omits the development middleware. [The asset allowlist](../services/web-assets.txt) replaces the recursive public folder copy. Pack tables are parsed as literal data, never executed as modules. The web build hashes code without reading developer pack files. The browser adds a digest of the selected tables and idle clip to motion preview inputs.

### 2. Keep project writes in the page and pack reads in the worker

The [project store](../src/app/project-catalog.js) exposes list, read and save. Its [browser adapter](../src/platform/web/projects.js) receives only the writable handle. The two stores share archive validation and filenames. Existing .forma and .ultrahuman files can be opened. Save As creates .humanoit files. External folder imports still open as copies.

The browser stages a write, compares the original content digest before close and verifies the final bytes. Stale or colliding saves offer Save As. Native applications can still race the final close. An interrupted first save can leave a zero-byte new file. Browser saves use the same IndexedDB library as before, scoped by origin. **Forget folder** in Companion settings clears the remembered Projects handle. It leaves disk files and browser saves intact. Revoke browser permissions separately in site settings.

The [worker](../src/platform/web/worker.js) handles exact pack routes for the page and its solver workers, including synchronous table reads in dedicated workers. Unknown private routes fail locally. The project directory is never mounted as a URL. Browser folder handles are remembered in IndexedDB. The first version limits each origin to one active workspace with a Web Lock, so a second tab cannot replace the pack during a solve. Use the editor's document tabs for multiple projects.

### 3. Use a local process for MCP and keep authority in the editor

A standard web page cannot bind an inbound TCP server. Chrome exposes [Direct Sockets](https://developer.chrome.com/docs/iwa/direct-sockets) to isolated web apps. A local [MCP stdio server](https://ts.sdk.modelcontextprotocol.io/server) fits existing desktop clients without a cloud relay or a custom browser installation. The browser opens an outbound WebSocket. Browser policy can require [local network permission](https://developer.chrome.com/blog/local-network-access). The MCP process and native companion have distinct permissions and ports.

The tab generates a five-minute random code in memory. Copying starts connection attempts. The stdio client calls `humanoit_pair`, which opens a temporary listener on loopback. The default port is 5867. If busy, Companion can select 15867 or 25867 and include the port in the one-time instructions. The listener checks the exact Origin, Host and path, and accepts one socket. Each side proves knowledge of the code with a fresh challenge and role-specific HMAC. Both discard the code after pairing. Disconnect, project switch, navigation, client exit and protocol failure end the session. A new session needs a fresh code. If the port is busy, disconnect the other session first.

[Shared schemas](../src/automation/protocol.js) define the allowed commands. The [editor dispatcher](../src/automation/editor.js) enforces the session scope, refuses control during dialogs or an active edit, and uses the same panel and undo operations as the UI. The bridge permits one request at a time and drops the connection on an uncertain timeout. It never retries an edit. `HUMANOIT_MCP_DEBUG=1` prints tool names only to stderr. The local client and its process still need to be trusted with the user's OS privileges.

| Tool | Scope |
| --- | --- |
| humanoit_pair | Bind one enabled tab |
| humanoit_inspect | Read the active panel, engine, busy state, applied hair color and garment IDs and colors |
| humanoit_open_panel | Control Body, Hair or Clothing navigation |
| humanoit_set_hair_color | Control the applied hairstyle tint |
| humanoit_set_garment_color | Control the dye across all regions of one garment |

The [assistant guide](../mcp/SKILL.md) is also available as `humanoit://guide` and an MCP prompt. For new operations, extend the schema and implement a named editor action. Keep validation, preview, commit and cancellation in the editor. For example, a groom guide edit would check the active scalp and guide ID, stage a preview, then commit one undo step. A garment creation tool would validate a preset ID and call the existing atelier action. Require explicit approval for expensive jobs or image sharing. A future viewport capture should exclude the surrounding desktop and settings. No generic script execution, selectors, screenshots, file tools or provider access are exposed today.

## Optional Stripe donations

**Buy us coffee** sits at the right end of the editor toolbar. Opening it reads `GET /coffee/config`. Only **Continue to Stripe** posts a tier ID to `/coffee/checkout`. The [web server](../deploy/coffee.mjs) sets the USD amount and tags the session and payment with `app=humanoit`, `kind=coffee` and the tier. Stripe opens in a separate tab. The return page shows the launcher so the original project keeps its workspace lock. A donation unlocks nothing.

Set `STRIPE_SECRET_KEY` only on the web server at runtime. Use a [restricted Stripe key](https://docs.stripe.com/keys) with Checkout Sessions write access. No separate product catalog is needed. For a local sandbox, supply a test key to the server process. Keep the key out of Vite client variables, builds and Companion. Without a key, checkout stays disabled. A static file host needs the same server routes to accept donations.

The default return origin is `https://humanoit.dev`. For another host, set `HUMANOIT_SITE_ORIGIN` to the exact HTTPS origin without a trailing slash. Loopback previews also accept their own local origin.

Payment reporting is optional and off by default. To enable it after hosting, configure a [Stripe webhook](https://docs.stripe.com/webhooks) at `/coffee/webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Set its `STRIPE_WEBHOOK_SECRET` and a Humanoit `POSTHOG_PROJECT_TOKEN` on the web server. Only signed, paid Humanoit sessions with a matching tier and amount send a `coffee_payment_completed` event to US PostHog. It contains the tier, amount in cents, currency and a random checkout ID. The browser return marker never counts as payment.

## Build and release checks

- Run `npm run licenses:check`, `node --test tests/platform/*.test.mjs` and `npm run build:web`. Run `npm run test:web` with Chrome and the local pack installed. The test starts its own static server, companion and MCP client, uses temporary browser-private directories in place of native pickers, exercises save conflicts and Undo, and checks the host received no private requests.
- For the official site follow the [Railway release instructions](companion.md#railway-releases). For a self-hosted deployment rehearsal, run `docker build -f deploy/Dockerfile.web -t humanoit-web .` after building the web output. The image contains the static files and [Node file server](../deploy/web.mjs). It listens on PORT, defaulting to 8080 in the container. Place it behind HTTPS on a dedicated origin. Serve no untrusted content or third-party scripts there. Alternative static hosts must serve the root worker and WASM with correct MIME types, revalidate HTML and the worker, and reserve the same origin for this editor.
- Before release, review the source and built asset inventory, test native folder grants, revocation, service worker updates, and HTTPS-to-loopback pairing on supported browsers. Complete the [companion release checks](companion.md#public-release-work) and confirm the permitted acquisition path for each licensed input. Keep native processing separate from the MCP command channel.
