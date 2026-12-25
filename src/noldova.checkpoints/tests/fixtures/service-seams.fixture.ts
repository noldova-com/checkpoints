/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RmOptions } from "node:fs";
import { link, lstat, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";

import { HomeFolder } from "../../src/models/home-folder.ts";
import type { WatchOpener } from "../../src/models/watch-opener.ts";
import { FreeSpace } from "../../src/services/free-space.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { FailureFixture } from "./failure.fixture.ts";

export class ServiceSeams {
  public static readonly system: ServiceSeams = new ServiceSeams(t => new RestoreJournal(t), FreeSpace.hasRoomAsync, link, FreeSpace.readAsync, rename, rm, lstat, null,
    new HomeFolder(homedir()));

  public readonly hardLink: typeof link;
  public readonly hasRoom: typeof FreeSpace.hasRoomAsync;
  public readonly home: HomeFolder;
  public readonly journals: (file: string) => RestoreJournal;
  public readonly openWatch: WatchOpener | null;
  public readonly readFree: typeof FreeSpace.readAsync;
  public readonly removeFolder: (folder: string, options: RmOptions) => Promise<void>;
  public readonly renameFolder: (from: string, to: string) => Promise<void>;
  public readonly statFile: (file: string) => Promise<{ readonly size: number }>;

  private constructor(
    journals: (file: string) => RestoreJournal,
    hasRoom: typeof FreeSpace.hasRoomAsync,
    hardLink: typeof link,
    readFree: typeof FreeSpace.readAsync,
    renameFolder: (from: string, to: string) => Promise<void>,
    removeFolder: (folder: string, options: RmOptions) => Promise<void>,
    statFile: (file: string) => Promise<{ readonly size: number }>,
    openWatch: WatchOpener | null,
    home: HomeFolder) {
    this.hardLink = hardLink;
    this.hasRoom = hasRoom;
    this.home = home;
    this.journals = journals;
    this.openWatch = openWatch;
    this.readFree = readFree;
    this.removeFolder = removeFolder;
    this.renameFolder = renameFolder;
    this.statFile = statFile;
  }

  public withJournals(journals: (file: string) => RestoreJournal): ServiceSeams {
    return new ServiceSeams(journals, this.hasRoom, this.hardLink, this.readFree, this.renameFolder, this.removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withHasRoom(hasRoom: typeof FreeSpace.hasRoomAsync): ServiceSeams {
    return new ServiceSeams(this.journals, hasRoom, this.hardLink, this.readFree, this.renameFolder, this.removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withHardLink(hardLink: typeof link): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, hardLink, this.readFree, this.renameFolder, this.removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withoutHardLinks(): ServiceSeams {
    return this.withHardLink(ServiceSeams.refuseLinkAsync);
  }

  public withReadFree(readFree: typeof FreeSpace.readAsync): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, readFree, this.renameFolder, this.removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withRenameFolder(renameFolder: (from: string, to: string) => Promise<void>): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, this.readFree, renameFolder, this.removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withRemoveFolder(removeFolder: (folder: string, options: RmOptions) => Promise<void>): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, this.readFree, this.renameFolder, removeFolder, this.statFile, this.openWatch, this.home);
  }

  public withStatFile(statFile: (file: string) => Promise<{ readonly size: number }>): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, this.readFree, this.renameFolder, this.removeFolder, statFile, this.openWatch, this.home);
  }

  public withWatch(openWatch: WatchOpener): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, this.readFree, this.renameFolder, this.removeFolder, this.statFile, openWatch, this.home);
  }

  public withHome(home: HomeFolder): ServiceSeams {
    return new ServiceSeams(this.journals, this.hasRoom, this.hardLink, this.readFree, this.renameFolder, this.removeFolder, this.statFile, this.openWatch, home);
  }

  private static async refuseLinkAsync(): Promise<void> {
    throw new FailureFixture("EPERM: operation not permitted, link", "EPERM");
  }
}
