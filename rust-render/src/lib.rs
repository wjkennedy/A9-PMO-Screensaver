use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn render_frame(width: usize, height: usize, time: f32, preset: u32) -> Vec<u8> {
    let mut out = vec![0u8; width * height * 4];
    let aspect = width as f32 / height as f32;

    for y in 0..height {
        for x in 0..width {
            let i = (y * width + x) * 4;
            let u = (x as f32 / width as f32) * 2.0 - 1.0;
            let v = (y as f32 / height as f32) * 2.0 - 1.0;
            let px = u * aspect;
            let py = v;

            let (r, g, b) = match preset {
                _ => tunnel(px, py, time),
            };

            out[i] = (r.clamp(0.0, 1.0) * 255.0) as u8;
            out[i + 1] = (g.clamp(0.0, 1.0) * 255.0) as u8;
            out[i + 2] = (b.clamp(0.0, 1.0) * 255.0) as u8;
            out[i + 3] = 255;
        }
    }

    out
}

fn seed_mix(time: f32) -> (f32, f32, f32) {
    let cycle = (time * 0.14).fract() * 3.0;
    let mix = cycle.fract();
    if cycle < 1.0 {
        (1.0 - mix, mix, 0.0)
    } else if cycle < 2.0 {
        (0.0, 1.0 - mix, mix)
    } else {
        (mix, 0.0, 1.0 - mix)
    }
}

fn palette(t: f32, time: f32) -> (f32, f32, f32) {
    let pulse = 0.5 + 0.5 * (6.28318 * t).cos();
    let shimmer = 0.35 + 0.65 * (0.5 + 0.5 * (6.28318 * (t * 0.5 + time * 0.02)).sin());
    let (sr, sg, sb) = seed_mix(time);
    (
        sr * (0.3 + 0.7 * pulse) + 0.08 * shimmer,
        sg * (0.3 + 0.7 * pulse) + 0.08 * (1.0 - shimmer * 0.5),
        sb * (0.3 + 0.7 * pulse) + 0.08 * (0.6 + shimmer * 0.4),
    )
}

fn tunnel(x: f32, y: f32, t: f32) -> (f32, f32, f32) {
    let r = (x * x + y * y).sqrt().max(0.001);
    let a = y.atan2(x);
    let swirl = (14.0 * a + t * 2.35 + 8.0 / r).sin();
    let ring = 0.035 / ((r - 0.42 + 0.08 * (t + a * 4.0).sin()).abs() + 0.012);
    let streak = 0.5 + 0.5 * (22.0 * r - t * 3.4 + a * 3.0).sin();
    let depth = (1.0 - r * 0.85).clamp(0.0, 1.0);
    let (pr, pg, pb) = palette(swirl * 0.18 + r * 0.5 + t * 0.04, t);
    (
        pr * (0.4 + depth * 0.8) + ring + streak * 0.08,
        pg * (0.32 + depth * 0.75) + ring * 0.92 + streak * 0.05,
        pb * (0.3 + depth * 0.7) + ring * 1.08 + streak * 0.04,
    )
}
