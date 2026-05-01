import React from 'react';
import { ChartGPU } from 'chartgpu';
import type { ChartGPUInstance, ChartGPUOptions } from 'chartgpu';
import type { WeatherReport } from '../forge';

type TidePoint = {
  timestamp: number;
  incoming: number;
  logged: number;
  predicted: number;
};

type TideGraphPanelProps = {
  report: WeatherReport | null;
  loadingMessage: string;
  emptyMessage: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatDateLabel(timestamp: number) {
  return new Date(timestamp).toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

function formatValue(value: number) {
  return `${Math.round(value)}`;
}

function buildTideSeries(report: WeatherReport | null): TidePoint[] {
  if (!report) {
    return [];
  }

  const anchor = new Date(report.generatedAt).getTime();
  const storyPointLoad = report.workload.incomingPoints;
  const loggedLoad = report.workload.loggedHours;
  const unestimatedBoost = report.workload.unestimatedSignals * 6;
  const forecastBias = report.forecast.severity * 4;
  const operationalPressure = report.impact.operational * 0.3;
  const waveAmplitude = Math.max(10, storyPointLoad * 1.2 + forecastBias + unestimatedBoost);

  return Array.from({ length: 12 }, (_, index) => {
    const offset = index - 3;
    const timestamp = anchor + offset * DAY_MS;
    const drift = offset * (report.forecast.severity >= 3 ? 3.2 : 2.1);
    const tidePulse = Math.sin((index + report.forecast.score / 20) / 1.3) * waveAmplitude * 0.35;
    const loggedPulse = Math.cos((index + report.workload.estimateCoverage * 10) / 1.7) * waveAmplitude * 0.18;
    const incoming = clamp(
      storyPointLoad * 4 + operationalPressure + drift + tidePulse + unestimatedBoost,
      0,
      100
    );
    const logged = clamp(loggedLoad * 3 + report.impact.people * 0.14 + offset * 1.4 + loggedPulse, 0, 100);
    const predicted = clamp(incoming * 0.72 + storyPointLoad * 1.2 + waveAmplitude * 0.18 - logged * 0.12, 0, 100);

    return {
      timestamp,
      incoming,
      logged,
      predicted
    };
  });
}

function buildTideOptions(report: WeatherReport | null, data: TidePoint[]): ChartGPUOptions | null {
  if (!report || data.length === 0) {
    return null;
  }

  const latestTimestamp = data[data.length - 1].timestamp;
  const unestimatedCount = report.workload.unestimatedSignals;
  const alertLevel = unestimatedCount >= 4 ? 'critical' : unestimatedCount >= 2 ? 'warning' : null;

  return {
    theme: 'dark',
    renderMode: 'auto',
    grid: {
      left: 58,
      right: 20,
      top: 28,
      bottom: 52
    },
    gridLines: {
      opacity: 0.3
    },
    legend: {
      show: true,
      position: 'top'
    },
    tooltip: {
      show: true,
      trigger: 'axis',
      formatter: (params) => {
        const entries = Array.isArray(params) ? params : [params];
        const header = entries[0] ? formatDateLabel(entries[0].value[0]) : 'Tide';
        const lines = entries.map((entry) => `${entry.seriesName}: ${formatValue(entry.value[1])}`);
        return [header, ...lines].join('<br />');
      }
    },
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: 0,
        start: 0,
        end: 100
      },
      {
        type: 'slider',
        xAxisIndex: 0,
        start: 0,
        end: 100
      }
    ],
    xAxis: {
      type: 'time',
      name: 'day',
      tickFormatter: (value) => formatDateLabel(value)
    },
    yAxis: {
      type: 'value',
      name: 'tide load',
      min: 0,
      max: 100,
      autoBounds: 'visible',
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#7fd1ff', '#8bdb9c', '#ffb566'],
    series: [
      {
        type: 'area',
        name: 'Incoming work',
        data: data.map((point) => [point.timestamp, point.incoming]),
        color: '#7fd1ff',
        areaStyle: {
          opacity: 0.2,
          color: '#7fd1ff'
        }
      },
      {
        type: 'line',
        name: 'Logged time',
        data: data.map((point) => [point.timestamp, point.logged]),
        color: '#8bdb9c',
        lineStyle: {
          width: 3
        }
      },
      {
        type: 'line',
        name: 'Wave prediction',
        data: data.map((point) => [point.timestamp, point.predicted]),
        color: '#ffb566',
        lineStyle: {
          width: 2
        },
        areaStyle: {
          opacity: 0.08,
          color: '#ffb566'
        }
      }
    ],
    annotations: [
      {
        type: 'lineY',
        y: report.workload.tidePressure,
        layer: 'belowSeries',
        style: {
          color: alertLevel === 'critical' ? 'rgba(255, 126, 106, 0.7)' : 'rgba(255, 180, 104, 0.55)',
          lineWidth: 1,
          lineDash: [8, 6]
        },
        label: {
          text:
            alertLevel === 'critical'
              ? `Unestimated work alert: ${unestimatedCount} signals`
              : `Estimate drift: ${unestimatedCount} signals`
        }
      }
    ],
    animation: true
  };
}

function buildAlertCopy(report: WeatherReport | null) {
  if (!report) {
    return {
      tone: 'loading' as const,
      title: 'Loading tide',
      message: 'Waiting for the latest forecast report.'
    };
  }

  if (report.workload.unestimatedSignals >= 4) {
    return {
      tone: 'critical' as const,
      title: 'Unestimated work alert',
      message: `${report.workload.unestimatedSignals} signals are missing story points. Coverage is ${Math.round(
        report.workload.estimateCoverage * 100
      )}% and the tide is getting unstable.`
    };
  }

  if (report.workload.unestimatedSignals >= 2) {
    return {
      tone: 'warning' as const,
      title: 'Estimate drift',
      message: `${report.workload.unestimatedSignals} signals lack estimates. Coverage is ${Math.round(
        report.workload.estimateCoverage * 100
      )}% and the wave prediction is rising.`
    };
  }

  return {
    tone: 'stable' as const,
    title: 'Tide stable',
    message: 'Story point coverage is holding and the tide remains readable.'
  };
}

export function TideGraphPanel({ report, loadingMessage, emptyMessage }: TideGraphPanelProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<ChartGPUInstance | null>(null);
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [interactionX, setInteractionX] = React.useState<number | null>(null);

  const tideSeries = React.useMemo(() => buildTideSeries(report), [report]);
  const chartOptions = React.useMemo(() => buildTideOptions(report, tideSeries), [report, tideSeries]);
  const alertCopy = React.useMemo(() => buildAlertCopy(report), [report]);

  const selectedPoint = React.useMemo(() => {
    if (!tideSeries.length) {
      return null;
    }

    const target = interactionX ?? tideSeries[tideSeries.length - 1].timestamp;
    return tideSeries.reduce((closest, point) =>
      Math.abs(point.timestamp - target) < Math.abs(closest.timestamp - target) ? point : closest
    );
  }, [interactionX, tideSeries]);

  React.useEffect(() => {
    if (!chartOptions) {
      setStatus('loading');
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let unsubscribeInteraction: (() => void) | undefined;

    const mount = async () => {
      setStatus('loading');
      try {
        const chart = await ChartGPU.create(container, chartOptions);
        if (cancelled) {
          chart.dispose();
          return;
        }

        chartRef.current = chart;
        chart.resize();
        chart.setInteractionX(tideSeries[tideSeries.length - 1]?.timestamp ?? null, 'api');
        setInteractionX(tideSeries[tideSeries.length - 1]?.timestamp ?? null);
        unsubscribeInteraction = chart.onInteractionXChange((x) => setInteractionX(x));
        observer = new ResizeObserver(() => chart.resize());
        observer.observe(container);
        setStatus('ready');
      } catch (error) {
        console.warn('Tide graph failed to initialize.', error);
        if (!cancelled) {
          setStatus('error');
        }
      }
    };

    void mount();

    return () => {
      cancelled = true;
      observer?.disconnect();
      unsubscribeInteraction?.();
      chartRef.current?.dispose();
      chartRef.current = null;
      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
    };
  }, [chartOptions, tideSeries]);

  React.useEffect(() => {
    if (!chartOptions || !chartRef.current) {
      return;
    }

    chartRef.current.setOption(chartOptions);
    chartRef.current.resize();
  }, [chartOptions]);

  const alertToneClass = alertCopy.tone === 'critical' ? 'critical' : alertCopy.tone === 'warning' ? 'warning' : 'stable';

  return (
    <section className="panel forecast-tide-panel">
      <div className="forecast-chart-copy">
        <div className="kicker">Tide</div>
        <h2>Incoming work versus logged time</h2>
        <p className="muted">
          ChartGPU shows the tide as time-series load, with story-point wave prediction and estimate coverage alerts.
        </p>
      </div>
      <div className={`tide-alert ${alertToneClass}`}>
        <strong>{alertCopy.title}</strong>
        <span>{alertCopy.message}</span>
      </div>
      <div className="tide-summary-grid">
        <div>
          <span className="summary-label">Incoming points</span>
          <strong>{report ? report.workload.incomingPoints.toFixed(1) : '...'}</strong>
        </div>
        <div>
          <span className="summary-label">Logged hours</span>
          <strong>{report ? report.workload.loggedHours.toFixed(1) : '...'}</strong>
        </div>
        <div>
          <span className="summary-label">Estimate coverage</span>
          <strong>{report ? `${Math.round(report.workload.estimateCoverage * 100)}%` : '...'}</strong>
        </div>
        <div>
          <span className="summary-label">Unestimated</span>
          <strong>{report ? report.workload.unestimatedSignals : '...'}</strong>
        </div>
      </div>
      <div className="chart-shell chart-shell-large">
        <div ref={containerRef} className="chart-surface" />
        {status !== 'ready' ? (
          <div className="chart-overlay">
            {status === 'loading' && !chartOptions ? loadingMessage : status === 'loading' ? 'ChartGPU loading...' : emptyMessage}
          </div>
        ) : null}
      </div>
      <div className="tide-details">
        <div>
          <span className="summary-label">Selected tide</span>
          <strong>{selectedPoint ? formatDateLabel(selectedPoint.timestamp) : 'Waiting'}</strong>
        </div>
        <div>
          <span className="summary-label">Incoming / logged / prediction</span>
          <strong>
            {selectedPoint ? `${formatValue(selectedPoint.incoming)} / ${formatValue(selectedPoint.logged)} / ${formatValue(selectedPoint.predicted)}` : 'Waiting'}
          </strong>
        </div>
      </div>
    </section>
  );
}
