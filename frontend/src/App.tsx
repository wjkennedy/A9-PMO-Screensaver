import React from 'react';
import { Modal, view } from '@forge/bridge';
import {
  getAdminSettings,
  getProjectSettings,
  getRuntimeConfig,
  saveAdminSettings,
  saveProjectSettings,
  type ProjectSettings,
  type RuntimeConfigResponse,
  type RuntimeSettings,
  type SiteSettings
} from './forge';
import { ForecastDashboard } from './components/ForecastDashboard';

type BridgeContext = {
  extension?: {
    type?: string;
    project?: {
      key?: string;
    };
    modal?: {
      surface?: string;
      runtime?: RuntimeSettings;
      issueKey?: string | null;
      projectKey?: string | null;
    };
  };
};

const defaultSiteSettings: SiteSettings = {
  defaultDelaySeconds: 300,
  defaultPreset: 'forecast',
  defaultQuality: 'high',
  defaultShowHud: true
};

const defaultProjectSettings: ProjectSettings = {
  enabled: false,
  delaySecondsOverride: null,
  presetOverride: null,
  qualityOverride: null,
  showHudOverride: null
};

export function App({ context }: { context: BridgeContext }) {
  const modalSurface = context.extension?.modal?.surface;
  if (modalSurface === 'forecast-modal') {
    return (
      <ScreensaverModal
        runtime={context.extension?.modal?.runtime ?? defaultSiteSettingsToRuntime(defaultSiteSettings)}
        issueKey={context.extension?.modal?.issueKey ?? null}
        projectKey={context.extension?.modal?.projectKey ?? null}
      />
    );
  }

  switch (context.extension?.type) {
    case 'jira:adminPage':
      return <AdminConfigPage />;
    case 'jira:projectSettingsPage':
      return <ProjectSettingsPage projectKey={context.extension?.project?.key ?? 'Unknown'} />;
    case 'jira:issueViewBackgroundScript':
      return <IssueBackgroundScript />;
    default:
      return (
        <div className="shell">
          <section className="panel">
            <h1>Unsupported Forge context</h1>
            <p>This resource is intended for Jira admin pages, project settings pages, and issue view background execution.</p>
          </section>
        </div>
      );
  }
}

async function openScreensaverModal({
  runtime,
  projectKey,
  issueKey
}: {
  runtime: RuntimeSettings;
  projectKey?: string | null;
  issueKey?: string | null;
}) {
  const modal = new Modal({
    resource: 'main',
    size: 'max',
    closeOnEscape: true,
    closeOnOverlayClick: false,
    title: 'A9 PMO Forecast Dashboard',
    context: {
      surface: 'forecast-modal',
      runtime,
      projectKey: projectKey ?? null,
      issueKey: issueKey ?? null
    }
  });

  await modal.open();
}

type RendererDiagnostics = {
  renderer: 'webgpu' | 'wasm-fallback';
  adapter: string;
};

function defaultSiteSettingsToRuntime(settings: SiteSettings): RuntimeSettings {
  return {
    delaySeconds: settings.defaultDelaySeconds,
    preset: settings.defaultPreset,
    quality: settings.defaultQuality,
    showHud: settings.defaultShowHud
  };
}

