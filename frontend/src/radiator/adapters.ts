import type { EmergencyBroadcast, WeatherReport } from '../forge';
import type { AlertFrame, ForecastMode, RadiatorFrame } from './types';

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function toAlertSeverity(severity: number): 'watch' | 'warning' | 'critical' {
  if (severity >= 4) {
    return 'critical';
  }
  if (severity >= 2) {
    return 'warning';
  }
  return 'watch';
}

function toThemeMode(report: WeatherReport): RadiatorFrame['theme']['mode'] {
  if (report.emergencyBroadcastActive) {
    return 'alert';
  }
  if (report.forecast.severity >= 3) {
    return 'storm';
  }
  if (report.forecast.condition === 'clear') {
    return 'calm';
  }
  return 'night';
}

function toVisualScene(report: WeatherReport): RadiatorFrame['visual']['scene'] {
  if (report.emergencyBroadcastActive) {
    return 'alert';
  }
  if (report.forecast.condition.includes('tide')) {
    return 'tide';
  }
  if (report.forecast.condition === 'earthquake_watch') {
    return 'radar';
  }
  if (report.forecast.severity >= 3) {
    return 'stormfront';
  }
  return 'weather';
}

function toShaderPreset(report: WeatherReport) {
  if (report.emergencyBroadcastActive) {
    return 'alert-ebs';
  }
  return report.forecast.condition;
}

function toPalette(report: WeatherReport) {
  if (report.emergencyBroadcastActive) {
    return 'civil-defense';
  }
  if (report.forecast.severity >= 3) {
    return 'storm';
  }
  return 'marine';
}

function toAlertSource(source?: string): AlertFrame['source'] {
  if (source === 'jira' || source === 'confluence' || source === 'manual') {
    return source;
  }
  return 'system';
}

function firstBroadcastToAlert(
  broadcasts: EmergencyBroadcast[],
  fallbackSeverity: number
): AlertFrame | undefined {
  if (broadcasts.length === 0) {
    return undefined;
  }

  const broadcast = broadcasts[0];
  return {
    active: true,
    severity: toAlertSeverity(fallbackSeverity),
    headline: broadcast.headline ?? 'Emergency Broadcast Active',
    message: broadcast.message ?? 'Operational conditions require immediate attention.',
    source: toAlertSource(broadcast.source),
    tone: {
      enabled: true,
      pattern: 'attention',
      volume: clamp(broadcast.urgency ?? 0.7, 0, 1) * 0.2,
      durationMs: 3500
    }
  };
}

export function weatherReportToRadiatorFrame(report: WeatherReport): RadiatorFrame {
  return {
    frameId: `${report.scope.scopeType}:${report.scope.scopeKey}:${report.generatedAt}`,
    generatedAt: report.generatedAt,
    displayForMs: report.emergencyBroadcastActive ? 12000 : 8000,
    theme: {
      mode: toThemeMode(report),
      intensity: clamp(report.forecast.score / 100, 0, 1)
    },
    report: {
      title: report.forecast.title,
      subtitle: report.forecast.narrative,
      metrics: [
        { id: 'delivery', label: 'Delivery', value: report.impact.delivery, unit: '%', severity: report.forecast.severity },
        { id: 'quality', label: 'Quality', value: report.impact.quality, unit: '%', severity: report.forecast.severity },
        {
          id: 'operational',
          label: 'Operational',
          value: report.impact.operational,
          unit: '%',
          severity: report.forecast.severity
        },
        { id: 'people', label: 'People', value: report.impact.people, unit: '%', severity: report.forecast.severity }
      ],
      series: [
        {
          id: 'instrument-score',
          label: 'Instrument Score',
          points: report.instruments.map((instrument) => instrument.scoreContribution)
        }
      ],
      annotations: report.explainability.contributors.map((contributor, index) => ({
        id: `contributor-${index + 1}`,
        label: contributor,
        severity: report.forecast.severity
      }))
    },
    visual: {
      scene: toVisualScene(report),
      shaderPreset: toShaderPreset(report),
      palette: toPalette(report),
      motion: clamp(report.forecast.score / 100, 0.1, 1)
    },
    alert: firstBroadcastToAlert(report.emergencyBroadcasts, report.forecast.severity)
  };
}

function trendLabel(mode: ForecastMode) {
  switch (mode) {
    case 'daily':
      return 'Daily Forecast';
    case 'five-day':
      return '5-Day Forecast';
    case 'extended':
      return 'Extended Forecast';
  }
}

function trendScene(mode: ForecastMode, report: WeatherReport): RadiatorFrame['visual']['scene'] {
  if (report.emergencyBroadcastActive) {
    return 'alert';
  }
  switch (mode) {
    case 'daily':
      return 'weather';
    case 'five-day':
      return 'tide';
    case 'extended':
      return report.forecast.severity >= 3 ? 'stormfront' : 'radar';
  }
}

function trendMotion(mode: ForecastMode, report: WeatherReport) {
  const base = clamp(report.forecast.score / 100, 0.1, 1);
  switch (mode) {
    case 'daily':
      return base;
    case 'five-day':
      return clamp(base * 0.8, 0.1, 1);
    case 'extended':
      return clamp(base * 0.65, 0.1, 1);
  }
}

export function weatherReportToForecastFrames(report: WeatherReport): RadiatorFrame[] {
  const modes: ForecastMode[] = ['daily', 'five-day', 'extended'];
  const baseFrame = weatherReportToRadiatorFrame(report);
  return modes.map((mode, index) => ({
    ...baseFrame,
    frameId: `${report.scope.scopeType}:${report.scope.scopeKey}:${mode}:${report.generatedAt}`,
    report: {
      ...baseFrame.report,
      title: trendLabel(mode),
      subtitle:
        mode === 'daily'
          ? report.forecast.narrative
          : mode === 'five-day'
            ? 'Near-term trend synthesis from the latest weather signals.'
            : 'Long-range outlook with lower-confidence volatility.'
    },
    visual: {
      ...baseFrame.visual,
      scene: trendScene(mode, report),
      motion: trendMotion(mode, report)
    },
    displayForMs: index === 0 ? 10000 : index === 1 ? 12000 : 14000
  }));
}
