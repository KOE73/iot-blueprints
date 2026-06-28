# ioBroker Adapter Development Notes

Last extracted: 2026-06-27 13:46:46 +05:00.

This note is for writing ioBroker adapters correctly. Keep local lab/deployment details out of the core guidance unless they affect adapter correctness. Refresh the source list and timestamp before relying on this for current publishing or compatibility decisions.

## Sources

| Source | URL | Use it for | Extracted |
| --- | --- | --- | --- |
| Official adapter development docs | https://github.com/ioBroker/ioBroker.docs/blob/master/docs/en/dev/adapterdev.md | Adapter concept, files, lifecycle, objects, states, Admin config | 2026-06-27 13:46:46 +05:00 |
| Official adapter generator | https://github.com/ioBroker/create-adapter | Current scaffold and generator-supported structure | 2026-06-27 13:46:46 +05:00 |
| `@iobroker/adapter-core` | https://github.com/ioBroker/adapter-core | Adapter base class and runtime bridge to `js-controller` | 2026-06-27 13:46:46 +05:00 |
| `@iobroker/testing` | https://github.com/ioBroker/testing | Adapter test harness and integration test helpers | 2026-06-27 13:46:46 +05:00 |
| Repository checker | https://github.com/ioBroker/ioBroker.repochecker | Pre-publication repository/package validation | 2026-06-27 13:46:46 +05:00 |
| npm package metadata | https://www.npmjs.com/package/@iobroker/create-adapter, https://www.npmjs.com/package/@iobroker/adapter-core, https://www.npmjs.com/package/@iobroker/testing | Latest published tool versions | 2026-06-27 13:46:46 +05:00 |

Observed current package versions:

| Package | Version |
| --- | --- |
| `iobroker` | 4.0.3 |
| `iobroker.js-controller` | 7.2.2 |
| `iobroker.admin` | 7.9.10 |
| `@iobroker/adapter-core` | 3.4.1 |
| `@iobroker/create-adapter` | 3.1.5 |
| `@iobroker/testing` | 5.2.2 |

## Start With The Generator

The intended way to create a new adapter is the official generator:

```powershell
npx @iobroker/create-adapter
```

Useful generator options observed from `@iobroker/create-adapter@3.1.5`:

| Option | Meaning |
| --- | --- |
| `--target` | Output directory for adapter files |
| `--replay <file>` | Replay answers from `.create-adapter.json` |
| `--migrate <dir>` | Read answers from an existing adapter directory containing `io-package.json` |
| `--noInstall` | Skip dependency installation |
| `--nonInteractive` | Use defaults for missing answers in replay mode |
| `--skipAdapterExistenceCheck` | Skip npm existence check for the adapter name |

For an existing hand-written adapter, use the generator as a reference and optionally run it in a temporary directory with `--migrate <adapter-dir>` to compare expected files, scripts, metadata, and tests. Do not blindly overwrite an existing adapter with generated output.

Checked on 2026-06-27 with `@iobroker/create-adapter@3.1.5`: `--help` is usable non-interactively, but `--migrate C:\Git\iot-sandbox\iobroker\Yeelight --target <temp> --noInstall --nonInteractive --skipAdapterExistenceCheck` still prompted for project data and did not produce a completed scaffold. For repeatable non-interactive scaffolding, prepare and commit a `.create-adapter.json` replay file instead of relying on prompts.

## Package Identity

An adapter is a Node.js package. The npm package name is normally `iobroker.<adapter-name>`, while the ioBroker adapter ID is the same name without the `iobroker.` prefix.

Example:

| npm package | Adapter ID | Instance ID |
| --- | --- | --- |
| `iobroker.yeelight-lan-direct` | `yeelight-lan-direct` | `yeelight-lan-direct.0` |

Keep these consistent:

- `package.json.name`: `iobroker.<adapter-name>`
- `io-package.json.common.name`: `<adapter-name>`
- adapter constructor `name`: `<adapter-name>`
- instance object namespace: `<adapter-name>.<instance>`

## Expected Files

| Path | Purpose |
| --- | --- |
| `package.json` | npm metadata, dependencies, scripts, package include list |
| `io-package.json` | ioBroker metadata, capabilities, dependencies, native defaults, instance objects |
| `main.js` | runtime entry point for daemon/schedule/service adapters |
| `admin/` | Admin UI, icon, translations, JSON config or Materialize UI |
| `README.md` | User-facing adapter documentation |
| `LICENSE` | License |
| `test/` | Tests using current ioBroker testing tools |
| `.create-adapter.json` | Generator replay metadata when generated/scaffolded |

