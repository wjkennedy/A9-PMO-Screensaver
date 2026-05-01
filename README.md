# A9 PMO Screensaver for Jira

A Forge hybrid app that arms an issue-view idle timer and opens a WebGPU/WASM "screensaver" modal for explicitly enabled Jira projects.

## Architecture

- `jira:adminPage` with `useAsConfig` stores tenant-wide defaults in Forge app storage.
- `jira:projectSettingsPage` is the project allowlist and override surface used by project admins.
- `jira:issueViewBackgroundScript` runs invisibly on Jira issue view pages, resolves effective policy, watches inactivity, and opens the modal.
- Custom UI hosts the actual renderer so the existing WebGPU and Rust/WASM pipeline can stay in the browser.
- Backend resolvers keep Jira permission checks, storage access, and validation out of the frontend.

## What the app controls

- Site default idle delay
- Site default preset and quality
- Site default HUD visibility
- Per-project enablement
- Per-project delay, preset, quality, and HUD overrides

## Important platform constraint

This implementation is intentionally scoped to Jira issue view. That is the Forge surface that provides both a background script and trustworthy project context, which is required for project-based gating. It does not inject a site-wide overlay across every Jira page.

## Project structure

```text
forge-gpu-lab
├── src/                  Forge resolver logic and Jira permission checks
├── static/app/           Built Custom UI assets served by Forge
├── frontend/             React + TypeScript frontend for admin, project settings, background, and modal flows
├── rust-render/          Rust crate compiled to WASM via wasm-pack
├── tests/                Resolver and permission-boundary tests
├── manifest.yml          Forge manifest
└── deploy-production.sh  Production deploy helper
```

## Prerequisites

- Node.js 22 LTS
- Forge CLI latest
- Rust toolchain
- `wasm-pack`
- A Jira Cloud development site

## First-time setup

From the project root:

```bash
npm install
cd frontend && npm install && cd ..
forge register
```

Then build the frontend and WASM bundle:

```bash
npm run build
```

## Deploy to development

```bash
forge deploy -e development
forge install --upgrade -e development
```

After installation:

1. Open **Manage apps** in Jira admin and use the app's **Configure** action to set tenant defaults.
2. Open a Jira project's **Project settings** and enable the screensaver for that project.
3. Open an issue from that project and stay idle for the configured delay.

## Local iteration

Run the Forge tunnel in one terminal:

```bash
forge tunnel
```

Rebuild the frontend whenever you change the React or Rust sources:

```bash
npm run build
```

## Permissions

The app currently requests:

- `storage:app`
- `read:jira-work`

`read:jira-work` is used for Jira permission checks via `/rest/api/3/mypermissions`.

## Notes on CSP and platform behavior

This project opts into the following Custom UI content permissions in `manifest.yml`:

- `unsafe-eval`
- `blob:`
- `unsafe-inline` for styles

They are present because the WASM toolchain and browser-side renderer need them in Forge Custom UI.

## Testing

```bash
npm test
```

## Next extensions

- See [docs/next-level-architecture.md](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/docs/next-level-architecture.md) for the production migration path from the current Jira screensaver to a forecast-driven Forge wallboard architecture.
- Add a user-level snooze or opt-out surface with `jira:personalSettingsPage` if product wants per-user behavior.
- Add analytics or audit events for screensaver activations.
- Add a visible issue context panel for debugging or manual launch.
