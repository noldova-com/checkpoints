/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// Takes items from a list, removing them, in an order spread over the whole of it, the same each time for the same list.
export class SpreadQueue<T> {
  private readonly items: T[];
  private taken: number = 0;

  public constructor(items: T[]) {
    this.items = items;
  }

  public take(): T | undefined {
    const last = this.items.pop();
    if (Object.isUndefined(last) || this.items.length === 0)
      return last;
    const at = (Math.imul(++this.taken, Resources.spreadStep) >>> 0) % (this.items.length + 1);
    if (at === this.items.length)
      return last;
    const item = this.items[at];
    this.items[at] = last;
    return item;
  }
}
