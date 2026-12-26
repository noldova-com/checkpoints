/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { JsonException } from "@noldova/context.json";

import { UnsupportedStoreFormatException } from "../../src/api/index.ts";
import { DeviceChange } from "../../src/models/device-change.ts";
import { EntryKind } from "../../src/models/entry-kind.ts";
import { FolderIndex } from "../../src/models/folder-index.ts";
import { IndexEntry } from "../../src/models/index-entry.ts";
import { WalkedEntry } from "../../src/models/walked-entry.ts";
import { StatsFixture } from "../fixtures/stats.fixture.ts";

describe("FolderIndex", { concurrency: true }, () => {
  const objectId = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
  const second = 1_000_000_000n;
  const walked = (path: string, modified: bigint): WalkedEntry =>
    new WalkedEntry(path, `/project/${path}`, EntryKind.File, StatsFixture.of("file", 0o100644n, 0n, modified, modified, 1n));

  it("vouches for a file the walk found as it left it, more than two seconds before the last capture started", () => {
    const index = new FolderIndex(10n * second, [IndexEntry.of(walked("a.txt", 7n * second), objectId)], null);

    assert.equal(index.findUnchanged(walked("a.txt", 7n * second))?.objectId, objectId);
  });

  it("smudges each entry it gives a later index unread that was racy at its own start, so the file is read again, and keeps every other", () => {
    const settled = IndexEntry.of(walked("settled.txt", 5n * second), objectId);
    const racy = IndexEntry.of(walked("racy.txt", 9n * second), objectId);
    const touched = new IndexEntry("touched.txt", EntryKind.File, 0, 5n * second, 9n * second, "1", objectId);
    const index = new FolderIndex(10n * second, [settled, racy, touched], null);
    const reread = IndexEntry.of(walked("racy.txt", 9n * second), objectId);

    const carried = index.carry([settled, racy, touched]);
    const later = FolderIndex.fromJson(new FolderIndex(20n * second, carried, null).toJson());

    assert.deepEqual([carried[0], index.carry([reread])[0]], [settled, reread]);
    assert.deepEqual(carried.slice(1).map(t => [t.path, t.kind, t.size, t.modified, t.changed, t.fileId, t.objectId]),
      [["racy.txt", EntryKind.File, 0, 9n * second, -1n, racy.fileId, objectId], ["touched.txt", EntryKind.File, 0, 5n * second, -1n, "1", objectId]]);
    assert.deepEqual([later.findUnchanged(walked("settled.txt", 5n * second))?.path, later.findUnchanged(walked("racy.txt", 9n * second))], ["settled.txt", null]);
    assert.deepEqual(later.carry(later.entries).map(t => t.changed), [5n * second, -1n, -1n]);
  });

  it("finds the entry it holds for a path, changed or not, and none for a path it doesn't know", () => {
    const index = new FolderIndex(10n * second, [IndexEntry.of(walked("a.txt", 9n * second), objectId)], null);

    assert.equal(index.find("a.txt")?.objectId, objectId);
    assert.equal(index.find("b.txt"), null);
    assert.equal(FolderIndex.Empty.find("a.txt"), null);
  });

  it("vouches for no file it doesn't know, nor one written within two seconds of the last capture's start", () => {
    const index = new FolderIndex(10n * second, [IndexEntry.of(walked("a.txt", 8n * second), objectId)], null);

    assert.equal(index.findUnchanged(walked("a.txt", 8n * second)), null);
    assert.equal(index.findUnchanged(walked("b.txt", 7n * second)), null);
    assert.equal(FolderIndex.Empty.findUnchanged(walked("a.txt", 7n * second)), null);
  });

  it("writes and reads its start, entries and the checkpoint that wrote it, with its format version", () => {
    const index = new FolderIndex(1760000000123456789n, [IndexEntry.of(walked("a.txt", 1n), objectId)], "01890a5d-ac96-774b-bcce-b302099a8057");
    const json = index.toJson();

    assert.equal(json["formatVersion"], 2);
    assert.equal(json["start"], "1760000000123456789");
    assert.equal(json["checkpoint"], "01890a5d-ac96-774b-bcce-b302099a8057");
    assert.deepEqual(FolderIndex.fromJson(json).toJson(), json);
    assert.deepEqual(FolderIndex.fromJson(json).entries.map(t => t.path), ["a.txt"]);
    assert.equal(FolderIndex.fromJson({ ...json, checkpoint: null }).checkpoint, null);
  });

  it("reads an index of format version 1 as naming no checkpoint", () => {
    const index = FolderIndex.fromJson({ formatVersion: 1, start: "5", entries: [] });

    assert.deepEqual([index.start, index.entries, index.checkpoint], [5n, [], null]);
  });

  it("reads an index that holds a file as well as paths under it without that file, as naming no checkpoint", () => {
    const entries = ["docs", "docs/sub/a.txt", "docs2"].map(t => IndexEntry.of(walked(t, 1n), objectId));
    const index = FolderIndex.fromJson(new FolderIndex(5n, entries, "01890a5d-ac96-774b-bcce-b302099a8057").toJson());

    assert.deepEqual([index.start, index.entries.map(t => t.path), index.checkpoint], [5n, ["docs/sub/a.txt", "docs2"], null]);
  });

  it("gives each entry the id its file has once its drive got another number, and keeps the rest", () => {
    const entry = new IndexEntry("a.txt", EntryKind.File, 0, 1n, 1n, "7:42", objectId);
    const index = new FolderIndex(5n, [entry], "01890a5d-ac96-774b-bcce-b302099a8057");

    assert.deepEqual(index.onDevice(new DeviceChange("7", "8")).toJson(), { ...index.toJson(), entries: [{ ...entry.toJson(), fileId: "8:42" }] });
  });

  it("refuses an index of a format version it doesn't read", () => {
    assert.throws(() => FolderIndex.fromJson({ formatVersion: 3, start: "0", checkpoint: null, entries: [] }),
      new UnsupportedStoreFormatException("3"));
    assert.throws(() => FolderIndex.fromJson({ formatVersion: 1, start: "0", checkpoint: null, entries: [] }), new JsonException("The field is not part of this record, which accepts no unknown fields.", "FolderIndex.checkpoint"));
    assert.throws(() => FolderIndex.fromJson({ formatVersion: 1, start: "0", entries: [], more: [] }), new JsonException("The field is not part of this record, which accepts no unknown fields.", "FolderIndex.more"));
  });

  it("refuses an index that isn't an object, whose entries aren't a list, or with an entry the module didn't write", () => {
    const json = new FolderIndex(5n, [IndexEntry.of(walked("a.txt", 1n), objectId)], null).toJson();

    assert.throws(() => FolderIndex.fromJson(null), JsonException);
    assert.throws(() => FolderIndex.fromJson([json]), JsonException);
    assert.throws(() => FolderIndex.fromJson({ ...json, entries: {} }), JsonException);
    assert.throws(() => FolderIndex.fromJson(Object.fromEntries(Object.entries(json).filter(([t]) => t !== "entries"))), JsonException);
    assert.throws(() => FolderIndex.fromJson({ ...json, start: 5, entries: [] }), JsonException);
    assert.throws(() => FolderIndex.fromJson({ ...json, entries: [null] }), JsonException);
    assert.throws(() => FolderIndex.fromJson({ ...json, entries: [{ path: "a.txt" }] }), JsonException);
  });
});
