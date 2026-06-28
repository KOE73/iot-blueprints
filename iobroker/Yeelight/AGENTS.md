# Local Agent Rules for ioBroker Yeelight Adapter

This directory contains the `yeelight-lan-direct` ioBroker adapter. It provides direct TCP control for Yeelight & Mi lamps via JSON-RPC.

## Architecture & Conventions
- **ioBroker Framework**: This is a standard ioBroker adapter using `@iobroker/adapter-core`. Follow ioBroker best practices for state management, logging (`this.log.info`, etc.), and lifecycle events (`onReady`, `onStateChange`, `onMessage`, `onUnload`).
- **Discovery**: The adapter uses SSDP (UDP port 1982) for device discovery and tracking IP changes. When modifying discovery logic, ensure sockets are properly bound, errors are handled, and sockets are closed during `onUnload`.
- **Core Logic**: Core communication logic is located in the `core/` directory (e.g., `YeelightDevice`, `YeelightDetect`, `YeelightCapabilities`). Keep ioBroker-specific logic in `main.js` and pure device communication in `core/`.
- **Configuration**: `io-package.json` contains adapter metadata and instance object definitions. Keep it synchronized with `package.json` (especially the version number).
- **Admin UI**: The UI configuration is located in the `admin/` folder. Changes to UI settings must reflect in `io-package.json` under the `native` section.

## Development Rules
- Do not use blocking operations that can hang the ioBroker event loop.
- Ensure all TCP and UDP connections (like `this.discoverySocket`) are properly cleaned up upon adapter termination (`onUnload`).
- Manage the global cache (`global.discoveredDevices`) carefully to avoid memory leaks or state corruption between adapter restarts.

## CLI Folder (`cli/`)
- The `cli` folder contains Node.js scripts for running local commands. 
- **Minimum Custom Code**: Scripts should reuse maximum logic from the `core/` folder (e.g. `core/YeelightDetect.js`) to prevent code duplication.
- **Beautiful Output**: The primary responsibility of CLI scripts is to format and nicely present the core functionality to the terminal (e.g. using ANSI colors). Avoid heavy logic in CLI scripts.
- **Wrappers**: Every `.js` script must have a corresponding `.cmd` wrapper that runs it with all parameters.
- **Documentation**: Keep `cli/README.md` updated with any new commands added.

---

## Core Style Contract

The `core/` folder has an established style. Follow it strictly; do not introduce new patterns without a reason documented here.

### Established patterns

**Layer separation (hard rule):**
- `YeelightUtils.js`, `YeelightFlowParser.js` — pure functions, zero dependencies (no `require`, no globals).
- `YeelightCapabilities.js` — pure functions, no ioBroker/network deps.
- `YeelightNet.js` — pure TCP layer; takes callbacks (`onLine`/`onStatus`) and an injected `log(msg, level)`.
- `YeelightDevice.js` — orchestrator; **takes the adapter instance** `new YeelightDevice(adapter, dev)` and uses `adapter.setObjectNotExistsAsync/setStateAsync/getStateAsync/log`. No global shims. Reports connectivity via `adapter.reportDeviceConnection(host, bool)`.
- `YeelightCommands.js` — TX_MAP factory; receives device instance `d` and `caps`; reads state via `d.getStateAsync(...)`.

**No global shims (since the 2026-06-28 refactor).** Earlier code injected `createState/setState/on/log` into `global`; that is gone. Commands are routed by `main.onStateChange(id,state)` (only `state.ack === false`) → `inst.TX_MAP[key]`. Do not reintroduce globals for the adapter path.

**Dual-mode exports (all files):**
```js
if (typeof module !== 'undefined') {
    module.exports = { ... };
}
```
Files work in both Node.js (`require`) and the browser debug panel. `YeelightDevice` requires its sibling deps in Node and falls back to `globalThis` script-globals in the browser.

**Stable object ids:** `BASE = <namespace>.<safe(device.id || ip)>` — never the display name. A `device` node carries `common.name` for the friendly label.

**Logger injection:** network/discovery layers take a `log(msg, level)` callback from the owner (routes to `adapter.log`; net chatter → `debug`). Pure utility files log nothing.

**Capability gating in TX_MAP:**
```js
const all = !caps || Object.keys(caps).length === 0;
const has = flag => all || !!caps[flag];
```
When `caps` is empty (no discovery), all commands are enabled — backward compat with manual ioBroker config.

**No blocking operations.** `YeelightNet` uses a throttled async queue (150ms interval) to pace commands without blocking the event loop.

**JSDoc on public functions** in utility files (`YeelightUtils.js`). Classes use inline comments only.

### Known style inconsistencies (do not copy)
- `YeelightNet.js` calls `require('net')` inside `connect()` instead of at the top — do not repeat this.
- Duplicate section comment in `YeelightCapabilities.js` lines 7–8 — remove on next touch.

---

## Admin UI — JSON Config (standard)

The settings page is **JSON-Config** (`admin/jsonConfig.json`, `io-package.json` → `adminUI.config: "json"`). Admin saves `native` automatically and renders translated Save/Close. Do NOT go back to the legacy materialize `index_m.html` — its save-bridge is unreliable in admin 7.8 (that was the original "Save does nothing" bug). The old `index_m.html`/`words.js` are leftovers; remove when convenient.

- **Device table** (`type: "table"`): columns `enabled, name, ip, port, model, id`. Note: `caps` is NOT a column, so editing+saving the table drops caps → device falls back to "all commands". Discovery sets caps via `useNative`.
- **Discover** (`type: "sendTo"`, `command: "discover"`, `useNative: true`): the `onMessage` handler returns `{ native: { devices: merged } }` via `_mergeFoundDevices`, merging found lamps into `this.config.devices`.
- **Remote control panel**: intentionally NOT in settings yet (deferred). If added, use a JSON-Config custom component or a custom Admin tab — never the old materialize page. The `sendTo('control')` path (`main._controlDevice`) is kept ready for it.

## info.connection

`main.reportDeviceConnection(host, bool)` aggregates per-device TCP state into the standard `info.connection` indicator (green when ≥1 lamp connected). Set false at `onReady` start and in `onUnload`.
