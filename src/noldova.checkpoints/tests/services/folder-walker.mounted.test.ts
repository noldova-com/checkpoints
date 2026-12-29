/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { Dirent } from "node:fs";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureMode } from "@noldova/checkpoints.protocol";

import { FolderWalker } from "../../src/services/folder-walker.ts";
import { WalkedFolder } from "../fixtures/walked-folder.fixture.ts";

describe("FolderWalker's count of a folder listed as a link", () => {
  it("counts what lies in a folder the listing gives as a link, as Windows does for a mounted volume, also with paths in it", async t => {
    const folder = await WalkedFolder.createAsync(t, "a.txt", "mounted/b.txt", "mounted/sub/c.txt");
    const { isDirectory, isSymbolicLink } = Dirent.prototype;
    const isMounted = (entry: Dirent): boolean => String(entry.name) === "mounted";
    t.mock.method(Dirent.prototype, "isDirectory", function (this: Dirent): boolean {
      return !isMounted(this) && isDirectory.call(this);
    });
    t.mock.method(Dirent.prototype, "isSymbolicLink", function (this: Dirent): boolean {
      return isMounted(this) || isSymbolicLink.call(this);
    });
    const walker = new FolderWalker(process.platform);
    const signal = new AbortController().signal;

    const whole = await walker.countAsync(folder, CaptureMode.EveryFile, signal, null, () => true, Number.POSITIVE_INFINITY);
    const some = await walker.countAsync(folder, CaptureMode.EveryFile, signal, ["mounted/sub"], () => true, Number.POSITIVE_INFINITY);

    assert.equal(whole, ["a.txt", "mounted/b.txt", "mounted/sub/c.txt"].join("").length);
    assert.equal(some, "mounted/sub/c.txt".length);
  });
});
