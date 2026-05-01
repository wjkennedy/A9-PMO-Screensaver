import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { makeResolver } from '@forge/resolver';
import { buildWeatherReport } from './weather-service.js';
import { weatherReportStorageKey } from './weather-store.js';

const SITE_SETTINGS_KEY = 'a9-pmo-screensaver:site-settings';
const PROJECT_INDEX_KEY = 'a9-pmo-screensaver:projects';
const PROJECT_SETTINGS_KEY = (projectKey) => `a9-pmo-screensaver:project:${projectKey}`;
const STORY_POINT_FIELD_NAME_PATTERN = /story\s*points?|story point estimate|estimate points?/i;
const SEARCH_PAGE_SIZE = 100;
const SEARCH_PAGE_LIMIT = 500;
let cachedStoryPointFieldIdPromise = null;

const allowedPresets = new Set(['forecast']);
const allowedQualities = new Set(['low', 'medium', 'high']);

const defaultSiteSettings = Object.freeze({
  defaultDelaySeconds: 300,
  defaultPreset: 'forecast',
  defaultQuality: 'high',
  defaultShowHud: true
});

const defaultProjectSettings = Object.freeze({
  enabled: false,
  delaySecondsOverride: null,
  presetOverride: null,
  qualityOverride: null,
  showHudOverride: null
});

function sanitizeInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value), 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function sanitizeSiteSettings(payload) {
  return {
    defaultDelaySeconds: sanitizeInteger(payload?.defaultDelaySeconds, 300, 30, 3600),
    defaultPreset: allowedPresets.has(payload?.defaultPreset) ? payload.defaultPreset : 'forecast',
    defaultQuality: allowedQualities.has(payload?.defaultQuality) ? payload.defaultQuality : 'high',
    defaultShowHud: payload?.defaultShowHud !== false
  };
}

function sanitizeProjectSettings(payload) {
  return {
    enabled: Boolean(payload?.enabled),
    delaySecondsOverride:
      payload?.delaySecondsOverride === null ||
      payload?.delaySecondsOverride === undefined ||
      payload?.delaySecondsOverride === ''
        ? null
        : sanitizeInteger(payload.delaySecondsOverride, 300, 30, 3600),
    presetOverride:
      payload?.presetOverride === null || payload?.presetOverride === undefined || payload?.presetOverride === ''
        ? null
        : allowedPresets.has(payload.presetOverride)
          ? payload.presetOverride
          : null,
    qualityOverride:
      payload?.qualityOverride === null ||
      payload?.qualityOverride === undefined ||
      payload?.qualityOverride === ''
        ? null
        : allowedQualities.has(payload.qualityOverride)
          ? payload.qualityOverride
          : null,
    showHudOverride:
      payload?.showHudOverride === null || payload?.showHudOverride === undefined
        ? null
        : Boolean(payload.showHudOverride)
  };
}

function mergeRuntimeConfig(siteSettings, projectSettings) {
  return {
    delaySeconds: projectSettings.delaySecondsOverride ?? siteSettings.defaultDelaySeconds,
    preset: projectSettings.presetOverride ?? siteSettings.defaultPreset,
    quality: projectSettings.qualityOverride ?? siteSettings.defaultQuality,
    showHud: projectSettings.showHudOverride ?? siteSettings.defaultShowHud
  };
}

async function getSiteSettings() {
  return {
    ...defaultSiteSettings,
    ...((await kvs.get(SITE_SETTINGS_KEY)) ?? {})
  };
}

async function getProjectSettings(projectKey) {
  return {
    ...defaultProjectSettings,
    ...((await kvs.get(PROJECT_SETTINGS_KEY(projectKey))) ?? {})
  };
}

async function assertGlobalAdmin() {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  const body = await response.json();
  const allowed = body?.permissions?.ADMINISTER?.havePermission;
  if (!allowed) {
    throw new Error('FORBIDDEN: Jira admin permission required.');
  }
}

