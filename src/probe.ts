/**
 * Stills probe: renders HUD frames (the same renderHud the app uses) as full-screen
 * bitmap tiles so they can be screenshotted from the simulator. Pick a frame with the
 * URL hash, e.g. /#rot-0. Nothing here ships in the app.
 */
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  RebuildPageContainer,
  TextContainerProperty,
  StartUpPageCreateResult,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { ActionItem } from './model';
import { initialState, reduce, type State } from './store';
import { encodeTiles, hudScene, renderHud, thetaFor, type HudScene } from './hud';
import { FONTS } from './fontdata';
import { Buf, W, H } from './hud';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function states(items: ActionItem[]): Record<string, () => { buf: Buf }> {
  const brief = (filter?: string): State => ({ ...initialState('SAMPLE DATA', items, [], true), filter });
  const detail = (filter?: string): State => {
    const b = brief(filter);
    return reduce(reduce(b, { type: 'click', index: 0 }), { type: 'click', index: 0 });
  };
  const hud = (s: State, theta?: number) => ({ buf: renderHud(hudScene(s), theta) });
  return {
    'rot-0': () => hud(brief('telegram'), thetaFor(0)),
    'rot-1': () => hud(brief('telegram'), (thetaFor(0) + thetaFor(1)) / 2),
    'rot-2': () => hud(brief('gmail'), thetaFor(1)),
    'rot-3': () => hud(brief('calendar'), thetaFor(2)),
    brief: () => hud(brief('gmail')),
    detail: () => hud(detail('gmail')),
    error: () => hud({ ...detail('drive'), screen: 'error', failure: 'Drive did not answer (timed out)' }),
    empty: () => hud(initialState('SAMPLE DATA', [], [], true)),
    type: () => {
      const b = new Buf();
      b.text('QUICKSAND SPECIMEN', 16, 8, FONTS.micro!, 150, 2);
      b.text('DANI', 16, 30, FONTS.title!, 255, 2);
      b.text('Reply to Rajarshi about the board', 16, 80, FONTS.body!, 255);
      b.text('the quick brown fox 0123456789', 16, 106, FONTS.body!, 180);
      b.text('SAMPLE DATA · 6 WAITING · GMAIL ONLY', 16, 134, FONTS.micro!, 150, 1);
      b.text('6', 16, 160, FONTS.num!, 255);
      b.text('2', 100, 160, FONTS.num!, 140);
      return { buf: b };
    },
  };
}

async function boot() {
  const name = location.hash.replace('#', '') || 'brief';
  const res = await fetch('/queue.sample.json');
  const sample = (await res.json()) as { items: ActionItem[] };
  const frame = states(sample.items)[name];
  if (!frame) throw new Error(`unknown frame ${name}`);
  const { buf } = frame();
  const tiles = encodeTiles(buf);
  const bridge = await waitForEvenAppBridge();
  const images = tiles.map(
    (_, i) =>
      new ImageContainerProperty({
        xPosition: (i % 2) * 288,
        yPosition: Math.floor(i / 2) * 144,
        width: 288,
        height: 144,
        containerID: i + 2,
        containerName: `tile${i}`,
      }),
  );
  const fields = {
    containerTotalNum: 5,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: W, height: H, containerID: 1,
        containerName: 'capture', content: '', isEventCapture: 1, paddingLength: 0,
      }),
    ],
    listObject: [],
    imageObject: images,
  };
  const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(fields));
  if (r !== StartUpPageCreateResult.success) throw new Error(`startup failed: ${r}`);
  for (let i = 0; i < tiles.length; i++) {
    await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: i + 2, containerName: `tile${i}`, imageData: tiles[i]! }));
    await sleep(50);
  }
  console.log(`[probe] frame ${name} pushed`);
}

boot().catch((e) => console.log(`[probe] failed: ${e instanceof Error ? e.message : e}`));
