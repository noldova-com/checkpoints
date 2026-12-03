/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { watch } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import { FileEventTry } from "./file-event-try.fixture.ts";

// Whether the system's file events reach a watch within the second Git's fsmonitor daemon waits for its cookie file's
// event before it answers that anything may have changed. Where fseventsd lags, as on a busy Mac, a watch's test can't
// pass, so it fails here naming the machine's delay rather than the module's walk. A lagging Mac lets an event through in
// time now and then, so it takes several in a row. A try whose wait ended well after it was due says only that the test
// process stalled, so it counts neither way and the next try takes its place.
export class FileEventsFixture {
  public static readonly cookieWaitMilliseconds: number = 1_000;
  public static readonly boundMilliseconds: number = 60_000;
  public static readonly timelyInARow: number = 3;
  public static readonly stallMilliseconds: number = 250;
  private static readonly cookieTimeout: string = "cookie_result";

  public static async requireTimelyAsync(folder: string, write: (file: string) => Promise<void> = async t => await writeFile(t, String.empty),
    cookieWait: number = FileEventsFixture.cookieWaitMilliseconds, bound: number = FileEventsFixture.boundMilliseconds,
    stall: number = FileEventsFixture.stallMilliseconds): Promise<void> {
    await mkdir(folder, { recursive: true });
    const written = new Map<string, number>();
    const arrived = new Map<string, number>();
    const waiters = new Map<string, () => void>();
    const watcher = watch(folder, (_, name) => {
      if (Object.isNull(name) || arrived.has(name) || !written.has(name))
        return;
      arrived.set(name, performance.now());
      waiters.get(name)?.();
    });
    const began = performance.now();
    let timely = 0;
    let late = 0;
    try {
      for (let tries = 1; ; tries++) {
        const name = `cookie-${tries}`;
        const due = performance.now() + cookieWait;
        const outcome = new Promise<FileEventTry>(resolve => {
          const timer = setTimeout(() => resolve(performance.now() - due > stall ? FileEventTry.Stalled : FileEventTry.Late), cookieWait);
          waiters.set(name, () => {
            clearTimeout(timer);
            resolve(FileEventTry.Seen);
          });
        });
        written.set(name, performance.now());
        await write(path.join(folder, name));
        const result = await outcome;
        if (result === FileEventTry.Seen)
          timely++;
        else if (result === FileEventTry.Late) {
          timely = 0;
          late++;
        }
        if (timely === FileEventsFixture.timelyInARow)
          return;
        const waited = Math.round(performance.now() - began);
        if (waited >= bound)
          assert.fail(late === 0 ? FileEventsFixture.formatStalled(tries, waited, cookieWait) : FileEventsFixture.formatLate(tries, waited, cookieWait, FileEventsFixture.latestOf(written, arrived)));
      }
    }
    finally {
      watcher.close();
    }
  }

  // Fails when the daemon wrote that it stopped waiting for its cookie file's event, which a lag that began after the
  // check above leaves as its only sign. The daemon writes the same when it can't see its cookie at all, so the message
  // names the delay as the likely cause, not the only one.
  public static requireCookieSeen(written: string): void {
    if (written.includes(FileEventsFixture.cookieTimeout))
      assert.fail(`Git's fsmonitor daemon stopped waiting for its cookie file's event and answered that anything may have changed. This machine's file events reached a watch within the daemon's ${FileEventsFixture.cookieWaitMilliseconds} ms wait shortly before, so the likely cause is a delay in them, FSEvents on macOS, that began since; if this machine's events stay on time, look at the daemon's setup, such as its Git folder and work tree. It wrote: ${written.trim()}`);
  }

  private static latestOf(written: ReadonlyMap<string, number>, arrived: ReadonlyMap<string, number>): number | null {
    let latest: number | null = null;
    for (const [name, at] of arrived) {
      const lateness = Math.round(at - (written.get(name) ?? at));
      latest = Math.max(latest ?? lateness, lateness);
    }
    return latest;
  }

  private static formatStalled(tries: number, waited: number, cookieWait: number): string {
    return `The test process stalled past the ${cookieWait} ms the daemon waits for its cookie file in each of ${tries} tries over ${waited} ms, so whether this machine's file events arrive in time is unknown; this is the test process's load, not the machine's file events or the module.`;
  }

  private static formatLate(tries: number, waited: number, cookieWait: number, latest: number | null): string {
    const arrival = Object.isNull(latest) ? "none of their events arrived" : `the latest of their events arrived ${latest} ms after its file was written`;
    return `This machine's file events, FSEvents on macOS, are too slow for Git's fsmonitor daemon: no ${FileEventsFixture.timelyInARow} files in a row of ${tries} written over ${waited} ms gave their events within the ${cookieWait} ms the daemon waits for its cookie file, and ${arrival}. The daemon then answers that anything may have changed, so the compare walks; this is the machine's file-event delay, not the module's.`;
  }
}
