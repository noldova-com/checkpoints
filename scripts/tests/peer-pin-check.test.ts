/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { PeerPinCheck } from "../services/peer-pin-check.ts";

class PeerPinRun {
  public readonly exitCode: number;
  public readonly lines: readonly string[];

  public constructor(exitCode: number, lines: readonly string[]) {
    this.exitCode = exitCode;
    this.lines = lines;
  }
}

class PeerPinFixture {
  private readonly roots: string[] = [];

  public async checkAsync(pins: Readonly<Record<string, string>>, packages: Readonly<Record<string, object>>): Promise<PeerPinRun> {
    const root = await mkdtemp(path.join(os.tmpdir(), "noldova-peer-pin-"));
    this.roots.push(root);
    await writeFile(path.join(root, "package.json"), JSON.stringify({ version: "0.0.3", devDependencies: pins }));
    await writeFile(path.join(root, "package-lock.json"), JSON.stringify({ packages }));
    const lines: string[] = [];
    const exitCode = await new PeerPinCheck(root, t => void lines.push(t)).runAsync();
    return new PeerPinRun(exitCode, lines);
  }

  public async cleanAsync(): Promise<void> {
    await Promise.all(this.roots.splice(0).map(t => rm(t, { recursive: true, force: true })));
  }
}

describe("PeerPinCheck", () => {
  const fixture = new PeerPinFixture();

  afterEach(async () => {
    await fixture.cleanAsync();
  });

  it("fails, naming once each locked Noldova package that another needs as a peer and the root doesn't pin", async () => {
    const { exitCode, lines } = await fixture.checkAsync({ "@noldova/desktop.runtime": "0.0.76" }, {
      "": { devDependencies: { "@noldova/desktop.runtime": "0.0.76" } },
      "node_modules/@noldova/context.processes": { version: "0.0.20" },
      "node_modules/@noldova/desktop.protocol": { version: "0.0.76", peerDependencies: { "@noldova/context.processes": ">=0.0.20 <0.1.0" } },
      "node_modules/@noldova/desktop.runtime": { version: "0.0.76", peerDependencies: { "@noldova/context.processes": ">=0.0.20 <0.1.0" } }
    });

    assert.equal(exitCode, 1);
    assert.deepEqual(lines, [
      "package.json doesn't pin @noldova/context.processes, which @noldova/desktop.protocol needs as a peer, "
        + "so the build would take its newest release from npm. Pin it in devDependencies at 0.0.20, the version package-lock.json holds."
    ]);
  });

  it("passes when the root pins every such peer, whatever other packages need and whatever peer isn't installed", async () => {
    const { exitCode, lines } = await fixture.checkAsync({ "@noldova/context.processes": "0.0.20", "@noldova/desktop.runtime": "0.0.76" }, {
      "node_modules/@noldova/context.processes": { version: "0.0.20" },
      "node_modules/@noldova/desktop.runtime": {
        version: "0.0.76", peerDependencies: { "@noldova/context.processes": "0.0.20", "@noldova/absent": "1.0.0", other: "1.0.0" }
      },
      "node_modules/other": { version: "1.0.0" }
    });

    assert.equal(exitCode, 0);
    assert.deepEqual(lines, []);
  });

  it("refuses a lock file that lists no package", async () => {
    await assert.rejects(fixture.checkAsync({}, {}), { message: "package-lock.json lists no package, so the build can't check the root's pins against it." });
  });
});
