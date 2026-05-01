Build this as a **Forecast Data Plane** behind the existing screensaver POC.

The POC should not query Jira directly, and the WebGPU/screensaver layer should not understand Jira, Confluence, sprint math, issue fields, or permissions. It should consume a small, stable forecast payload.

## Recommended shape

```txt
Confluence Space / Wallboard Surface
        |
        | Custom UI screensaver shell
        v
Forge resolver API
        |
        | reads cached forecast models
        v
Forge Storage / Custom Entities
        ^
        | scheduled + event-driven ingestion
        |
Jira + Confluence REST APIs
```

Custom UI is justified here because you already have WebGPU modules, a shader, and an interactive visual experience. Forge Custom UI supports static frontend assets hosted by Forge, with backend FaaS resolvers in `src/index.js` and frontend assets under `static` or equivalent resource paths.  

## Core abstraction

Create a normalized internal model called something like:

```ts
type ForecastFrame = {
  spaceKey: string;
  boardId?: string;
  projectKeys: string[];
  generatedAt: string;
  validUntil: string;

  weather: {
    condition: "clear" | "cloudy" | "storm" | "fog" | "tide_rising" | "tide_falling";
    severity: 0 | 1 | 2 | 3 | 4 | 5;
    confidence: number;
    narrative: string;
  };

  signals: {
    wip: WipSignal;
    sprintOutlook: SprintOutlookSignal;
    dependencyRisk: DependencyRiskSignal;
    defectWeather: DefectWeatherSignal;
    backlogTide: BacklogTideSignal;
    releaseShockwaves: ReleaseShockwaveSignal[];
  };

  charts: ChartSpec[];
};
```

The UI only receives `ForecastFrame[]`. It does not receive raw issues unless a drilldown is explicitly requested.

## Data products to build first

Start with six “weather instruments”:

| Instrument             | Jira data source                                                   | Output                                                |
| ---------------------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| **WIP barometer**      | Active sprint issues, status category, assignee, project/component | WIP count, aging WIP, overloaded lanes                |
| **Velocity outlook**   | Sprint committed/completed points, historical sprint points        | “Forecast says likely / unlikely to land”             |
| **Backlog tide**       | Created vs resolved issues, priority, rank, sprint assignment      | Rising/falling backlog pressure                       |
| **Bug front**          | Bugs opened, reopened, linked defects, affected components         | Incoming quality weather                              |
| **Dependency radar**   | Issue links, components, fixVersions, adjacent projects            | Impact risk from related teams                        |
| **Release shockwaves** | Recently shipped versions, bugs after release, components          | “X shipped a buggy version; component risk increased” |

The key is to treat each one as a deterministic signal generator. LLM narration can come later; the first version should be explainable math.

## Forge architecture

Use **Custom UI for the wallboard**, plus **UI Kit for admin/config** unless the config needs the same advanced visualization stack. Current UI Kit requires `@forge/react` major version 10 or higher, and the latest UI Kit manifest structure uses `resource`, `resolver`, and `render: native`.  

Manifest direction:

```yaml
app:
  runtime:
    name: nodejs22.x

modules:
  confluence:globalPage:
    - key: space-radiator
      resource: wallboard
      resolver:
        function: resolver
      title: Space Radiator

  confluence:spacePage:
    - key: space-radiator-space
      resource: wallboard
      resolver:
        function: resolver
      title: Space Radiator

  confluence:globalSettings:
    - key: space-radiator-admin
      resource: admin
      resolver:
        function: resolver
      render: native
      title: Space Radiator Settings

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

The manifest must keep `app`, `modules`, and `permissions` explicit, and custom entities belong under `app.storage` when you need queryable app data.  

## Storage model

Use Forge Custom Entity Store for queryable operational data, and secret storage only for sensitive configuration. Forge secret values cannot be queried and are accessed only through `storage.getSecret`; the app also needs the `storage:app` scope for Storage API use. 

Suggested custom entities:

```yaml
app:
  runtime:
    name: nodejs22.x
  storage:
    entities:
      - name: forecastFrame
        attributes:
          spaceKey:
            type: string
          projectKey:
            type: string
          frameType:
            type: string
          generatedAt:
            type: string
          validUntil:
            type: string
          severity:
            type: integer
        indexes:
          - name: by-space-time
            partition:
              - spaceKey
            range:
              - generatedAt
          - name: by-project-type-time
            partition:
              - projectKey
              - frameType
            range:
              - generatedAt

      - name: issueSnapshot
        attributes:
          projectKey:
            type: string
          issueKey:
            type: string
          updatedAt:
            type: string
          sprintId:
            type: string
          componentHash:
            type: string
        indexes:
          - name: by-project-updated
            partition:
              - projectKey
            range:
              - updatedAt
          - name: by-sprint
            partition:
              - sprintId
            range:
              - updatedAt

      - name: spaceConfig
        attributes:
          spaceKey:
            type: string
          enabled:
            type: boolean
          idleSeconds:
            type: integer
          projectKeys:
            type: any
          boardIds:
            type: any
        indexes:
          - name: by-space
            partition:
              - spaceKey
