/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ChildProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { PassThrough } from "node:stream";

import { OwnedProcess, ProcessExit } from "@noldova/desktop.runtime";

import type { FsmonitorAnswer } from "../../src/models/fsmonitor-answer.ts";

// A child process with streams of its own, standing in for the daemon's process.
export class StreamChild extends ChildProcess implements ChildProcessWithoutNullStreams {
  public override stdin: PassThrough = new PassThrough();
  public override stdout: PassThrough = new PassThrough();
  public override stderr: PassThrough = new PassThrough();
  public override readonly stdio: ChildProcessWithoutNullStreams["stdio"] = [this.stdin, this.stdout, this.stderr, undefined, undefined];
}

// A daemon a test ends when it likes, answering each query with the next answer it was given, and counting its stops.
export class Daemon {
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
