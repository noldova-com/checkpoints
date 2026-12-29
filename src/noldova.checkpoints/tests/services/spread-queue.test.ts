/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { SpreadQueue } from "../../src/services/spread-queue.ts";

const takeAll = (count: number): readonly number[] => {
  const items = Array.from({ length: count }, (_, index) => index);
  const queue = new SpreadQueue(items);
  const taken: number[] = [];
  for (let item = queue.take(); !Object.isUndefined(item); item = queue.take())
    taken.push(item);
  assert.deepEqual(items, []);
  return taken;
};

describe("SpreadQueue", { concurrency: true }, () => {
  it("takes each item once, and none from an empty list", () => {
    for (const count of [0, 1, 2, 3, 1000])
      assert.deepEqual([...takeAll(count)].sort((t, u) => t - u), Array.from({ length: count }, (_, index) => index));
  });

  it("takes early some of every part of the list, in the same order each time", () => {
    const first = takeAll(10_000).slice(0, 200);

    const tenths = first.map(t => Math.floor(t / 1000));

    assert.equal(Array.from({ length: 10 }, (_, tenth) => tenths.filter(t => t === tenth).length).every(t => t >= 10 && t <= 30), true, JSON.stringify(tenths));
    assert.deepEqual(takeAll(10_000).slice(0, 200), first);
  });
});
