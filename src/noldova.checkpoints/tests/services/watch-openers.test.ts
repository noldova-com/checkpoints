/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { FolderStore } from "../../src/models/folder-store.ts";
import { GitLimits } from "../../src/models/git-limits.ts";
import { Resources } from "../../src/resources.ts";
import { Clock } from "../../src/services/clock.ts";
import { GitBuildLocator } from "../../src/services/git-build.locator.ts";
import { GitRunner } from "../../src/services/git-runner.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

describe("WatchOpeners", { concurrency: true }, () => {
  it("reads the folder's file system before it opens the daemon's endpoint, so a folder it can't read opens nothing and starts no daemon", async t => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "watch-openers-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    const context = new CheckpointsContext(t, root);
    const git = new GitRunner(context, await new GitBuildLocator(import.meta.dirname).locateAsync(process.platform, process.arch),
      new GitLimits(60_000, 60_000, 600_000, 10_000), new ManualClock());
    const folder = path.join(root, "gone");

    await assert.rejects(WatchOpeners.forPlatform(process.platform, Clock.system)(git, new FolderStore(root, "project-1"), folder, () => undefined, () => undefined, Resources.neverCancelled),
      { code: "ENOENT", path: folder });
    assert.deepEqual(context.requests, []);
  });
});
