/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { stat } from "node:fs/promises";

import "@noldova/context.core";
import { CompareMethod, CompareOutcome, CompareResult, type CaptureMode, type CompareRequest } from "@noldova/checkpoints.protocol";

import { ComparedSides } from "../models/compared-sides.ts";
import type { CheckpointRecord } from "../models/checkpoint-record.ts";
import type { FolderStore } from "../models/folder-store.ts";
import { IgnoreRules } from "../models/ignore-rules.ts";
import { LoadedCheckpoint } from "../models/loaded-checkpoint.ts";
import type { SideListing } from "../models/side-listing.ts";
import type { WatchedChanges } from "../models/watched-changes.ts";
import type { ChangeDescriber } from "./change-describer.ts";
import { Failures } from "./failures.ts";
import type { FolderWatches } from "./folder-watches.ts";
import { ListingComparer } from "./listing-comparer.ts";
import { RestoreScope } from "./restore-scope.ts";
import type { SideLoader } from "./side-loader.ts";
import { StoreOpener } from "./store-opener.ts";

export class CheckpointComparer {
  private readonly describer: ChangeDescriber;
  private readonly loader: SideLoader;
  private readonly watches: FolderWatches;

  public constructor(loader: SideLoader, describer: ChangeDescriber, watches: FolderWatches) {
    this.describer = describer;
    this.loader = loader;
    this.watches = watches;
  }

  public async compareAsync(store: FolderStore, request: CompareRequest, signal: AbortSignal): Promise<CompareResult> {
    if (!await StoreOpener.existsAsync(store))
      return new CompareResult(CompareOutcome.CheckpointMissing, []);
    if (!Object.isNull(request.to))
      return await this.describeAsync(store, request, await this.loadCheckpointsAsync(store, request.from, request.to, signal), null, CompareMethod.Walk, signal);
    const from = await this.loader.readRecordAsync(store, request.from, signal);
    if (Object.isNull(from))
      return new CompareResult(CompareOutcome.CheckpointMissing, []);
    const changes = Object.isNull(from.paths) ? await this.watches.changesOfAsync(store, request.folder.path) : null;
    const watched = Object.isNull(changes) ? null : await this.loadWatchedAsync(store, request, from, changes, signal);
    return await this.describeAsync(store, request, watched ?? await this.loadWithFolderAsync(store, request, from, signal), from.paths,
      Object.isNull(watched) ? CompareMethod.Walk : CompareMethod.Watch, signal);
  }

  // A checkpoint captured with paths is restored only at them, so it is compared with the folder only there too, keeping
  // what the restore would write: its paths, and the folders above them the checkpoint holds, the before side here.
  private async describeAsync(store: FolderStore, request: CompareRequest, listings: ComparedSides | CompareOutcome, paths: readonly string[] | null,
    method: CompareMethod, signal: AbortSignal): Promise<CompareResult> {
    if (listings instanceof CompareOutcome)
      return new CompareResult(listings, []);
    const scope = new RestoreScope(paths);
    return new CompareResult(CompareOutcome.Compared,
      await this.describer.describeAsync(store, request.folder.path, ListingComparer.compare(listings.before, listings.after).filter(t => scope.needsAgainstFolder(t)), signal),
      method);
  }

  private async loadCheckpointsAsync(store: FolderStore, from: string, to: string, signal: AbortSignal): Promise<ComparedSides | CompareOutcome> {
    const before = await this.loader.readRecordAsync(store, from, signal);
    const after = await this.loader.readRecordAsync(store, to, signal);
    if (Object.isNull(before) || Object.isNull(after))
      return CompareOutcome.CheckpointMissing;
    // A file the same on both sides gives no change whatever either side's rules say, and a listing for given paths reads
    // every rule, so the files diff-tree names are all a comparison needs.
    const paths = await this.loader.listChangedAsync(store, from, to, signal);
    return new ComparedSides(await this.loader.listCheckpointAsync(store, before, signal, paths), await this.loader.listCheckpointAsync(store, after, signal, paths));
  }

  // The folder is its watch's base checkpoint but for the paths changed since, so only those and the files that differ
  // between the checkpoint and that base are walked and compared; null to walk the whole folder, when the base is gone or
  // was captured in another mode.
  private async loadWatchedAsync(store: FolderStore, request: CompareRequest, before: CheckpointRecord, changes: WatchedChanges, signal: AbortSignal): Promise<ComparedSides | CompareOutcome | null> {
    const base = await this.loader.readRecordAsync(store, changes.checkpoint, signal);
    if (base?.checkpoint.mode !== before.checkpoint.mode)
      return null;
    const paths = [...new Set([...await this.loader.listChangedAsync(store, request.from, changes.checkpoint, signal), ...changes.paths])];
    const baseListing = new LoadedCheckpoint(base, await this.loader.listCheckpointAsync(store, base, signal, paths));
    const to = await this.loader.loadFolderSinceAsync(store, request.folder.path, before.checkpoint.mode, signal, paths, baseListing);
    if (Object.isNull(to))
      return CompareOutcome.FolderMissing;
    // A folder that came or went with an ignore file or a repository's .git in it brings no event for them, so the base's
    // rules may no longer hold there; the whole folder is walked then.
    if (!IgnoreRules.holdSameUnder(baseListing.listing.rules, to.walk.rules, paths))
      return null;
    return new ComparedSides(await this.loader.listCheckpointAsync(store, before, signal, paths), to.listing);
  }

  private async loadWithFolderAsync(store: FolderStore, request: CompareRequest, from: CheckpointRecord, signal: AbortSignal): Promise<ComparedSides | CompareOutcome> {
    const listing = await this.loader.listCheckpointAsync(store, from, signal, from.paths);
    const to = await this.loadFolderAsync(store, request, from.checkpoint.mode, from.paths, signal);
    return to instanceof CompareOutcome ? to : new ComparedSides(listing, to);
  }

  private async loadFolderAsync(store: FolderStore, request: CompareRequest, mode: CaptureMode, paths: readonly string[] | null, signal: AbortSignal): Promise<SideListing | CompareOutcome> {
    if (!await CheckpointComparer.isFolderAsync(request.folder.path))
      return CompareOutcome.FolderMissing;
    return (await this.loader.loadFolderWalkAsync(store, request.folder.path, mode, signal, paths))?.listing ?? CompareOutcome.FolderMissing;
  }

  private static async isFolderAsync(folder: string): Promise<boolean> {
    return await Failures.recoverAsync(stat(folder).then(t => t.isDirectory()), t => Failures.isAbsent(t), false);
  }
}
