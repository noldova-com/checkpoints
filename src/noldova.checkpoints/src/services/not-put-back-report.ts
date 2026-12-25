/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
import type { EventChannel, IModuleLog } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { FolderQueue } from "./folder-queue.ts";
import { StoreFile } from "./store-file.ts";

// Tells what restores couldn't put back: windows by the event, and runtime parts by their listeners. While there is a listener, a
// note of its own, outside the folder's store, keeps the names until every listener took them, so a listener that fails or is slow
// holds nothing up, and one the app stopped is told again.
export class NotPutBackReport {
  private readonly channel: EventChannel;
  private readonly files: FolderQueue = new FolderQueue();
  private readonly folder: string;
  private readonly handing: Set<string> = new Set();
  private readonly listeners: Set<(event: FilesNotPutBackEvent) => void | Promise<void>> = new Set();
  private readonly log: IModuleLog;
  private readonly owed: Map<string, FilesNotPutBackEvent> = new Map();
  private reading: Promise<void> = Promise.resolve();

  public constructor(channel: EventChannel, moduleFolder: string, log: IModuleLog) {
    this.channel = channel;
    this.folder = path.join(moduleFolder, Resources.notPutBackNotesFolder);
    this.log = log;
  }

  public listen(listener: (event: FilesNotPutBackEvent) => void | Promise<void>): () => void {
    const added = (event: FilesNotPutBackEvent): void | Promise<void> => listener(event);
    this.listeners.add(added);
    this.reading = this.reading.then(() => this.readAsync());
    return () => void this.listeners.delete(added);
  }

  public async tellAsync(event: FilesNotPutBackEvent): Promise<void> {
    this.channel.publish(event.toJson());
    if (this.listeners.size === 0)
      return;
    await this.reading;
    const named = new Set(event.notPutBack.map(t => t.folder));
    const known = this.owed.get(event.identity)?.notPutBack ?? [];
    this.owed.set(event.identity, new FilesNotPutBackEvent(event.identity, [...known.filter(t => !named.has(t.folder)), ...event.notPutBack]));
    await this.saveAsync(event.identity);
    this.handOver(event.identity);
  }

  // Never waited for: the folder's calls go on while a listener still works.
  public handOver(identity: string): void {
    if (this.listeners.size === 0 || this.handing.has(identity) || !this.owed.has(identity))
      return;
    this.handing.add(identity);
    void this.handOverAsync(identity).finally(() => this.handing.delete(identity));
  }

  private async handOverAsync(identity: string): Promise<void> {
    for (let owed = this.owed.get(identity); !Object.isUndefined(owed); owed = this.owed.get(identity)) {
      const event = owed;
      const taken = await Promise.all([...this.listeners].map(t => this.isTakenAsync(t, event)));
      if (this.owed.get(identity) !== owed)
        continue;
      if (taken.includes(false))
        return;
      this.owed.delete(identity);
      await this.saveAsync(identity);
    }
  }

  // Each listener is told on its own, so one that fails or is slow keeps the names from no other.
  private async isTakenAsync(listener: (event: FilesNotPutBackEvent) => void | Promise<void>, event: FilesNotPutBackEvent): Promise<boolean> {
    try {
      await listener(event);
      return true;
    }
    catch (error) {
      this.log.write(Resources.formatNotPutBackUnheard(event.identity, Failures.messageOf(error)));
      return false;
    }
  }

  // Writes what is owed as its turn comes, so a note never brings back what was taken, nor goes while something new is owed.
  private async saveAsync(identity: string): Promise<void> {
    const file = path.join(this.folder, `${identity}${Resources.notPutBackNoteSuffix}`);
    try {
      await this.files.runAsync(identity, async () => {
        const owed = this.owed.get(identity);
        if (Object.isUndefined(owed))
          return await rm(file, { force: true });
        await mkdir(this.folder, { recursive: true });
        await StoreFile.writeAsync(file, owed.toJson());
      }, Resources.neverCancelled);
    }
    catch (error) {
      this.log.write(Resources.formatNotPutBackNoteFailed(identity, Failures.messageOf(error)));
    }
  }

  private async readAsync(): Promise<void> {
    for (const name of await Failures.recoverAsync(readdir(this.folder), t => t instanceof Error, [])) {
      const identity = path.basename(name, Resources.notPutBackNoteSuffix);
      if (name === identity || this.owed.has(identity))
        continue;
      try {
        const text = await readFile(path.join(this.folder, name), Resources.utf8Encoding);
        this.owed.set(identity, StoreFile.parse(name, text, t => FilesNotPutBackEvent.fromJson(t)));
      }
      catch (error) {
        this.log.write(Resources.formatNotPutBackNoteFailed(identity, Failures.messageOf(error)));
      }
    }
    for (const identity of this.owed.keys())
      this.handOver(identity);
  }
}
