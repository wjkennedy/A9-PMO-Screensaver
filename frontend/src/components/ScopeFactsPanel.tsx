import React from 'react';
import { ChartGPU } from 'chartgpu';
import type { ChartGPUInstance, ChartGPUOptions } from 'chartgpu';
import { getScopeFacts, type ScopeFacts } from '../forge';

type ScopeFactsPanelProps = {
  scope: {
    scopeType: string;
    scopeKey: string;
    displayName: string;
  } | null;
};

function formatDateTime(value: string) {
  return new Date(value).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function buildAgeCompletionOptions(scopeFacts: ScopeFacts | null): ChartGPUOptions | null {
  if (!scopeFacts || scopeFacts.issues.length === 0) {
    return null;
  }

  return {
    theme: 'dark',
    grid: {
      left: 56,
      right: 24,
      top: 28,
      bottom: 44
    },
    legend: {
      show: true,
      position: 'top'
    },
    tooltip: {
      show: true,
      trigger: 'item',
      formatter: (param) => {
        const issue = scopeFacts.issues[param.dataIndex];
        if (!issue) {
          return `${param.seriesName}: ${Math.round(param.value[1])}`;
        }
        return [
          `${issue.issueKey} - ${issue.summary}`,
          `Assignee: ${issue.assignee}`,
          `Status: ${issue.status}`,
          `Age: ${issue.ageDays.toFixed(1)}d`,
          `Completion: ${issue.progress}%`,
          `Estimated: ${issue.estimated ? 'Yes' : 'No'}`
        ].join('<br />');
      }
    },
    xAxis: {
      type: 'value',
      name: 'Age (days)',
      min: 0,
      tickFormatter: (value) => `${Math.round(value)}`
    },
    yAxis: {
      type: 'value',
      name: 'Completion %',
      min: 0,
      max: 100,
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#7fd1ff', '#ffb566', '#ff7d6a'],
    series: [
      {
        type: 'scatter',
        name: 'Estimated work',
        data: scopeFacts.issues.filter((issue) => issue.estimated).map((issue) => [issue.ageDays, issue.progress, Math.max(8, issue.storyPoints ?? issue.weight * 3)]),
        color: '#7fd1ff',
        symbolSize: (value) => Number(value[2] ?? 10)
      },
      {
        type: 'scatter',
        name: 'Unestimated work',
        data: scopeFacts.issues.filter((issue) => !issue.estimated).map((issue) => [issue.ageDays, issue.progress, Math.max(10, issue.weight * 6)]),
        color: '#ff7d6a',
        symbolSize: (value) => Number(value[2] ?? 12)
      },
      {
        type: 'line',
        name: 'Age-weighted completion',
        data: scopeFacts.ageBuckets.map((bucket) => [bucket.averageAgeDays, bucket.completion]),
        color: '#ffb566',
        lineStyle: {
          width: 3
        }
      }
    ],
    annotations: [
      {
        type: 'lineY',
        y: scopeFacts.ageWeightedCompletion,
        layer: 'belowSeries',
        style: {
          color: 'rgba(255,255,255,0.35)',
          lineWidth: 1,
          lineDash: [6, 6]
        },
        label: {
          text: `Age-weighted completion ${Math.round(scopeFacts.ageWeightedCompletion)}%`
        }
      }
    ]
  };
}

function buildOwnerLoadOptions(scopeFacts: ScopeFacts | null): ChartGPUOptions | null {
  if (!scopeFacts || scopeFacts.owners.length === 0) {
    return null;
  }

  const owners = scopeFacts.owners.slice(0, 8);
  return {
    theme: 'dark',
    grid: {
      left: 56,
      right: 24,
      top: 28,
      bottom: 52
    },
    legend: {
      show: true,
      position: 'top'
    },
    xAxis: {
      type: 'value',
      min: -0.5,
      max: owners.length - 0.5,
      tickFormatter: (value) => owners[Math.round(value)]?.assignee ?? ''
    },
    yAxis: {
      type: 'value',
      name: 'workload',
      min: 0,
      max: Math.max(6, ...owners.map((owner) => Math.max(owner.count, owner.storyPoints))),
      tickFormatter: (value) => `${Math.round(value)}`
    },
    palette: ['#8bdb9c', '#7fd1ff'],
    series: [
      {
        type: 'bar',
        name: 'Issue count',
        data: owners.map((owner, index) => [index, owner.count]),
        color: '#8bdb9c',
        barWidth: '52%'
      },
      {
        type: 'line',
        name: 'Story points',
        data: owners.map((owner, index) => [index, owner.storyPoints]),
        color: '#7fd1ff',
        lineStyle: {
          width: 3
        }
      }
    ]
  };
}

function ScopeChart({
  title,
  description,
  options
}: {
  title: string;
  description: string;
  options: ChartGPUOptions | null;
}) {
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
        console.warn('Scope chart failed to initialize.', error);
        if (!cancelled) {
          setStatus('error');
        }
      }
    };

    setStatus('loading');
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
        <div className="kicker">Scope facts</div>
        <h2>{title}</h2>
        <p className="muted">{description}</p>
      </div>
      <div className="chart-shell">
        <div ref={containerRef} className="chart-surface" />
        {status !== 'ready' ? (
          <div className="chart-overlay">
            {status === 'loading' ? 'Loading scope facts...' : 'Scope facts chart unavailable.'}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function ScopeFactsPanel({ scope }: ScopeFactsPanelProps) {
  const [scopeFacts, setScopeFacts] = React.useState<ScopeFacts | null>(null);
  const [status, setStatus] = React.useState('Loading scope facts...');

  React.useEffect(() => {
    if (!scope || !scope.scopeKey) {
      setScopeFacts(null);
      setStatus('Scope facts unavailable without project context.');
      return;
    }

    let cancelled = false;
    setStatus('Loading scope facts...');

    getScopeFacts(scope)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setScopeFacts(result);
        setStatus('Scope facts ready.');
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) {
          setStatus('Unable to load scope facts.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [scope]);

  const ageCompletionOptions = React.useMemo(() => buildAgeCompletionOptions(scopeFacts), [scopeFacts]);
  const ownerLoadOptions = React.useMemo(() => buildOwnerLoadOptions(scopeFacts), [scopeFacts]);

  return (
    <section className="forecast-scope-panel">
      <div className="panel forecast-scope-hero">
        <div className="forecast-chart-copy">
          <div className="kicker">Info radiator</div>
          <h2>Work items in scope</h2>
          <p className="muted">
            Ownership, estimate coverage, age, and completion are pulled into one interactive project view.
          </p>
        </div>

        <div className="scope-summary-grid">
          <div>
            <span className="summary-label">Items in scope</span>
            <strong>{scopeFacts?.totalIssues ?? '...'}</strong>
          </div>
          <div>
            <span className="summary-label">Assigned / unassigned</span>
            <strong>{scopeFacts ? `${scopeFacts.assignedIssues} / ${scopeFacts.unassignedIssues}` : '...'}</strong>
          </div>
          <div>
            <span className="summary-label">Estimated ratio</span>
            <strong>{scopeFacts ? `${scopeFacts.estimatedIssues} / ${scopeFacts.unestimatedIssues}` : '...'}</strong>
          </div>
          <div>
            <span className="summary-label">Estimate coverage</span>
            <strong>{scopeFacts ? `${Math.round(scopeFacts.estimateCoverage * 100)}%` : '...'}</strong>
          </div>
          <div>
            <span className="summary-label">Completion / age-weighted</span>
            <strong>
              {scopeFacts ? `${Math.round(scopeFacts.overallEstimatedCompletion)}% / ${Math.round(scopeFacts.ageWeightedCompletion)}%` : '...'}
            </strong>
          </div>
          <div>
            <span className="summary-label">Average / oldest age</span>
            <strong>{scopeFacts ? `${scopeFacts.averageAgeDays}d / ${scopeFacts.oldestAgeDays}d` : '...'}</strong>
          </div>
        </div>
      </div>

      <div className="forecast-chart-grid forecast-chart-grid-two">
        <ScopeChart
          title="Completion versus age"
          description="Interactive issue-level view. Older, lower-completion items should stand out immediately."
          options={ageCompletionOptions}
        />
        <ScopeChart
          title="Ownership load"
          description="Who is carrying the work, how much is estimated, and where the weight sits."
          options={ownerLoadOptions}
        />
      </div>

      <section className="panel scope-roster">
        <div className="forecast-chart-copy">
          <div className="kicker">Ownership</div>
          <h2>Who is working on what</h2>
          <p className="muted">{status}</p>
        </div>
        <div className="scope-owner-grid">
          {(scopeFacts?.owners ?? []).slice(0, 8).map((owner) => (
            <article key={owner.assignee} className="scope-owner-card">
              <strong>{owner.assignee}</strong>
              <span>{owner.count} items</span>
              <span>{owner.storyPoints.toFixed(1)} points</span>
              <span>{owner.estimatedCount} estimated / {owner.unestimatedCount} unestimated</span>
              <span>{owner.completion.toFixed(1)}% completion</span>
            </article>
          ))}
          {!scopeFacts?.owners.length ? <div className="muted">No ownership facts available yet.</div> : null}
        </div>
      </section>

      <section className="panel scope-issues">
        <div className="forecast-chart-copy">
          <div className="kicker">Issue facts</div>
          <h2>Most relevant work items</h2>
          <p className="muted">
            Latest updated items with direct facts about assignee, estimate status, completion, and age.
          </p>
        </div>
        <div className="scope-issue-list">
          {(scopeFacts?.issues ?? []).slice(0, 10).map((issue) => (
            <article key={issue.issueKey} className="scope-issue-card">
              <div className="scope-issue-head">
                <strong>{issue.issueKey}</strong>
                <span>{issue.status}</span>
              </div>
              <p>{issue.summary}</p>
              <div className="scope-issue-meta">
                <span>{issue.assignee}</span>
                <span>{issue.estimated ? 'Estimated' : 'Unestimated'}</span>
                <span>{issue.storyPoints ?? 0} pts</span>
                <span>{issue.ageDays.toFixed(1)}d old</span>
                <span>{issue.progress}% complete</span>
              </div>
            </article>
          ))}
          {!scopeFacts?.issues.length ? <div className="muted">No scoped issues found.</div> : null}
        </div>
        <div className="scope-facts-footer muted">
          {scopeFacts ? `Facts generated ${formatDateTime(scopeFacts.generatedAt)} from project ${scopeFacts.scope.displayName}.` : status}
        </div>
      </section>
    </section>
  );
}
