/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { OwnedProcess } from "@noldova/desktop.runtime";

import type { FsmonitorAnswer } from "../models/fsmonitor-answer.ts";
import type { WatchHandle } from "../models/watch-opener.ts";
import { Resources } from "../resources.ts";
import type { Clock } from "./clock.ts";
import type { FsmonitorEndpoint } from "./fsmonitor-endpoint.ts";

export type FsmonitorQuery = (endpoint: string, token: string) => Promise<FsmonitorAnswer | null>;

// A folder's watch through Git's fsmonitor daemon, for macOS and Windows, whose own watches Node can't flush: the daemon
// flushes them before it answers a query with a cookie file in the store's git dir, so a query gives every change made
// before it. A query that answers "anything may have changed" keeps the daemon, as Git's own client does, and takes its
// token, so the next query asks from it; an unexpected answer, or none, and the daemon's exit end the watch.
export class FsmonitorWatch implements WatchHandle {
  private readonly endpoint: FsmonitorEndpoint;
  private readonly lose: (reason: string) => void;
  private readonly note: (path: string | null) => void;
  private readonly program: OwnedProcess;
  private readonly query: FsmonitorQuery;
  private flushing: Promise<void> = Promise.resolve();
  private isEnded: boolean = false;
  private token: string;

  private constructor(program: OwnedProcess, endpoint: FsmonitorEndpoint, token: string, note: (path: string | null) => void, lose: (reason: string) => void, query: FsmonitorQuery) {
    this.endpoint = endpoint;
    this.lose = lose;
    this.note = note;
    this.program = program;
    this.query = query;
    this.token = token;
  }

  // Starts the daemon and asks it for its first token, again every 50 ms while its endpoint isn't there yet, for 5 s at
  // most; null when the daemon exits first, as for a folder on a network drive, which it refuses, or doesn't answer. A
  // folder on a network or FUSE file system, by its statfs type, isn't watched: a change made from another machine, or
  // by a FUSE file system's own process, gives the system's watch no event. A start that fails closes the endpoint and
  // fails with the start's error. `startTries` is a timing seam, for a test
  // that runs the shipped daemon to wait for it as long as the suite's hang limit.
  public static async openAsync(start: () => Promise<OwnedProcess>, endpoint: FsmonitorEndpoint, query: FsmonitorQuery, note: (path: string | null) => void,
    lose: (reason: string) => void, clock: Clock, fileSystemType: number, startTries: number = Resources.fsmonitorStartTries): Promise<FsmonitorWatch | null> {
    if (Resources.remoteFileSystemTypes.includes(fileSystemType >>> 0)) {
      await endpoint.closeAsync();
      return null;
    }
    let program: OwnedProcess;
    try {
      program = await start();
    }
    catch (error) {
      await endpoint.closeAsync();
      throw error;
    }
    let hasExited = false;
    void program.exited.then(() => {
      hasExited = true;
    });
    for (let tries = 0; tries < startTries && !hasExited; tries++) {
      const answer = await query(endpoint.path, Resources.fsmonitorUnknownToken);
      if (!Object.isNull(answer)) {
        const watch = new FsmonitorWatch(program, endpoint, answer.token, note, lose, query);
        void program.exited.then(() => watch.end());
        return watch;
      }
      await new Promise<void>(resolve => clock.schedule(resolve, Resources.fsmonitorStartMilliseconds));
    }
    await program.stopAsync();
    await endpoint.closeAsync();
    return null;
  }

  // Asks the daemon to quit, as `git fsmonitor--daemon stop` does, and stops its process at the same time: on Windows no
  // signal reaches it, so without the question Desktop would wait its whole grace period for it and then end it. The
  // question's answer isn't waited for: a daemon that doesn't quit is ended after the grace period. A daemon that has
  // exited isn't asked, since another one could listen at the endpoint by then.
  public async close(): Promise<void> {
    if (!this.isEnded)
      void this.query(this.endpoint.path, Resources.fsmonitorQuitCommand);
    this.isEnded = true;
    await this.program.stopAsync().catch(() => undefined);
    await this.endpoint.closeAsync();
  }

  public async flushAsync(): Promise<void> {
    const flush = this.flushing.then(async () => await this.takeAsync());
    this.flushing = flush;
    await flush;
  }

  private async takeAsync(): Promise<void> {
    if (this.isEnded)
      return;
    const answer = await this.query(this.endpoint.path, this.token);
    if (Object.isNull(answer)) {
      this.lose(Resources.watchUnansweredReason);
      return;
    }
    this.token = answer.token;
    if (answer.isTrivial) {
      this.note(null);
      return;
    }
    for (const path of answer.paths)
      this.note(path.endsWith(Resources.relativePathSeparator) ? path.slice(0, -1) : path);
  }

  // Tells of the loss and leaves the endpoint to the close the loss brings, which waits for it, so a failure to remove its
  // link's folder reaches the one that logs it rather than going unhandled.
  private end(): void {
    if (this.isEnded)
      return;
    this.isEnded = true;
    this.lose(Resources.watchExitedReason);
  }
}
