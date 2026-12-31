/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { existsSync, promises } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { TestContext } from "node:test";

import type { RestorePlan } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { PreparedRestore } from "./prepared-restore.fixture.ts";

// A folder about to be restored, and another one, made long before the restore, that can take its place.
export class SwappedFolder {
  public readonly harness: CheckpointsHarness;
  public readonly now: Awaited<ReturnType<CheckpointsHarness["snapshotAsync"]>>;
  public readonly plan: RestorePlan;

  private constructor(harness: CheckpointsHarness, plan: RestorePlan, now: Awaited<ReturnType<CheckpointsHarness["snapshotAsync"]>>) {
    this.harness = harness;
    this.now = now;
    this.plan = plan;
  }

  public get moved(): string {
    return path.join(this.harness.root, "moved");
  }

  public get other(): string {
    return path.join(this.harness.root, "other");
  }

  public get isJournalThere(): boolean {
    return existsSync(path.join(this.harness.store, "restore.json"));
  }

  public static isOwnFolder(location: unknown): boolean {
    return path.basename(String(location)).startsWith(".~");
  }

  public static async prepareAsync(t: TestContext): Promise<SwappedFolder> {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const folder = new SwappedFolder(harness, await harness.planAsync(checkpoint), await harness.snapshotAsync());
    await mkdir(folder.other);
    await writeFile(path.join(folder.other, "other.txt"), "of the other folder");
    return folder;
  }

  // Has the module's clock pass the time the other folder was made, so the restore knows it is the older one.
  public age(): void {
    this.harness.clock.tick(60_000);
  }

  public async swapAsync(): Promise<void> {
    await rename(this.harness.folder, this.moved);
    await rename(this.other, this.harness.folder);
  }

  public async swapBackAsync(): Promise<void> {
    await rename(this.harness.folder, this.other);
    await rename(this.moved, this.harness.folder);
  }

  // Does something just before and just after the restore makes its own folder. It takes the place of `mkdir` for the whole process, so a test that
  // uses it has a spec file of its own.
  public static watchMaking(t: TestContext, beforeAsync: () => Promise<void>, afterAsync: () => Promise<void>): () => number {
    const { mkdir: makeAsync } = promises;
    let made = 0;
    t.mock.method(promises, "mkdir", async (...given: Parameters<typeof makeAsync>): Promise<string | undefined> => {
      if (!SwappedFolder.isOwnFolder(given[0]))
        return await makeAsync(...given);
      made++;
      await beforeAsync();
      const first = await makeAsync(...given);
      await afterAsync();
      return first;
    });
    return () => made;
  }

  public static async doNothingAsync(): Promise<void> {
    await Promise.resolve();
  }
}
