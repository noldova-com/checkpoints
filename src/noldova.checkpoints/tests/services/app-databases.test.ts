/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { Resources } from "../../src/resources.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";

describe("AppDatabases", { concurrency: true }, () => {
  const rootAsync = async (t: TestContext): Promise<string> => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "databases-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    return root;
  };

  it("finds the app's own databases, the backup guard and each module's, with the files SQLite keeps beside them, and no other file", async t => {
    const root = await rootAsync(t);
    const databases = ["ownership.sqlite", "desktop.sqlite", "desktop.sqlite-wal", "desktop.sqlite-shm", "backups/.backup-guard", "modules/notes/notes.sqlite", "modules/notes/notes.sqlite-journal"];
    const others = ["settings.json", "backups/2026-12-24.sqlite", "modules/notes/chats/1/work.sqlite", "modules/notes/notes.txt", "modules/left.txt"];
    const idsAsync = async (names: readonly string[]): Promise<readonly string[]> => {
      const ids: string[] = [];
      for (const name of names) {
        const location = path.join(root, ...name.split("/"));
        await mkdir(path.dirname(location), { recursive: true });
        await writeFile(location, name);
        const stats = await lstat(location, { bigint: true });
        ids.push(Resources.formatFileId(stats.dev, stats.ino));
      }
      return ids;
    };
    const expected = await idsAsync(databases);
    await idsAsync(others);

    const found = await new AppDatabases(path.join(root, "modules", "checkpoints")).fileIdsAsync();

    assert.deepEqual([...found].sort(), [...expected].sort());
  });

  it("finds none in a data directory that isn't there", async t => {
    const root = await rootAsync(t);
    const databases = new AppDatabases(path.join(root, "gone", "modules", "checkpoints"));

    assert.deepEqual([...await databases.fileIdsAsync()], []);
    assert.equal((await databases.placesInAsync(path.join(root, "gone"))).includes("modules/notes/notes.sqlite"), true);
  });
});
