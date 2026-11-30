/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class FolderQueue {
  private readonly tails: Map<string, Promise<unknown>> = new Map();

  public async runAsync<T>(identity: string, operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
    const previous = this.tails.get(identity) ?? Promise.resolve();
    const { promise: cancelled, reject } = Promise.withResolvers<never>();
    const cancel = (): void => reject(signal.reason);
    const run = previous.then(() => {
      signal.removeEventListener("abort", cancel);
      signal.throwIfAborted();
      return operation();
    });
    const tail: Promise<unknown> = Promise.allSettled([run]).then(() => {
      if (this.tails.get(identity) === tail)
        this.tails.delete(identity);
    });
    this.tails.set(identity, tail);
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
}
