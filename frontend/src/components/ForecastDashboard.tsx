import React from 'react';
import type { ChartGPUOptions } from 'chartgpu';
import { getLatestWeatherReport, type RuntimeSettings, type WeatherReport } from '../forge';
import { weatherReportToForecastFrames } from '../radiator/adapters';
import type { RadiatorFrame } from '../radiator/types';
import { ChartPanel } from './ChartPanel';
import { ScopeFactsPanel } from './ScopeFactsPanel';
import { TideGraphPanel } from './TideGraphPanel';

const modeLabels: Record<'daily' | 'five-day' | 'extended', string> = {
  daily: 'Daily',
  'five-day': '5-Day',
  extended: 'Extended'
};

function formatAgeLabel(generatedAt: string, now: number) {
  const ageMs = Math.max(0, now - new Date(generatedAt).getTime());
  if (ageMs < 60_000) {
    return `${Math.max(1, Math.round(ageMs / 1000))}s old`;
  }
  if (ageMs < 3_600_000) {
    return `${Math.round(ageMs / 60_000)}m old`;
  }
  if (ageMs < 86_400_000) {
    return `${(ageMs / 3_600_000).toFixed(1)}h old`;
  }
  return `${(ageMs / 86_400_000).toFixed(1)}d old`;
}

function formatTimestamp(iso: string) {
  return new Date(iso).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function sceneLabel(scene: RadiatorFrame['visual']['scene']) {
  switch (scene) {
    case 'weather':
      return 'Weather';
    case 'tide':
      return 'Tide';
    case 'radar':
      return 'Radar';
    case 'stormfront':
      return 'Stormfront';
    case 'forecast':
      return 'Forecast';
    case 'alert':
      return 'Alert';
  }
}

function formatSignalSummary(signal: WeatherReport['instruments'][number]) {
  return [
    `Metric ${signal.metric.toFixed(0)}`,
    `Confidence ${signal.confidence?.toFixed(2) ?? 'n/a'}`,
    `Impact ${signal.impact?.toFixed(2) ?? 'n/a'}`
  ].join(' · ');
}

function buildKhyronItems(report: WeatherReport | null, ageLabel: string, validUntilLabel: string) {
  if (!report) {
    return ['Awaiting latest forecast report', 'Project scope unavailable', 'Monitoring Jira inputs for context'];
  }

  const items = [
    `${report.scope.displayName} outlook ${report.forecast.severityLabel.toLowerCase()} with score ${report.forecast.score}/100`,
    `Data age ${ageLabel} and valid until ${validUntilLabel}`,
    `Impact delivery ${report.impact.delivery} / quality ${report.impact.quality} / operational ${report.impact.operational} / people ${report.impact.people}`
  ];

  report.explainability.contributors.slice(0, 3).forEach((item) => {
    items.push(`Contributor ${item}`);
  });

  report.instruments.slice(0, 4).forEach((instrument) => {
    items.push(`Storm system ${instrument.signalType}: ${instrument.narrative ?? instrument.source ?? 'No narrative'} · ${formatSignalSummary(instrument)}`);
  });

  report.emergencyBroadcasts.slice(0, 2).forEach((broadcast) => {
    items.push(`Broadcast ${broadcast.alertType}: ${broadcast.headline ?? 'Emergency alert'} · ${broadcast.recommendedAction ?? broadcast.message ?? 'Review immediately'}`);
  });

  if (report.workload.unestimatedSignals > 0) {
    items.push(
      `Estimate coverage ${Math.round(report.workload.estimateCoverage * 100)}% with ${report.workload.unestimatedSignals} unestimated signals`
    );
  }

  return [...items, ...items];
}

function buildCycleChartOptions(frames: RadiatorFrame[]): ChartGPUOptions | null {
  if (frames.length === 0) {
    return null;
  }

  const labelOrder = ['Daily', '5-Day', 'Extended'];
  return {
    theme: 'dark',
    grid: {
      left: 48,
      right: 16,
      top: 24,
      bottom: 36
    },
    legend: {
      show: true,
      position: 'top'
    },
    xAxis: {
      type: 'value',
      min: -0.1,
      max: Math.max(frames.length - 1, 2) + 0.1,
      tickFormatter: (value) => labelOrder[Math.round(value)] ?? ''
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      name: 'weight',
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#85d7ff', '#ffb566', '#8bdb9c'],
    series: [
      {
        type: 'line',
        name: 'Pressure',
        data: frames.map((frame, index) => [index, frame.visual.motion * 100]),
        color: '#85d7ff',
        lineStyle: {
          width: 3
        },
        areaStyle: {
          opacity: 0.16,
          color: '#85d7ff'
        }
      },
      {
        type: 'line',
        name: 'Screen time',
        data: frames.map((frame, index) => [index, (frame.displayForMs / 14_000) * 100]),
        color: '#ffb566',
        lineStyle: {
          width: 2
        }
      }
    ],
    annotations: [
      {
        type: 'lineY',
        y: 70,
        layer: 'belowSeries',
        style: {
          color: 'rgba(255,255,255,0.3)',
          lineWidth: 1,
          lineDash: [6, 6]
        },
        label: {
          text: 'Escalation band'
        }
      }
    ]
  };
}

function buildImpactChartOptions(report: WeatherReport | null): ChartGPUOptions | null {
  if (!report) {
    return null;
  }

  const labels = ['Delivery', 'Quality', 'Operational', 'People'];
  const values = [report.impact.delivery, report.impact.quality, report.impact.operational, report.impact.people];

  return {
    theme: 'dark',
    grid: {
      left: 48,
      right: 16,
      top: 24,
      bottom: 36
    },
    xAxis: {
      type: 'value',
      min: -0.5,
      max: 3.5,
      tickFormatter: (value) => labels[Math.round(value)] ?? ''
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      name: 'impact',
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#ff7d6a'],
    series: [
      {
        type: 'bar',
        name: 'Impact',
        data: values.map((value, index) => [index, value]),
        color: '#ff7d6a',
        barWidth: '60%',
        itemStyle: {
          borderRadius: 6
        }
      }
    ]
  };
}

function buildSignalChartOptions(report: WeatherReport | null): ChartGPUOptions | null {
  if (!report) {
    return null;
  }

  const points = report.instruments.map((instrument, index) => [index, instrument.scoreContribution]);
  return {
    theme: 'dark',
    grid: {
      left: 48,
      right: 16,
      top: 24,
      bottom: 36
    },
    legend: {
      show: true
    },
    xAxis: {
      type: 'value',
      min: -0.5,
      max: Math.max(report.instruments.length - 1, 2) + 0.5,
      tickFormatter: (value) => report.instruments[Math.round(value)]?.signalType ?? ''
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      name: 'score',
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#ffd86b'],
    series: [
      {
        type: 'area',
        name: 'Signal contribution',
        data: points,
        color: '#ffd86b',
        areaStyle: {
          opacity: 0.18,
          color: '#ffd86b'
        },
        lineStyle: {
          width: 2
        }
      }
    ]
  };
}

export function ForecastDashboard({ runtime }: { runtime: RuntimeSettings }) {
  const [report, setReport] = React.useState<WeatherReport | null>(null);
  const [frames, setFrames] = React.useState<RadiatorFrame[]>([]);
  const [frameIndex, setFrameIndex] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const [showAlertDemo, setShowAlertDemo] = React.useState(false);
  const [status, setStatus] = React.useState('Loading forecast dashboard...');

  const currentFrame = frames[frameIndex] ?? null;
  const cycleChartOptions = React.useMemo(() => buildCycleChartOptions(frames), [frames]);
  const impactChartOptions = React.useMemo(() => buildImpactChartOptions(report), [report]);
  const signalChartOptions = React.useMemo(() => buildSignalChartOptions(report), [report]);

  React.useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 15_000);

    return () => window.clearInterval(interval);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    getLatestWeatherReport()
      .then((nextReport) => {
        if (cancelled) {
          return;
        }

        setReport(nextReport);
        setFrames(weatherReportToForecastFrames(nextReport));
        setFrameIndex(0);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) {
          setStatus('Unable to load the latest forecast report.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    if (frames.length <= 1) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setFrameIndex((current) => (current + 1) % frames.length);
    }, frames[frameIndex]?.displayForMs ?? 10_000);

    return () => window.clearTimeout(timeout);
  }, [frameIndex, frames]);

  const reportAgeLabel = report ? formatAgeLabel(report.generatedAt, now) : 'Awaiting report';
  const validUntilLabel = report ? formatTimestamp(report.validUntil) : 'Waiting';
  const alertTone =
    report && report.workload.unestimatedSignals >= 4
      ? 'critical'
      : report && report.workload.unestimatedSignals >= 2
        ? 'warning'
        : 'stable';

  return (
    <div className="forecast-dashboard">
      <section className="panel forecast-hero">
        <div className="forecast-summary">
          <div className="kicker">Forecast dashboard</div>
          <h1>{report?.forecast.title ?? 'Loading current outlook...'}</h1>
          <p className="lede">
            {report?.forecast.narrative ??
              status ??
              'The dashboard will summarize project health, dependency risk, and interrupt-style alerts once the report loads.'}
          </p>

          <div className="forecast-summary-grid">
            <div>
              <span className="summary-label">Scope</span>
              <strong>{report?.scope.displayName ?? 'Project scope'}</strong>
            </div>
            <div>
              <span className="summary-label">Condition</span>
              <strong>{report?.forecast.condition ?? 'pending'}</strong>
            </div>
            <div>
              <span className="summary-label">Severity</span>
              <strong>{report?.forecast.severityLabel ?? 'unknown'}</strong>
            </div>
            <div>
              <span className="summary-label">Score</span>
              <strong>{report ? `${report.forecast.score}/100` : '...'}</strong>
            </div>
            <div>
              <span className="summary-label">Data age</span>
              <strong>{reportAgeLabel}</strong>
            </div>
            <div>
              <span className="summary-label">Valid until</span>
              <strong>{validUntilLabel}</strong>
            </div>
            <div>
              <span className="summary-label">Quality</span>
              <strong>{runtime.quality}</strong>
            </div>
            <div>
              <span className="summary-label">Tide pressure</span>
              <strong>{report ? `${report.workload.tidePressure}/100` : '...'}</strong>
            </div>
          </div>
        </div>

        <TideGraphPanel
          report={report}
          loadingMessage="Waiting for the latest forecast report."
          emptyMessage="ChartGPU unavailable. Showing the tide in text only."
        />
      </section>

      <section className="forecast-cycle-strip">
        {frames.map((frame, index) => (
          <article key={frame.frameId} className={`panel forecast-cycle-card${index === frameIndex ? ' active' : ''}`}>
            <div className="kicker">{modeLabels[index === 0 ? 'daily' : index === 1 ? 'five-day' : 'extended']}</div>
            <h2>{frame.report.title}</h2>
            <p className="muted">{frame.report.subtitle}</p>
            <div className="cycle-meta">
              <span>Scene {sceneLabel(frame.visual.scene)}</span>
              <span>{Math.round(frame.visual.motion * 100)} motion</span>
              <span>{Math.round(frame.displayForMs / 1000)}s display</span>
            </div>
          </article>
        ))}
      </section>

      <section className="forecast-chart-grid">
        <ChartPanel
          title="Forecast cycle"
          eyebrow="Projected outlook"
          description="The same project health signal viewed as daily, 5-day, and extended frames."
          loadingMessage="Waiting for the latest forecast report."
          emptyMessage="ChartGPU unavailable. Showing the cycle in text only."
          options={cycleChartOptions}
        />
        <ChartPanel
          title="Impact profile"
          eyebrow="PMO impact"
          description="Delivery, quality, operational, and people impact derived from the current report."
          loadingMessage="Waiting for the latest forecast report."
          emptyMessage="ChartGPU unavailable. Showing the impact profile in text only."
          options={impactChartOptions}
        />
        <ChartPanel
          title="Signal contribution"
          eyebrow="Inputs"
          description="Contributing Jira-derived signals, ordered by score contribution."
          loadingMessage="Waiting for the latest forecast report."
          emptyMessage="ChartGPU unavailable. Showing the signal contribution in text only."
          options={signalChartOptions}
        />
      </section>

      <ScopeFactsPanel scope={report?.scope ?? null} />

      <section className="panel forecast-kyron">
        <div className="forecast-kyron-header">
          <div>
            <div className="kicker">Khyron</div>
            <p className="muted">
              {showAlertDemo
                ? 'Alert preview is active. The narrative panel is temporarily replaced by the alert demo.'
                : alertTone === 'critical'
                  ? 'Unestimated work is high enough to trigger a tide alert.'
                  : 'Continuous summary of the current outlook, signals, and dependencies.'}
            </p>
          </div>
          <button type="button" className="ghost" onClick={() => setShowAlertDemo((current) => !current)}>
            {showAlertDemo ? 'Return to khyron' : 'Demonstrate alert'}
          </button>
        </div>

        {showAlertDemo ? (
          <div className="alert-demo-panel">
            <div className="kicker">Emergency broadcast demo</div>
            <h2>Emergency Broadcast Demo</h2>
            <p className="lede">
              This is a demonstration of the alert mode. The khyron is temporarily replaced by the alert panel.
            </p>
            <div className="alert-demo-meta">
              <span>Severity critical</span>
              <span>Source system</span>
              <span>Age {reportAgeLabel}</span>
            </div>
          </div>
        ) : (
          <div className="khyron">
            <div className="khyron-track">
              {buildKhyronItems(report, reportAgeLabel, validUntilLabel).map((item, index) => (
                <span key={`${index}-${item}`} className="khyron-item">
                  {item}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
