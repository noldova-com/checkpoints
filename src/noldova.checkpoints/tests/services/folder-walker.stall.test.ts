/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { CaptureMode } from "@noldova/checkpoints.protocol";

import { FolderWalkStalledException } from "../../src/api/index.ts";
import { Resources } from "../../src/resources.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

describe("FolderWalker's idle limit", () => {
  const folderAsync = async (t: TestContext, ...files: readonly string[]): Promise<string> => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "walker-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    for (const file of files) {
      await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
      await writeFile(path.join(folder, file), file);
    }
    return folder;
  };

  const listWith = (t: TestContext, before: (folder: string) => Promise<void>): void => {
    const readdir = promises.readdir;
    const listing = t.mock.method(promises, "readdir", async (...args: Parameters<typeof readdir>) => {
      await before(path.resolve(String(args[0])));
      return await readdir(...args);
    });
    syncBuiltinESMExports();
    t.after(() => {
      listing.mock.restore();
      syncBuiltinESMExports();
    });
  };

  it("fails with the folder and the limit when an entry never answers, once the whole limit has passed", async t => {
    const folder = await folderAsync(t, "a.txt", "held/b.txt");
    const clock = new ManualClock();
    const { promise: reached, resolve: reach } = Promise.withResolvers<void>();
    listWith(t, async location => {
      if (location !== path.join(folder, "held"))
        return;
      reach();
      await new Promise<never>(() => undefined);
    });

    const walking = new FolderWalker(process.platform, clock).walkAsync(folder, CaptureMode.EveryFile, new AbortController().signal);
    await reached;
    const pending = clock.pending;
    clock.tick(Resources.walkIdleMilliseconds);

    await assert.rejects(walking, (error: unknown) => error instanceof FolderWalkStalledException && error.folder === folder &&
      error.milliseconds === Resources.walkIdleMilliseconds && error.message === `The walk of ${folder} stopped: no file or folder in it answered within 60000 ms.`);
    assert.deepEqual(pending, [Resources.walkIdleMilliseconds]);
  });

  it("starts the limit again at each entry, so a walk slower in all than the limit ends", async t => {
    const folder = await folderAsync(t, "one/a.txt", "two/b.txt", "three/c.txt");
    const clock = new ManualClock();
    listWith(t, async location => {
      if (location !== folder)
        clock.tick(Resources.walkIdleMilliseconds * 2 / 3);
      await Promise.resolve();
    });

    const result = await new FolderWalker(process.platform, clock).walkAsync(folder, CaptureMode.EveryFile, new AbortController().signal);

    assert.deepEqual(result?.entries.map(u => u.path).sort(), ["one/a.txt", "three/c.txt", "two/b.txt"]);
    assert.deepEqual(clock.pending, []);
  });
});
