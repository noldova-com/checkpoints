/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, type FileHandle, readFile, truncate } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { it, type TestContext } from "node:test";

import "@noldova/context.core";

import { FilesNotPutBack, RestoreOutcome, type RestorePlan } from "@noldova/checkpoints.protocol";

import { Resources } from "../../src/resources.ts";
import { DiskFiles } from "../../src/services/disk-files.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { ShortWrites } from "../fixtures/short-writes.fixture.ts";

it("takes a copy whose writing failed away while it still has it open, and later never a file that holds nothing or only the start", async t => {
  const prepareAsync = async (u: TestContext, mode: number): Promise<{ readonly harness: CheckpointsHarness; readonly plan: RestorePlan }> => {
    const harness = await CheckpointsHarness.startAsync(u);
    await harness.writeAsync("a.txt", "the earlier text");
    await chmod(path.join(harness.folder, "a.txt"), mode);
    const checkpoint = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "the later text");
    return { harness, plan: await harness.planAsync(checkpoint) };
  };

  // Has the first copy of such an item stop after 5 bytes, as on a disk that fills up, and returns the items it did that to.
  const cutOff = (u: TestContext, isCut: (location: string) => boolean): readonly string[] => {
    const createReadStream = DiskFiles.createReadStream.bind(DiskFiles);
    const cut: string[] = [];
    u.mock.method(DiskFiles, "createReadStream", (location: string): Readable => {
      if (!isCut(location) || cut.length > 0)
        return createReadStream(location);
      cut.push(location);
      return Readable.from(async function* () {
        yield (await readFile(location)).subarray(0, 5);
        throw new FailureFixture("ENOSPC: no space left on device", "ENOSPC");
      }());
    });
    return cut;
  };
  const keptAside = [new FilesNotPutBack("Files not put back", ["a.txt"]).toJson()];

  for (const { kind, mode } of [{ kind: "an ordinary file", mode: 0o644 }, { kind: "an executable file", mode: 0o755 }])
    for (const refusals of [0, 1])
      await t.test(`takes away a copy of ${kind} whose writing failed, after ${refusals} refused tries, and puts the file back that was there`, async u => {
        const { harness, plan } = await prepareAsync(u, mode);
        const now = await harness.snapshotAsync();
        const cut = cutOff(u, v => !v.endsWith(".old"));
        const held = HeldRemoval.start(u, v => v === path.join(harness.folder, "a.txt"), async () => await Promise.resolve(), refusals);

        const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

        assert.deepEqual([result.outcome, result.notPutBack, cut.length, held.tries], [RestoreOutcome.RolledBack, [], 1, refusals + 1]);
        assert.deepEqual(await harness.snapshotAsync(), now);
        await RestoreFolder.of(harness).assertCleanAsync();
      });

  await t.test("takes away a copy whose last write took only some of its bytes", async u => {
    const { harness, plan } = await prepareAsync(u, 0o644);
    const now = await harness.snapshotAsync();
    let whole = 0;
    const writes = await ShortWrites.startAsync(u, bytes => {
      const text = bytes.toString("utf8");
      return text === "the earlier text" && ++whole === 2 ? 5 : text === "arlier text" ? 0 : bytes.length;
    });

    const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

    const at = writes.lengths.indexOf(5);
    assert.deepEqual([result.outcome, result.notPutBack, writes.lengths.slice(at, at + 2)], [RestoreOutcome.RolledBack, [], [5, 0]]);
    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  // What a restore that wrote a copy whole, but couldn't finish it, leaves of an edit made before its try to take the copy away.
  const assertEndedAsync = async (harness: CheckpointsHarness, now: ReadonlyMap<string, string | null>, written: string, length: number): Promise<void> => {
    const ended = new Map(now);
    if (length < written.length)
      ended.set("a.txt", Buffer.from(written.slice(0, length)).toString("base64")).set("Files not put back", null)
        .set("Files not put back/a.txt", Buffer.from("the later text").toString("base64"));
    assert.deepEqual(new Map(await harness.snapshotAsync()), ended);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  for (const length of [0, 2]) {
    await t.test(`leaves a copy whose writing failed when it was shortened to ${length} bytes while its removal was refused`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const now = new Map(await harness.snapshotAsync());
      cutOff(u, v => !v.endsWith(".old"));
      const held = HeldRemoval.start(u, v => v === path.join(harness.folder, "a.txt"), async v => await truncate(v, length));

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

      assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, 1]);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), keptAside);
      await assertEndedAsync(harness, now, "the earlier text", length);
    });

    await t.test(`leaves a copy on the way back whose writing failed when it was shortened to ${length} bytes while its removal was refused`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const now = new Map(await harness.snapshotAsync());
      const cut = cutOff(u, v => v.endsWith(".old"));
      HeldRemoval.failOncePlaced(u);
      const held = HeldRemoval.start(u, v => cut.length > 0 && v === path.join(harness.folder, "a.txt"), async v => await truncate(v, length));

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));
      const tries = held.tries;
      await harness.listAsync();

      assert.deepEqual([result.outcome, tries], [RestoreOutcome.HeldUp, 1]);
      await assertEndedAsync(harness, now, "the later text", length);
    });
  }

  // Has the copy of the given turn fail once it is whole, as it gets its times, after another program shortened it.
  const failWhole = (u: TestContext, location: string, turn: number, length: number): void => {
    const { open } = DiskFiles.promises;
    let copies = 0;
    u.mock.method(DiskFiles.promises, "open", async (...args: Parameters<typeof open>): Promise<FileHandle> => {
      const handle = await open(...args);
      if (args[0] === location && args[1] === Resources.exclusiveWriteFlag && ++copies === turn)
        u.mock.method(handle, "utimes", async () => {
          await truncate(location, length);
          throw new FailureFixture("EIO: i/o error", "EIO");
        });
      return handle;
    });
  };
  for (const { way, length } of [{ way: "emptied", length: 0 }, { way: "shortened", length: 2 }, { way: "left as it was", length: null }]) {
    await t.test(`takes away only what it wrote when a whole copy can't be finished: one ${way}`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const now = new Map(await harness.snapshotAsync());
      const kept = length ?? "the earlier text".length;
      failWhole(u, path.join(harness.folder, "a.txt"), 1, kept);

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

      assert.equal(result.outcome, RestoreOutcome.RolledBack);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), Object.isNull(length) ? [] : keptAside);
      await assertEndedAsync(harness, now, "the earlier text", kept);
    });

    await t.test(`takes away only what it wrote when a whole copy on the way back can't be finished: one ${way}`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const now = new Map(await harness.snapshotAsync());
      const kept = length ?? "the later text".length;
      HeldRemoval.failOncePlaced(u);
      failWhole(u, path.join(harness.folder, "a.txt"), 2, kept);

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));
      const isThere = await RestoreFolder.existsAsync(path.join(harness.folder, "a.txt"));
      await harness.listAsync();

      assert.deepEqual([result.outcome, isThere], [RestoreOutcome.HeldUp, !Object.isNull(length)]);
      await assertEndedAsync(harness, now, "the later text", kept);
    });
  }

  await t.test("leaves a copy whose writing failed when another program holds it past the last try, and keeps the earlier file beside it", async u => {
    const { harness, plan } = await prepareAsync(u, 0o644);
    cutOff(u, v => !v.endsWith(".old"));
    const held = HeldRemoval.start(u, v => v === path.join(harness.folder, "a.txt"), async () => await Promise.resolve(), Number.POSITIVE_INFINITY);

    const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

    assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, Resources.maximumReadAttempts]);
    assert.deepEqual(result.notPutBack.map(v => v.toJson()), keptAside);
    assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "the e");
    assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), "the later text");
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  await t.test("takes away a copy on the way back whose writing failed, holds the folder up, and puts the file back at the next try", async u => {
    const { harness, plan } = await prepareAsync(u, 0o644);
    const now = await harness.snapshotAsync();
    const cut = cutOff(u, v => v.endsWith(".old"));
    HeldRemoval.failOncePlaced(u);

    const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));
    const isThere = await RestoreFolder.existsAsync(path.join(harness.folder, "a.txt"));
    await harness.listAsync();

    assert.deepEqual([result.outcome, cut.length, isThere], [RestoreOutcome.HeldUp, 1, false]);
    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  for (const { way, length } of [{ way: "emptied", length: 0 }, { way: "shortened", length: 5 }])
    await t.test(`leaves a file someone ${way} once it was in place, and keeps the earlier one beside it`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const location = path.join(harness.folder, "a.txt");
      HeldRemoval.failOncePlaced(u, async () => await truncate(location, length));

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

      assert.equal(result.outcome, RestoreOutcome.RolledBack);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), keptAside);
      assert.equal(await readFile(location, "utf8"), "the earlier text".slice(0, length));
      assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), "the later text");
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
