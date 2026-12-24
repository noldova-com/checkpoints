/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { FolderStore } from "../../src/models/folder-store.ts";
import { FsmonitorAnswer } from "../../src/models/fsmonitor-answer.ts";
import type { StoreWatchOpener } from "../../src/models/watch-opener.ts";
import { Resources } from "../../src/resources.ts";
import { FolderWatch } from "../../src/services/folder-watch.ts";
import { FsmonitorEndpoint } from "../../src/services/fsmonitor-endpoint.ts";
import { FsmonitorWatch } from "../../src/services/fsmonitor-watch.ts";
import { Daemon } from "./daemon.fixture.ts";
import { ManualClock } from "./manual-clock.fixture.ts";

// An opener that watches each folder through the real fsmonitor watch over a scripted daemon. Each watch takes the next
// link folder and number of answers it was given, or none and three; a link folder whose path holds a NUL byte makes
// removing it fail, as a removal the system refuses does, on every system.
export class DaemonOpener {
  public readonly daemons: Daemon[] = [];
  private readonly answers: number[];
  private readonly linkFolders: (string | null)[];

  public constructor(linkFolders: readonly (string | null)[], answers: readonly number[] = []) {
    this.answers = [...answers];
    this.linkFolders = [...linkFolders];
  }

  public readonly open: StoreWatchOpener = async (_store, _folder, note, lose) => {
    const daemon = new Daemon(...Array.from({ length: this.answers.shift() ?? 3 }, (_, index) => new FsmonitorAnswer(`t${index + 1}`, [])));
    this.daemons.push(daemon);
    return await FsmonitorWatch.openAsync(daemon.start, new FsmonitorEndpoint("endpoint", this.linkFolders.shift() ?? null), daemon.query, note, lose,
      new ManualClock(), 0);
  };
}

// A folder's watch through the real fsmonitor watch that a failure ended: why closing it failed, or null, and how often
// its daemon was stopped.
export class ClosedWatch {
  public readonly failure: string | null;
  public readonly stops: number;

  public constructor(failure: string | null, stops: number) {
    this.failure = failure;
    this.stops = stops;
  }

  public static async closeAsync(linkFolder: string | null): Promise<ClosedWatch> {
    const watch = new FolderWatch("/folder");
    const opener = new DaemonOpener([linkFolder], [1]);
    const handle = await opener.open(new FolderStore("/module", "a"), "/folder", t => watch.note(t), t => watch.fail(t), Resources.neverCancelled);
    assert.ok(handle);
    watch.attach(handle);
    watch.fail("Git's fsmonitor daemon exited.");
    return new ClosedWatch(await watch.closedAsync(), opener.daemons[0]?.stops ?? 0);
  }
}
