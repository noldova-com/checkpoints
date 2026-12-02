/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { access, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { FsmonitorEndpoint } from "../../src/services/fsmonitor-endpoint.ts";

describe("FsmonitorEndpoint", () => {
  it("removes the link's folder at once when the system refuses the link, and fails with the system's error", async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fse-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const gitFolder = path.join(folder, "g".repeat(110 - folder.length));
    await mkdir(gitFolder);
    const links: string[] = [];
    const symlink = t.mock.method(promises, "symlink", async (_target: string, link: string) => {
      links.push(link);
      return await Promise.reject(Object.assign(new Error("operation not permitted"), { code: "EPERM" }));
    });
    syncBuiltinESMExports();
    t.after(() => {
      symlink.mock.restore();
      syncBuiltinESMExports();
    });

    await assert.rejects(FsmonitorEndpoint.openAsync(gitFolder, "linux"), { code: "EPERM" });

    assert.equal(links.length, 1);
    assert.equal(path.dirname(path.dirname(links[0] ?? "")), FsmonitorEndpoint.linkBaseOf(tmpdir()));
    await assert.rejects(access(path.dirname(links[0] ?? "")), { code: "ENOENT" });
  });
});
