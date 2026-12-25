/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { RestorePlan } from "@noldova/checkpoints.protocol";

import type { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import type { PreparedRestore } from "./prepared-restore.fixture.ts";

/** A folder changed since its checkpoint, which goes back to that state for the next stopped restore, so many of them share one store. */
export class PreparedFolder {
  private static readonly LINK: string = "link:";

  public readonly harness: CheckpointsHarness;
  public readonly now: PreparedRestore["saved"];
  public readonly prepared: PreparedRestore;

  public constructor(harness: CheckpointsHarness, prepared: PreparedRestore, now: PreparedRestore["saved"]) {
    this.harness = harness;
    this.now = now;
    this.prepared = prepared;
  }

  /** Empties the folder and makes each file, folder and link of the state before the restores anew, then plans the restore. */
  public async planAsync(): Promise<RestorePlan> {
    for (const name of await readdir(this.harness.folder))
      await rm(path.join(this.harness.folder, name), { recursive: true });
    for (const [name, content] of this.now) {
      const location = path.join(this.harness.folder, ...name.split("/"));
      if (Object.isNull(content))
        await mkdir(location);
      else if (content.startsWith(PreparedFolder.LINK))
        await symlink(content.slice(PreparedFolder.LINK.length), location, "file");
      else
        await writeFile(location, Buffer.from(content, "base64"));
    }
    return await this.harness.planAsync(this.prepared.checkpoint);
  }
}
