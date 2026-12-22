import type { CDPSession } from '@playwright/test';

export interface Point { x: number; y: number }

/** Real touches, several fingers at once. */
export class Fingers {
  constructor(private readonly cdp: CDPSession) {}
  send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) {
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((q, id) => ({ ...q, id })) });
  }
  /** Lifts one finger by its place in the list, the others stay down. */
  lift(id: number, at: Point) {
    return this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...at, id }] });
  }
  async drag(from: Point, to: Point, steps = 8) {
    await this.send('touchStart', [from]);
    for (let i = 1; i <= steps; i++) await this.send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await this.send('touchEnd', []);
  }
}
