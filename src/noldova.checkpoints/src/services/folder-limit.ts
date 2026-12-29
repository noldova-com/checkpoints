/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */


import { FolderWalkStalledException } from "../exceptions/folder-walk-stalled.exception.ts";
import { Resources } from "../resources.ts";
import { Clock } from "./clock.ts";
import { CommandDeadline } from "./command-deadline.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";

// Ends work that reads a folder with FolderWalkStalledException when nothing in the folder answers within the idle limit,
// as when a file system call on a hung network drive never returns, or with the signal's reason once it aborts; the work
// restarts the deadline at each answer. A call that never returns can't be stopped, so the work is left waiting for it.
export class FolderLimit {
  private readonly clock: Clock;

  public constructor(clock: Clock = Clock.system) {
    this.clock = clock;
  }

  public async isFolderAsync(folder: string, signal: AbortSignal): Promise<boolean> {
    return await this.runAsync(folder, signal, () => Failures.recoverAsync(DiskFiles.promises.stat(folder).then(t => t.isDirectory()), t => Failures.isAbsent(t), false));
  }

  public async runAsync<T>(folder: string, signal: AbortSignal, work: (deadline: CommandDeadline) => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    const deadline = new CommandDeadline(signal, Resources.walkIdleMilliseconds, this.clock);
    const { promise: stalled, reject } = Promise.withResolvers<never>();
    const halt = (): void => reject(deadline.hasExpired ? new FolderWalkStalledException(folder, Resources.walkIdleMilliseconds) : signal.reason);
    deadline.signal.addEventListener("abort", halt, { once: true });
    try {
      return await Promise.race([work(deadline), stalled]);
    }
    finally {
      deadline.signal.removeEventListener("abort", halt);
      deadline.clear();
    }
  }
}
