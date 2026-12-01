/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { stat } from "node:fs/promises";

import "@noldova/context.core";
import { CompareOutcome, CompareResult, type CaptureMode, type CompareRequest } from "@noldova/checkpoints.protocol";

import type { FolderStore } from "../models/folder-store.ts";
import type { SideListing } from "../models/side-listing.ts";
import type { ChangeDescriber } from "./change-describer.ts";
import { Failures } from "./failures.ts";
import { ListingComparer } from "./listing-comparer.ts";
import type { SideLoader } from "./side-loader.ts";
import { StoreOpener } from "./store-opener.ts";

export class CheckpointComparer {
  private readonly describer: ChangeDescriber;
  private readonly loader: SideLoader;

  public constructor(loader: SideLoader, describer: ChangeDescriber) {
    this.describer = describer;
    this.loader = loader;
  }

  public async compareAsync(store: FolderStore, request: CompareRequest, signal: AbortSignal): Promise<CompareResult> {
    if (!await StoreOpener.existsAsync(store))
      return new CompareResult(CompareOutcome.CheckpointMissing, []);
    const listings = Object.isNull(request.to) ? await this.loadWithFolderAsync(store, request, signal) : await this.loadCheckpointsAsync(store, request.from, request.to, signal);
    if (listings instanceof CompareOutcome)
      return new CompareResult(listings, []);
    const [from, to] = listings;
    return new CompareResult(CompareOutcome.Compared, await this.describer.describeAsync(store, request.folder.path, ListingComparer.compare(from, to), signal));
  }

  private async loadCheckpointsAsync(store: FolderStore, from: string, to: string, signal: AbortSignal): Promise<readonly [SideListing, SideListing] | CompareOutcome> {
    const before = await this.loader.loadCheckpointAsync(store, from, signal, []);
    const after = await this.loader.loadCheckpointAsync(store, to, signal, []);
    if (Object.isNull(before) || Object.isNull(after))
      return CompareOutcome.CheckpointMissing;
    // A file the same on both sides gives no change whatever either side's rules say, and a listing for given paths reads
    // every rule, so the files diff-tree names are all a comparison needs.
    const paths = await this.loader.listChangedAsync(store, from, to, signal);
    return [await this.loader.listCheckpointAsync(store, before.record, signal, paths), await this.loader.listCheckpointAsync(store, after.record, signal, paths)];
  }

  private async loadWithFolderAsync(store: FolderStore, request: CompareRequest, signal: AbortSignal): Promise<readonly [SideListing, SideListing] | CompareOutcome> {
    const from = await this.loader.loadCheckpointAsync(store, request.from, signal);
    if (Object.isNull(from))
      return CompareOutcome.CheckpointMissing;
    const to = await this.loadFolderAsync(store, request, from.record.checkpoint.mode, signal);
    return to instanceof CompareOutcome ? to : [from.listing, to];
  }

  private async loadFolderAsync(store: FolderStore, request: CompareRequest, mode: CaptureMode, signal: AbortSignal): Promise<SideListing | CompareOutcome> {
    if (!await Failures.recoverAsync(stat(request.folder.path).then(t => t.isDirectory()), t => Failures.isAbsent(t), false))
      return CompareOutcome.FolderMissing;
    return await this.loader.loadFolderAsync(store, request.folder.path, mode, signal) ?? CompareOutcome.FolderMissing;
  }
}
