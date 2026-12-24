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

import { FolderWalkStalledException } from "../../src/api/index.ts";
import { FolderStore } from "../../src/models/folder-store.ts";
import { GitLimits } from "../../src/models/git-limits.ts";
import { Resources } from "../../src/resources.ts";
import { GitBuildLocator } from "../../src/services/git-build.locator.ts";
import { GitRunner } from "../../src/services/git-runner.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { HeldCallFixture } from "../fixtures/held-call.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

describe("WatchOpeners' idle limit", () => {
  it("fails with the folder and the limit when the folder's file system never answers, and starts no daemon", async t => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "watch-openers-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    const context = new CheckpointsContext(t, root);
    const clock = new ManualClock();
    const git = new GitRunner(context, await new GitBuildLocator(import.meta.dirname).locateAsync(process.platform, process.arch),
      new GitLimits(60_000, 60_000, 600_000, 10_000), clock);
    const call = HeldCallFixture.statfs(t, root);

    const opening = WatchOpeners.forPlatform(process.platform, clock)(git, new FolderStore(root, "project-1"), root, () => undefined, () => undefined, Resources.neverCancelled);
    await Promise.race([call.held, opening]);
    clock.tick(Resources.walkIdleMilliseconds);

    await assert.rejects(opening, new FolderWalkStalledException(root, Resources.walkIdleMilliseconds));
    assert.deepEqual(context.requests, []);
  });
});
