# Forecast Heuristics And Schema Mapping

This document describes the current `WeatherReport` scoring heuristic and how it relates to the Forge storage schema.

## Where The Heuristic Lives

The active report generator is `buildWeatherReport()` in [src/weather-service.js](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/src/weather-service.js).

The schema declaration lives in [manifest.yml](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/manifest.yml), and the current storage access shim for reports is in [src/weather-store.js](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/src/weather-store.js).

## Current Scoring Model

The report is derived from two input collections:

- `signals`
- `emergencyBroadcasts`

Each input item is normalized before scoring.

The normalized report also carries a workload summary for the tide view:

- `incomingPoints`
- `loggedHours`
- `unestimatedSignals`
- `estimatedSignals`
- `estimateCoverage`
- `tidePressure`

This workload summary is a derived projection. It is used by the dashboard to visualize incoming work versus logged time and to trigger alerts when too much work is still unestimated.

## Project Scope Semantics

For this app, the monitored unit is a Jira project scope.

That means the input set should represent:

- all in-flight work in the project
- all backlogged work in the project
- all parked or blocked work in the project

Cross-project links and dependencies are especially important. They should be treated as a primary source of stormy conditions because they introduce external risk into an otherwise local PMO view.

In practice, that means the heuristic should weigh:

- unresolved blockers within the project
- backlog growth and parked work accumulation
- dependency chains that exit the project boundary
- upstream or downstream instability in linked projects

### Signal scoring

Every signal contributes:

- a type-specific base weight from `signalWeights`
- a normalized `metric` in the range `0..100`
- a `confidence` multiplier in the range `0..1`
- an `impact` multiplier in the range `0..1`

The contribution formula is:

```txt
scoreContribution = round(weight * (metric / 100) * confidence * (0.5 + impact))
```

### Emergency broadcast scoring

Every emergency broadcast contributes:

- a type-specific base weight from `emergencyWeights`
- an `urgency` multiplier in the range `0..1`
- an `impact` multiplier in the range `0..1`

The contribution formula is:

```txt
scoreContribution = round(weight * urgency * (0.5 + impact))
```

### Total score

The report score is:

```txt
clamp(sum(signal contributions) + sum(broadcast contributions), 0, 100)
```

## Condition Heuristic

The forecast condition is chosen in two stages.

### 1. Forced overrides

These short-circuit the score ladder.

- `tornado` if any emergency broadcast mentions tornado-like language and has very high `urgency` and `impact`
- `earthquake_watch` if any `seismic_precursor` signal has very high `metric` and `confidence`

### 2. Score ladder

If no forced override applies, the score maps to a condition:

- `>= 88` -> `tornado`
- `>= 72` -> `earthquake_watch`
- `>= 56` -> `storm`
- `>= 36` -> `squall`
- `>= 18` -> `cloudy`
- otherwise -> `clear`

Severity uses the same numeric ladder:

- `0..5` severity levels
- `clear | mild | cloudy | storm | severe | critical` labels

## Narrative Heuristic

The narrative is also rule-based:

- emergency broadcasts take priority and mention the first broadcast headline plus the recommended action
- `tornado` yields a tornado-specific warning
- `earthquake_watch` yields a seismic-precursor warning
- otherwise the narrative degrades from operational weather, to shifting conditions, to stable conditions

## Impact Buckets

The report also produces four derived impact buckets:

- `delivery`
- `quality`
- `operational`
- `people`

These are computed from subsets of the same normalized signals and broadcasts. The buckets are not independent inputs; they are derived summaries of the same underlying event stream.

## Tide View Heuristic

The tide graph interprets the workload summary as a time-series projection:

- incoming work becomes the leading tide series
- logged time becomes the offsetting completion series
- story-point load shapes the wave prediction series
- missing story points reduce estimate coverage and raise tide pressure

The dashboard should raise an alert when unestimated work is concentrated enough to make the tide unreadable. In practice, that means the UI treats `unestimatedSignals` and `estimateCoverage` as alert thresholds, even though the backend still scores the report through the existing weather heuristic.

## How The Schema Relates

The schema is designed to persist both the raw ingredients and the rolled-up report.

### `issue-snapshot`

This is the normalized Jira state that should feed the scoring pipeline.

Relation to heuristic:

- source of deterministic issue data
- expected origin of signals such as blocked work, release regressions, backlog swell, or dependency instability
- should include in-flight, backlogged, and parked work within the project scope
- should capture links to other projects when those dependencies increase storminess
- not scored directly by the renderer

### `sync-cursor`

This tracks incremental ingestion state.

Relation to heuristic:

- determines whether a scope needs re-scoring
- does not affect the score directly

### `scope-config`

This defines which scopes are monitored and which feature flags apply.

Relation to heuristic:

- constrains what gets ingested
- can gate alert/audio/scene behavior
- does not change the current scoring formulas

### `weather-report`

This is the rolled-up output entity.

Relation to heuristic:

- stores the final condition, severity, score, confidence, and narrative
- mirrors the shape returned by `buildWeatherReport()`
- is the primary read model for the UI

### `weather-signal-fact`

This is the per-signal explainability table.

Relation to heuristic:

- stores each normalized signal and its contribution
- preserves the math used to produce the roll-up
- supports drilldown and trend analysis

### `emergency-broadcast-event`

This is the per-alert interrupt history table.

Relation to heuristic:

- stores each normalized broadcast
- supports acknowledgement state and audit history
- surfaces hard overrides such as tornado-like or public safety alerts

## Current Implementation Gap

The schema is declared, but the active runtime still stores latest reports in KVS through [src/weather-store.js](/Users/wjk/Code/forgescreensaver/gpu-idle-overlay/src/weather-store.js) rather than writing all rows through `app.storage.entities`.

That means:

- the heuristic is real and deterministic
- the schema is ready for migration
- the persistence layer is still incomplete

## Metaphorical Language Note

All meteorological terminology in this project is metaphorical only.

Terms like:

- `storm`
- `squall`
- `tornado`
- `earthquake_watch`
- `cloudy`
- `clear`

map to PMO concerns expressed through Jira work items, not literal weather conditions. The renderer can present the language visually, but the backend semantics remain project health, dependency risk, delivery pressure, and interrupt-style alerts.

## Analysis Questions

These are the next questions worth answering:

1. Which Jira fields should become first-class signal types?
2. Which conditions should be forced overrides versus score-derived?
3. Which entities need historical retention beyond the latest report?
4. What should the render layer consume directly: the roll-up report or the per-signal facts?
