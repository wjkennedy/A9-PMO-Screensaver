import { jest } from '@jest/globals';

const getMock = jest.fn();
const setMock = jest.fn();
const requestJiraMock = jest.fn();

jest.unstable_mockModule('@forge/resolver', () => ({
  makeResolver: (handlers) => handlers
}));

jest.unstable_mockModule('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestJira: requestJiraMock
    })
  },
  route: (strings, ...values) =>
    strings.reduce((acc, part, index) => `${acc}${part}${values[index] ?? ''}`, '')
}));

jest.unstable_mockModule('@forge/kvs', () => ({
  kvs: {
    get: getMock,
    set: setMock
  }
}));

const { handler } = await import('../src/index.js');

function permissionResponse(permissions) {
  return {
    json: async () => ({
      permissions
    })
  };
}

describe('resolver', () => {
  beforeEach(() => {
    getMock.mockReset();
    setMock.mockReset();
    requestJiraMock.mockReset();
  });

  test('returns admin defaults and project index', async () => {
    requestJiraMock.mockResolvedValueOnce(
      permissionResponse({
        ADMINISTER: {
          havePermission: true
        }
      })
    );
    getMock
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(['ENG', 'OPS']);

    const result = await handler.getAdminSettings();

    expect(result).toEqual({
      siteSettings: {
        defaultDelaySeconds: 300,
        defaultPreset: 'forecast',
        defaultQuality: 'high',
        defaultShowHud: true
      },
      configuredProjects: ['ENG', 'OPS']
    });
  });

  test('saveAdminSettings rejects non-admin users', async () => {
    requestJiraMock.mockResolvedValueOnce(
      permissionResponse({
        ADMINISTER: {
          havePermission: false
        }
      })
    );

    await expect(
      handler.saveAdminSettings({
        payload: {
          defaultDelaySeconds: 120
        }
      })
    ).rejects.toThrow('FORBIDDEN');
  });

  test('saveProjectSettings sanitizes overrides and maintains enabled index', async () => {
    requestJiraMock.mockResolvedValueOnce(
      permissionResponse({
        ADMINISTER_PROJECTS: {
          havePermission: true
        }
      })
    );
    getMock
      .mockResolvedValueOnce(['OPS'])
      .mockResolvedValueOnce({
        defaultDelaySeconds: 240,
        defaultPreset: 'forecast',
        defaultQuality: 'medium',
        defaultShowHud: false
      });

    const result = await handler.saveProjectSettings({
      payload: {
        enabled: true,
        delaySecondsOverride: 15,
        presetOverride: 'wrong',
        qualityOverride: 'high',
        showHudOverride: 1
      },
      context: {
        extension: {
          project: {
            key: 'ENG'
          }
        }
      }
    });

    expect(setMock).toHaveBeenNthCalledWith(1, 'a9-pmo-screensaver:project:ENG', {
      enabled: true,
      delaySecondsOverride: 30,
      presetOverride: null,
      qualityOverride: 'high',
      showHudOverride: true
    });
    expect(setMock).toHaveBeenNthCalledWith(2, 'a9-pmo-screensaver:projects', ['ENG', 'OPS']);
    expect(result.effectiveSettings).toEqual({
      delaySeconds: 30,
      preset: 'forecast',
      quality: 'high',
      showHud: true
    });
  });

  test('getRuntimeConfig disables screensaver outside enabled projects', async () => {
    getMock
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await handler.getRuntimeConfig({
      context: {
        extension: {
          project: {
            key: 'ENG'
          },
          issue: {
            key: 'ENG-14'
          }
        }
      }
    });

    expect(result).toEqual({
      active: false,
      issueKey: 'ENG-14',
      projectKey: 'ENG',
      runtime: {
        delaySeconds: 300,
        preset: 'forecast',
        quality: 'high',
        showHud: true
      },
      source: {
        siteSettings: {
          defaultDelaySeconds: 300,
          defaultPreset: 'forecast',
          defaultQuality: 'high',
          defaultShowHud: true
        },
        projectSettings: {
          enabled: false,
          delaySecondsOverride: null,
          presetOverride: null,
          qualityOverride: null,
          showHudOverride: null
        }
      }
    });
  });

  test('healthcheck returns ok', async () => {
    const result = await handler.healthcheck();
    expect(result).toEqual({
      ok: true,
      app: 'a9-pmo-screensaver-for-jira',
      services: ['runtime-config', 'weather-service']
    });
  });

  test('generateWeatherReport escalates emergency broadcasts and seismic precursors', async () => {
    const result = await handler.generateWeatherReport({
      payload: {
        scope: {
          scopeType: 'project',
          scopeKey: 'ENG',
          displayName: 'Engineering'
        },
        signals: [
          {
            signalType: 'seismic_precursor',
            metric: 92,
            confidence: 0.9,
            impact: 0.9,
            narrative: 'Precursor signals are clustering around shared dependencies.'
          },
          {
            signalType: 'blocked_work',
            metric: 80,
            confidence: 0.85,
            impact: 0.8,
            narrative: 'Blocked work is stacking in critical delivery lanes.'
          }
        ],
        emergencyBroadcasts: [
          {
            alertType: 'public_safety_alert',
            headline: 'Emergency Broadcast Active',
            message: 'A metaphorical tornado has struck the release train.',
            source: 'operations',
            urgency: 0.95,
            impact: 0.9,
            recommendedAction: 'Pause new rollout decisions and start incident review.'
          }
        ]
      }
    });

    expect(result.emergencyBroadcastActive).toBe(true);
    expect(result.forecast.severity).toBe(5);
    expect(result.forecast.condition).toBe('tornado');
    expect(result.forecast.narrative).toContain('Emergency broadcast active');
  });

  test('publishWeatherReport stores the latest report by scope', async () => {
    setMock.mockResolvedValueOnce(undefined);

    const result = await handler.publishWeatherReport({
      payload: {
        scope: {
          scopeType: 'project',
          scopeKey: 'OPS'
        },
        signals: [
          {
            signalType: 'defect_surge',
            metric: 70,
            confidence: 0.8,
            impact: 0.7
          }
        ]
      }
    });

    expect(setMock).toHaveBeenCalledWith(
      'a9-pmo-screensaver:weather-report:project:OPS',
      expect.objectContaining({
        scope: expect.objectContaining({
          scopeType: 'project',
          scopeKey: 'OPS'
        })
      })
    );
    expect(result.ok).toBe(true);
  });

  test('getLatestWeatherReport falls back to a calm report when nothing is stored', async () => {
    getMock.mockResolvedValueOnce(undefined);

    const result = await handler.getLatestWeatherReport({
      payload: {
        scopeType: 'project',
        scopeKey: 'OPS'
      }
    });

    expect(result.scope).toEqual({
      scopeType: 'project',
      scopeKey: 'OPS',
      displayName: 'OPS'
    });
    expect(result.forecast.condition).toBe('clear');
    expect(result.emergencyBroadcasts).toEqual([]);
  });

  test('getScopeFacts summarizes ownership, estimate coverage, and age-weighted completion', async () => {
    requestJiraMock
      .mockResolvedValueOnce({
        json: async () => [
          {
            id: 'customfield_10016',
            name: 'Story Points'
          }
        ]
      })
      .mockResolvedValueOnce({
        json: async () => ({
          total: 3,
          issues: [
            {
              key: 'ENG-1',
              fields: {
                summary: 'Build the dashboard',
                issuetype: { name: 'Story' },
                assignee: { displayName: 'Sam Carter' },
                status: {
                  name: 'In Progress',
                  statusCategory: { key: 'indeterminate' }
                },
                created: '2026-04-20T12:00:00.000Z',
                updated: '2026-04-29T12:00:00.000Z',
                timetracking: {
                  originalEstimateSeconds: 28800,
                  timeSpentSeconds: 14400
                },
                customfield_10016: 8
              }
            },
            {
              key: 'ENG-2',
              fields: {
                summary: 'Untangle cross-project dependency',
                issuetype: { name: 'Task' },
                assignee: null,
                status: {
                  name: 'To Do',
                  statusCategory: { key: 'new' }
                },
                created: '2026-04-10T12:00:00.000Z',
                updated: '2026-04-28T12:00:00.000Z',
                timetracking: {
                  originalEstimateSeconds: null,
                  timeSpentSeconds: 3600
                },
                customfield_10016: null
              }
            },
            {
              key: 'ENG-3',
              fields: {
                summary: 'Ship completion telemetry',
                issuetype: { name: 'Story' },
                assignee: { displayName: 'Sam Carter' },
                status: {
                  name: 'Done',
                  statusCategory: { key: 'done' }
                },
                created: '2026-04-01T12:00:00.000Z',
                updated: '2026-04-30T09:00:00.000Z',
                timetracking: {
                  originalEstimateSeconds: 18000,
                  timeSpentSeconds: 21600
                },
                customfield_10016: 5
              }
            }
          ]
        })
      });

    const result = await handler.getScopeFacts({
      payload: {
        scopeType: 'project',
        scopeKey: 'ENG',
        displayName: 'Engineering'
      }
    });

    expect(result.scope).toEqual({
      scopeType: 'project',
      scopeKey: 'ENG',
      displayName: 'Engineering'
    });
    expect(result.totalIssues).toBe(3);
    expect(result.assignedIssues).toBe(2);
    expect(result.unassignedIssues).toBe(1);
    expect(result.estimatedIssues).toBe(2);
    expect(result.unestimatedIssues).toBe(1);
    expect(result.estimateCoverage).toBeCloseTo(0.67, 2);
    expect(result.owners[0]).toEqual(
      expect.objectContaining({
        assignee: 'Sam Carter',
        count: 2,
        estimatedCount: 2
      })
    );
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          issueKey: 'ENG-2',
          assignee: 'Unassigned',
          estimated: false
        })
      ])
    );
  });
});
