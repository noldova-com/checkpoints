/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { JournalRecordType } from "../models/journal-record-type.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import { RelativePath } from "./relative-path.ts";
import { RestorePaths } from "./restore-paths.ts";

// Tells where on the disk the paths of a restore's script are now. A folder the restore gave another name, in other letter case, may have its
// old one back, wherever an undo came to, so each folder is looked up once, from the top.
export class RestoredPlaces {
  private readonly oldNames: ReadonlyMap<string, string>;
  private readonly places: Map<string, string | null> = new Map([["", ""]]);
  private readonly run: RestoreRun;

  public constructor(run: RestoreRun) {
    this.oldNames = new Map(run.journal.records.filter(t => t.type === JournalRecordType.Renamed).map(t => [t.readPath(), path.posix.basename(t.readFrom())]));
    this.run = run;
  }

  // Gives null when a folder above the path isn't one in the restored folder, as a link leads to files that aren't in it.
  public async findAsync(relativePath: string): Promise<string | null> {
    const folder = await this.folderAsync(RelativePath.parentOf(relativePath));
    return Object.isNull(folder) ? null : RelativePath.join(folder, path.posix.basename(relativePath));
  }

  private async folderAsync(relativePath: string): Promise<string | null> {
    const known = this.places.get(relativePath);
    if (!Object.isUndefined(known))
      return known;
    const named = await this.findAsync(relativePath);
    const place = Object.isNull(named) ? null : await this.nowAsync(relativePath, named);
    this.places.set(relativePath, place);
    return place;
  }

  private async nowAsync(relativePath: string, named: string): Promise<string | null> {
    const oldName = this.oldNames.get(relativePath);
    const isRenamedBack = !Object.isUndefined(oldName) && !await RestorePaths.hasExactNameAsync(this.run.locationOf(named));
    const place = isRenamedBack ? RelativePath.join(RelativePath.parentOf(named), oldName) : named;
    return RestorePaths.isFolder(await RestorePaths.lstatAsync(this.run.locationOf(place))) ? place : null;
  }
}
