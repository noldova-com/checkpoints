/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";

import "@noldova/context.core";

import { DeviceChange } from "../models/device-change.ts";
import { JournalRecordType } from "../models/journal-record-type.ts";
import type { JournalRecord } from "../models/journal-record.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import type { RestoreScript } from "../models/restore-script.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { RelativePath } from "./relative-path.ts";
import { RestorePaths } from "./restore-paths.ts";

// A small file a restore writes into its own folder before it changes anything else, by which a stopped one knows the restored
// folder again when its drive got another number. A copy of the folder has another such file, with a change time of its own.
export class RestoreMark {
  // Writes the mark, and gives what the journal keeps of it: the file's own number and its change time.
  public static async writeAsync(run: RestoreRun): Promise<string> {
    const location = RestoreMark.locationOf(run.folder, run.script);
    const handle = await DiskFiles.promises.open(location, Resources.exclusiveWriteFlag);
    try {
      await handle.writeFile(run.script.restoreId);
      await handle.sync();
    }
    finally {
      await handle.close();
    }
    return RestoreMark.identityOf(await DiskFiles.promises.lstat(location, { bigint: true }));
  }

  // The change of the drive's number since the journal was written, when the folder is the same one under another number, and null
  // otherwise. A restore that hadn't begun to change the folder has no mark yet, so its own folder, whose name is random, tells it: the
  // folder's own number alone doesn't, as the roots of all drives of one kind have the same.
  public static async changeAsync(folder: string, script: RestoreScript, records: readonly JournalRecord[]): Promise<DeviceChange | null> {
    const stats = await RestorePaths.lstatAsync(folder);
    if (Object.isNull(stats) || !RestorePaths.isFolder(stats))
      return null;
    const change = DeviceChange.between(script.folders.get("") ?? "", RestorePaths.fileIdOf(stats));
    const applying = records.find(t => t.type === JournalRecordType.Applying);
    if (Object.isNull(change))
      return null;
    if (Object.isUndefined(applying))
      return RestorePaths.isFolder(await RestorePaths.lstatAsync(RestorePaths.locationOf(folder, script.staging))) ? change : null;
    const mark = await RestorePaths.lstatAsync(RestoreMark.locationOf(folder, script));
    return !Object.isNull(mark) && RestoreMark.identityOf(mark) === applying.fileId ? change : null;
  }

  // Whether the mark holds only what the restore wrote.
  public static async isWholeAsync(run: RestoreRun): Promise<boolean> {
    return await Failures.recoverAsync(DiskFiles.promises.readFile(RestoreMark.locationOf(run.folder, run.script), Resources.utf8Encoding).then(t => t === run.script.restoreId),
      t => t instanceof Error, false);
  }

  public static locationOf(folder: string, script: RestoreScript): string {
    return RestorePaths.locationOf(folder, RelativePath.join(script.staging, Resources.restoreMarkFile));
  }

  private static identityOf(mark: BigIntStats): string {
    return Resources.formatRestoreMark(mark.ino, mark.ctimeNs);
  }
}
