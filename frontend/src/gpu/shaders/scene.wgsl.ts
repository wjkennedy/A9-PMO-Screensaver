export const sceneShader = /* wgsl */ `
struct Uniforms {
  time: f32,
  aspect: f32,
  quality: f32,
  scene: f32,
};

@group(0) @binding(0)
var<uniform> uniforms: Uniforms;

fn sceneCode() -> u32 {
  return u32(clamp(round(uniforms.scene), 0.0, 5.0));
}

fn skyGradient(uv: vec2<f32>, t: f32, warm: f32, depth: f32) -> vec3<f32> {
  let horizon = smoothstep(-0.2, 0.8, uv.y);
  let blue = mix(vec3<f32>(0.03, 0.08, 0.14), vec3<f32>(0.04, 0.12, 0.2), depth);
  let teal = mix(vec3<f32>(0.04, 0.18, 0.2), vec3<f32>(0.07, 0.24, 0.28), depth);
  let amber = vec3<f32>(0.18, 0.12, 0.05) * warm;
  let pulse = 0.08 * sin(t * 0.24 + uv.x * 1.6) + 0.05 * cos(t * 0.19 + uv.y * 2.4);
  return mix(blue, teal, horizon) + amber * (1.0 - horizon) * (0.5 + pulse);
}

fn cloudField(uv: vec2<f32>, t: f32, density: f32, speed: f32) -> f32 {
  let drift = uv.x * (5.5 + density * 2.2) + sin(uv.y * 3.0 + t * speed) * 0.9 + t * 0.2;
  return 0.5 + 0.5 * sin(drift) * cos(uv.y * (2.6 + density) - t * 0.18);
}

fn tideLine(uv: vec2<f32>, t: f32, ridgeY: f32, amplitude: f32) -> f32 {
  let wave = sin(uv.x * 8.0 + t * 1.3) * amplitude;
  let ridge = ridgeY + wave + 0.03 * sin(t * 0.75 + uv.x * 2.2);
  return smoothstep(ridge, ridge + 0.018, uv.y);
}

fn radarSweep(uv: vec2<f32>, t: f32, sweepRate: f32, centerY: f32) -> f32 {
  let p = vec2<f32>(uv.x * uniforms.aspect, uv.y - centerY);
  let r = length(p);
  let angle = atan2(p.y, p.x);
  let sweep = 0.5 + 0.5 * cos(angle - t * sweepRate);
  return smoothstep(0.54, 0.99, sweep) * smoothstep(0.06, 0.48, 1.0 - abs(r - 0.35));
}

fn forecastScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let sky = skyGradient(uv, t, 0.4, 0.6);
  let clouds = cloudField(uv, t, 0.2, 0.18);
  let tide = tideLine(uv, t, 0.18, 0.03);
  var color = sky;
  color += vec3<f32>(0.10, 0.12, 0.10) * clouds * (1.0 - smoothstep(-0.05, 0.55, uv.y));
  color += vec3<f32>(0.02, 0.12, 0.18) * (1.0 - tide) * smoothstep(-0.45, 0.12, uv.y);
  return color;
}

fn dailyScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let sky = skyGradient(uv, t, 0.55, 0.82);
  let clouds = cloudField(uv, t, 0.1, 0.14);
  let bands = 0.5 + 0.5 * sin(uv.x * 4.0 + t * 0.35);
  var color = sky;
  color += vec3<f32>(0.08, 0.10, 0.12) * clouds * (1.0 - smoothstep(-0.1, 0.55, uv.y));
  color += vec3<f32>(0.12, 0.16, 0.20) * bands * smoothstep(-0.35, 0.0, uv.y);
  return color;
}

fn fiveDayScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let sky = skyGradient(uv, t, 0.35, 0.72);
  let clouds = cloudField(uv, t, 0.45, 0.22);
  let tide = tideLine(uv, t, 0.16, 0.045);
  let contour = 0.5 + 0.5 * sin(uv.x * 11.0 + uv.y * 4.0 + t * 0.7);
  var color = sky;
  color += vec3<f32>(0.12, 0.14, 0.11) * clouds * (1.0 - smoothstep(0.0, 0.62, uv.y));
  color += vec3<f32>(0.02, 0.18, 0.22) * contour * smoothstep(-0.45, 0.18, uv.y);
  color += vec3<f32>(0.0, 0.1, 0.16) * (1.0 - tide) * smoothstep(-0.5, 0.12, uv.y);
  return color;
}

fn extendedScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let sky = skyGradient(uv, t, 0.22, 0.45);
  let radar = radarSweep(uv, t, 1.55, 0.08);
  let clouds = cloudField(uv, t, 0.8, 0.3);
  let storm = 0.5 + 0.5 * sin(uv.x * 14.0 - t * 1.2) * cos(uv.y * 9.5 + t * 0.9);
  var color = sky;
  color += vec3<f32>(0.16, 0.09, 0.08) * clouds * (1.0 - smoothstep(-0.08, 0.58, uv.y));
  color += vec3<f32>(0.2, 0.65, 0.95) * radar * 0.55;
  color += vec3<f32>(0.06, 0.08, 0.12) * storm * smoothstep(-0.5, 0.18, uv.y);
  return color;
}

fn stormfrontScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let sky = skyGradient(uv, t, 0.12, 0.2);
  let radar = radarSweep(uv, t, 1.9, 0.1);
  let bolts = step(0.95, fract(sin(dot(uv * vec2<f32>(52.0, 91.0), vec2<f32>(12.9898, 78.233))) * 43758.5453 + t * 0.5));
  let clouds = cloudField(uv, t, 1.1, 0.34);
  var color = sky;
  color += vec3<f32>(0.12, 0.05, 0.04) * clouds * (1.0 - smoothstep(-0.12, 0.52, uv.y));
  color += vec3<f32>(0.25, 0.62, 0.92) * radar * 0.35;
  color += vec3<f32>(0.75, 0.72, 0.8) * bolts * smoothstep(0.05, 0.35, uv.y);
  return color;
}

fn alertScene(uv: vec2<f32>, t: f32) -> vec3<f32> {
  let pulse = 0.5 + 0.5 * sin(t * 4.0 + uv.x * 18.0 + uv.y * 12.0);
  let stripe = 0.5 + 0.5 * sin(uv.x * 28.0 + t * 5.0);
  var color = vec3<f32>(0.18, 0.02, 0.02) + vec3<f32>(0.2, 0.02, 0.01) * pulse;
  color += vec3<f32>(0.9, 0.16, 0.08) * stripe * smoothstep(-0.55, 0.5, uv.y);
  return color;
}

@vertex
fn vsMain(@builtin(vertex_index) vertexIndex : u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0)
  );
  return vec4<f32>(pos[vertexIndex], 0.0, 1.0);
}

@fragment
fn fsMain(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
  let res = vec2<f32>(1280.0 * uniforms.aspect, 1280.0);
  let uv = (fragCoord.xy / res) * 2.0 - vec2<f32>(1.0, 1.0);
  let t = uniforms.time * (0.5 + uniforms.quality * 0.4);
  let scene = sceneCode();
  var color = forecastScene(uv, t);
  if (scene == 0u) {
    color = dailyScene(uv, t);
  } else if (scene == 1u) {
    color = fiveDayScene(uv, t);
  } else if (scene == 2u) {
    color = extendedScene(uv, t);
  } else if (scene == 3u) {
    color = stormfrontScene(uv, t);
  } else if (scene == 4u) {
    color = forecastScene(uv, t);
  } else {
    color = alertScene(uv, t);
  }
  color = pow(clamp(color, vec3<f32>(0.0), vec3<f32>(1.4)), vec3<f32>(0.92));
  return vec4<f32>(color, 1.0);
}
`;
