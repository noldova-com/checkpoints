/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, type FileHandle, readFile, rm, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { it, type TestContext } from "node:test";

import "@noldova/context.core";

import { FilesNotPutBack, RestoreOutcome, type RestorePlan } from "@noldova/checkpoints.protocol";
import type { JsonValue } from "@noldova/context.json";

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

  // What another program can make of a copy, in place, before the restore tries to take it away.
  const edits = [
    { way: "emptied", change: (): string => "" },
    { way: "shortened", change: (written: string): string => written.slice(0, 2) },
    { way: "changed at the same length", change: (written: string): string => written.toUpperCase() }
  ];
  const assertEditKeptAsync = async (harness: CheckpointsHarness, now: readonly (readonly [string, string | null])[], left: string): Promise<void> => {
    const ended = new Map(now).set("a.txt", Buffer.from(left).toString("base64")).set("Files not put back", null)
      .set("Files not put back/a.txt", Buffer.from("the later text").toString("base64"));
    assert.deepEqual(new Map(await harness.snapshotAsync()), ended);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  // Has the copy of the given turn fail once it is whole, as it gets its times, after what another program does then.
  const failWhole = (u: TestContext, location: string, turn: number, meanwhile: () => Promise<void>): void => {
    const { open } = DiskFiles.promises;
    let copies = 0;
    u.mock.method(DiskFiles.promises, "open", async (...args: Parameters<typeof open>): Promise<FileHandle> => {
      const handle = await open(...args);
      if (args[0] === location && args[1] === Resources.exclusiveWriteFlag && ++copies === turn)
        u.mock.method(handle, "utimes", async () => {
          await meanwhile();
          throw new FailureFixture("EIO: i/o error", "EIO");
        });
      return handle;
    });
  };

  for (const { way, change } of edits)
    for (const isWayBack of [false, true])
      for (const isWhole of [false, true])
        await t.test(`leaves a copy ${isWayBack ? "on the way back" : "being placed"} that another program ${way} ${isWhole ? "once it was whole, before its times failed" : "while its removal was refused"}`, async u => {
          const { harness, plan } = await prepareAsync(u, 0o644);
          const now = await harness.snapshotAsync();
          const location = path.join(harness.folder, "a.txt");
          const whole = isWayBack ? "the later text" : "the earlier text";
          const left = change(isWhole ? whole : whole.slice(0, 5));
          const edited: string[] = [];
          const editAsync = async (): Promise<void> => {
            edited.push(await readFile(location, "utf8"));
            await writeFile(location, left);
          };
          if (isWayBack)
            HeldRemoval.failOncePlaced(u);
          if (isWhole)
            failWhole(u, location, isWayBack ? 2 : 1, editAsync);
          else {
            const cut = cutOff(u, v => v.endsWith(".old") === isWayBack);
            HeldRemoval.start(u, v => cut.length > 0 && v === location, editAsync);
          }

          const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));
          await harness.listAsync();

          assert.deepEqual(edited, [isWhole ? whole : whole.slice(0, 5)]);
          assert.equal(result.outcome, isWayBack ? RestoreOutcome.HeldUp : RestoreOutcome.RolledBack);
          assert.deepEqual(result.notPutBack.map(v => v.toJson()), isWayBack ? [] : keptAside);
          await assertEditKeptAsync(harness, now, left);
        });

  for (const isWayBack of [false, true])
    await t.test(`takes away a whole copy ${isWayBack ? "on the way back" : "being placed"} whose times failed, and puts the file back that was there`, async u => {
      const { harness, plan } = await prepareAsync(u, 0o644);
      const now = await harness.snapshotAsync();
      const location = path.join(harness.folder, "a.txt");
      if (isWayBack)
        HeldRemoval.failOncePlaced(u);
      failWhole(u, location, isWayBack ? 2 : 1, async () => await Promise.resolve());

      const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));
      const isThere = await RestoreFolder.existsAsync(location);
      await harness.listAsync();

      assert.deepEqual([result.outcome, result.notPutBack, isThere], [isWayBack ? RestoreOutcome.HeldUp : RestoreOutcome.RolledBack, [], !isWayBack]);
      assert.deepEqual(await harness.snapshotAsync(), now);
      await RestoreFolder.of(harness).assertCleanAsync();
    });

  await t.test("leaves a copy whose writing failed when it can't be read to see what it holds, and keeps the earlier file beside it", async u => {
    const { harness, plan } = await prepareAsync(u, 0o644);
    const now = await harness.snapshotAsync();
    const location = path.join(harness.folder, "a.txt");
    const cut = cutOff(u, v => !v.endsWith(".old"));
    const { open } = DiskFiles.promises;
    let refusals = 0;
    u.mock.method(DiskFiles.promises, "open", async (...args: Parameters<typeof open>): Promise<FileHandle> => {
      if (cut.length > 0 && args[0] === location && refusals < Resources.maximumReadAttempts) {
        refusals++;
        throw new FailureFixture("EBUSY: resource busy or locked", "EBUSY");
      }
      return await open(...args);
    });

    const result = await harness.restoreAsync(plan, await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks()));

    assert.deepEqual([result.outcome, refusals], [RestoreOutcome.RolledBack, Resources.maximumReadAttempts]);
    assert.deepEqual(result.notPutBack.map(v => v.toJson()), keptAside);
    await assertEditKeptAsync(harness, now, "the e");
  });

  // The restore knows this copy as its own, yet it may stay: every try to remove it was refused. That still counts as rolled back, since the
  // earlier file is beside it and named.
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

  await t.test("leaves such a copy where nothing was before, and names it itself, in the result and the event", async u => {
    const harness = await CheckpointsHarness.startAsync(u);
    await harness.writeAsync("a.txt", "the earlier text");
    const checkpoint = await harness.checkpointAsync(null);
    await rm(path.join(harness.folder, "a.txt"));
    await harness.writeAsync("b.txt", "another file");
    const plan = await harness.planAsync(checkpoint);
    const now = await harness.snapshotAsync();
    cutOff(u, v => !v.endsWith(".old"));
    const held = HeldRemoval.start(u, v => v === path.join(harness.folder, "a.txt"), async () => await Promise.resolve(), Number.POSITIVE_INFINITY);

    const events: JsonValue[] = [];
    const service = await harness.createServiceAsync(ServiceSeams.system.withoutHardLinks(), v => events.push(v));

    const result = await harness.restoreAsync(plan, service);

    const stayed = [new FilesNotPutBack(".", ["a.txt"]).toJson()];
    assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, Resources.maximumReadAttempts]);
    assert.deepEqual(result.notPutBack.map(v => v.toJson()), stayed);
    assert.deepEqual(events, [{ identity: CheckpointsHarness.identity, notPutBack: stayed }]);
    assert.deepEqual(new Map(await harness.snapshotAsync()), new Map(now).set("a.txt", Buffer.from("the e").toString("base64")));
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
