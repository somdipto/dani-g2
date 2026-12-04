import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  StartUpPageCreateResult,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import type { Input } from './store';
import type { Page } from './view';

/** Builds the SDK containers for a page. Pure, so tests can validate every screen against the SDK's own rules. */
export function containersFor(page: Page) {
  let id = 1;
  const captureOnList = !!page.list;
  const texts: TextContainerProperty[] = page.texts.map((t) => new TextContainerProperty({
    xPosition: t.x,
    yPosition: t.y,
    width: t.w,
    height: t.h,
    containerID: id++,
    containerName: t.name,
    content: t.content,
    isEventCapture: !captureOnList && t.capture ? 1 : 0,
    paddingLength: 4,
  }));
  const lists: ListContainerProperty[] = page.list
    ? [
        new ListContainerProperty({
          xPosition: page.list.x,
          yPosition: page.list.y,
          width: page.list.w,
          height: page.list.h,
          containerID: id++,
          containerName: page.list.name,
          isEventCapture: 1,
          itemContainer: new ListItemContainerProperty({
            itemCount: page.list.items.length,
            itemName: page.list.items,
            isItemSelectBorderEn: 1,
          }),
        }),
      ]
    : [];
  const images: ImageContainerProperty[] = (page.images ?? []).map(
    (img) =>
      new ImageContainerProperty({
        xPosition: img.x,
        yPosition: img.y,
        width: img.w,
        height: img.h,
        containerID: id++,
        containerName: img.name,
        // no zOrderIndex: zOrderIndex 0 makes createStartUpPageContainer fail.
      }),
  );
  const fields = {
    containerTotalNum: texts.length + lists.length + images.length,
    textObject: texts,
    listObject: lists,
    imageObject: images,
    ...(page.menu
      ? {
          menuObject: new MenuContainerProperty({
            menuItems: page.menu.map((m) => new MenuItemProperty({ itemID: m.id, itemName: m.name })),
          }),
        }
      : {}),
  };
  return fields;
}

/** Container IDs assigned to a page's images, same allocation order as containersFor. */
export function imageUpdatesFor(page: Page): ImageRawDataUpdate[] {
  const first = page.texts.length + (page.list ? 1 : 0) + 1;
  return (page.images ?? []).map(
    (img, i) => new ImageRawDataUpdate({ containerID: first + i, containerName: img.name, imageData: img.data }),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Turns a Page description into SDK containers and sends it to the glasses. */
export class GlassesView {
  private started = false;
  constructor(private bridge: EvenAppBridge) {}

  async show(page: Page): Promise<void> {
    const fields = containersFor(page);
    if (!this.started) {
      const res = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(fields));
      if (res !== StartUpPageCreateResult.success) throw new Error(`createStartUpPageContainer failed: ${res}`);
      this.started = true;
    } else {
      const ok = await this.bridge.rebuildPageContainer(new RebuildPageContainer(fields));
      if (!ok) throw new Error('rebuildPageContainer failed');
    }
    // Image containers are created empty; the pixels go over as raw data, one update
    // per container with a short gap so the bridge keeps up.
    for (const update of imageUpdatesFor(page)) {
      await this.bridge.updateImageRawData(update);
      await sleep(40);
    }
  }
}

/**
 * Maps SDK events to app input. A click can arrive with no eventType (protobuf default 0),
 * so a missing type is treated as a click.
 */
export function toInput(event: EvenHubEvent): Input | undefined {
  if (event.menuItemClickEvent) {
    const id = event.menuItemClickEvent.itemID;
    return typeof id === 'number' ? { type: 'menu', id } : undefined;
  }
  const inner = event.listEvent ?? event.textEvent ?? event.sysEvent;
  if (!inner) return undefined;
  const type = inner.eventType ?? OsEventTypeList.CLICK_EVENT;
  const index = 'currentSelectItemIndex' in inner ? (inner.currentSelectItemIndex ?? 0) : 0;
  if (type === OsEventTypeList.CLICK_EVENT) return { type: 'click', index };
  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) return { type: 'back' };
  // Press start fires once per long-press, at the hold threshold, so one press moves the notch exactly one stop.
  if (type === OsEventTypeList.LONG_PRESS_EVENT) return { type: 'cycle' };
  return undefined;
}
