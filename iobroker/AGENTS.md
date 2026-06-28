# Local Agent Rules for ioBroker Work

This folder contains ioBroker adapter experiments and local lab notes.

## Current Reference
- Before changing an adapter, read `docs/ioBroker-adapter-development.md`.
- The document records source URLs and the last extraction time. It is about how to write adapters correctly, not just this repo's local workflow.
- For new adapters or structural refactors, use `npx @iobroker/create-adapter` in a temporary folder or with `--migrate` as the baseline reference, then compare before editing existing code.

## Local Lab
- Local test installation: `C:\iobroker.lab`.
- Start it with `C:\iobroker.lab\start.cmd`.
- Stop it with `C:\iobroker.lab\stop.cmd`.
- Admin UI is expected at `http://localhost:8081/`.
- For this Yeelight adapter, use `iobroker\Yeelight\deploy-lab.cmd` to package, install/upload into the lab, and restart the local instance.

## Development Rules
- Keep adapter code in the adapter folder and keep ioBroker-specific lifecycle code in `main.js`.
- Prefer local packaging/install into the lab over copying random files into `node_modules`.
- On Windows, avoid `iobroker url C:\path\to\adapter`; use a packed `.tgz` with an explicit adapter name because raw Windows paths can be parsed as invalid adapter IDs.
- Verify startup in the lab after adapter metadata or lifecycle changes.
