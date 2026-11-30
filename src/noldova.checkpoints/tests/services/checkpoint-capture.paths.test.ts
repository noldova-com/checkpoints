/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { RestoreAction, RestoreOutcome, type Checkpoint } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";

describe("A capture limited to paths", { concurrency: true }, () => {
  const contentOf = async (harness: CheckpointsHarness, relativePath: string): Promise<string | null> =>
    await readFile(path.join(harness.folder, ...relativePath.split("/")), "utf8").catch((error: unknown) => {
      if (!FailureFixture.hasCode(error, "ENOENT"))
        throw error;
      return null;
    });
  const capturedAsync = async (harness: CheckpointsHarness, paths: readonly string[]): Promise<Checkpoint> => {
    const result = await harness.captureAsync("Before discard", null, paths);
    if (Object.isNull(result.checkpoint))
      throw new Error(`The capture gave ${result.outcome.value}.`);
    return result.checkpoint;
  };

  it("keeps the given paths as they are now, an absent one as absent, and every other path as the last checkpoint had it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    await harness.writeAsync("d.txt", "delta");
    await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("src/b.txt", "beta 2");
    await rm(path.join(harness.folder, "d.txt"));
    await harness.writeAsync("e.txt", "epsilon");

    const checkpoint = await capturedAsync(harness, ["src", "d.txt", "f.txt"]);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/src/b.txt", "files/src/c.txt"]);
    assert.deepEqual([(await harness.contentAsync(checkpoint, "files/a.txt")).toString(), (await harness.contentAsync(checkpoint, "files/src/b.txt")).toString()],
      ["alpha", "beta 2"]);
    assert.deepEqual(JSON.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString())["paths"], ["src", "d.txt", "f.txt"]);
  });

  it("previews and restores a checkpoint captured with paths only at those paths, even when the preview gives none", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.checkpointAsync(null);
    await harness.writeAsync("src/b.txt", "beta 2");
    const checkpoint = await capturedAsync(harness, ["src", "d.txt"]);
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("src/b.txt", "beta 3");
    await harness.writeAsync("d.txt", "delta");
    await harness.writeAsync("e.txt", "epsilon");

    const narrowed = await harness.planAsync(checkpoint, ["src/b.txt", "a.txt"]);
    const plan = await harness.planAsync(checkpoint);
    const result = await harness.restoreAsync(plan);

    assert.deepEqual(narrowed.steps.map(u => `${u.path}|${u.action.value}`), [`src/b.txt|${RestoreAction.Replace.value}`]);
    assert.deepEqual(plan.steps.map(u => `${u.path}|${u.action.value}`), [`d.txt|${RestoreAction.Delete.value}`, `src/b.txt|${RestoreAction.Replace.value}`]);
    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.deepEqual(await Promise.all(["a.txt", "src/b.txt", "d.txt", "e.txt"].map(async u => await contentOf(harness, u))), ["alpha 2", "beta 2", null, "epsilon"]);
  });

  it("restores and then previews a checkpoint captured with paths and no earlier one only at its paths, leaving every other path as it is", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    const checkpoint = await capturedAsync(harness, ["src"]);
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("src/b.txt", "beta 2");
    await harness.writeAsync("c.txt", "gamma");

    const plan = await harness.planAsync(checkpoint);
    const result = await harness.restoreAsync(plan);
    const after = await harness.planAsync(checkpoint);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/src/b.txt"]);
    assert.deepEqual(plan.steps.map(u => `${u.path}|${u.action.value}`), [`src/b.txt|${RestoreAction.Replace.value}`]);
    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.deepEqual(await Promise.all(["a.txt", "src/b.txt", "c.txt"].map(async u => await contentOf(harness, u))), ["alpha 2", "beta", "gamma"]);
    assert.deepEqual([after.steps, after.stays], [[], []]);
  });
});