Keep device/protocol code outside `main.js` where possible. `main.js` should be the ioBroker boundary: lifecycle, object/state access, config, logging, messages, cleanup.

## Runtime Skeleton

Use `@iobroker/adapter-core`:

```js
const utils = require("@iobroker/adapter-core");

class MyAdapter extends utils.Adapter {
    constructor(options = {}) {
        super({ ...options, name: "my-adapter" });
        this.on("ready", this.onReady.bind(this));
        this.on("stateChange", this.onStateChange.bind(this));
        this.on("message", this.onMessage.bind(this));
        this.on("unload", this.onUnload.bind(this));
    }
}

if (require.main !== module) {
    module.exports = options => new MyAdapter(options);
} else {
    new MyAdapter();
}
```

Lifecycle rules:

- `onReady`: read config, create/migrate objects, initialize clients/sockets/timers, subscribe to writable states.
- `onStateChange`: ignore missing states and acknowledged states; process only `state.ack === false` as an external command.
- `onMessage`: handle `sendTo` commands only if `common.messagebox` is enabled.
- `onUnload`: clear timers, close sockets/connections, stop background work, then call the callback.
- Prefer async adapter APIs where available.
- Use `this.log.*`, not `console.log`, in adapter runtime.

## `io-package.json`

Important `common` fields:

| Field | Rule |
| --- | --- |
| `name` | Adapter ID, no `iobroker.` prefix |
| `version` | Same as `package.json.version` |
| `titleLang` / `desc` | Human-readable names/descriptions |
| `authors`, `license`, `keywords` | Repository/package metadata |
| `platform` | Usually `Javascript/Node.js` |
| `main` | Usually `main.js` |
| `icon` | Icon file in `admin/` |
| `type` | Adapter category, for example `lighting` |
| `mode` | `daemon`, `schedule`, or another supported mode |
| `compact` | Enable only when compact mode is safe |
| `messagebox` | Required for `sendTo` |
| `dependencies` | Minimum `js-controller` and adapter dependencies |

Use `native` for default instance configuration. Use `instanceObjects` for objects and states that every instance should get automatically.

## Objects And States

Object/state basics:

- Create predictable IDs.
- Set `type`, `common.name`, `common.role`, `common.type`, `read`, `write`, and `def`.
- Adapter-originated state updates should normally be `ack: true`.
- External commands arrive as writable states with `ack: false`.
- Avoid changing existing IDs casually; users may have scripts and dashboards bound to them.
- Use channels/devices consistently so the object tree is readable.

For device adapters, use stable IDs derived from device identity where possible, not volatile display names or IP addresses.

## Admin UI

Modern adapters should prefer the current generated Admin approach unless there is a reason to keep a custom Materialize page. If using a custom Materialize page:

- Put files in `admin/`.
- Keep translations in `admin/words.js`.
- Use `load(settings, onChange)` and `save(callback)`.
- Call `onChange(false)` after initial render.
- Call `onChange()` after user edits.
- Use `sendTo` only with `common.messagebox: true`.
- Keep layout responsive; avoid tables that collapse badly when empty or narrow.

Config data saved by Admin must map directly to `native` fields expected by `main.js`.

## Tests And Validation

Expected baseline:

- dependency install succeeds;
- unit tests run;
- adapter starts under a real `js-controller`;
- Admin page opens and saves config;
- writable states behave correctly;
- unload cleans up sockets/timers;
- repository checker is clean before publishing.

Use `@iobroker/testing` for adapter tests. Use `ioBroker.repochecker` before publishing or sharing as a serious adapter.

## Notes For This Repository

`iobroker/Yeelight` is an existing custom adapter, not generator-created from scratch. Treat generator output as a reference for correcting structure and tests, not as an automatic replacement.

Known issues to revisit separately:

- `npm test` points to missing `debug/verify_inc.js`.
- Some older Russian strings/comments were mojibake-encoded before the UI refresh.
- Runtime code uses global shims to reuse core logic. This can work, but new code should prefer explicit adapter-bound interfaces.
