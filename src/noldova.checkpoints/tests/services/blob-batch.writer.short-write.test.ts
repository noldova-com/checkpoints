/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { PathKind } from "@noldova/checkpoints.protocol";

import { WriteStoppedException } from "../../src/api/index.ts";
import { StagedBlob } from "../../src/models/staged-blob.ts";
import { BlobBatchWriter } from "../../src/services/blob-batch.writer.ts";
import { ShortWrites } from "../fixtures/short-writes.fixture.ts";

const first = "1".repeat(40);
const uncheckedAsync = async (): Promise<void> => await Promise.resolve();

describe("BlobBatchWriter's short writes", () => {
  it("writes the rest of a file's last part when the system took only its start", async t => {
    const folder = await mkdtemp(path.join(tmpdir(), "short-blob-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const writes = await ShortWrites.startAsync(t, u => Math.min(4, u.length));
    const writer = new BlobBatchWriter([new StagedBlob(first, path.join(folder, "a"), PathKind.File, null)], uncheckedAsync);

    await writer.pushAsync(Buffer.from(`${first} blob 10\n0123456789\n`));
    writer.end();

    assert.equal(await readFile(path.join(folder, "a"), "utf8"), "0123456789");
    assert.deepEqual(writes.lengths, [4, 4, 2]);
  });

  it("fails when the system takes nothing more of a file", async t => {
    const folder = await mkdtemp(path.join(tmpdir(), "short-blob-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    await ShortWrites.startAsync(t, u => u.length === 10 ? 4 : 0);
    const writer = new BlobBatchWriter([new StagedBlob(first, path.join(folder, "a"), PathKind.File, null)], uncheckedAsync);

    await assert.rejects(writer.pushAsync(Buffer.from(`${first} blob 10\n0123456789\n`)), new WriteStoppedException(4, 10));

    await writer.closeAsync();
  });
});
