// Replays demo/flow.json through the app's controller and renders every screen with the app's own HUD renderer
// (src/hud.ts), including the ring turning between sources and the counts stepping up. Writes raw 576x288
// intensity frames and a manifest for scripts/make-video.py. Run: npx tsx scripts/render-frames.ts /tmp/fr
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Controller } from '../src/controller';
import { HttpExecutor, HttpSource, SimulatedExecutor } from '../src/adapters';
import { spawn } from 'node:child_process';
import { DemoMic } from '../src/mic';
import { hudScene, renderHud, thetaFor, type HudScene } from '../src/hud';

const out = process.argv[2] ?? '/tmp/fr';
mkdirSync(out, { recursive: true });
const flow = JSON.parse(readFileSync('demo/flow.json', 'utf8')) as { name: string; caption: string; actions: string[] }[];
const sample = JSON.parse(readFileSync('public/queue.sample.json', 'utf8'));
const mem = new Map<string, string>();
const app = new Controller(
  { load: async () => ({ label: 'SAMPLE DATA', items: sample.items, voice: true }) },
  new SimulatedExecutor(0, ['s-3']),
  { get: async (k) => mem.get(k) ?? '', set: async (k, v) => void mem.set(k, v) },
  () => {},
  () => {},
  new DemoMic(),
);
await app.start();

const manifest: { f: string; step: string; role: 'anim' | 'final' | 'intro' }[] = [];
let n = 0;
const emit = (sc: HudScene, theta: number, step: string, role: 'anim' | 'final' | 'intro') => {
  const f = `${out}/f${String(n++).padStart(4, '0')}.bin`;
  writeFileSync(f, renderHud(sc, theta).data);
  manifest.push({ f, step, role });
};
const scene = () => hudScene(app.state, { queue: app.cursor, action: app.cursor });
const ease = (i: number, steps: number) => (i / steps) * (2 - i / steps);
const turn = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360 - 180);

// Intro: the ring turns through Telegram, Gmail, Calendar, Drive while each count steps up from 0 and the header total steps with it.
{
  const sc0 = scene();
  const finals = sc0.perSource;
  let theta = 0;
  let total = 0;
  const shown = [0, 0, 0, 0];
  const mk = (sel: number): HudScene => ({ ...sc0, selected: sel, perSource: [...shown], header: `SAMPLE DATA · ${total} WAITING` });
  for (let k = 0; k < 4; k++) {
    const target = turn(theta, thetaFor(k));
    for (let i = 1; i <= 8; i++) emit(mk(k), theta + (target - theta) * ease(i, 8), 'intro', 'intro');
    theta = target;
    for (let c = 1; c <= finals[k]!; c++) {
      shown[k] = c;
      total += 1;
      for (let r = 0; r < 6; r++) emit(mk(k), theta, 'intro', 'intro');
    }
    for (let r = 0; r < 8; r++) emit(mk(k), theta, 'intro', 'intro');
  }
  const back = turn(theta, 0);
  for (let i = 1; i <= 8; i++) emit({ ...sc0, selected: -1 }, theta + (back - theta) * ease(i, 8), 'intro', 'intro');
}

let theta = 0;
for (const step of flow) {
  for (const action of step.actions) {
    const before = scene();
    if (action === 'click') await app.handleRaw('click');
    else if (action === 'double_click') await app.handleRaw('double');
    else if (action === 'long_press') await app.handleRaw('long');
    else if (action === 'down') await app.handleRaw('down');
    else if (action === 'up') await app.handleRaw('up');
    const after = scene();
    const want = after.selected < 0 ? 0 : thetaFor(after.selected);
    if (after.dial && before.dial && Math.abs((((want - theta) % 360) + 540) % 360 - 180) >= 1) {
      const target = turn(theta, want);
      for (let i = 1; i <= 8; i++) emit(after, theta + (target - theta) * ease(i, 8), step.name, 'anim');
      theta = target;
    } else theta = want;
  }
  emit(scene(), theta, step.name, 'final');
}

// Desktop link: the real reference backend (server/) with a token, read by the app's own HttpSource/HttpExecutor.
// Items are two test items posted by hand; approve only records (no handler set).
{
  const PORT = 8799;
  const base = `http://127.0.0.1:${PORT}`;
  const TOKEN = 'video-test-token';
  const srv = spawn('node', ['server/index.mjs'], { env: { ...process.env, PORT: String(PORT), DANI_TOKEN: TOKEN, DANI_DATA: `${out}/lan-data.json` }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  await fetch(`${base}/queue`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ items: [
      { id: 'lan-1', title: 'Reply: standup (test)', from: 'LAN test', context: 'Notes for today?', draft: 'Notes are in the doc.', app: 'gmail' },
      { id: 'lan-2', title: 'Share file (test)', from: 'LAN test', draft: 'Share the roadmap with the team.', app: 'drive' },
    ] }),
  });
  const mk = (token: string) =>
    new Controller(new HttpSource(base, token), new HttpExecutor(base, token), { get: async () => '', set: async () => {} }, () => {}, () => {}, new DemoMic());
  const live = mk(TOKEN);
  await live.start();
  const sc = () => hudScene(live.state, { queue: live.cursor, action: live.cursor });
  const shot = (name: string, c: Controller = live) => emit(hudScene(c.state, { queue: c.cursor, action: c.cursor }), 0, name, 'final');
  shot('lan-brief');
  await live.handleRaw('click'); shot('lan-queue');
  await live.handleRaw('click'); shot('lan-detail');
  await live.handleRaw('click'); shot('lan-recorded');
  const bad = mk('wrong-token');
  await bad.start(); shot('lan-token', bad);
  srv.kill();
  await new Promise((r) => setTimeout(r, 500));
  const down = mk(TOKEN);
  await down.start(); shot('lan-down', down);
  void sc;
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest));
console.log(`frames ${n}`);
