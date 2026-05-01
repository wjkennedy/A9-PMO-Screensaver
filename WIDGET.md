Yes. Treat the shader system as a **visual broadcast engine** with two modes:

1. **Normal forecast mode** — rotating “weather/tide/report” panels rendered from Jira/Confluence forecast frames.
2. **Alert interrupt mode** — an Emergency Broadcast System-style overlay that can seize the display, play an attention tone, and display a short operational warning.

Because this is a Forge Custom UI app, the WebGPU renderer belongs in the static frontend bundle, while report data should come through resolvers or cached forecast payloads rather than raw Jira calls from the shader layer. Forge Custom UI is designed around hosted static resources such as HTML, CSS, JavaScript, and images. 

## Conceptual architecture

```txt
ForecastFrame / AlertFrame
        |
        v
Report Scene Graph
        |
        v
Shader Data Encoder
        |
        v
WebGPU Renderer
        |
        +--> report shaders
        +--> weather shaders
        +--> tide shaders
        +--> alert shaders
        |
        v
Canvas output

AlertFrame
        |
        +--> Web Audio tone generator
        +--> Visual interrupt overlay
```

The key design move: **do not make one shader per chart**. Make a small shader runtime that renders reusable primitives: bands, bars, waves, particles, heat fields, gauges, sparklines, text planes, and alert overlays.

## Data contract

The renderer should receive a normalized frame like this:

```ts
export type RadiatorFrame = {
  frameId: string;
  generatedAt: string;
  displayForMs: number;

  theme: {
    mode: "calm" | "storm" | "night" | "alert";
    intensity: number; // 0..1
  };

  report: {
    title: string;
    subtitle?: string;
    metrics: MetricDatum[];
    series: SeriesDatum[];
    annotations: AnnotationDatum[];
  };

  visual: {
    scene: "weather" | "tide" | "radar" | "stormfront" | "spookyball" | "alert";
    shaderPreset: string;
    palette: string;
    motion: number; // 0..1
  };

  alert?: AlertFrame;
};

export type AlertFrame = {
  active: boolean;
  severity: "watch" | "warning" | "critical";
  headline: string;
  message: string;
  source: "jira" | "confluence" | "manual" | "system";
  acknowledged?: boolean;
  tone: {
    enabled: boolean;
    pattern: "attention" | "pulse" | "warble" | "silent";
    volume: number; // 0..1
    durationMs: number;
  };
};
```

The shader layer only needs numeric buffers. Text, labels, and accessible summaries can remain DOM/SVG/Canvas2D overlays unless you specifically want text in the GPU pass.

## Shader system layers

```txt
GpuDeviceManager
  owns adapter/device/context

GpuResourceRegistry
  owns pipelines, bind groups, uniform buffers, textures

SceneScheduler
  rotates normal report scenes
  can be interrupted by alert scenes

FrameEncoder
  turns report data into GPU buffers

RenderPasses
  background pass
  data visualization pass
  effects pass
  alert overlay pass
  compositing pass

AudioAlertController
  Web Audio oscillator/tone patterns
```

## Render passes

### 1. Background pass

This is where the “weather report” feeling lives.

Examples:

```txt
calm velocity outlook       slow gradient field
storm risk                  turbulent cloud/noise field
bug front                   red/orange moving pressure band
backlog tide                sinusoidal waterline
dependency radar            sweeping polar radar
release shockwave           expanding ring from origin point
```

### 2. Data visualization pass

Render actual report data as reusable GPU primitives:

```ts
type GpuGlyph =
  | { kind: "bar"; x: number; y: number; w: number; h: number; value: number }
  | { kind: "line"; pointsOffset: number; pointsLength: number }
  | { kind: "gauge"; x: number; y: number; radius: number; value: number }
  | { kind: "heatcell"; x: number; y: number; value: number }
  | { kind: "ring"; x: number; y: number; radius: number; severity: number };
```

### 3. Effects pass

This adds polish without changing data meaning:

```txt
scanlines
CRT bloom
subtle noise
wind shear
radar sweep
wave distortion
storm flicker
spookyball shader mode
```

### 4. Alert overlay pass

This should override every other visual. It should be boring, legible, and impossible to miss.

```txt
full-screen dimmer
high-contrast alert band
large headline
short message
timestamp
source
acknowledgement instruction
animated border / scanline / test-pattern bars
```

## Alert behavior

The alert system should behave like an interrupt controller.

```ts
class AlertInterruptController {
  private activeAlert?: AlertFrame;

  trigger(alert: AlertFrame) {
    this.activeAlert = alert;
    sceneScheduler.pause();
    renderer.setMode("alert");
    audio.play(alert.tone);
  }

  clear() {
    audio.stop();
    renderer.setMode("normal");
    sceneScheduler.resume();
    this.activeAlert = undefined;
  }
}
```

Alert priority:

```txt
critical > warning > watch > normal forecast
```

