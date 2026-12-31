/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { promises } from "node:fs";
import { writeFile } from "node:fs/promises";
import type { TestContext } from "node:test";

import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { FailureFixture } from "./failure.fixture.ts";

// Refuses the first removal, or the first few, of a file another program holds, which does something with it before it lets go. It takes the place of `unlink`
// for the whole process, so a test that uses it has a spec file of its own.
export class HeldRemoval {
  private count: number = 0;

  public get tries(): number {
    return this.count;
  }

  public static start(t: TestContext, isHeld: (location: string) => boolean, meanwhile: (location: string) => Promise<void>, refusals: number = 1): HeldRemoval {
    const { unlink } = promises;
    const held = new HeldRemoval();
    t.mock.method(promises, "unlink", async (...args: Parameters<typeof unlink>): Promise<void> => {
      const location = String(args[0]);
      if (isHeld(location) && held.count++ < refusals) {
        await meanwhile(location);
        throw new FailureFixture("EBUSY: resource busy or locked", "EBUSY");
      }
      await unlink(...args);
    });
    return held;
  }

  // Fails the restore once its files are in place, so it rolls back.
  public static failOncePlaced(t: TestContext): void {
    t.mock.method(RestoreApplier, "flushAsync").mock.mockImplementationOnce(async () => await Promise.reject(new FailureFixture("EIO: i/o error", "EIO")));
  }

  public static async saveAsync(location: string): Promise<void> {
    await writeFile(location, "saved meanwhile");
  }

  public static async replaceAsync(location: string, content: string = "saved meanwhile"): Promise<void> {
    await writeFile(`${location}.new`, content);
    await promises.rename(`${location}.new`, location);
  }
}
