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

import { HomeFolder } from "../../src/models/home-folder.ts";

describe("HomeFolder", { concurrency: true }, () => {
  it("counts the home folder itself, a folder above it and the file system's root as holding it, but no folder inside it or beside it", () => {
    const root = path.parse(process.cwd()).root;
    const users = path.join(root, "Users");
    const me = path.join(users, "me");
    const home = new HomeFolder(path.join(me, "."));
    const folders = [me, users, root, path.join(me, "project"), path.join(users, "me2"), path.join(users, "other"), path.join(me, "..notes")];

    assert.deepEqual([home.folder, folders.map(t => home.isWithin(t))], [me, [true, true, true, false, false, false, false]]);
  });
});