Critical alerts should replace the scene immediately. Watch-level alerts can appear as a lower-third ticker.

## Web Audio tone system

Browser audio usually requires a user gesture before sound can play. For a wallboard, solve this with an explicit **Enable Alert Audio** control during setup or fullscreen launch.

```ts
export class EbsTone {
  private ctx?: AudioContext;
  private nodes: OscillatorNode[] = [];

  async arm() {
    this.ctx = new AudioContext();
    await this.ctx.resume();
  }

  playAttentionTone(durationMs = 3500, volume = 0.15) {
    if (!this.ctx) return;

    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    gain.connect(ctx.destination);

    // EAS-like attention tone approximation:
    // two sine tones together. Keep it short and configurable.
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();

    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.value = 853;
    osc2.frequency.value = 960;

    osc1.connect(gain);
    osc2.connect(gain);

    const stopAt = ctx.currentTime + durationMs / 1000;
    osc1.start();
    osc2.start();
    osc1.stop(stopAt);
    osc2.stop(stopAt);

    this.nodes = [osc1, osc2];
  }

  stop() {
    for (const node of this.nodes) {
      try {
        node.stop();
      } catch {}
    }
    this.nodes = [];
  }
}
```

Also include a **silent visual-only mode** for customers who do not want tones in shared office spaces.

## WGSL alert shader sketch

This is a simple fragment shader pattern for a warning overlay: scanline pulse, center band, and severity-driven intensity.

```wgsl
struct Uniforms {
  time: f32,
  severity: f32,
  pulse: f32,
  width: f32,
  height: f32,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = vec2<f32>(pos.x / u.width, pos.y / u.height);

  let scan = 0.08 * sin((uv.y * 900.0) + (u.time * 16.0));
  let band = smoothstep(0.30, 0.33, uv.y) * (1.0 - smoothstep(0.67, 0.70, uv.y));

  let edgePulse = 0.5 + 0.5 * sin(u.time * 8.0);
  let border =
    step(uv.x, 0.025) +
    step(0.975, uv.x) +
    step(uv.y, 0.035) +
    step(0.965, uv.y);

  let intensity = clamp(0.25 + u.severity * 0.15 + edgePulse * 0.25, 0.0, 1.0);

  let base = vec3<f32>(0.02, 0.0, 0.0);
  let alert = vec3<f32>(1.0, 0.08, 0.02) * intensity;
  let color = base + alert * (band + border * 0.6 + scan);

  return vec4<f32>(color, 0.92);
}
```

For accessibility and reliability, render the actual alert text in HTML over the canvas:

```html
<div class="alert-overlay critical">
  <div class="alert-label">SPACE WEATHER ALERT</div>
  <h1>Velocity Storm Warning</h1>
  <p>Component PAYMENTS has elevated defect risk after RELEASE-42.</p>
  <small>Source: Jira forecast frame · Generated 10:42 AM</small>
</div>
```

## Report-to-shader mapping

| Report concept  | Shader metaphor   | Data inputs                                  |
| --------------- | ----------------- | -------------------------------------------- |
| WIP overload    | pressure system   | active WIP, WIP limit, aging                 |
| Sprint risk     | storm intensity   | remaining points, days left, confidence      |
| Dependency risk | radar sweep       | linked issues, project adjacency, severity   |
| Bug inflow      | storm front       | bug rate, reopened rate, affected components |
| Backlog growth  | tide level        | created/resolved delta                       |
| Release impact  | shockwave         | released version, downstream defects         |
| Blockers        | lightning strikes | blocker count, blocked age                   |
| EBS alert       | interrupt overlay | alert severity, message, tone pattern        |

## Minimal implementation plan

First build the renderer as a small package:

```txt
/static/radiator-gpu/
  gpu/
    device.ts
    buffers.ts
    pipelines.ts
    uniforms.ts
  shaders/
    weather.wgsl
    tide.wgsl
    radar.wgsl
    alert.wgsl
    composite.wgsl
  scenes/
    WeatherScene.ts
    TideScene.ts
    RadarScene.ts
    AlertScene.ts
  audio/
    EbsTone.ts
  data/
    encodeForecastFrame.ts
    encodeGlyphs.ts
```

Then expose one public API:

```ts
const radiator = await createRadiator({
  canvas,
  audioEnabled: false,
});

radiator.setFrames(forecastFrames);
radiator.start();

radiator.triggerAlert({
  active: true,
  severity: "critical",
  headline: "Velocity Storm Warning",
  message: "PAYMENTS release instability may affect checkout backlog.",
  source: "jira",
  tone: {
    enabled: true,
    pattern: "attention",
    volume: 0.15,
    durationMs: 3500,
  },
});
```

## Product rule

Normal screensaver mode should feel like **weather**.

Alert mode should feel like **civil defense**.

That distinction is important. The everyday forecast should be ambient, calm, and glanceable. The alert path should be sparse, high contrast, audible only when armed, and explainable enough that someone walking past the display understands what changed and why.

