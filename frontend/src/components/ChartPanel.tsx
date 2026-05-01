import React from 'react';
import { ChartGPU } from 'chartgpu';
import type { ChartGPUInstance, ChartGPUOptions } from 'chartgpu';

type ChartPanelProps = {
  title: string;
  eyebrow?: string;
  description?: string;
  loadingMessage: string;
  emptyMessage: string;
  options: ChartGPUOptions | null;
};

export function ChartPanel({ title, eyebrow, description, loadingMessage, emptyMessage, options }: ChartPanelProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<ChartGPUInstance | null>(null);
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');

  React.useEffect(() => {
    if (!options) {
      setStatus('loading');
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    let cancelled = false;
    let observer: ResizeObserver | null = null;

    const mount = async () => {
      setStatus('loading');
      try {
        const chart = await ChartGPU.create(container, options);
        if (cancelled) {
          chart.dispose();
          return;
        }

        chartRef.current = chart;
        chart.resize();
        observer = new ResizeObserver(() => chart.resize());
        observer.observe(container);
        setStatus('ready');
      } catch (error) {
        console.warn('ChartGPU chart failed to initialize.', error);
        if (!cancelled) {
          setStatus('error');
        }
      }
    };

    void mount();

    return () => {
      cancelled = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
    };
  }, [options]);

  React.useEffect(() => {
    if (!options || !chartRef.current) {
      return;
    }

    chartRef.current.setOption(options);
    chartRef.current.resize();
  }, [options]);

  return (
    <section className="panel forecast-chart-panel">
      <div className="forecast-chart-copy">
        {eyebrow ? <div className="kicker">{eyebrow}</div> : null}
        <h2>{title}</h2>
        {description ? <p className="muted">{description}</p> : null}
      </div>
      <div className="chart-shell">
        <div ref={containerRef} className="chart-surface" />
        {status !== 'ready' ? (
          <div className="chart-overlay">{status === 'loading' && !options ? loadingMessage : status === 'loading' ? 'ChartGPU loading...' : emptyMessage}</div>
        ) : null}
      </div>
    </section>
  );
}