```

## Resolver contract

The frontend should call only coarse APIs:

```ts
invoke("getWallboardConfig", { spaceKey })
invoke("getForecastFrames", { spaceKey, since, limit })
invoke("refreshForecastNow", { spaceKey }) // admin-only
invoke("getSignalExplainability", { frameId, signalKey })
```

The resolver returns precomputed data. It should not run full Jira searches during wallboard rendering.

That matters because Forge Custom UI’s normal pattern is frontend `invoke()` calling backend resolver functions, and Forge deployment packages both functions and static assets.  

## Ingestion strategy

Use a hybrid ingestion model:

```txt
scheduled refresh:
  every hour -> refresh configured spaces/projects

event-driven refresh:
  issue updated / sprint changed / version released -> mark affected forecast dirty

manual admin refresh:
  admin clicks refresh -> enqueue bounded refresh
```

Do **not** perform full crawls repeatedly. For each configured Space, store a sync cursor:

```ts
type SyncCursor = {
  scope: "project" | "board" | "component" | "space";
  key: string;
  lastSuccessfulSyncAt: string;
  lastJiraUpdatedAt?: string;
  lastPageToken?: string;
  status: "ok" | "degraded" | "failed";
};
```

The scheduled job pulls only changed issues since the last cursor, recomputes affected signals, writes a new `forecastFrame`, and expires older frames according to retention policy.

## Forecast math v1

Keep the first model simple and auditable.

```ts
sprintCompletionProbability =
  clamp(
    historicalVelocityMean / remainingCommittedPoints
    * confidenceFromVariance
    * confidenceFromBlockedRatio
    * confidenceFromScopeChange,
    0,
    1
  )
```

Severity mapping:

```txt
0 clear:      no meaningful risk
1 mild:       watch only
2 cloudy:     some trend deterioration
3 storm:      delivery or quality risk likely
4 severe:     sprint/release outcome at risk
5 critical:   immediate action needed
```

Every forecast should carry “why” fields:

```ts
type Explanation = {
  contributingFacts: Array<{
    label: string;
    value: string | number;
    source: "jira" | "confluence" | "derived";
  }>;
  formulaVersion: string;
  confidence: number;
};
```

## Permissions and governance

Use the narrowest Jira and Confluence scopes possible. Production promotion requires explicit API scopes in `manifest.yml`, and users review those scopes at install. 

For logs, do not log issue summaries, comments, user emails, API tokens, or raw customer content. Atlassian’s logging guidance says to minimize logging data, avoid personal data where possible, and avoid authorization data such as secrets or keys. 

For enterprise positioning, aim for **Runs on Atlassian** by avoiding external egress unless absolutely necessary. Atlassian’s Runs on Atlassian criteria center on Atlassian-hosted compute/storage, data residency alignment, and customer control over external egress; apps generally must not egress data except limited analytics cases. ([Atlassian Developer][1])

## Important Marketplace update

Older Forge docs in your bundle say Marketplace did not support cross-product apps, but current Marketplace docs say Forge apps compatible with multiple Atlassian apps are moving toward Marketplace listing/distribution, with compatibility detected from the manifest and admins able to connect additional supported Atlassian apps during installation. ([Atlassian Developer][2])

So architect this as one Forge codebase with Jira + Confluence compatibility, but keep the commercial/listing plan flexible until packaging rules are confirmed during submission.

## Build sequence

1. **Define `ForecastFrame` and signal contracts.**
2. **Create admin config for Space → projects/boards/components.**
3. **Implement Jira ingestion with cursors and mocked tests.**
4. **Persist normalized issue snapshots and forecast frames.**
5. **Expose resolver APIs consumed by the existing screensaver.**
6. **Add explainability panels for each chart.**
7. **Add event triggers and dirty-frame recomputation.**
8. **Add AI narration only after deterministic signals are stable.**

The first deliverable should be a Forge package that produces believable cached forecast frames from live Jira data, even if the renderer is still using your current POC visuals.

[1]: https://developer.atlassian.com/platform/marketplace/runs-on-atlassian/?utm_source=chatgpt.com "Runs on Atlassian"
[2]: https://developer.atlassian.com/platform/marketplace/listing-forge-apps/?utm_source=chatgpt.com "List a Forge app on the Atlassian Marketplace"

