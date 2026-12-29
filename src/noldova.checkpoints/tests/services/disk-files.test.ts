/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promises } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";

import { DiskFiles } from "../../src/services/disk-files.ts";

describe("DiskFiles", () => {
  it("takes Node's own file calls in a process that isn't Electron's", () => {
    assert.equal(DiskFiles.promises, promises);
  });

  it("lets a checkpoint, a compare, a restore and its undo treat .asar files as plain files in an Electron process", async t => {
    // Given the folder of the program the build installed, the package starts it and never downloads it.
    const electron = createRequire(import.meta.url).resolve("electron/cli.js");
    const { NODE_V8_COVERAGE: _coverage, NODE_TEST_CONTEXT: _context, NODE_OPTIONS: _options, ...environment } = process.env;

    const run = await promisify(execFile)(process.execPath, [electron, path.join(import.meta.dirname, "..", "fixtures", "archive-files.child.ts")],
      { env: { ...environment, ELECTRON_OVERRIDE_DIST_PATH: path.join(path.dirname(electron), "dist"), ELECTRON_RUN_AS_NODE: "1" }, signal: t.signal }).catch((error: unknown) => assert.fail(JSON.stringify(error, ["message", "stdout", "stderr"], 2)));

    assert.match(run.stdout, /^. pass 6$/m, run.stdout);
    assert.match(run.stdout, /^. fail 0$/m, run.stdout);
  });
});
