/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import { FilesNotPutBack, FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
import type { EventChannel, IModuleLog } from "@noldova/desktop.runtime";

import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { FolderQueue } from "./folder-queue.ts";
import { NotPutBackListener } from "./not-put-back-listener.ts";
import { StoreFile } from "./store-file.ts";

// Tells what restores couldn't put back: windows by the event, and runtime parts by their listeners. While there is a listener, a
// note of its own, outside the folder's store, keeps the names until every listener took them, so a listener that fails or is slow
// holds nothing up, neither the folder nor another listener, and one the app stopped is told again.
export class NotPutBackReport {
  private readonly channel: EventChannel;
  private readonly files: FolderQueue = new FolderQueue();
  private readonly folder: string;
  private readonly listeners: Set<NotPutBackListener> = new Set();
  private readonly log: IModuleLog;
  private readonly owed: Map<string, FilesNotPutBackEvent> = new Map();
  private reading: Promise<void> = Promise.resolve();

  public constructor(channel: EventChannel, moduleFolder: string, log: IModuleLog) {
    this.channel = channel;
    this.folder = path.join(moduleFolder, Resources.notPutBackNotesFolder);
    this.log = log;
  }

  public listen(listener: (event: FilesNotPutBackEvent) => void | Promise<void>): () => void {
    const added = new NotPutBackListener(listener);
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
    const told = event.notPutBack.map(t => NotPutBackReport.withOwed(t, known));
    this.owed.set(event.identity, new FilesNotPutBackEvent(event.identity, [...known.filter(t => !named.has(t.folder)), ...told]));
    await this.saveAsync(event.identity);
    this.handOver(event.identity);
  }

  // Each restore names a folder of its own with all its files, but the restored folder itself only with the files of that restore, so those
  // still owed for it stay.
  private static withOwed(files: FilesNotPutBack, known: readonly FilesNotPutBack[]): FilesNotPutBack {
    if (files.folder !== Resources.currentFolderName)
      return files;
    const owed = known.filter(t => t.folder === files.folder).flatMap(t => t.paths);
    return new FilesNotPutBack(files.folder, [...new Set([...owed, ...files.paths])].sort());
  }

  // Never waited for: the folder's calls go on while a listener still works.
  public handOver(identity: string): void {
    for (const listener of this.listeners)
      void this.handToAsync(listener, identity);
    void this.settleAsync(identity);
  }

  // One handover a listener and folder at a time, which goes on while what is owed changes.
  private async handToAsync(listener: NotPutBackListener, identity: string): Promise<void> {
    if (listener.busy.has(identity))
      return;
    listener.busy.add(identity);
    for (let event = this.owed.get(identity); this.listeners.has(listener) && !Object.isUndefined(event) && listener.taken.get(identity) !== event;
      event = this.owed.get(identity)) {
      if (await this.isTakenAsync(listener, event))
        listener.taken.set(identity, event);
      else if (this.owed.get(identity) === event)
        break;
    }
    listener.busy.delete(identity);
    await this.settleAsync(identity);
  }

  private async isTakenAsync(listener: NotPutBackListener, event: FilesNotPutBackEvent): Promise<boolean> {
    try {
      await listener.listener(event);
      return true;
    }
    catch (error) {
      this.log.write(Resources.formatNotPutBackUnheard(event.identity, Failures.messageOf(error)));
      return false;
    }
  }

  // Ends what is owed once every listener there is now took it.
  private async settleAsync(identity: string): Promise<void> {
    const event = this.owed.get(identity);
    const listeners = [...this.listeners];
    if (Object.isUndefined(event) || listeners.length === 0 || listeners.some(t => t.taken.get(identity) !== event))
      return;
    this.owed.delete(identity);
    listeners.forEach(t => t.taken.delete(identity));
    await this.saveAsync(identity);
  }

  // Writes what is owed as its turn comes, so a note never brings back what was taken, nor goes while something new is owed.
  private async saveAsync(identity: string): Promise<void> {
    const file = path.join(this.folder, `${identity}${Resources.notPutBackNoteSuffix}`);
    try {
      await this.files.runAsync(identity, async () => {
        const owed = this.owed.get(identity);
        if (Object.isUndefined(owed))
          return await DiskFiles.promises.rm(file, { force: true });
        await DiskFiles.promises.mkdir(this.folder, { recursive: true });
        await StoreFile.writeAsync(file, owed.toJson());
      }, Resources.neverCancelled);
    }
    catch (error) {
      this.log.write(Resources.formatNotPutBackNoteFailed(identity, Failures.messageOf(error)));
    }
  }

  private async readAsync(): Promise<void> {
    for (const name of await Failures.recoverAsync(DiskFiles.promises.readdir(this.folder), t => t instanceof Error, [])) {
      const identity = path.basename(name, Resources.notPutBackNoteSuffix);
      if (name === identity || this.owed.has(identity))
        continue;
      try {
        const text = await DiskFiles.promises.readFile(path.join(this.folder, name), Resources.utf8Encoding);
        const event = StoreFile.parse(name, text, t => FilesNotPutBackEvent.fromJson(t));
        if (!this.owed.has(identity))
          this.owed.set(identity, event);
      }
      catch (error) {
        this.log.write(Resources.formatNotPutBackNoteFailed(identity, Failures.messageOf(error)));
      }
    }
    for (const identity of this.owed.keys())
      this.handOver(identity);
  }
}
