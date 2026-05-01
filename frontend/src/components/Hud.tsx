import type { RuntimeSettings } from '../forge';

export function Hud({
  renderer,
  adapter,
  fps,
  settings
}: {
  renderer: string;
  adapter: string;
  fps: number;
  settings: RuntimeSettings;
}) {
  return (
    <div className="hud">
      <div><strong>Renderer</strong> {renderer}</div>
      <div><strong>Adapter</strong> {adapter}</div>
      <div><strong>FPS</strong> {fps.toFixed(1)}</div>
      <div><strong>Preset</strong> {settings.preset}</div>
      <div><strong>Quality</strong> {settings.quality}</div>
      <div><strong>Idle</strong> {settings.delaySeconds}s</div>
    </div>
  );
}