async function assertProjectAdmin(projectKey) {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS`);
  const body = await response.json();
  const allowed = body?.permissions?.ADMINISTER_PROJECTS?.havePermission;
  if (!allowed) {
    throw new Error(`FORBIDDEN: Project admin permission required for ${projectKey}.`);
  }
}

async function updateProjectIndex(projectKey, enabled) {
  const current = new Set((await kvs.get(PROJECT_INDEX_KEY)) ?? []);
  if (enabled) {
    current.add(projectKey);
  } else {
    current.delete(projectKey);
  }
  await kvs.set(PROJECT_INDEX_KEY, [...current].sort());
}

function sanitizeScope(payload) {
  return {
    scopeType: typeof payload?.scopeType === 'string' && payload.scopeType.trim() ? payload.scopeType.trim() : 'project',
    scopeKey: typeof payload?.scopeKey === 'string' && payload.scopeKey.trim() ? payload.scopeKey.trim() : 'global',
    displayName:
      typeof payload?.displayName === 'string' && payload.displayName.trim() ? payload.displayName.trim() : undefined
  };
}

async function getStoryPointFieldId() {
  if (!cachedStoryPointFieldIdPromise) {
    cachedStoryPointFieldIdPromise = api
      .asUser()
      .requestJira(route`/rest/api/3/field`)
      .then((response) => response.json())
      .then((fields) => {
        if (!Array.isArray(fields)) {
          return null;
        }

        const field = fields.find((item) => STORY_POINT_FIELD_NAME_PATTERN.test(String(item?.name ?? '')));
        return field?.id ?? null;
      })
      .catch((error) => {
        console.warn('Unable to resolve story point field id.', error);
        return null;
      });
  }

  return cachedStoryPointFieldIdPromise;
}

function parseSecondsToHours(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Number((seconds / 3600).toFixed(1));
}

function issueProgressPercent(statusCategory) {
  switch (statusCategory) {
    case 'done':
      return 100;
    case 'indeterminate':
      return 55;
    default:
      return 0;
  }
}

function ageBucketLabel(ageDays) {
  if (ageDays <= 2) {
    return '0-2d';
  }
  if (ageDays <= 7) {
    return '3-7d';
  }
  if (ageDays <= 14) {
    return '8-14d';
  }
  if (ageDays <= 30) {
    return '15-30d';
  }
  return '31d+';
}

async function fetchProjectIssues(projectKey) {
  const storyPointFieldId = await getStoryPointFieldId();
  const fields = ['summary', 'assignee', 'status', 'created', 'updated', 'timetracking', 'issuetype'];
  if (storyPointFieldId) {
    fields.push(storyPointFieldId);
  }

  const issues = [];
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;
  let startAt = 0;
  let total = Number.POSITIVE_INFINITY;

  while (issues.length < total && issues.length < SEARCH_PAGE_LIMIT) {
    const response = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/search?jql=${jql}&startAt=${startAt}&maxResults=${SEARCH_PAGE_SIZE}&fields=${fields.join(',')}`
      );
    const body = await response.json();
    const pageIssues = Array.isArray(body?.issues) ? body.issues : [];
    issues.push(...pageIssues);
    total = typeof body?.total === 'number' ? body.total : issues.length;
    if (pageIssues.length < SEARCH_PAGE_SIZE) {
      break;
    }
    startAt += SEARCH_PAGE_SIZE;
  }

  return { issues, storyPointFieldId };
}

