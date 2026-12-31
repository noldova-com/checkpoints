/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { FolderTurns } from "../models/folder-turns.ts";

export class FolderQueue {
  private readonly turns: Map<string, FolderTurns> = new Map();

  // Runs an operation alone: after every one that came before it.
  public async runAsync<T>(identity: string, operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const before = this.turns.get(identity);
    const previous = Object.isUndefined(before) ? Promise.resolve() : Promise.all([before.alone, ...before.shared]);
    return await this.enterAsync(identity, previous, operation, signal, t => new FolderTurns(t, []));
  }

  // Runs an operation beside the others that share the folder: after the last one before it that runs alone.
  public async shareAsync<T>(identity: string, operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const { alone, shared } = this.turns.get(identity) ?? new FolderTurns(Promise.resolve(), []);
    return await this.enterAsync(identity, alone, operation, signal, t => new FolderTurns(alone, [...shared, t]));
  }

  private async enterAsync<T>(identity: string, previous: Promise<unknown>, operation: () => Promise<T>, signal: AbortSignal,
    turnsOf: (tail: Promise<unknown>) => FolderTurns): Promise<T> {
    const { promise: cancelled, reject } = Promise.withResolvers<never>();
    const cancel = (): void => reject(signal.reason);
    const run = previous.then(() => {
      signal.removeEventListener("abort", cancel);
      signal.throwIfAborted();
      return operation();
    });
    const tail: Promise<unknown> = Promise.allSettled([run]).then(() => this.leave(identity, tail));
    this.turns.set(identity, turnsOf(tail));
    if (signal.aborted)
      cancel();
    else
      signal.addEventListener("abort", cancel, { once: true });
    try {
      return await Promise.race([run, cancelled]);
    }
    finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  private leave(identity: string, tail: Promise<unknown>): void {
    const turns = this.turns.get(identity);
    if (Object.isUndefined(turns))
      return;
    const shared = turns.shared.filter(t => t !== tail);
    if (shared.length === 0 && (turns.alone === tail || turns.shared.length > 0))
      this.turns.delete(identity);
    else
      this.turns.set(identity, new FolderTurns(turns.alone, shared));
  }
}
