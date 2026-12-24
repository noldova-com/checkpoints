/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import { ReadOutcome } from "@noldova/checkpoints.protocol";

import { Resources } from "../../src/resources.ts";
import { FolderFileReader } from "../../src/services/folder-file.reader.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ListingMoment } from "../fixtures/listing-moment.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";

describe("CheckpointsHost's reads of a slow folder", () => {
  it("starts the limit again at each answer, so a compare or read slower in all than the limit ends well", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const names: readonly string[] = ["one/two/a.txt", "one/two/b.txt", "one/two/c.txt"];
    for (const name of names)
      await harness.writeAsync(name, name);
    const checkpoint = await harness.checkpointAsync(null);
    for (const name of names)
      await harness.writeAsync(name, `${name} 2`);
    const step = Resources.walkIdleMilliseconds * 2 / 3;
    const readAsync = FolderFileReader.readAsync;
    t.mock.method(FolderFileReader, "readAsync", async (...args: Parameters<typeof readAsync>) => {
      harness.clock.tick(step);
      args[3]?.();
      if (args.length > 3)
        harness.clock.tick(step);
      return await readAsync(...args);
    });

    assert.deepEqual((await harness.compareAsync(checkpoint, null)).changes.map(u => u.path), names);
    ListingFixture.beforeListing(t, ...["one", "one/two"].map(u => new ListingMoment(() => path.join(harness.folder, u), async () => {
      harness.clock.tick(step);
      await Promise.resolve();
    })));
    assert.equal((await harness.readAsync(checkpoint, "one/two/a.txt", "now")).outcome, ReadOutcome.Read);
  });
});
