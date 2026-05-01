# Next-Level Forge Architecture

This repo is already beyond a throwaway demo in one important way: it has a real Forge boundary.

- The browser-side renderer lives in Custom UI.
- Jira permission checks and storage stay in resolvers.
- The idle overlay is controlled by explicit admin and project settings.

What it is not yet is the broader product described in [POC.md](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/POC.md). Today the app is a Jira issue-view idle overlay with thin runtime settings. `POC.md` describes a forecast-driven wallboard and data plane that can feed richer visuals without exposing Jira complexity to the renderer.

This document turns that gap into an implementation plan.

## Current State

The current app is:

- `UI-driven` with a small policy store.
- `Jira-only`.
- `Custom UI` for admin, project settings, background execution, and modal rendering.
- `Resolver-backed`, with Jira permission checks in [src/index.js](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/src/index.js).

The current manifest confirms that scope:

- `jira:adminPage`
- `jira:projectSettingsPage`
- `jira:issueViewBackgroundScript`

That is a valid Forge shape for the existing screensaver, but it does not yet implement:

- Confluence wallboard surfaces
- scheduled or event-driven ingestion
- normalized forecast entities
- explainable forecast APIs
- cross-product configuration

## Target Product Shape

Classify the upgraded app as a hybrid of:

- `UI-driven` for wallboards, admin, and configuration
- `event-driven` for dirtying forecast scopes when Jira data changes
- `job-driven` for bounded recomputation and refresh

Recommended product surfaces:

- Jira:
  - Keep `jira:issueViewBackgroundScript` for contextual idle overlays.
  - Keep a Jira admin/config surface if Jira admins need project or board mapping controls.
- Confluence:
  - Add `confluence:spacePage` for space-local wallboards.
  - Add `confluence:globalPage` for a global forecast view.
  - Add `confluence:globalSettings` for admin configuration if Confluence becomes the primary presentation surface.

Recommended UI split:

- Keep `Custom UI` for the wallboard and renderer-heavy experience.
- Add a `UI Kit` admin/config surface for operational settings unless the configuration UI truly needs the same renderer stack.

That matches Forge guidance: UI Kit for operational forms, Custom UI only where advanced rendering is justified.

## Architecture Decision

Do not let the renderer know anything about Jira issue fields, sprint math, or Confluence page structure.

Keep this boundary:

```txt
Jira + Confluence APIs
        |
        v
Ingestion + normalization + forecast computation
        |
        v
Forge Storage entities / cached forecast frames
        |
        v
Resolver contract
        |
        v
Custom UI wallboard / idle overlay renderer
```

The renderer should consume stable forecast payloads, not raw Jira search results.

## Recommended Domain Model

Introduce three storage layers.

### 1. Configuration

Tenant and scope configuration:

- site or installation defaults
- space-to-project mappings
- board and component filters
- idle policy for overlay mode
- refresh cadence
- feature flags

### 2. Normalized operational data

Cached snapshots of the minimum Jira state needed to compute signals:

- issue key
- project key
- issue type
- status category
- assignee presence
- sprint membership
- points
- updated timestamp
- linked issue keys
- version and component references

### 3. Forecast outputs

Precomputed frames and explanations:

```ts
type ForecastFrame = {
  scopeType: 'space' | 'project' | 'board';
  scopeKey: string;
  generatedAt: string;
  validUntil: string;
  presentation: 'wallboard' | 'overlay';
  weather: {
    condition: 'clear' | 'cloudy' | 'storm' | 'fog' | 'tide_rising' | 'tide_falling';
    severity: 0 | 1 | 2 | 3 | 4 | 5;
    confidence: number;
    narrative?: string;
  };
  signals: {
    wip: Record<string, unknown>;
    velocity: Record<string, unknown>;
    backlog: Record<string, unknown>;
    bugs: Record<string, unknown>;
    dependencies: Record<string, unknown>;
    releases: Array<Record<string, unknown>>;
  };
  charts: Array<Record<string, unknown>>;
};
```

Keep the first version deterministic. Add generated narration only after the math is trusted.

## Forge Storage Direction

Move beyond plain key-value settings for the forecast layer.

Use Forge storage like this:

- KVS or secret storage for simple installation settings and sensitive values.
- Custom entities for queryable forecast frames, issue snapshots, sync cursors, and scope configuration.

