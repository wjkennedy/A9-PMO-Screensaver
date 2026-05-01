type Diagnostics = {
  renderer: 'wasm-fallback';
  adapter: string;
};

export async function startFallback(
  canvas: HTMLCanvasElement,
  getActiveFrame: () => { visual?: { scene?: string } } | null,
  onDiagnostics: (d: Diagnostics) => void
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2d context');
  }

  onDiagnostics({
    renderer: 'wasm-fallback',
    adapter: 'CPU raster via Canvas 2D'
  });

  const resize = () => {
    const width = Math.max(640, Math.floor(canvas.clientWidth * devicePixelRatio));
    const height = Math.max(360, Math.floor(canvas.clientHeight * devicePixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  };

  const start = performance.now();
  let rafId = 0;

  const frame = () => {
    resize();
    const elapsed = (performance.now() - start) / 1000;
    const width = canvas.width;
    const height = canvas.height;
    const scene = getActiveFrame()?.visual?.scene ?? 'forecast';
    const image = ctx.createImageData(width, height);
    const pixels = image.data;

    const sceneHue =
      scene === 'weather' ? 190 : scene === 'tide' ? 175 : scene === 'radar' ? 210 : scene === 'stormfront' ? 28 : scene === 'alert' ? 4 : 200;
    const scenePulse = scene === 'tide' ? 0.7 : scene === 'radar' ? 1.2 : scene === 'stormfront' ? 1.6 : scene === 'alert' ? 2.0 : 0.9;
    const sceneContrast = scene === 'weather' ? 0.55 : scene === 'tide' ? 0.7 : scene === 'radar' ? 0.85 : scene === 'stormfront' ? 1.0 : scene === 'alert' ? 1.1 : 0.6;

    for (let y = 0; y < height; y += 1) {
      const ny = y / height;
      for (let x = 0; x < width; x += 1) {
        const nx = x / width;
        const sway = Math.sin(nx * 8.0 + elapsed * scenePulse) * 0.5 + Math.cos(ny * 5.5 - elapsed * 0.22) * 0.5;
        const cloud = Math.max(0, Math.sin(nx * 5.0 + elapsed * 0.6) * Math.cos(ny * 4.0 - elapsed * 0.4));
        const tide = Math.max(0, 1.0 - Math.abs(ny - (0.64 + 0.03 * Math.sin(elapsed * 0.7 + nx * 2.0))) * 8.0);
        const radar = Math.max(0, Math.sin(Math.atan2(ny - 0.55, nx - 0.5) - elapsed * 0.7) * 0.5 + 0.5);
        const storm = Math.max(0, Math.sin(nx * 14.0 - elapsed * 1.1) * Math.cos(ny * 10.0 + elapsed * 0.8));
        const alertPulse = scene === 'alert' ? Math.max(0, Math.sin(elapsed * 4.0 + nx * 18.0 + ny * 12.0)) : 0;

        const r = Math.round(
          12 +
            cloud * 72 * sceneContrast +
            radar * 36 * sceneContrast +
            tide * 24 +
            storm * (scene === 'stormfront' ? 92 : 18) +
            alertPulse * (scene === 'alert' ? 144 : 0) +
            sway * 14 +
            (sceneHue / 12)
        );
        const g = Math.round(
          28 +
            cloud * 98 * sceneContrast +
            tide * 88 * (scene === 'tide' ? 1.1 : 0.8) +
            radar * 58 +
            storm * (scene === 'stormfront' ? 64 : 14) +
            alertPulse * (scene === 'alert' ? 92 : 0) +
            sway * 18
        );
        const b = Math.round(
          46 +
            cloud * 128 * sceneContrast +
            tide * 124 * (scene === 'tide' ? 1.2 : 0.9) +
            radar * 92 +
            storm * (scene === 'stormfront' ? 22 : 6) +
            alertPulse * (scene === 'alert' ? 36 : 0) +
            sway * 24
        );
        const idx = (y * width + x) * 4;
        pixels[idx] = Math.min(255, r);
        pixels[idx + 1] = Math.min(255, g);
        pixels[idx + 2] = Math.min(255, b);
        pixels[idx + 3] = 255;
      }
    }

    ctx.putImageData(image, 0, 0);
    rafId = requestAnimationFrame(frame);
  };

  frame();

  return () => cancelAnimationFrame(rafId);
}
