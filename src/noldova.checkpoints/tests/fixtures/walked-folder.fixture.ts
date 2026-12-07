/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

export class WalkedFolder {
  public static async createAsync(t: TestContext, ...files: readonly string[]): Promise<string> {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "walker-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    for (const file of files) {
      await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
      await writeFile(path.join(folder, file), file);
    }
    return folder;
  }
}
