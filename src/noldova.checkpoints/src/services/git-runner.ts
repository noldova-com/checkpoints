/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";
import { pipeline, Transform, type Readable } from "node:stream";

import "@noldova/context.core";
import { ProcessRequest, type IRuntimePartContext, type OwnedProcess } from "@noldova/desktop.runtime";

import { GitStoppedException } from "../exceptions/git-stopped.exception.ts";
import type { FolderStore } from "../models/folder-store.ts";
import type { GitBuild } from "../models/git-build.ts";
import type { GitLimits } from "../models/git-limits.ts";
import { ImportResult } from "../models/import-result.ts";
import type { ScheduledCall } from "../models/scheduled-call.ts";
import { Resources } from "../resources.ts";
import { Clock } from "./clock.ts";
import { CommandDeadline } from "./command-deadline.ts";
import { Failures } from "./failures.ts";
import { GitProcess } from "./git-process.ts";
import { InputWriter } from "./input-writer.ts";

export class GitRunner {
  private readonly build: GitBuild;
  private readonly clock: Clock;
  private readonly context: IRuntimePartContext;
  private readonly idleStops: Set<Promise<void>> = new Set();
  private readonly limits: GitLimits;
  private readonly live: Map<string, Map<string, GitProcess>> = new Map();
  private readonly timers: Map<string, ScheduledCall> = new Map();
  private readonly using: Map<string, number> = new Map();

  public constructor(context: IRuntimePartContext, build: GitBuild, limits: GitLimits, clock: Clock = Clock.system) {
    this.build = build;
    this.clock = clock;
    this.context = context;
    this.limits = limits;
  }

  public async batchAsync<T>(store: FolderStore, input: string, read: (output: GitProcess) => Promise<T>, signal: AbortSignal): Promise<T> {
    return await this.limitAsync(signal, this.limits.batchIdleMilliseconds, Resources.catFileCommand, async deadline => await this.useAsync(store, Resources.catFileCommand,
      [Resources.batchCommandOption, Resources.bufferOption], "", async running => {
        const [, output] = await Promise.all([running.input.writeAsync(`${input}${Resources.batchFlush}`), read(running)]);
        return output;
      }, signal, deadline));
  }

  public async importAsync<T>(store: FolderStore, write: (input: InputWriter) => Promise<T>, signal: AbortSignal): Promise<ImportResult<T>> {
    return await this.limitAsync(signal, this.limits.batchIdleMilliseconds, Resources.fastImportCommand, async deadline => await this.useAsync(store, Resources.fastImportCommand,
      Resources.fastImportOptions, Resources.fastImportHeader, async (running): Promise<ImportResult<T>> => {
        const written = await write(running.input);
        if (running.input.isStopped) {
          await running.endAsync("", this.limits.stopMilliseconds);
          return new ImportResult(written, null);
        }
        running.input.stopMetering();
        await running.input.writeAsync(Resources.fastImportCheckpoint);
        return new ImportResult(written, await running.readLineAsync());
      }, signal, deadline));
  }

  public async stopStoreAsync(store: FolderStore, commands: readonly string[] = [Resources.catFileCommand, Resources.fastImportCommand]): Promise<void> {
    await this.stopFolderAsync(store.folder, commands);
  }

  public async stopAllAsync(): Promise<void> {
    await Promise.all([...this.live.keys()].map(t => this.stopFolderAsync(t, [Resources.catFileCommand, Resources.fastImportCommand])));
    await Promise.all(this.idleStops);
  }

  public async runAsync(store: FolderStore, command: string, commandArguments: readonly string[], input: Uint8Array | string, signal: AbortSignal): Promise<Buffer> {
    return await this.readAsync(store, command, commandArguments, input, t => GitRunner.readAllAsync(t), signal);
  }

  public async runLongAsync(store: FolderStore, command: string, commandArguments: readonly string[], signal: AbortSignal): Promise<Buffer> {
    return await this.executeAsync(store, command, commandArguments, "", t => GitRunner.readAllAsync(t), signal, signal);
  }

