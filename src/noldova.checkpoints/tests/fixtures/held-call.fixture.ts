/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { promises } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import type { TestContext } from "node:test";

// Holds one file system call on one path forever, as a hung network drive does, until it's released, which lets the later
// calls through; a call already held stays held. The call is mocked for the whole process, so a test that holds one runs
// with no other test beside it.
export class HeldCallFixture {
  private readonly release: () => void;

  public readonly held: Promise<void>;

  private constructor(t: TestContext, held: Promise<void>, restore: () => void) {
    let isReleased = false;
    this.held = held;
    this.release = () => {
      if (isReleased)
        return;
      isReleased = true;
      restore();
      syncBuiltinESMExports();
    };
    syncBuiltinESMExports();
    t.after(() => this.release());
  }

  // Holds the open of a file after the given number of opens of it that answer.
  public static open(t: TestContext, location: string, answered: number = 0): HeldCallFixture {
    const open = promises.open;
    const { promise, resolve } = Promise.withResolvers<void>();
    let opens = 0;
    const holding = t.mock.method(promises, "open", async (...args: Parameters<typeof open>) => {
      if (path.resolve(String(args[0])) === location && ++opens > answered)
        await HeldCallFixture.holdAsync(resolve);
      return await open(...args);
    });
    return new HeldCallFixture(t, promise, () => holding.mock.restore());
  }

  // Holds the stat of a folder.
  public static stat(t: TestContext, location: string): HeldCallFixture {
    const stat = promises.stat;
    const { promise, resolve } = Promise.withResolvers<void>();
    const holding = t.mock.method(promises, "stat", async (...args: Parameters<typeof stat>) => {
      if (path.resolve(String(args[0])) === location)
        await HeldCallFixture.holdAsync(resolve);
      return await stat(...args);
    });
    return new HeldCallFixture(t, promise, () => holding.mock.restore());
  }

  // Holds what the system tells about a folder's file system.
  public static statfs(t: TestContext, location: string): HeldCallFixture {
    const statfs = promises.statfs;
    const { promise, resolve } = Promise.withResolvers<void>();
    const holding = t.mock.method(promises, "statfs", async (...args: Parameters<typeof statfs>) => {
      if (path.resolve(String(args[0])) === location)
        await HeldCallFixture.holdAsync(resolve);
      return await statfs(...args);
    });
    return new HeldCallFixture(t, promise, () => holding.mock.restore());
  }

  private static async holdAsync(held: () => void): Promise<void> {
    held();
    await new Promise<never>(() => undefined);
  }

  public letGo(): void {
    this.release();
  }
}
