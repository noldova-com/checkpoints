/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FolderQueue } from "../../src/services/folder-queue.ts";

describe("FolderQueue", { concurrency: true }, () => {
  const uncancelled: AbortSignal = new AbortController().signal;

  it("runs one folder's operations one at a time, in the order they arrive", async () => {
    const queue = new FolderQueue();
    const order: string[] = [];
    const { promise: held, resolve: release } = Promise.withResolvers<void>();

    const first = queue.runAsync("a", async () => {
      order.push("first started");
      await held;
      order.push("first ended");
      return 1;
    }, uncancelled);
    const second = queue.runAsync("a", async () => {
      order.push("second started");
      return 2;
    }, uncancelled);
    await Promise.resolve();
    release();

    assert.deepEqual(await Promise.all([first, second]), [1, 2]);
    assert.deepEqual(order, ["first started", "first ended", "second started"]);
  });

  it("runs operations on different folders side by side", async () => {
    const queue = new FolderQueue();
    const { promise: held, resolve: release } = Promise.withResolvers<void>();

    const first = queue.runAsync("a", async () => await held, uncancelled);
    const other = await queue.runAsync("b", async () => "b ran", uncancelled);
    release();
    await first;

    assert.equal(other, "b ran");
  });

  it("runs the next operation after one that failed, and gives the failure to its caller", async () => {
    const queue = new FolderQueue();

    const failed = queue.runAsync("a", async () => {
      throw new Error("broken");
    }, uncancelled);
    const next = queue.runAsync("a", async () => "ran", uncancelled);

    await assert.rejects(failed, /broken/);
    assert.equal(await next, "ran");
    assert.equal(await queue.runAsync("a", async () => "again", uncancelled), "again");
  });

  it("never runs an operation cancelled while it waits, gives the cancel to its caller, and runs the next one in its turn", async () => {
    const queue = new FolderQueue();
    const order: string[] = [];
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const cancel = new AbortController();

    const first = queue.runAsync("a", async () => {
      await held;
      order.push("first");
    }, uncancelled);
    const cancelled = queue.runAsync("a", async () => {
      order.push("cancelled");
    }, cancel.signal);
    const next = queue.runAsync("a", async () => {
      order.push("next");
    }, uncancelled);
    cancel.abort(new Error("cancelled by its caller"));
    release();

    await assert.rejects(cancelled, /cancelled by its caller/);
    await Promise.all([first, next]);
    assert.deepEqual(order, ["first", "next"]);
    assert.equal(await queue.runAsync("a", async () => "again", uncancelled), "again");
  });

  it("gives the cancel to an operation's caller as soon as it is cancelled while it waits, and still runs the next one only after the one before", async () => {
    const queue = new FolderQueue();
    const order: string[] = [];
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const cancel = new AbortController();

    const first = queue.runAsync("a", async () => {
      await held;
      order.push("first");
    }, uncancelled);
    const cancelled = queue.runAsync("a", async () => {
      order.push("cancelled");
    }, cancel.signal);
    const next = queue.runAsync("a", async () => {
      order.push("next");
    }, uncancelled);
    cancel.abort(new Error("cancelled by its caller"));
    await assert.rejects(cancelled, /cancelled by its caller/);
    const whileHeld = [...order];
    release();
    await Promise.all([first, next]);

    assert.deepEqual([whileHeld, order], [[], ["first", "next"]]);
  });

  it("gives the cancel at once to an operation whose signal aborted before it was queued, without running it", async () => {
    const queue = new FolderQueue();
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const cancel = new AbortController();
    cancel.abort(new Error("cancelled before"));
    let ran = false;

    const first = queue.runAsync("a", async () => await held, uncancelled);
    await assert.rejects(queue.runAsync("a", async () => {
      ran = true;
    }, cancel.signal), /cancelled before/);
    release();
    await first;

    assert.equal(ran, false);
  });

  it("leaves an operation's caller waiting for it when its cancel comes once it runs", async () => {
    const queue = new FolderQueue();
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const { promise: running, resolve: run } = Promise.withResolvers<void>();
    const cancel = new AbortController();
    let settled = false;

    const operation = queue.runAsync("a", async () => {
      run();
      await held;
      return "ended";
    }, cancel.signal).finally(() => {
      settled = true;
    });
    await running;
    cancel.abort(new Error("cancelled while it runs"));
    await Promise.resolve();
    const before = settled;
    release();

    assert.deepEqual([before, await operation], [false, "ended"]);
  });

  it("runs the operations that share a folder side by side, and one that runs alone after them and before the ones that come later", async () => {
    const queue = new FolderQueue();
    const order: string[] = [];
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const { promise: bothRun, resolve: ran } = Promise.withResolvers<void>();

    const first = queue.shareAsync("a", async () => {
      order.push("first");
      await held;
    }, uncancelled);
    const second = queue.shareAsync("a", async () => {
      order.push("second");
      ran();
      await held;
    }, uncancelled);
    const alone = queue.runAsync("a", async () => {
      order.push("alone started");
      await Promise.resolve();
      order.push("alone ended");
    }, uncancelled);
    const later = queue.shareAsync("a", async () => {
      order.push("later");
    }, uncancelled);
    await bothRun;
    const whileShared = [...order];
    release();
    await Promise.all([first, second, alone, later]);

    assert.deepEqual([whileShared, order], [["first", "second"], ["first", "second", "alone started", "alone ended", "later"]]);
    assert.equal(await queue.runAsync("a", async () => "again", uncancelled), "again");
  });

  it("runs one alone only after every operation that shares the folder, also when some ended before", async () => {
    const queue = new FolderQueue();
    const order: string[] = [];
    const { promise: held, resolve: release } = Promise.withResolvers<void>();

    const long = queue.shareAsync("a", async () => {
      await held;
      order.push("held");
    }, uncancelled);
    await queue.shareAsync("a", async () => {
      order.push("short");
    }, uncancelled);
    const alone = queue.runAsync("a", async () => {
      order.push("alone");
    }, uncancelled);
    release();
    await Promise.all([long, alone]);

    assert.deepEqual(order, ["short", "held", "alone"]);
  });
});