  public async readAsync<T>(
    store: FolderStore,
    command: string,
    commandArguments: readonly string[],
    input: Uint8Array | string,
    read: (output: Readable) => Promise<T>,
    signal: AbortSignal): Promise<T> {
    return await this.limitAsync(signal, this.limits.commandMilliseconds, command, async deadline => await this.executeAsync(store, command, commandArguments, input, read, signal,
      deadline.signal));
  }

  public async readLongAsync<T>(
    store: FolderStore,
    command: string,
    commandArguments: readonly string[],
    input: Uint8Array | string,
    read: (output: Readable) => Promise<T>,
    signal: AbortSignal): Promise<T> {
    return await this.limitAsync(signal, this.limits.batchIdleMilliseconds, command, async deadline => await this.executeAsync(store, command, commandArguments, input,
      async output => await read(GitRunner.watchedOf(output, deadline)), signal, deadline.signal));
  }

  // Runs Git's fsmonitor daemon for the folder in the foreground, so the runtime owns it and ends it with the module, at
  // its stop and after a crash, where `start` would leave the runtime's process group; what it writes is drained, so a
  // full pipe never stalls it. The caller gives the real paths of the store's Git folder and of the folder.
  public async startDaemonAsync(store: FolderStore, gitFolder: string, workTree: string): Promise<OwnedProcess> {
    const program = await this.context.startProcessAsync(new ProcessRequest(this.build.program, [Resources.fsmonitorDaemonCommand, Resources.daemonRunArgument],
      store.folder, { ...this.environmentOf(store), [Resources.gitDirVariable]: gitFolder, [Resources.gitWorkTreeVariable]: workTree }));
    program.input.end();
    program.output.resume();
    program.errors.resume();
    return program;
  }

  public async startOnceAsync(moduleFolder: string, signal: AbortSignal): Promise<number> {
    const started = this.clock.elapsed();
    return await this.limitAsync(signal, this.limits.commandMilliseconds, Resources.gitVersionArgument, async deadline => {
      const program = await this.context.startProcessAsync(new ProcessRequest(this.build.program, [Resources.gitVersionArgument], this.build.execPath,
        this.isolationOf(moduleFolder, path.join(moduleFolder, Resources.emptyFile)), [], deadline.signal));
      program.input.end();
      const [exit, , errors] = await Promise.all([program.exited, GitRunner.readAllAsync(program.output), GitRunner.readAllAsync(program.errors)]);
      signal.throwIfAborted();
      if (exit.code !== 0) {
        const written = errors.toString(Resources.utf8Encoding);
        throw deadline.signal.aborted ? new GitStoppedException(Resources.gitVersionArgument, written) : GitProcess.failureOf(Resources.gitVersionArgument, exit.code, written);
      }
      return this.clock.elapsed() - started;
    });
  }

  private async executeAsync<T>(
    store: FolderStore,
    command: string,
    commandArguments: readonly string[],
    input: Uint8Array | string,
    read: (output: Readable) => Promise<T>,
    signal: AbortSignal,
    stop: AbortSignal): Promise<T> {
    const program = await this.context.startProcessAsync(
      new ProcessRequest(this.build.program, [command, ...commandArguments], store.folder, this.environmentOf(store), [], stop)).catch((error: unknown) => {
      if (signal.aborted)
        throw signal.reason;
      throw stop.aborted ? new GitStoppedException(command, "") : error;
    });
    const writer = new InputWriter(program.input);
    const writing = writer.writeAsync(input).finally(() => writer.end());
    const reading = Promise.all([read(program.output), GitRunner.readAllAsync(program.errors), writing]);
    const closing = program.exited.then(async () => {
      if (await this.settlesWithinAsync(reading, this.limits.stopMilliseconds))
        return;
      this.context.log.write(Resources.formatGitOutputHeld(command, this.limits.stopMilliseconds));
      program.output.push(null);
      program.errors.push(null);
      await this.settlesWithinAsync(reading, this.limits.stopMilliseconds);
      program.output.destroy();
      program.errors.destroy();
    });
    const work = Promise.all([program.exited, reading, closing]);
    const [exit, [output, errors]] = await GitRunner.raceStopAsync(work, stop, program.exited).catch(async (error: unknown) => {
      if (!await this.settlesWithinAsync(program.stopAsync().then(() => program.exited), this.limits.stopMilliseconds))
        this.context.log.write(Resources.formatGitNotExited(command, this.limits.stopMilliseconds));
      await this.settlesWithinAsync(work, this.limits.stopMilliseconds);
      if (signal.aborted)
        throw signal.reason;
      throw stop.aborted ? new GitStoppedException(command, "") : error;
    });
    if (exit.code !== 0) {
      signal.throwIfAborted();
      const written = errors.toString(Resources.utf8Encoding);
      throw stop.aborted ? new GitStoppedException(command, written) : GitProcess.failureOf(command, exit.code, written);
    }
    return output;
  }

