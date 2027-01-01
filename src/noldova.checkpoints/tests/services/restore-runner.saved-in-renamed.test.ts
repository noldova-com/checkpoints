/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("names a file saved in a folder that got its old name back, in other letter case, by the path it has then", async t => {
  const saves = [
    { how: "saved in place", meanwhile: HeldRemoval.saveAsync, isSaved: true },
    { how: "replaced", meanwhile: async (location: string): Promise<void> => await HeldRemoval.replaceAsync(location), isSaved: true },
    { how: "unchanged", meanwhile: async (): Promise<void> => await Promise.resolve(), isSaved: false }
  ];
  const folders = [
    { from: "Menu", to: "menu" },
    { from: "Menu/Sub", to: "menu/sub" }
  ];
  for (const { from, to } of folders)
    for (const { how, meanwhile, isSaved, isMadeAgain } of saves.flatMap(u => [{ ...u, isMadeAgain: false }, { ...u, isMadeAgain: true }]))
      await t.test(`${to}, ${how}${isMadeAgain ? `, while another program makes ${from} again` : ""}`, async u => {
        const harness = await CheckpointsHarness.startAsync(u);
        await harness.writeAsync(`${from}/a.txt`, "a");
        await harness.writeAsync(`${from}/new.txt`, "new");
        const checkpoint = await harness.checkpointAsync(null);
        await rename(path.join(harness.folder, "Menu"), path.join(harness.folder, "menu"));
        if (to !== "menu")
          await rename(path.join(harness.folder, "menu", "Sub"), path.join(harness.folder, to));
        await harness.writeAsync(`${to}/a.txt`, "a, changed");
        await rm(path.join(harness.folder, to, "new.txt"));
        const plan = await harness.planAsync(checkpoint);
        const now = await harness.snapshotAsync();
        const held = HeldRemoval.start(u, v => v === path.join(harness.folder, from, "new.txt"), meanwhile);
        HeldRemoval.failOncePlaced(u);
        const renameAsync = promises.rename;
        let renamedBack = 0;
        u.mock.method(promises, "rename", async (...args: Parameters<typeof renameAsync>): Promise<void> => {
          await renameAsync(...args);
          if (args[0] !== path.join(harness.folder, from))
            return;
          renamedBack++;
          if (isMadeAgain)
            await mkdir(path.join(harness.folder, from), { recursive: true });
        });

        const result = await harness.restoreAsync(plan);

        const after = await harness.snapshotAsync();
        const saved = after.filter(([v]) => path.posix.basename(v) === "new.txt");
        const expected = isSaved ? [{ folder: ".", paths: saved.map(([v]) => v) }] : [];
        assert.deepEqual([result.outcome, held.tries > 0, renamedBack], [RestoreOutcome.RolledBack, true, 1]);
        assert.deepEqual(saved.map(([v, w]) => [v.toLowerCase(), w]), isSaved ? [[`${to}/new.txt`, Buffer.from("saved meanwhile").toString("base64")]] : []);
        assert.deepEqual(result.notPutBack.map(v => v.toJson()), expected);
        assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack") ?? [],
          isSaved ? [{ identity: CheckpointsHarness.identity, notPutBack: expected }] : []);
        assert.deepEqual(now.filter(([v]) => !after.some(([w]) => w === v)), []);
        if (to === "menu" && isSaved)
          assert.deepEqual(saved.map(([v]) => v), ["menu/new.txt"]);
        assert.equal(await readFile(path.join(harness.folder, to, "a.txt"), "utf8"), "a, changed");
        await RestoreFolder.of(harness).assertCleanAsync();
      });
});
