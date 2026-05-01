const WEATHER_REPORT_TTL_MINUTES = 60;

const severityLabels = ['clear', 'mild', 'cloudy', 'storm', 'severe', 'critical'];

const conditionThresholds = [
  { min: 88, condition: 'tornado' },
  { min: 72, condition: 'earthquake_watch' },
  { min: 56, condition: 'storm' },
  { min: 36, condition: 'squall' },
  { min: 18, condition: 'cloudy' },
  { min: 0, condition: 'clear' }
];

const emergencyWeights = {
  emergency_broadcast_test: 8,
  amber_alert: 26,
  silver_alert: 18,
  public_safety_alert: 24,
  evacuation_warning: 36,
  incident_command: 30
};

const signalWeights = {
  blocked_work: 16,
  dependency_instability: 14,
  defect_surge: 12,
  release_regression: 14,
  scope_shock: 12,
  velocity_drop: 10,
  backlog_swell: 9,
  outage_warning: 18,
  seismic_precursor: 20,
  churn_spike: 8
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function safeString(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function safeNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function severityFromScore(score) {
  if (score >= 88) {
    return 5;
  }
  if (score >= 72) {
    return 4;
  }
  if (score >= 56) {
    return 3;
  }
  if (score >= 36) {
    return 2;
  }
  if (score >= 18) {
    return 1;
  }
  return 0;
}

function conditionFromScore(score) {
  return conditionThresholds.find((threshold) => score >= threshold.min)?.condition ?? 'clear';
}

function normalizeSignals(payload) {
  const items = Array.isArray(payload?.signals) ? payload.signals : [];
  return items.map((signal, index) => {
    const signalType = safeString(signal?.signalType, `signal-${index + 1}`);
    const metric = clamp(safeNumber(signal?.metric, 0), 0, 100);
    const confidence = clamp(safeNumber(signal?.confidence, 0.7), 0, 1);
    const impact = clamp(safeNumber(signal?.impact, 0.5), 0, 1);
    const direction = safeString(signal?.direction, 'rising');
    const source = safeString(signal?.source, 'derived');
    const narrative = safeString(signal?.narrative, `${signalType} signal detected.`);
    const storyPointsRaw = signal?.storyPoints;
    const loggedHoursRaw = signal?.loggedHours;
    const estimated = signal?.estimated;
    const storyPoints =
      storyPointsRaw === null || storyPointsRaw === undefined ? null : clamp(safeNumber(storyPointsRaw, 0), 0, 100);
    const loggedHours =
      loggedHoursRaw === null || loggedHoursRaw === undefined ? null : clamp(safeNumber(loggedHoursRaw, 0), 0, 1000);
    const weight = signalWeights[signalType] ?? 10;

    return {
      signalType,
      metric,
      confidence,
      impact,
      direction,
      source,
      narrative,
      storyPoints,
      loggedHours,
      estimated: typeof estimated === 'boolean' ? estimated : storyPoints !== null,
      scoreContribution: Math.round(weight * (metric / 100) * confidence * (0.5 + impact))
    };
  });
}

function normalizeEmergencyBroadcasts(payload) {
  const items = Array.isArray(payload?.emergencyBroadcasts) ? payload.emergencyBroadcasts : [];
  return items.map((broadcast, index) => {
    const alertType = safeString(broadcast?.alertType, `broadcast-${index + 1}`);
    const headline = safeString(broadcast?.headline, alertType.replaceAll('_', ' ').toUpperCase());
    const message = safeString(broadcast?.message, 'Emergency conditions have been detected.');
    const source = safeString(broadcast?.source, 'system');
    const urgency = clamp(safeNumber(broadcast?.urgency, 0.7), 0, 1);
    const impact = clamp(safeNumber(broadcast?.impact, 0.7), 0, 1);
    const recommendedAction = safeString(broadcast?.recommendedAction, 'Review affected scope immediately.');
    const weight = emergencyWeights[alertType] ?? 20;

    return {
      alertType,
      headline,
      message,
      source,
      urgency,
      impact,
      recommendedAction,
      scoreContribution: Math.round(weight * urgency * (0.5 + impact))
    };
  });
}

function impactSummary(signals, broadcasts) {
  const delivery = clamp(
    signals
      .filter((signal) =>
        ['blocked_work', 'dependency_instability', 'velocity_drop', 'scope_shock', 'release_regression'].includes(
          signal.signalType
        )
      )
      .reduce((sum, signal) => sum + signal.scoreContribution, 0),
    0,
    100
  );

  const quality = clamp(
    signals
      .filter((signal) => ['defect_surge', 'release_regression', 'outage_warning'].includes(signal.signalType))
      .reduce((sum, signal) => sum + signal.scoreContribution, 0),
    0,
    100
  );

  const operational = clamp(
    signals.reduce((sum, signal) => sum + signal.scoreContribution, 0) +
      broadcasts.reduce((sum, broadcast) => sum + broadcast.scoreContribution, 0),
    0,
    100
  );

  const people = clamp(
    broadcasts.reduce((sum, broadcast) => sum + broadcast.scoreContribution, 0) +
      signals
        .filter((signal) => ['seismic_precursor', 'outage_warning'].includes(signal.signalType))
        .reduce((sum, signal) => sum + signal.scoreContribution, 0),
    0,
    100
  );

  return { delivery, quality, operational, people };
}

function workloadSummary(signals) {
  const estimatedSignals = signals.filter((signal) => signal.estimated || signal.storyPoints !== null);
  const unestimatedSignals = signals.length - estimatedSignals.length;
  const incomingPoints = Number(
    signals
      .reduce((sum, signal) => sum + (signal.storyPoints ?? Math.max(1, Math.round(signal.scoreContribution / 3))), 0)
      .toFixed(1)
  );
  const loggedHours = Number(
    signals
      .reduce((sum, signal) => sum + (signal.loggedHours ?? Math.max(0.5, Number((signal.scoreContribution / 6).toFixed(1)))), 0)
      .toFixed(1)
  );
  const estimateCoverage = signals.length === 0 ? 1 : Number((estimatedSignals.length / signals.length).toFixed(2));
  const tidePressure = clamp(Math.round(incomingPoints * 2 + (1 - estimateCoverage) * 40), 0, 100);

  return {
    incomingPoints,
    loggedHours,
    unestimatedSignals,
    estimatedSignals: estimatedSignals.length,
    estimateCoverage,
    tidePressure
  };
}

function forecastNarrative(condition, severity, topContributors, broadcasts) {
  if (broadcasts.length > 0) {
    return `Emergency broadcast active: ${broadcasts[0].headline}. ${broadcasts[0].recommendedAction}`;
  }

  if (condition === 'tornado') {
    return `A metaphorical tornado is forming. ${topContributors.join(' ')}`.trim();
  }

  if (condition === 'earthquake_watch') {
    return `Seismic precursors are clustering. ${topContributors.join(' ')}`.trim();
  }

  if (severity >= 3) {
    return `Operational weather is deteriorating. ${topContributors.join(' ')}`.trim();
  }

  if (severity >= 1) {
    return `Conditions are shifting. ${topContributors.join(' ')}`.trim();
  }

  return 'Conditions are stable.';
}

function topContributors(signals, broadcasts) {
  return [...broadcasts, ...signals]
    .sort((left, right) => right.scoreContribution - left.scoreContribution)
    .slice(0, 3)
    .map((item) => item.message ?? item.narrative);
}

function detectForcedCondition(signals, broadcasts) {
  const catastrophicBroadcast = broadcasts.find((broadcast) => {
    const text = `${broadcast.headline} ${broadcast.message}`.toLowerCase();
    return broadcast.urgency >= 0.9 && broadcast.impact >= 0.85 && text.includes('tornado');
  });
  if (catastrophicBroadcast) {
    return {
      condition: 'tornado',
      severity: 5
    };
  }

  const severeSeismicSignal = signals.find(
    (signal) => signal.signalType === 'seismic_precursor' && signal.metric >= 85 && signal.confidence >= 0.8
  );
  if (severeSeismicSignal) {
    return {
      condition: 'earthquake_watch',
      severity: 4
    };
  }

  return null;
}

function addMinutes(isoString, minutes) {
  return new Date(new Date(isoString).getTime() + minutes * 60 * 1000).toISOString();
}

export function buildWeatherReport(payload = {}) {
  const generatedAt = safeString(payload.generatedAt, new Date().toISOString());
  const scope = {
    scopeType: safeString(payload.scope?.scopeType, 'project'),
    scopeKey: safeString(payload.scope?.scopeKey, 'global'),
    displayName: safeString(payload.scope?.displayName, safeString(payload.scope?.scopeKey, 'Global Scope'))
  };

  const signals = normalizeSignals(payload);
  const emergencyBroadcasts = normalizeEmergencyBroadcasts(payload);
  const signalsScore = signals.reduce((sum, signal) => sum + signal.scoreContribution, 0);
  const emergencyScore = emergencyBroadcasts.reduce((sum, broadcast) => sum + broadcast.scoreContribution, 0);
  const score = clamp(signalsScore + emergencyScore, 0, 100);
  const forcedCondition = detectForcedCondition(signals, emergencyBroadcasts);
  const severity = Math.max(severityFromScore(score), forcedCondition?.severity ?? 0);
  const condition = forcedCondition?.condition ?? conditionFromScore(score);
  const contributors = topContributors(signals, emergencyBroadcasts);
  const impacts = impactSummary(signals, emergencyBroadcasts);
  const workload = workloadSummary(signals);
  const confidenceInputs = [...signals.map((signal) => signal.confidence), ...emergencyBroadcasts.map((broadcast) => broadcast.urgency)];
  const confidence =
    confidenceInputs.length === 0
      ? 0.5
      : Number((confidenceInputs.reduce((sum, item) => sum + item, 0) / confidenceInputs.length).toFixed(2));

  return {
    scope,
    generatedAt,
    validUntil: addMinutes(generatedAt, WEATHER_REPORT_TTL_MINUTES),
    forecast: {
      condition,
      severity,
      severityLabel: severityLabels[severity],
      score,
      confidence,
      title: `${scope.displayName} ${condition.replaceAll('_', ' ')}`,
      narrative: forecastNarrative(condition, severity, contributors, emergencyBroadcasts)
    },
    impact: impacts,
    workload,
    emergencyBroadcastActive: emergencyBroadcasts.length > 0,
    emergencyBroadcasts,
    instruments: signals,
    explainability: {
      formulaVersion: 'weather-service-v1',
      contributors,
      facts: [
        { label: 'signal_score', value: signalsScore, source: 'derived' },
        { label: 'emergency_score', value: emergencyScore, source: 'derived' },
        { label: 'delivery_impact', value: impacts.delivery, source: 'derived' },
        { label: 'quality_impact', value: impacts.quality, source: 'derived' },
        { label: 'people_impact', value: impacts.people, source: 'derived' }
      ]
    }
  };
}