  private async useAsync<T>(
    store: FolderStore,
    command: string,
    commandArguments: readonly string[],
    first: string,
    use: (running: GitProcess) => Promise<T>,
    signal: AbortSignal,
    deadline: CommandDeadline): Promise<T> {
    const stop = deadline.signal;
    if (stop.aborted)
      throw stop.reason;
    this.timers.get(store.folder)?.cancel();
    this.timers.delete(store.folder);
    this.using.set(store.folder, this.usesOf(store.folder) + 1);
    try {
      const live = this.live.get(store.folder) ?? new Map<string, GitProcess>();
      this.live.set(store.folder, live);
      let found = live.get(command);
      if (Object.isUndefined(found) || found.hasExited) {
        found = await this.startLiveAsync(store, command, commandArguments, first);
        live.set(command, found);
      }
      const running = found;
      running.begin(deadline);
      let killing: Promise<void> = Promise.resolve();
      const kill = (): void => {
        killing = running.stopAsync();
      };
      stop.addEventListener("abort", kill, { once: true });
      let failure: unknown;
      let using: Promise<unknown> = Promise.resolve();
      try {
        if (stop.aborted)
          throw stop.reason;
        const used = use(running);
        using = used;
        return await GitRunner.raceStopAsync(used, stop);
      }
      catch (error) {
        if (stop.aborted)
          running.input.abandon(new GitStoppedException(command, ""));
        if (live.get(command) === running)
          live.delete(command);
        if (command === Resources.fastImportCommand && !stop.aborted)
          await running.endAsync("", this.limits.stopMilliseconds);
        else if (!await this.settlesWithinAsync(running.stopAsync().then(() => running.exited), this.limits.stopMilliseconds))
          this.context.log.write(Resources.formatGitNotExited(command, this.limits.stopMilliseconds));
        await this.settlesWithinAsync(using, this.limits.stopMilliseconds);
        failure = signal.aborted ? signal.reason : stop.aborted ? running.hasExited ? await running.stoppedAsync() : new GitStoppedException(command, "") : error;
      }
      finally {
        stop.removeEventListener("abort", kill);
        await this.settlesWithinAsync(killing, this.limits.stopMilliseconds);
      }
      throw failure;
    }
    finally {
      const using = this.usesOf(store.folder) - 1;
      if (using === 0) {
        this.using.delete(store.folder);
        if (this.live.has(store.folder))
          this.scheduleIdleStop(store.folder);
      }
      else
        this.using.set(store.folder, using);
    }
  }

  private async startLiveAsync(store: FolderStore, command: string, commandArguments: readonly string[], first: string): Promise<GitProcess> {
    const program = await this.context.startProcessAsync(
      new ProcessRequest(this.build.program, [command, ...commandArguments], store.folder, this.environmentOf(store)));
    const running = new GitProcess(command, program, this.clock);
    if (first !== "")
      await running.input.writeAsync(first);
    return running;
  }

  private usesOf(folder: string): number {
    return this.using.get(folder) ?? 0;
  }

  // Git keeps up to 96 MB of the contents it unpacked for as long as a cat-file runs, so one that has read much ends soon after
  // its last use, while one that has read little stays for the next request, since a start costs time.
  private scheduleIdleStop(folder: string): void {
    const read = this.live.get(folder)?.get(Resources.catFileCommand)?.bytesRead ?? 0;
    this.timers.set(folder, read >= Resources.filledReaderBytes
      ? this.clock.schedule(() => this.stopIdle(folder, [Resources.catFileCommand]), Resources.filledReaderIdleDelay)
      : this.clock.schedule(() => this.stopIdle(folder, [Resources.catFileCommand, Resources.fastImportCommand]), this.limits.idleStopMilliseconds));
  }

