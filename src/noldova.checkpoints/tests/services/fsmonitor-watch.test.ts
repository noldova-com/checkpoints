/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { ChildProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { access, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import { OwnedProcess, ProcessExit } from "@noldova/desktop.runtime";

import { FsmonitorAnswer } from "../../src/models/fsmonitor-answer.ts";
import { FsmonitorEndpoint } from "../../src/services/fsmonitor-endpoint.ts";
import { FsmonitorWatch } from "../../src/services/fsmonitor-watch.ts";
import { LinkFixture } from "../fixtures/link.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

const withoutLinks = await LinkFixture.withoutLinksAsync();

class StreamChild extends ChildProcess implements ChildProcessWithoutNullStreams {
  public override stdin: PassThrough = new PassThrough();
  public override stdout: PassThrough = new PassThrough();
  public override stderr: PassThrough = new PassThrough();
  public override readonly stdio: ChildProcessWithoutNullStreams["stdio"] = [this.stdin, this.stdout, this.stderr, undefined, undefined];
}

// A daemon a test ends when it likes, answering each query with the next answer it was given, and counting its stops.
class Daemon {
  public readonly asked: string[] = [];
  public readonly answers: (FsmonitorAnswer | null)[];
  public readonly program: OwnedProcess;
  public stops: number = 0;
  public readonly exit: (exit: ProcessExit) => void;

  public constructor(...answers: readonly (FsmonitorAnswer | null)[]) {
    this.answers = [...answers];
    const { promise, resolve } = Promise.withResolvers<ProcessExit>();
    this.exit = resolve;
    this.program = new OwnedProcess(new StreamChild(), "git", new Date(), promise, async () => {
      this.stops++;
      resolve(new ProcessExit(null, "SIGTERM"));
      await Promise.resolve();
    });
  }

  public readonly start = async (): Promise<OwnedProcess> => await Promise.resolve(this.program);

  public readonly query = async (endpoint: string, token: string): Promise<FsmonitorAnswer | null> => {
    this.asked.push(`${endpoint} ${token}`);
    return await Promise.resolve(this.answers.shift() ?? null);
  };
}

// An endpoint that counts how often a watch released it.
class CountedEndpoint extends FsmonitorEndpoint {
  public released: number = 0;

  public constructor() {
    super("endpoint", null);
  }

  public override async closeAsync(): Promise<void> {
    this.released++;
    await Promise.resolve();
  }
}

const plain = new FsmonitorEndpoint("endpoint", null);

// What a watch noted, and why each time it was lost.
class Notes {
  public readonly noted: (string | null)[] = [];
  public readonly reasons: string[] = [];
  public readonly note = (path: string | null): void => {
    this.noted.push(path);
  };
  public readonly lose = (reason: string): void => {
    this.reasons.push(reason);
  };

  public get lost(): number {
    return this.reasons.length;
  }
}

describe("FsmonitorWatch", { concurrency: true }, () => {
  it("asks the daemon for its first token until its endpoint answers, every 50 ms, and asks with that token after", async () => {
    const daemon = new Daemon(null, null, new FsmonitorAnswer("t1", ["/"]), new FsmonitorAnswer("t2", ["a.txt"]));
    const clock = new ManualClock();
    const notes = new Notes();

    const opening = FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, clock, 0);
    await clock.tickOnceScheduledAsync(50);
    await clock.tickOnceScheduledAsync(50);
    const watch = await opening;
    await watch?.flushAsync();

    assert.deepEqual(daemon.asked, ["endpoint builtin:none", "endpoint builtin:none", "endpoint builtin:none", "endpoint t1"]);
    assert.deepEqual(notes.noted, ["a.txt"]);
  });

  it("notes each path changed since the last answer, without the slash the daemon puts after a folder, and asks with each next token", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []), new FsmonitorAnswer("t2", ["src/", "src/a.txt"]), new FsmonitorAnswer("t3", []));
    const notes = new Notes();
    const watch = await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, new ManualClock(), 0);

    await Promise.all([watch?.flushAsync(), watch?.flushAsync()]);

    assert.deepEqual(daemon.asked.slice(1), ["endpoint t1", "endpoint t2"]);
    assert.deepEqual(notes.noted, ["src", "src/a.txt"]);
  });

  it("notes that anything may have changed when the daemon says so, and keeps the daemon, asking with the token it gave", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []), new FsmonitorAnswer("t2", ["a.txt", "/"]), new FsmonitorAnswer("t3", ["b.txt"]));
    const notes = new Notes();
    const watch = await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, new ManualClock(), 0);

    await watch?.flushAsync();
    await watch?.flushAsync();

    assert.deepEqual(daemon.asked.slice(1), ["endpoint t1", "endpoint t2"]);
    assert.deepEqual(notes.noted, [null, "b.txt"]);
    assert.deepEqual([notes.lost, daemon.stops], [0, 0]);
  });

  it("ends the watch when the daemon's answer is unexpected or doesn't come, noting nothing", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []), null);
    const notes = new Notes();
    const watch = await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, new ManualClock(), 0);

    await watch?.flushAsync();

    assert.deepEqual(notes.noted, []);
    assert.deepEqual(notes.reasons, ["Git's fsmonitor daemon didn't answer within 5 s, or answered in a shape the watch can't read."]);
  });

  it("starts no daemon for a folder on a network or FUSE file system, by its statfs type, signed or not", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []));
    const nfs = 0x6969;
    const cifsSigned = 0xff534d42 | 0;
    const fuse = 0x65735546;

    const watches = await Promise.all([nfs, cifsSigned, fuse].map(async u => await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, () => undefined,
      () => undefined, new ManualClock(), u)));

    assert.deepEqual([watches, daemon.asked], [[null, null, null], []]);
  });

  it("gives no watch, stopping the daemon, when it exits before it answers, as for a folder on a network drive", async () => {
    const daemon = new Daemon();
    const clock = new ManualClock();
    const notes = new Notes();

    const opening = FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, clock, 0);
    await clock.scheduledWithoutIoAsync("the daemon's next try");
    daemon.exit(new ProcessExit(128, null));
    await setImmediate();
    clock.tick(50);

    assert.equal(await opening, null);
    assert.deepEqual([daemon.asked.length, daemon.stops, notes.lost], [1, 1, 0]);
  });

  it("gives no watch, stopping the daemon, when it hasn't answered after 100 tries", async () => {
    const daemon = new Daemon();
    const clock = new ManualClock();
    const opening = FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, () => undefined, () => undefined, clock, 0);

    for (let tries = 1; tries <= 100; tries++)
      await clock.tickOnceScheduledAsync(50);

    assert.equal(await opening, null);
    assert.deepEqual([daemon.asked.length, daemon.stops], [100, 1]);
  });

  it("ends once when the daemon exits on its own, and asks nothing after", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []));
    const notes = new Notes();
    const watch = await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, new ManualClock(), 0);

    daemon.exit(new ProcessExit(1, null));
    await setImmediate();
    await watch?.flushAsync();

    assert.deepEqual([notes.reasons, daemon.asked.length, notes.noted], [["Git's fsmonitor daemon exited."], 1, []]);
  });

  it("stops the daemon when closed, without telling of a loss or asking anything after", async () => {
    const daemon = new Daemon(new FsmonitorAnswer("t1", []));
    const notes = new Notes();
    const watch = await FsmonitorWatch.openAsync(daemon.start, plain, daemon.query, notes.note, notes.lose, new ManualClock(), 0);

    await watch?.close();
    await daemon.program.exited;
    await setImmediate();
    await watch?.flushAsync();

    assert.deepEqual([daemon.stops, notes.lost, daemon.asked.length], [1, 0, 1]);
  });

  it("closes without a failure when stopping the daemon fails", async () => {
    const { promise, resolve } = Promise.withResolvers<ProcessExit>();
    const program = new OwnedProcess(new StreamChild(), "git", new Date(), promise, async () => await Promise.reject(new Error("gone")));
    const watch = await FsmonitorWatch.openAsync(async () => await Promise.resolve(program), plain, async () => await Promise.resolve(new FsmonitorAnswer("t1", [])),
      () => undefined, () => undefined, new ManualClock(), 0);

    await watch?.close();
    resolve(new ProcessExit(0, null));

    assert.ok(watch instanceof FsmonitorWatch);
  });

  it("releases its endpoint when it starts no daemon, gives no watch, ends or is closed", async () => {
    const [remote, failed, ended, closed] = [new CountedEndpoint(), new CountedEndpoint(), new CountedEndpoint(), new CountedEndpoint()];
    const silent = new Daemon();
    const exiting = new Daemon(new FsmonitorAnswer("t1", []));
    const closing = new Daemon(new FsmonitorAnswer("t1", []));
    const clock = new ManualClock();

    const watches = [await FsmonitorWatch.openAsync(silent.start, remote, silent.query, () => undefined, () => undefined, clock, 0x6969)];
    const opening = FsmonitorWatch.openAsync(silent.start, failed, silent.query, () => undefined, () => undefined, clock, 0);
    await clock.scheduledWithoutIoAsync("the daemon's next try");
    silent.exit(new ProcessExit(128, null));
    await setImmediate();
    clock.tick(50);
    watches.push(await opening);
    await FsmonitorWatch.openAsync(exiting.start, ended, exiting.query, () => undefined, () => undefined, clock, 0);
    exiting.exit(new ProcessExit(1, null));
    await (await FsmonitorWatch.openAsync(closing.start, closed, closing.query, () => undefined, () => undefined, clock, 0))?.close();
    await closing.program.exited;
    await setImmediate();

    assert.deepEqual([watches, [remote, failed, ended, closed].map(u => u.released)], [[null, null], [1, 1, 1, 1]]);
  });

  it("closes its endpoint, removing the link's folder, and fails with the start's error when the daemon can't start", { skip: withoutLinks }, async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fsw-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const gitFolder = path.join(folder, "g".repeat(110 - folder.length));
    await mkdir(gitFolder);
    const endpoint = await FsmonitorEndpoint.openAsync(gitFolder, "linux");
    const failure = new Error("The daemon didn't start.");
    const daemon = new Daemon(new FsmonitorAnswer("t1", []));

    await assert.rejects(FsmonitorWatch.openAsync(async () => await Promise.reject(failure), endpoint, daemon.query, () => undefined, () => undefined,
      new ManualClock(), 0), failure);

    await assert.rejects(access(path.dirname(endpoint.path)), { code: "ENOENT" });
    assert.deepEqual(daemon.asked, []);
  });
});
