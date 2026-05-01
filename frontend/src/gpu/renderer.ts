import type { RuntimeSettings } from '../forge';
import type { RadiatorFrame } from '../radiator/types';
import { sceneShader } from './shaders/scene.wgsl';

type Diagnostics = {
  renderer: 'webgpu';
  adapter: string;
};

export async function startWebGpu(
  canvas: HTMLCanvasElement,
  settings: RuntimeSettings,
  getActiveFrame: () => RadiatorFrame | null,
  onDiagnostics: (d: Diagnostics) => void
) {
  const gpu = navigator.gpu;
  if (!gpu) {
    throw new Error('WebGPU unavailable');
  }

  const adapter = await gpu.requestAdapter();
  if (!adapter) {
    throw new Error('No GPU adapter available');
  }

  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new Error('Unable to acquire webgpu context');
  }

  const format = gpu.getPreferredCanvasFormat();
  const uniformBuffer = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  });

  const shaderModule = device.createShaderModule({ code: sceneShader });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module: shaderModule,
      entryPoint: 'vsMain'
    },
    fragment: {
      module: shaderModule,
      entryPoint: 'fsMain',
      targets: [{ format }]
    },
    primitive: {
      topology: 'triangle-list'
    }
  });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      {
        binding: 0,
        resource: { buffer: uniformBuffer }
      }
    ]
  });

  function sceneNumber(frame: RadiatorFrame | null) {
    switch (frame?.visual.scene) {
      case 'weather':
        return 0;
      case 'tide':
        return 1;
      case 'radar':
        return 2;
      case 'stormfront':
        return 3;
      case 'forecast':
        return 4;
      case 'alert':
        return 5;
      default:
        return 4;
    }
  }

  const resize = () => {
    const width = Math.max(640, Math.floor(canvas.clientWidth * devicePixelRatio));
    const height = Math.max(360, Math.floor(canvas.clientHeight * devicePixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.configure({
      device,
      format,
      alphaMode: 'opaque'
    });
  };

  const qualityValue = settings.quality === 'low' ? 0.6 : settings.quality === 'medium' ? 1.0 : 1.4;
  const start = performance.now();
  let rafId = 0;

  const render = () => {
    resize();
    const elapsed = (performance.now() - start) / 1000;
    const aspect = canvas.width / canvas.height;
    const uniforms = new Float32Array([elapsed, aspect, qualityValue, sceneNumber(getActiveFrame())]);
    device.queue.writeBuffer(uniformBuffer, 0, uniforms);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store'
        }
      ]
    });

    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(6, 1, 0, 0);
    pass.end();

    device.queue.submit([encoder.finish()]);
    rafId = requestAnimationFrame(render);
  };

  onDiagnostics({
    renderer: 'webgpu',
    adapter: adapter.info?.description || adapter.info?.vendor || 'Unknown adapter'
  });

  render();

  device.lost.then((info) => {
    console.warn('GPU device lost:', info.message);
    cancelAnimationFrame(rafId);
  });

  return () => cancelAnimationFrame(rafId);
}
