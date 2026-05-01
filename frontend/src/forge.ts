import { invoke } from '@forge/bridge';

export type Preset = 'forecast';
export type Quality = 'low' | 'medium' | 'high';

export type RuntimeSettings = {
  delaySeconds: number;
  preset: Preset;
  quality: Quality;
  showHud: boolean;
};

export type WeatherSignal = {
  signalType: string;
  metric: number;
  confidence?: number;
  impact?: number;
  direction?: string;
  source?: string;
  narrative?: string;
  storyPoints?: number | null;
  loggedHours?: number | null;
  estimated?: boolean;
};

export type EmergencyBroadcast = {
  alertType: string;
  headline?: string;
  message?: string;
  source?: string;
  urgency?: number;
  impact?: number;
  recommendedAction?: string;
};

export type WeatherReport = {
  scope: {
    scopeType: string;
    scopeKey: string;
    displayName: string;
  };
  generatedAt: string;
  validUntil: string;
  forecast: {
    condition: string;
    severity: number;
    severityLabel: string;
    score: number;
    confidence: number;
    title: string;
    narrative: string;
  };
  impact: {
    delivery: number;
    quality: number;
    operational: number;
    people: number;
  };
  workload: {
    incomingPoints: number;
    loggedHours: number;
    unestimatedSignals: number;
    estimatedSignals: number;
    estimateCoverage: number;
    tidePressure: number;
  };
  emergencyBroadcastActive: boolean;
  emergencyBroadcasts: EmergencyBroadcast[];
  instruments: Array<WeatherSignal & { scoreContribution: number }>;
  explainability: {
    formulaVersion: string;
    contributors: string[];
    facts: Array<{
      label: string;
      value: string | number;
      source: string;
    }>;
  };
};

export type ScopeFactIssue = {
  issueKey: string;
  summary: string;
  issueType: string;
  assignee: string;
  status: string;
  statusCategory: string;
  createdAt: string;
  updatedAt: string;
  ageDays: number;
  storyPoints: number | null;
  originalEstimateHours: number;
  loggedHours: number;
  estimated: boolean;
  progress: number;
  bucket: string;
  weight: number;
};

export type ScopeFactOwner = {
  assignee: string;
  count: number;
  estimatedCount: number;
  unestimatedCount: number;
  storyPoints: number;
  originalEstimateHours: number;
  loggedHours: number;
  averageAgeDays: number;
  completion: number;
};

export type ScopeFactAgeBucket = {
  label: string;
  count: number;
  estimatedCount: number;
  unestimatedCount: number;
  averageAgeDays: number;
  completion: number;
};

export type ScopeFacts = {
  scope: {
    scopeType: string;
    scopeKey: string;
    displayName: string;
  };
  generatedAt: string;
  totalIssues: number;
  assignedIssues: number;
  unassignedIssues: number;
  estimatedIssues: number;
  unestimatedIssues: number;
  estimateCoverage: number;
  estimatedStoryPoints: number;
  originalEstimateHours: number;
  loggedHours: number;
  averageAgeDays: number;
  oldestAgeDays: number;
  overallEstimatedCompletion: number;
  ageWeightedCompletion: number;
  owners: ScopeFactOwner[];
  ageBuckets: ScopeFactAgeBucket[];
  issues: ScopeFactIssue[];
};

export type SiteSettings = {
  defaultDelaySeconds: number;
  defaultPreset: Preset;
  defaultQuality: Quality;
  defaultShowHud: boolean;
};

export type ProjectSettings = {
  enabled: boolean;
  delaySecondsOverride: number | null;
  presetOverride: Preset | null;
  qualityOverride: Quality | null;
  showHudOverride: boolean | null;
};

export type AdminSettingsResponse = {
  siteSettings: SiteSettings;
  configuredProjects: string[];
};

export type ProjectSettingsResponse = {
  projectKey: string;
  siteSettings: SiteSettings;
  projectSettings: ProjectSettings;
  effectiveSettings: RuntimeSettings;
};

export type RuntimeConfigResponse =
  | {
      active: false;
      reason: string;
    }
  | {
      active: true;
      projectKey: string;
      issueKey: string | null;
      runtime: RuntimeSettings;
      source: {
        siteSettings: SiteSettings;
        projectSettings: ProjectSettings;
      };
    };

export async function getAdminSettings(): Promise<AdminSettingsResponse> {
  return invoke('getAdminConfiguration');
}

export async function saveAdminSettings(
  settings: SiteSettings
): Promise<{ ok: boolean; siteSettings: SiteSettings }> {
  return invoke('saveAdminConfiguration', settings);
}

export async function getProjectSettings(): Promise<ProjectSettingsResponse> {
  return invoke('getProjectConfiguration');
}

export async function saveProjectSettings(
  settings: ProjectSettings
): Promise<{ ok: boolean; projectKey: string; projectSettings: ProjectSettings; effectiveSettings: RuntimeSettings }> {
  return invoke('saveProjectConfiguration', settings);
}

export async function getRuntimeConfig(): Promise<RuntimeConfigResponse> {
  return invoke('getRuntimeConfig');
}

export async function generateWeatherReport(payload: {
  scope?: {
    scopeType?: string;
    scopeKey?: string;
    displayName?: string;
  };
  signals?: WeatherSignal[];
  emergencyBroadcasts?: EmergencyBroadcast[];
}): Promise<WeatherReport> {
  return invoke('generateWeatherReport', payload);
}

export async function publishWeatherReport(payload: {
  scope?: {
    scopeType?: string;
    scopeKey?: string;
    displayName?: string;
  };
  signals?: WeatherSignal[];
  emergencyBroadcasts?: EmergencyBroadcast[];
}): Promise<{ ok: boolean; report: WeatherReport }> {
  return invoke('publishWeatherReport', payload);
}

export async function getLatestWeatherReport(scope?: {
  scopeType?: string;
  scopeKey?: string;
}): Promise<WeatherReport> {
  return invoke('getLatestWeatherReport', scope);
}

export async function getScopeFacts(scope?: {
  scopeType?: string;
  scopeKey?: string;
  displayName?: string;
}): Promise<ScopeFacts> {
  return invoke('getScopeFacts', scope);
}