Suggested entities:

- `spaceConfig`
- `projectConfig`
- `syncCursor`
- `issueSnapshot`
- `forecastFrame`
- `forecastExplanation`

Why this matters:

- The current KVS model in [src/index.js](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/src/index.js) is fine for small settings.
- It is not a good long-term fit for time-sliced, queryable forecast outputs.
- The concrete entity schema is now defined in [docs/storage-schema.md](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/docs/storage-schema.md) and declared in [manifest.yml](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/manifest.yml).

## Resolver Boundary

Split the current single resolver surface into domain-specific operations.

Keep admin/config resolvers:

- `getAdminSettings`
- `saveAdminSettings`
- `getProjectSettings`
- `saveProjectSettings`

Add forecast resolvers:

- `getWallboardConfig`
- `getForecastFrames`
- `getLatestForecastFrame`
- `getSignalExplainability`
- `refreshForecastNow`

Add ingestion/internal resolvers only if needed for explicit job control:

- `startScopeRefresh`
- `getRefreshStatus`

Rules:

- Resolvers may call Atlassian APIs.
- Frontend code should not.
- Wallboard and overlay rendering should read cached outputs only.
- Resolver inputs must be validated and scope-checked.

## Ingestion Model

The next-level app needs asynchronous data flow.

Recommended mix:

- `scheduledTrigger`
  - refresh configured scopes on a fixed cadence
- Jira event handlers
  - mark affected scope as dirty when issues, sprints, or versions change
- admin-triggered refresh
  - bounded manual refresh for a specific space, board, or project

Do not run a full Jira crawl during wallboard render or issue idle detection.

Store per-scope sync cursors:

```ts
type SyncCursor = {
  scopeType: 'space' | 'project' | 'board';
  scopeKey: string;
  lastSuccessfulSyncAt: string;
  lastSeenIssueUpdateAt?: string;
  status: 'ok' | 'degraded' | 'failed';
};
```

## Manifest Direction

A likely target manifest shape looks more like this:

```yaml
app:
  runtime:
    name: nodejs22.x
  storage:
    entities:
      - name: forecastFrame
      - name: issueSnapshot
      - name: syncCursor
      - name: spaceConfig

modules:
  jira:adminPage:
    - key: screensaver-admin
      resource: admin
      resolver:
        function: resolver
      render: native
      title: Screensaver Admin

  jira:projectSettingsPage:
    - key: screensaver-project-settings
      resource: admin
      resolver:
        function: resolver
      render: native
      title: Screensaver Project Settings

  jira:issueViewBackgroundScript:
    - key: issue-idle-overlay
      resource: overlay
      resolver:
        function: resolver

  confluence:spacePage:
    - key: forecast-wallboard-space
      resource: wallboard
      resolver:
        function: resolver
      title: Forecast Wallboard

  confluence:globalPage:
    - key: forecast-wallboard-global
      resource: wallboard
      resolver:
        function: resolver
      title: Forecast Wallboard

  confluence:globalSettings:
    - key: forecast-wallboard-settings
      resource: admin
      resolver:
        function: resolver
      render: native
      title: Forecast Settings

  scheduledTrigger:
    - key: forecast-refresh
      function: ingest
      interval: hour

  function:
    - key: resolver
      handler: src/index.handler
    - key: ingest
      handler: src/index.ingest
```

This is directional, not a drop-in replacement. The resource split matters because admin/config, overlay runtime, and wallboard visuals should stop sharing one all-purpose frontend bundle.

## Frontend Refactor Direction

The current frontend appears to route multiple surfaces through one app shell in [frontend/src/App.tsx](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/frontend/src/App.tsx). That is acceptable for the current POC, but it will get brittle as surfaces diverge.

Refactor toward:

- `frontend/src/surfaces/admin`
- `frontend/src/surfaces/project-settings`
- `frontend/src/surfaces/issue-overlay`
- `frontend/src/surfaces/wallboard`
- shared renderer modules under `frontend/src/renderer`
- shared Forge bridge contracts under `frontend/src/forge`

Keep the rendering engine reusable, but stop coupling the product surface router to every future feature.

## Migration Plan

### Phase 1: Stabilize the current app

Goals:

- keep the current Jira issue-view screensaver working
- preserve resolver permission checks
- reduce bundle coupling

