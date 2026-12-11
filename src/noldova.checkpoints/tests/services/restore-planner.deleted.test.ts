/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import { PreviewOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ListingMoment } from "../fixtures/listing-moment.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";

describe("RestorePlanner on a folder deleted while it walks", () => {
  it("reports a folder deleted while it is walked as missing, with no plan", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("sub/a.txt", "a");
    await harness.writeAsync("z.txt", "z");
    const checkpoint = await harness.checkpointAsync(null);
    ListingFixture.beforeListing(t, new ListingMoment(() => path.join(harness.folder, "sub"), async () => await rm(harness.folder, { recursive: true })));

    const result = await harness.previewAsync(checkpoint);

    assert.deepEqual([result.outcome, result.plan], [PreviewOutcome.FolderMissing, null]);
  });
});