function AdminConfigPage() {
  const [settings, setSettings] = React.useState<SiteSettings>(defaultSiteSettings);
  const [configuredProjects, setConfiguredProjects] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState('Loading Jira admin configuration...');

  React.useEffect(() => {
    let mounted = true;
    getAdminSettings()
      .then((response) => {
        if (!mounted) {
          return;
        }
        setSettings(response.siteSettings);
        setConfiguredProjects(response.configuredProjects);
        setStatus('Ready');
      })
      .catch((error) => {
        console.error(error);
        if (mounted) {
          setStatus('Unable to load admin settings.');
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('Saving...');
    try {
      const result = await saveAdminSettings(settings);
      setSettings(result.siteSettings);
      setStatus('Saved.');
    } catch (error) {
      console.error(error);
      setStatus('Save failed.');
    }
  }

  async function launchPreview() {
    try {
      setStatus('Launching screensaver...');
      await openScreensaverModal({
        runtime: defaultSiteSettingsToRuntime(settings),
        projectKey: null,
        issueKey: null
      });
      setStatus('Ready');
    } catch (error) {
      console.error(error);
      setStatus('Launch failed.');
    }
  }

  return (
    <div className="shell">
      <section className="panel">
        <div className="kicker">Jira admin configuration</div>
        <h1>A9 PMO Screensaver</h1>
        <p className="lede">
          Configure the tenant-wide defaults that issue-view background scripts inherit before any project-level override is applied.
        </p>
        <form className="settings-form" onSubmit={onSubmit}>
          <label>
            Default idle delay in seconds
            <input
              type="number"
              min={30}
              max={3600}
              value={settings.defaultDelaySeconds}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  defaultDelaySeconds: Number.parseInt(event.target.value || '300', 10)
                }))
              }
            />
          </label>

          <label>
            Forecast mode
            <input type="text" value="Forecast" readOnly />
          </label>

          <label>
            Default quality
            <select
              value={settings.defaultQuality}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  defaultQuality: event.target.value as SiteSettings['defaultQuality']
                }))
              }
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>

          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.defaultShowHud}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  defaultShowHud: event.target.checked
                }))
              }
            />
            Show renderer HUD by default
          </label>

          <div className="actions">
            <button type="submit">Save defaults</button>
            <button type="button" className="secondary" onClick={launchPreview}>
              Launch now
            </button>
            <span className="status-inline">{status}</span>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>Enabled projects</h2>
        <p className="muted">
          Project admins explicitly opt their projects in from the project settings sidebar. The background script only arms on Jira issue view pages.
        </p>
        {configuredProjects.length ? (
          <ul className="project-list">
            {configuredProjects.map((projectKey) => (
              <li key={projectKey}>{projectKey}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No projects have enabled the screensaver yet.</p>
        )}
      </section>
    </div>
  );
}

function ProjectSettingsPage({ projectKey }: { projectKey: string }) {
  const [settings, setSettings] = React.useState<ProjectSettings>(defaultProjectSettings);
  const [effectiveSettings, setEffectiveSettings] = React.useState<RuntimeSettings>(
    defaultSiteSettingsToRuntime(defaultSiteSettings)
  );
  const [status, setStatus] = React.useState('Loading project settings...');

  React.useEffect(() => {
    let mounted = true;
    getProjectSettings()
      .then((response) => {
        if (!mounted) {
          return;
        }
        setSettings(response.projectSettings);
        setEffectiveSettings(response.effectiveSettings);
        setStatus('Ready');
      })
      .catch((error) => {
        console.error(error);
        if (mounted) {
          setStatus('Unable to load project settings.');
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('Saving...');
    try {
      const result = await saveProjectSettings(settings);
      setSettings(result.projectSettings);
      setEffectiveSettings(result.effectiveSettings);
      setStatus('Saved.');
    } catch (error) {
      console.error(error);
      setStatus('Save failed.');
    }
  }

  async function launchPreview() {
    try {
      setStatus('Launching screensaver...');
      await openScreensaverModal({
        runtime: effectiveSettings,
        projectKey,
        issueKey: null
      });
      setStatus('Ready');
    } catch (error) {
      console.error(error);
      setStatus('Launch failed.');
    }
  }

  return (
    <div className="shell">
      <section className="panel">
        <div className="kicker">Project settings</div>
        <h1>{projectKey}: A9 PMO Screensaver</h1>
        <p className="lede">
          This page is the explicit project allowlist control. If disabled, the background script ignores every issue in this project.
        </p>
        <form className="settings-form" onSubmit={onSubmit}>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  enabled: event.target.checked
                }))
              }
            />
            Enable idle screensaver for this project
          </label>

          <label>
            Delay override in seconds
            <input
              type="number"
              min={30}
              max={3600}
              placeholder={String(effectiveSettings.delaySeconds)}
              value={settings.delaySecondsOverride ?? ''}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  delaySecondsOverride: event.target.value === '' ? null : Number.parseInt(event.target.value, 10)
                }))
              }
            />
          </label>

          <label>
            Forecast mode
            <input type="text" value="Forecast" readOnly />
          </label>

          <label>
            Quality override
            <select
              value={settings.qualityOverride ?? ''}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  qualityOverride:
                    event.target.value === '' ? null : (event.target.value as ProjectSettings['qualityOverride'])
                }))
              }
            >
              <option value="">Use site default</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>

          <label>
            HUD override
            <select
              value={
                settings.showHudOverride === null ? '' : settings.showHudOverride ? 'show' : 'hide'
              }
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  showHudOverride:
                    event.target.value === ''
                      ? null
                      : event.target.value === 'show'
                }))
              }
            >
              <option value="">Use site default</option>
              <option value="show">Show HUD</option>
              <option value="hide">Hide HUD</option>
            </select>
          </label>

          <div className="actions">
            <button type="submit">Save project settings</button>
            <button type="button" className="secondary" onClick={launchPreview}>
              Launch now
            </button>
            <span className="status-inline">{status}</span>
          </div>
        </form>
      </section>

      <section className="panel panel-compact">
        <h2>Effective runtime</h2>
        <dl className="facts">
          <div><dt>Delay</dt><dd>{effectiveSettings.delaySeconds}s</dd></div>
          <div><dt>Preset</dt><dd>{effectiveSettings.preset}</dd></div>
          <div><dt>Quality</dt><dd>{effectiveSettings.quality}</dd></div>
          <div><dt>HUD</dt><dd>{effectiveSettings.showHud ? 'Shown' : 'Hidden'}</dd></div>
        </dl>
      </section>
    </div>
  );
}