function buildScopeFacts(scope, issues, storyPointFieldId) {
  const now = Date.now();
  const parsedIssues = issues.map((issue, index) => {
    const fields = issue?.fields ?? {};
    const createdAt = typeof fields.created === 'string' ? fields.created : new Date(now).toISOString();
    const updatedAt = typeof fields.updated === 'string' ? fields.updated : createdAt;
    const statusCategory = typeof fields.status?.statusCategory?.key === 'string' ? fields.status.statusCategory.key : 'new';
    const assignee = fields.assignee?.displayName ?? 'Unassigned';
    const rawStoryPoints = storyPointFieldId ? fields[storyPointFieldId] : null;
    const storyPoints = typeof rawStoryPoints === 'number' ? rawStoryPoints : null;
    const originalEstimateHours = parseSecondsToHours(fields.timetracking?.originalEstimateSeconds ?? null);
    const loggedHours = parseSecondsToHours(fields.timetracking?.timeSpentSeconds ?? null);
    const estimated = storyPoints !== null || originalEstimateHours > 0;
    const ageDays = Math.max(0, Number(((now - new Date(createdAt).getTime()) / 86400000).toFixed(1)));
    const progress = issueProgressPercent(statusCategory);
    const weight = storyPoints ?? Math.max(1, originalEstimateHours);

    return {
      issueKey: issue?.key ?? `UNKNOWN-${index + 1}`,
      summary: fields.summary ?? issue?.key ?? `Issue ${index + 1}`,
      issueType: fields.issuetype?.name ?? 'Unknown',
      assignee,
      status: fields.status?.name ?? 'Unknown',
      statusCategory,
      createdAt,
      updatedAt,
      ageDays,
      storyPoints,
      originalEstimateHours,
      loggedHours,
      estimated,
      progress,
      bucket: ageBucketLabel(ageDays),
      weight
    };
  });

  const totalIssues = parsedIssues.length;
  const assignedIssues = parsedIssues.filter((item) => item.assignee !== 'Unassigned').length;
  const unassignedIssues = totalIssues - assignedIssues;
  const estimatedIssues = parsedIssues.filter((item) => item.estimated).length;
  const unestimatedIssues = totalIssues - estimatedIssues;
  const estimateCoverage = totalIssues === 0 ? 1 : Number((estimatedIssues / totalIssues).toFixed(2));
  const estimatedStoryPoints = Number(parsedIssues.reduce((sum, item) => sum + (item.storyPoints ?? 0), 0).toFixed(1));
  const originalEstimateHours = Number(parsedIssues.reduce((sum, item) => sum + item.originalEstimateHours, 0).toFixed(1));
  const loggedHours = Number(parsedIssues.reduce((sum, item) => sum + item.loggedHours, 0).toFixed(1));
  const averageAgeDays =
    totalIssues === 0 ? 0 : Number((parsedIssues.reduce((sum, item) => sum + item.ageDays, 0) / totalIssues).toFixed(1));
  const oldestAgeDays = totalIssues === 0 ? 0 : Number(Math.max(...parsedIssues.map((item) => item.ageDays)).toFixed(1));
  const overallEstimatedCompletion =
    totalIssues === 0
      ? 0
      : Number(
          (
            parsedIssues.reduce((sum, item) => sum + item.progress * item.weight, 0) /
            Math.max(1, parsedIssues.reduce((sum, item) => sum + item.weight, 0))
          ).toFixed(1)
        );
  const ageWeightedCompletion =
    totalIssues === 0
      ? 0
      : Number(
          (
            parsedIssues.reduce((sum, item) => sum + item.progress * (item.ageDays + 1), 0) /
            Math.max(1, parsedIssues.reduce((sum, item) => sum + item.ageDays + 1, 0))
          ).toFixed(1)
        );

  const ownersByName = new Map();
  for (const item of parsedIssues) {
    const current = ownersByName.get(item.assignee) ?? {
      assignee: item.assignee,
      count: 0,
      estimatedCount: 0,
      unestimatedCount: 0,
      storyPoints: 0,
      originalEstimateHours: 0,
      loggedHours: 0,
      progress: 0,
      ageTotal: 0
    };

    current.count += 1;
    current.storyPoints = Number((current.storyPoints + (item.storyPoints ?? 0)).toFixed(1));
    current.originalEstimateHours = Number((current.originalEstimateHours + item.originalEstimateHours).toFixed(1));
    current.loggedHours = Number((current.loggedHours + item.loggedHours).toFixed(1));
    current.progress = Number((current.progress + item.progress).toFixed(1));
    current.ageTotal += item.ageDays;
    if (item.estimated) {
      current.estimatedCount += 1;
    } else {
      current.unestimatedCount += 1;
    }
    ownersByName.set(item.assignee, current);
  }

  const owners = [...ownersByName.values()]
    .map((owner) => ({
      assignee: owner.assignee,
      count: owner.count,
      estimatedCount: owner.estimatedCount,
      unestimatedCount: owner.unestimatedCount,
      storyPoints: owner.storyPoints,
      originalEstimateHours: owner.originalEstimateHours,
      loggedHours: owner.loggedHours,
      averageAgeDays: Number((owner.ageTotal / owner.count).toFixed(1)),
      completion: Number((owner.progress / owner.count).toFixed(1))
    }))
    .sort((left, right) => right.count - left.count || right.storyPoints - left.storyPoints);

  const bucketOrder = ['0-2d', '3-7d', '8-14d', '15-30d', '31d+'];
  const ageBuckets = bucketOrder.map((label) => {
    const bucketIssues = parsedIssues.filter((item) => item.bucket === label);
    const bucketWeight = bucketIssues.reduce((sum, item) => sum + item.weight, 0);
    return {
      label,
      count: bucketIssues.length,
      estimatedCount: bucketIssues.filter((item) => item.estimated).length,
      unestimatedCount: bucketIssues.filter((item) => !item.estimated).length,
      averageAgeDays:
        bucketIssues.length === 0 ? 0 : Number((bucketIssues.reduce((sum, item) => sum + item.ageDays, 0) / bucketIssues.length).toFixed(1)),
      completion:
        bucketIssues.length === 0
          ? 0
          : Number((bucketIssues.reduce((sum, item) => sum + item.progress * item.weight, 0) / Math.max(1, bucketWeight)).toFixed(1))
    };
  });

  return {
    scope,
    generatedAt: new Date(now).toISOString(),
    totalIssues,
    assignedIssues,
    unassignedIssues,
    estimatedIssues,
    unestimatedIssues,
    estimateCoverage,
    estimatedStoryPoints,
    originalEstimateHours,
    loggedHours,
    averageAgeDays,
    oldestAgeDays,
    overallEstimatedCompletion,
    ageWeightedCompletion,
    owners,
    ageBuckets,
    issues: parsedIssues
  };
}

