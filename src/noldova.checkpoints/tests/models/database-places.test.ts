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

import { DatabasePlaces } from "../../src/models/database-places.ts";

describe("DatabasePlaces", { concurrency: true }, () => {
  const root = path.resolve("data");

  it("knows the place of each database, whether something is there or not, also from a folder inside or above the data directory", () => {
    const at = new DatabasePlaces(root, root);
    const names = ["ownership.sqlite", "desktop.sqlite-wal", "backups/.backup-guard", "modules/notes/notes.sqlite", "modules/notes/Notes.SQLITE-shm", "modules/notes/notes.sqlite-journal"];

    assert.deepEqual(names.filter(t => !at.includes(t)), []);
    assert.equal(new DatabasePlaces(root, path.join(root, "modules", "notes")).includes("notes.sqlite-wal"), true);
    assert.equal(new DatabasePlaces(root, path.dirname(root)).includes("data/modules/notes/notes.sqlite-wal"), true);
  });

  it("takes no other file for one, in the data directory or outside it", () => {
    const at = new DatabasePlaces(root, root);
    const names = ["notes.sqlite", "settings.json", "backups/day.sqlite", "modules/notes.sqlite", "modules/notes/chats/1/work.sqlite", "modules/notes/notes.sqlite-old"];

    assert.deepEqual(names.filter(t => at.includes(t)), []);
    assert.equal(new DatabasePlaces(root, path.resolve("project")).includes("modules/notes/notes.sqlite"), false);
  });
});
