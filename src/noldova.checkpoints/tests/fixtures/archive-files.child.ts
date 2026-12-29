/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { it, type TestContext } from "node:test";

import "@noldova/context.core";
import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";

// Runs in an Electron process as Node, whose own file calls show an archive as a folder and, once they have, keep it open, so
// that Windows neither moves nor deletes it. The tests make, read and remove their archives with Electron's untouched calls.
const archive = "build/app/resources/app.asar";
const names: readonly string[] = [archive, "broken.asar", "empty.asar", "folder.asar/in.txt", "a.txt"];
const files = (process.getBuiltinModule("original-fs") ?? assert.fail("This process isn't Electron's.")).promises;
const shipped = path.join(path.dirname(process.execPath), process.platform === "darwin" ? path.join("..", "Resources") : "resources", "default_app.asar");

class ArchivesFolder {
  public readonly content: Buffer;
  public readonly harness: CheckpointsHarness;

  private constructor(harness: CheckpointsHarness, content: Buffer) {
    this.content = content;
    this.harness = harness;
  }

  public static async startAsync(t: TestContext, written: readonly string[] = names): Promise<ArchivesFolder> {
    // Before the harness's own cleanup, which removes with Node's calls.
    let harness: CheckpointsHarness | null = null;
    t.after(async () => {
      if (!Object.isNull(harness))
        await files.rm(harness.folder, { recursive: true, force: true });
    });
    harness = await CheckpointsHarness.startAsync(t);
    const folder = new ArchivesFolder(harness, await files.readFile(shipped));
    const contents = [folder.content, "no archive", "", "in a real folder", "alpha"];
    for (const [index, name] of written.entries())
      await folder.writeAsync(name, contents[index] ?? "");
    return folder;
  }

  public async readAsync(name: string): Promise<Buffer | null> {
    return await files.readFile(this.locationOf(name)).catch(() => null);
  }

  public async snapshotAsync(): Promise<readonly (string | null)[]> {
    return await Promise.all(names.map(async t => (await this.readAsync(t))?.toString("base64") ?? null));
  }

  public async writeAsync(name: string, content: Buffer | string): Promise<void> {
    await files.mkdir(path.dirname(this.locationOf(name)), { recursive: true });
    await files.writeFile(this.locationOf(name), content);
  }

  public async changeAsync(): Promise<void> {
    await this.writeAsync(archive, Buffer.concat([this.content, Buffer.from("more")]));
    await files.rm(this.locationOf("broken.asar"));
    await this.writeAsync("empty.asar", "no longer empty");
    await files.rm(this.locationOf("folder.asar"), { recursive: true });
  }

  private locationOf(name: string): string {
    return path.join(this.harness.folder, ...name.split("/"));
  }
}

it("shows that this process's own file calls take an archive for a folder", async () => {
  assert.deepEqual([(await lstat(shipped)).isDirectory(), (await files.lstat(shipped)).isFile()], [true, true]);
});

it("takes a checkpoint of a folder whose one archive is an app's own", async t => {
  const { harness } = await ArchivesFolder.startAsync(t, []);
  await files.copyFile(shipped, path.join(harness.folder, "app.asar"));

  const checkpoint = await harness.checkpointAsync(null);

  assert.equal((await harness.contentAsync(checkpoint, "files/app.asar")).equals(await files.readFile(shipped)), true);
});

it("keeps an archive byte for byte, a file that is no archive, an empty one and a folder with that ending", async t => {
  const folder = await ArchivesFolder.startAsync(t);

  const checkpoint = await folder.harness.checkpointAsync(null);

  assert.deepEqual(checkpoint.unreadPaths, []);
  assert.deepEqual([...(await folder.harness.treeAsync(checkpoint)).keys()].filter(u => u.startsWith("files/")).sort(), names.map(u => `files/${u}`).sort());
  assert.equal((await folder.harness.contentAsync(checkpoint, `files/${archive}`)).equals(folder.content), true);
});

it("compares archives as files, with the folder and with another checkpoint", async t => {
  const folder = await ArchivesFolder.startAsync(t);
  const first = await folder.harness.checkpointAsync(null);
  const unchanged = await folder.harness.compareAsync(first, null);
  await folder.changeAsync();

  const now = await folder.harness.compareAsync(first, null);
  const between = await folder.harness.compareAsync(first, await folder.harness.checkpointAsync(null));

  assert.deepEqual(unchanged.changes, []);
  for (const result of [now, between])
    assert.deepEqual(result.changes.map(u => `${u.path} ${u.status.value}`).sort(),
      ["broken.asar Deleted", "build/app/resources/app.asar Modified", "empty.asar Modified", "folder.asar/in.txt Deleted"]);
});

it("restores archives that were changed or deleted, and undoes that restore", async t => {
  const folder = await ArchivesFolder.startAsync(t);
  const before = await folder.snapshotAsync();
  const checkpoint = await folder.harness.checkpointAsync(null);
  await folder.changeAsync();
  const changed = await folder.snapshotAsync();

  const restored = await folder.harness.restoreAsync(await folder.harness.planAsync(checkpoint));
  const afterRestore = await folder.snapshotAsync();
  const undone = await folder.harness.restoreAsync(await folder.harness.planAsync(restored.before ?? assert.fail("The restore took no checkpoint before it.")));

  assert.deepEqual([restored.outcome, undone.outcome], [RestoreOutcome.Restored, RestoreOutcome.Restored]);
  assert.deepEqual(afterRestore, before);
  assert.deepEqual(await folder.snapshotAsync(), changed);
});

it("takes the next checkpoint of an unchanged archive, and deletes the folder's store", async t => {
  const folder = await ArchivesFolder.startAsync(t);
  await folder.harness.checkpointAsync(null);

  const second = await folder.harness.checkpointAsync(null);
  await folder.harness.deleteFolderAsync(false);

  assert.deepEqual(second.unreadPaths, []);
  assert.deepEqual(await folder.harness.listAsync(), []);
});
