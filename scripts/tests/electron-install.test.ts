/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { ElectronInstall } from "../services/electron-install.ts";
import { ProcessRunner } from "../services/process-runner.ts";

class InstallRun {
  public readonly attempts: number;
  public readonly exitCode: number;
  public readonly lines: readonly string[];

  private constructor(exitCode: number, attempts: number, lines: readonly string[]) {
    this.attempts = attempts;
    this.exitCode = exitCode;
    this.lines = lines;
  }

  // Runs the install with an installer that fails the given number of times and notes each attempt.
  public static async startAsync(t: TestContext, failures: number): Promise<InstallRun> {
    const root = await mkdtemp(path.join(os.tmpdir(), "electron-install-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const folder = path.join(root, "node_modules", "electron");
    const attempts = path.join(root, "attempts.txt");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "package.json"), JSON.stringify({ type: "commonjs" }));
    await writeFile(path.join(folder, "install.js"), `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(attempts)}, "x");
process.exit(fs.readFileSync(${JSON.stringify(attempts)}).length > ${failures} ? 0 : 1);
`);
    const lines: string[] = [];
    const exitCode = await new ElectronInstall(root, new ProcessRunner(), line => lines.push(line), 0).runAsync();
    return new InstallRun(exitCode, (await readFile(attempts)).length, lines);
  }
}

describe("ElectronInstall", () => {
  it("runs the package's installer once when it succeeds", async t => {
    const run = await InstallRun.startAsync(t, 0);

    assert.deepEqual([run.exitCode, run.attempts, run.lines], [0, 1, []]);
  });

  it("tries again after a download that failed, and says so", async t => {
    const run = await InstallRun.startAsync(t, 2);

    assert.deepEqual([run.exitCode, run.attempts], [0, 3]);
    assert.deepEqual(run.lines, ["Electron's program wasn't installed, attempt 1 of 4.", "Electron's program wasn't installed, attempt 2 of 4."]);
  });

  it("fails after four attempts", async t => {
    const run = await InstallRun.startAsync(t, 4);

    assert.deepEqual([run.exitCode, run.attempts, run.lines.at(-1)], [1, 4, "Electron's program wasn't installed, attempt 4 of 4."]);
  });
});