  private stopIdle(folder: string, commands: readonly string[]): void {
    const stopping: Promise<void> = this.stopIdleAsync(folder, commands)
      .catch((error: unknown) => this.context.log.write(Resources.formatIdleStopFailed(folder, Failures.messageOf(error))))
      .finally(() => this.idleStops.delete(stopping));
    this.idleStops.add(stopping);
  }

  private async stopIdleAsync(folder: string, commands: readonly string[]): Promise<void> {
    this.timers.delete(folder);
    if (!this.using.has(folder)) {
      const stopping = this.stopFolderAsync(folder, commands);
      if (this.live.has(folder))
        this.scheduleIdleStop(folder);
      await stopping;
    }
  }

  private async stopFolderAsync(folder: string, commands: readonly string[]): Promise<void> {
    const live = this.live.get(folder);
    if (Object.isUndefined(live))
      return;
    const ending: Promise<void>[] = [];
    for (const command of commands) {
      const running = live.get(command);
      if (Object.isUndefined(running))
        continue;
      live.delete(command);
      ending.push(running.endAsync(command === Resources.fastImportCommand ? Resources.fastImportEnd : "", this.limits.stopMilliseconds));
    }
    if (live.size === 0) {
      this.live.delete(folder);
      this.timers.get(folder)?.cancel();
      this.timers.delete(folder);
    }
    await Promise.all(ending);
  }

  private environmentOf(store: FolderStore): Readonly<Record<string, string>> {
    return { [Resources.gitDirVariable]: store.gitFolder, ...this.isolationOf(store.moduleFolder, store.emptyFile) };
  }

  private isolationOf(moduleFolder: string, emptyFile: string): Readonly<Record<string, string>> {
    return {
      [Resources.gitConfigNoSystemVariable]: Resources.gitEnabledValue,
      [Resources.gitConfigGlobalVariable]: emptyFile,
      [Resources.homeVariable]: moduleFolder,
      [Resources.xdgConfigHomeVariable]: moduleFolder,
      [Resources.gitExecPathVariable]: this.build.execPath,
      [Resources.pathVariable]: this.build.path.join(path.delimiter),
      [Resources.gitTerminalPromptVariable]: Resources.gitDisabledValue,
      [Resources.gitAttrNoSystemVariable]: Resources.gitEnabledValue,
      [Resources.gitNoReplaceObjectsVariable]: Resources.gitEnabledValue,
      [Resources.localeVariable]: Resources.gitLocale
    };
  }

  private async limitAsync<T>(signal: AbortSignal, milliseconds: number, command: string, run: (deadline: CommandDeadline) => Promise<T>): Promise<T> {
    const deadline = new CommandDeadline(signal, milliseconds, this.clock);
    return await run(deadline).catch((error: unknown) => {
      if (deadline.hasExpired)
        this.context.log.write(Resources.formatGitTimedOut(command, milliseconds));
      throw error;
    }).finally(() => deadline.clear());
  }

  private static async raceStopAsync<T>(work: Promise<T>, stop: AbortSignal, ended: Promise<unknown> = work): Promise<T> {
    const { promise: stopped, reject } = Promise.withResolvers<never>();
    const halt = (): void => reject(stop.reason);
    const ignore = (): void => stop.removeEventListener("abort", halt);
    if (stop.aborted)
      halt();
    else
      stop.addEventListener("abort", halt, { once: true });
    ended.then(ignore, ignore);
    try {
      return await Promise.race([work, stopped]);
    }
    finally {
      ignore();
    }
  }

  private async settlesWithinAsync(settling: Promise<unknown>, limit: number): Promise<boolean> {
    const { promise: late, resolve } = Promise.withResolvers<boolean>();
    const timer = this.clock.schedule(() => resolve(false), limit);
    const settled = await Promise.race([settling.then(() => true, () => true), late]);
    timer.cancel();
    return settled;
  }

  private static watchedOf(output: Readable, deadline: CommandDeadline): Readable {
    const watched = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        deadline.restart();
        done(null, chunk);
      }
    });
    pipeline(output, watched, () => undefined);
    return watched;
  }

  private static async readAllAsync(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream)
      chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
}
