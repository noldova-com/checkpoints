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
    const { alone, shared } = this.turnsOf(identity);
    return await this.enterAsync(identity, Promise.all([alone, ...shared]), operation, signal, t => new FolderTurns(t, []));
  }

  // Runs an operation beside the others that share the folder: after the last one before it that runs alone.
  public async shareAsync<T>(identity: string, operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const { alone, shared } = this.turnsOf(identity);
    return await this.enterAsync(identity, alone, operation, signal, t => new FolderTurns(alone, [...shared, t]));
  }

  private async enterAsync<T>(identity: string, previous: Promise<unknown>, operation: () => Promise<T>, signal: AbortSignal,
    withTail: (tail: Promise<unknown>) => FolderTurns): Promise<T> {
    const { promise: cancelled, reject } = Promise.withResolvers<never>();
    const cancel = (): void => reject(signal.reason);
    const run = previous.then(() => {
      signal.removeEventListener("abort", cancel);
      signal.throwIfAborted();
      return operation();
    });
    const tail: Promise<unknown> = Promise.allSettled([run]).then(() => this.leave(identity, tail));
    this.turns.set(identity, withTail(tail));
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
    const { alone, shared } = this.turnsOf(identity);
    const left = shared.filter(t => t !== tail);
    if (left.length === 0 && (alone === tail || shared.length > 0))
      this.turns.delete(identity);
    else
      this.turns.set(identity, new FolderTurns(alone, left));
  }

  private turnsOf(identity: string): FolderTurns {
    return this.turns.get(identity) ?? new FolderTurns(Promise.resolve(), []);
  }
}
