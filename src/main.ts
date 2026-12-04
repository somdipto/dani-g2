import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { HttpExecutor, HttpSource, SampleSource, SimulatedExecutor } from './adapters';
import { Controller } from './controller';
import { GlassesView, toGesture } from './glasses';
import { DemoMic, GlassesMic } from './mic';
import { encodeTiles, hudScene, renderHud, thetaFor } from './hud';
import { render } from './view';

const logEl = document.getElementById('log');
const log = (m: string) => {
  console.log(`[dani-g2] ${m}`);
  if (logEl) logEl.textContent += `${m}\n`;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot() {
  const params = new URLSearchParams(location.search);
  const backend = params.get('backend')?.replace(/\/+$/, ''); // ?backend=http://host:8787&token=...
  const token = params.get('token') ?? undefined;
  const demo = params.get('demo') === '1';
  const source = backend ? new HttpSource(backend, token) : demo ? new SampleSource() : undefined;
  const executor = backend ? new HttpExecutor(backend, token) : new SimulatedExecutor(900, ['s-3']);
  log(backend ? `backend: ${backend}` : demo ? 'demo mode: made-up SAMPLE items, simulated executor' : 'no backend set');

  const bridge = await waitForEvenAppBridge();
  const view = new GlassesView(bridge);
  const app = new Controller(
    source,
    executor,
    { get: (k) => bridge.getLocalStorage(k), set: (k, v) => bridge.setLocalStorage(k, v) },
    (p) => view.show(p),
    log,
    demo && !backend ? new DemoMic() : new GlassesMic(bridge),
  );

  // The dial is a real dial: every long-press rotates the ring so the chosen source
  // arrives at the front bracket, clockwise or anticlockwise by the shortest path.
  let theta = 0;
  let animating = 0;
  let slide = 0;
  let slideAnim = 0;
  const frame = (t: number) => encodeTiles(renderHud(hudScene(app.state, { queue: app.cursor, action: app.cursor }), t, slide));
  app.compose = () => frame(theta);
  const rotateTo = async (target: number) => {
    const delta = (((target - theta) % 360) + 540) % 360 - 180;
    if (Math.abs(delta) < 1) return;
    const run = ++animating;
    const from = theta;
    const steps = 5;
    for (let i = 1; i <= steps; i++) {
      await sleep(70);
      if (run !== animating) return; // a newer selection took over
      theta = from + delta * (i / steps) * (2 - i / steps); // ease out
      await view.show(render(app.state, { queue: app.cursor, action: app.cursor }, frame(theta)));
    }
    theta = target;
    await view.show(render(app.state, { queue: app.cursor, action: app.cursor }, frame(theta)));
  };

  bridge.onEvenHubEvent((event) => {
    const g = toGesture(event);
    if (!g) return;
    void (async () => {
      const prevCursor = app.cursor;
      await app.handleRaw(g);
      if (app.state.screen === 'queue' && app.cursor !== prevCursor) {
        // spotlight transition: the new item settles in from a few pixels up
        const run = ++slideAnim;
        for (const s of [-8, -4, 0]) {
          slide = s;
          await sleep(45);
          if (run !== slideAnim) return;
          await view.show(render(app.state, { queue: app.cursor, action: app.cursor }, frame(theta)));
        }
        slide = 0;
      }
      if (g === 'long' || g === 'up' || g === 'down') await rotateTo(thetaFor(hudScene(app.state, { queue: app.cursor, action: app.cursor }).selected));
    })().catch((e) => log(`error: ${e instanceof Error ? e.message : e}`));
  });
  await app.start();
  log('ready');
}

boot().catch((e) => log(`boot failed: ${e instanceof Error ? e.message : e}`));