Changes:

- split frontend surfaces instead of routing everything through one shell
- isolate runtime settings types from future forecast types
- add stronger resolver input validation
- add more permission-boundary tests

### Phase 2: Introduce the forecast data plane

Goals:

- create cached, deterministic forecast outputs
- keep renderer independent from Jira logic

Changes:

- define `ForecastFrame`, `SyncCursor`, and scope config contracts
- add storage entities for snapshots and frames
- add an `ingest` function
- add scheduled refresh
- implement first deterministic signals:
  - WIP
  - velocity
  - backlog
  - bug pressure

### Phase 3: Add Confluence wallboard surfaces

Goals:

- provide a persistent display surface for forecast frames
- reuse the renderer without reusing the issue-idle behavior

Changes:

- add `confluence:spacePage`
- add `confluence:globalPage`
- return cached wallboard frames from resolvers
- create wallboard-specific presentation modes and chart components

### Phase 4: Add event-driven refresh and explainability

Goals:

- reduce unnecessary recomputation
- make every forecast explainable

Changes:

- respond to Jira events by dirtying affected scopes
- add frame explanations and formula versioning
- expose `getSignalExplainability`

### Phase 5: Production hardening

Goals:

- enterprise-safe operations
- Marketplace readiness

Changes:

- minimize and document scopes
- define retention windows for snapshots and frames
- add audit logging that excludes sensitive issue content
- document failure modes and degraded behavior
- expand tests around ingestion, permission checks, and storage queries

## Immediate Repo Priorities

The highest-value next steps for this repo are:

1. Split the frontend into dedicated surfaces and stop treating `main` as one universal resource.
2. Introduce forecast contracts and storage abstractions in code before adding new visuals.
3. Add an `ingest` function and scheduled refresh path.
4. Add Confluence modules only after cached forecast frames exist.

If you do those in the opposite order, the UI will race ahead of the backend and you will end up with a renderer coupled to Jira queries, which is exactly the boundary the POC is trying to avoid.

## Weather Service Now

The immediate product need is a deterministic weather service, not additional surfaces.

That service should own:

- standard forecast conditions
- marine-style forecast variants when water or tide metaphors fit the data
- emergency broadcast overlays
- special watch conditions such as tornado or seismic precursor states
- report persistence and retrieval for downstream renderers

The report model should allow both ordinary weather and interrupt-style warnings in the same payload:

```ts
type WeatherReport = {
  scope: {
    scopeType: string;
    scopeKey: string;
    displayName: string;
  };
  forecast: {
    condition: string;
    severity: number;
    confidence: number;
    narrative: string;
  };
  impact: {
    delivery: number;
    quality: number;
    operational: number;
    people: number;
  };
  emergencyBroadcastActive: boolean;
  emergencyBroadcasts: EmergencyBroadcast[];
  instruments: WeatherSignal[];
  explainability: {
    formulaVersion: string;
    contributors: string[];
    facts: Array<{ label: string; value: string | number; source: string }>;
  };
};
```

That is the right place to represent:

- EAS test style messages
- AMBER or Silver style alerts
- metaphorical tornado conditions
- seismic precursor warnings

These are not separate features. They are part of the forecast domain and should be computed and reported together.

## Widget Proposal Fit

The proposal in [WIDGET.md](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/WIDGET.md) is the right frontend split:

- backend owns `WeatherReport`
- Custom UI owns `RadiatorFrame`
- shader runtime owns GPU primitives and alert interruption

Keep that seam explicit:

```txt
WeatherReport
  -> frontend adapter
  -> RadiatorFrame
  -> scene scheduler + shader encoder
  -> WebGPU renderer
```

That avoids a common mistake: letting backend forecast logic drift into shader-specific concepts such as palettes, passes, or bind-group layouts.

Recommended ownership:

- `src/weather-service.js`
  - scoring, alert escalation, explainability, persistence-ready report generation
- `frontend/src/radiator/types.ts`
  - `RadiatorFrame` and `AlertFrame`
- `frontend/src/radiator/adapters.ts`
  - `WeatherReport -> RadiatorFrame`
- `frontend/src/gpu/*`
  - scene scheduling, buffer encoding, shader execution

That keeps the backend stable even if the visual language changes from weather to marine to civil-defense alert mode.