function IssueBackgroundScript() {
  const [status, setStatus] = React.useState('Checking screensaver policy...');

  React.useEffect(() => {
    let disposed = false;
    let modalOpen = false;
    let timeoutId = 0;
    const listeners = ['pointermove', 'mousedown', 'keydown', 'scroll', 'touchstart'];

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      for (const eventName of listeners) {
        window.removeEventListener(eventName, resetTimer);
      }
    };

    let runtimeConfig: RuntimeConfigResponse | null = null;

    const openModal = async () => {
      if (disposed || modalOpen || !runtimeConfig || !runtimeConfig.active) {
        return;
      }

      modalOpen = true;
      setStatus(`Screensaver active for ${runtimeConfig.projectKey}.`);

      await openScreensaverModal({
        runtime: runtimeConfig.runtime,
        projectKey: runtimeConfig.projectKey,
        issueKey: runtimeConfig.issueKey
      });
      modalOpen = false;
      if (!disposed) {
        resetTimer();
      }
    };

    const resetTimer = () => {
      if (!runtimeConfig || !runtimeConfig.active || modalOpen || disposed) {
        return;
      }
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(openModal, runtimeConfig.runtime.delaySeconds * 1000);
      setStatus(`Armed for ${runtimeConfig.runtime.delaySeconds}s of inactivity.`);
    };

    getRuntimeConfig()
      .then((response) => {
        runtimeConfig = response;
        if (!response.active) {
          setStatus('Screensaver disabled for this project.');
          return;
        }

        for (const eventName of listeners) {
          window.addEventListener(eventName, resetTimer, { passive: true });
        }
        resetTimer();
      })
      .catch((error) => {
        console.error(error);
        setStatus('Unable to resolve screensaver policy.');
      });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div className="background-status">{status}</div>;
}

function ScreensaverModal({
  runtime,
  issueKey,
  projectKey
}: {
  runtime: RuntimeSettings;
  issueKey: string | null;
  projectKey: string | null;
}) {
  const title = 'Forecast Screensaver';

  return (
    <div className="modal-shell">
      <div className="modal-copy">
        <div className="kicker">Issue view idle overlay</div>
        <h1>{title}</h1>
        <p className="lede">
          Move the mouse, press escape, or close the dialog to return to Jira.
        </p>
        <div className="metadata">
          <span>Project {projectKey ?? 'Unknown'}</span>
          <span>Issue {issueKey ?? 'Unknown'}</span>
          <button type="button" className="ghost" onClick={() => view.close()}>
            Return to Jira
          </button>
        </div>
      </div>
      <ForecastDashboard runtime={runtime} />
    </div>
  );
}
