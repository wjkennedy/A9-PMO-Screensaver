# Storage Schema

This is the concrete Forge custom-entity schema for the weather service and forecast pipeline. It is now declared in [manifest.yml](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/manifest.yml).

For the scoring logic that feeds these entities, see [docs/forecast-heuristics.md](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/docs/forecast-heuristics.md).

## Design goals

- Query latest and historical reports by scope.
- Query individual signal facts and emergency broadcasts separately from the rolled-up report.
- Support incremental ingestion with dirty cursors.
- Keep renderer-facing payloads cached, but preserve enough normalized source state to recompute deterministically.

## Entities

### `scope-config`

One row per monitored scope.

```ts
type ScopeConfigEntity = {
  scopeType: string;      // project | board | space | global
  scopeKey: string;
  displayName: string;
  enabled: boolean;
  projectKeys: string[];
  boardIds: string[];
  componentKeys: string[];
  idlePolicy: Record<string, unknown>;
  featureFlags: Record<string, unknown>;
  updatedAt: string;
};
```

Use this for:

- what we monitor
- which projects roll into a scope
- whether alerts, audio, or special scenes are enabled

Indexes:

- `by-scope`
- `by-enabled`

### `sync-cursor`

Tracks bounded refresh state.

```ts
type SyncCursorEntity = {
  scopeType: string;
  scopeKey: string;
  cursorKind: string;     // issues | sprints | releases | broadcasts
  status: string;         // ok | degraded | failed
  lastSuccessfulSyncAt: string;
  lastAttemptedSyncAt: string;
  lastSeenIssueUpdateAt: string;
  dirty: boolean;
  errorCode: string;
  errorMessage: string;
};
```

Use this for:

- incremental fetches
- dirty-scope queues
- operational visibility

Indexes:

- `by-scope-kind`
- `by-dirty-status`

### `issue-snapshot`

Normalized Jira state for deterministic recomputation.

```ts
type IssueSnapshotEntity = {
  projectKey: string;
  issueKey: string;
  issueType: string;
  statusCategory: string;
  priority: string;
  sprintId: string;
  boardId: string;
  componentKeys: string[];
  fixVersionNames: string[];
  linkedIssueKeys: string[];
  storyPoints: number;
  blocked: boolean;
  assigneePresent: boolean;
  createdAt: string;
  updatedAt: string;
  sourcePayload: Record<string, unknown>;
};
```

Use this for:

- WIP pressure
- sprint risk
- dependency instability
- release regressions

Indexes:

- `by-project-updated`
- `by-sprint-updated`
- `by-board-updated`

### `weather-report`

Rolled-up report for retrieval by UI and APIs.

```ts
type WeatherReportEntity = {
  scopeType: string;
  scopeKey: string;
  reportId: string;
  generatedAt: string;
  validUntil: string;
  condition: string;
  severity: number;
  severityLabel: string;
  score: number;
  confidence: number;
  deliveryImpact: number;
  qualityImpact: number;
  operationalImpact: number;
  peopleImpact: number;
  emergencyBroadcastActive: boolean;
  narrative: string;
  reportPayload: WeatherReport;
};
```

This is the main query target for:

- latest report by scope
- historical trend playback
- alert-mode decisioning

Indexes:

- `by-scope-generated`
- `by-broadcast-generated`
- `by-severity-generated`

### `weather-signal-fact`

One row per signal contributing to a report.

```ts
type WeatherSignalFactEntity = {
  reportId: string;
  scopeType: string;
  scopeKey: string;
  signalType: string;
  metric: number;
  confidence: number;
  impact: number;
  direction: string;
  source: string;
  narrative: string;
  scoreContribution: number;
  generatedAt: string;
};
```

Use this for:

- explainability
- instrument trend history
- per-signal drilldown

Indexes:

- `by-report`
- `by-scope-signal-generated`

### `emergency-broadcast-event`

One row per interrupt-style alert.

```ts
type EmergencyBroadcastEventEntity = {
  reportId: string;
  scopeType: string;
  scopeKey: string;
  alertType: string;
  headline: string;
  message: string;
  source: string;
  urgency: number;
  impact: number;
  recommendedAction: string;
  acknowledged: boolean;
  acknowledgedAt: string;
  generatedAt: string;
};
```

Use this for:

- current interrupt overlay
- alert history
- acknowledgement workflows
- operational audit trail

Indexes:

- `by-report`
- `by-scope-alert-generated`
- `by-acknowledged-generated`

## Read patterns

These entities are shaped around the actual reads we need:

- latest weather report for one scope:
  - `weather-report.by-scope-generated`
- all active or recent broadcast scopes:
  - `weather-report.by-broadcast-generated`
- signal drilldown for one report:
  - `weather-signal-fact.by-report`
- alert history for one scope:
  - `emergency-broadcast-event.by-scope-alert-generated`
- find dirty scopes to refresh:
  - `sync-cursor.by-dirty-status`

## Write patterns

Expected write flow:

1. Ingestion updates `issue-snapshot`.
2. Ingestion updates or clears `sync-cursor`.
3. Scoring produces one `weather-report`.
4. Scoring produces many `weather-signal-fact` rows.
5. Interrupt conditions produce zero or more `emergency-broadcast-event` rows.

## Migration note

The app still uses KVS for current settings and cached latest reports. That is acceptable during transition, but the next backend milestone should move report publication and retrieval onto these custom entities so we can support:

- history
- sorting and filtering
- acknowledgements
- time-based playback
- queryable explainability
