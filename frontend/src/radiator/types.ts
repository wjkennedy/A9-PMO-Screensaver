export type MetricDatum = {
  id: string;
  label: string;
  value: number;
  unit?: string;
  severity?: number;
};

export type SeriesDatum = {
  id: string;
  label: string;
  points: number[];
};

export type AnnotationDatum = {
  id: string;
  label: string;
  detail?: string;
  severity?: number;
};

export type AlertFrame = {
  active: boolean;
  severity: 'watch' | 'warning' | 'critical';
  headline: string;
  message: string;
  source: 'jira' | 'confluence' | 'manual' | 'system';
  acknowledged?: boolean;
  tone: {
    enabled: boolean;
    pattern: 'attention' | 'pulse' | 'warble' | 'silent';
    volume: number;
    durationMs: number;
  };
};

export type RadiatorFrame = {
  frameId: string;
  generatedAt: string;
  displayForMs: number;
  theme: {
    mode: 'calm' | 'storm' | 'night' | 'alert';
    intensity: number;
  };
  report: {
    title: string;
    subtitle?: string;
    metrics: MetricDatum[];
    series: SeriesDatum[];
    annotations: AnnotationDatum[];
  };
  visual: {
    scene: 'weather' | 'tide' | 'radar' | 'stormfront' | 'forecast' | 'alert';
    shaderPreset: string;
    palette: string;
    motion: number;
  };
  alert?: AlertFrame;
};

export type ForecastMode = 'daily' | 'five-day' | 'extended';