const handlers = {
  getAdminConfiguration: async () => {
  await assertGlobalAdmin();
  const siteSettings = await getSiteSettings();
  const configuredProjects = (await kvs.get(PROJECT_INDEX_KEY)) ?? [];

  return {
    siteSettings,
    configuredProjects
  };
  },

  saveAdminConfiguration: async ({ payload }) => {
  await assertGlobalAdmin();
  const siteSettings = sanitizeSiteSettings(payload);
  await kvs.set(SITE_SETTINGS_KEY, siteSettings);
  return {
    ok: true,
    siteSettings
  };
  },

  getProjectConfiguration: async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) {
    throw new Error('Project context is required.');
  }

  await assertProjectAdmin(projectKey);

  const siteSettings = await getSiteSettings();
  const projectSettings = await getProjectSettings(projectKey);

  return {
    projectKey,
    siteSettings,
    projectSettings,
    effectiveSettings: mergeRuntimeConfig(siteSettings, projectSettings)
  };
  },

  saveProjectConfiguration: async ({ payload, context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) {
    throw new Error('Project context is required.');
  }

  await assertProjectAdmin(projectKey);

  const projectSettings = sanitizeProjectSettings(payload);
  await kvs.set(PROJECT_SETTINGS_KEY(projectKey), projectSettings);
  await updateProjectIndex(projectKey, projectSettings.enabled);

  const siteSettings = await getSiteSettings();

  return {
    ok: true,
    projectKey,
    projectSettings,
    effectiveSettings: mergeRuntimeConfig(siteSettings, projectSettings)
  };
  },

  getRuntimeConfig: async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  const issueKey = context?.extension?.issue?.key ?? null;
  if (!projectKey) {
    return {
      active: false,
      reason: 'no-project-context'
    };
  }

  const siteSettings = await getSiteSettings();
  const projectSettings = await getProjectSettings(projectKey);
  const runtime = mergeRuntimeConfig(siteSettings, projectSettings);

  return {
    active: projectSettings.enabled,
    projectKey,
    issueKey,
    runtime,
    source: {
      siteSettings,
      projectSettings
      }
    };
  },

  generateWeatherReport: async ({ payload, context }) => {
  const projectKey = payload?.scope?.scopeKey ?? context?.extension?.project?.key ?? 'global';
  const scopeType = payload?.scope?.scopeType ?? (context?.extension?.project?.key ? 'project' : 'global');

  return buildWeatherReport({
    ...payload,
    scope: {
      ...sanitizeScope(payload?.scope),
      scopeType,
      scopeKey: projectKey,
      displayName: payload?.scope?.displayName ?? projectKey
    }
  });
  },

  publishWeatherReport: async ({ payload, context }) => {
  const report = await handlers.generateWeatherReport({ payload, context });
  await kvs.set(weatherReportStorageKey(report.scope.scopeType, report.scope.scopeKey), report);

  return {
    ok: true,
    report
  };
  },

  getLatestWeatherReport: async ({ payload, context }) => {
  const scopeType = payload?.scopeType ?? (context?.extension?.project?.key ? 'project' : 'global');
  const scopeKey = payload?.scopeKey ?? context?.extension?.project?.key ?? 'global';
  const stored = await kvs.get(weatherReportStorageKey(scopeType, scopeKey));

  if (stored) {
    return stored;
  }

    return buildWeatherReport({
    scope: {
      scopeType,
      scopeKey,
      displayName: scopeKey
    }
    });
  },

  getScopeFacts: async ({ payload, context }) => {
    const scopeType = payload?.scopeType ?? (context?.extension?.project?.key ? 'project' : 'global');
    const scopeKey = payload?.scopeKey ?? context?.extension?.project?.key ?? 'global';
    const displayName = payload?.displayName ?? scopeKey;
    const scope = { scopeType, scopeKey, displayName };

    if (scopeType !== 'project' || scopeKey === 'global') {
      return buildScopeFacts(scope, [], null);
    }

    const { issues, storyPointFieldId } = await fetchProjectIssues(scopeKey);
    return buildScopeFacts(scope, issues, storyPointFieldId);
  },

  healthcheck: async () => ({
    ok: true,
    app: 'a9-pmo-screensaver-for-jira',
    services: ['runtime-config', 'weather-service']
  })
};

handlers.getAdminSettings = handlers.getAdminConfiguration;
handlers.saveAdminSettings = handlers.saveAdminConfiguration;
handlers.getProjectSettings = handlers.getProjectConfiguration;
handlers.saveProjectSettings = handlers.saveProjectConfiguration;

export const handler = makeResolver(handlers);
