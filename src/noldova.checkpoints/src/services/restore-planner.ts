/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */


import "@noldova/context.core";
import {
  ChangeStatus,
  KeepReason,
  KeptPath,
  PathKind,
  RestoreAction,
  RestorePlan,
  RestoreStep,
  UnreadReason,
  type Change,
  type FolderReference
} from "@noldova/checkpoints.protocol";

import type { CheckpointRecord } from "../models/checkpoint-record.ts";
import type { DatabasePlaces } from "../models/database-places.ts";
import type { FolderFile } from "../models/folder-file.ts";
import type { FolderStore } from "../models/folder-store.ts";
import { IgnoreRules } from "../models/ignore-rules.ts";
import { KeptPaths } from "../models/kept-paths.ts";
import { LoadedCheckpoint } from "../models/loaded-checkpoint.ts";
import { NoPlan } from "../models/no-plan.ts";
import type { PendingChange } from "../models/pending-change.ts";
import { PlanSides } from "../models/plan-sides.ts";
import { PlannedRestore } from "../models/planned-restore.ts";
import type { SideFolder } from "../models/side-folder.ts";
import type { SideListing } from "../models/side-listing.ts";
import type { WalkKeeps } from "../models/walk-keeps.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import type { ChangeDescriber } from "./change-describer.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { FolderLimit } from "./folder-limit.ts";
import type { FolderWatches } from "./folder-watches.ts";
import { LinkProbe } from "./link-probe.ts";
import { ListingComparer } from "./listing-comparer.ts";
import { PlanState } from "./plan-state.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreScope } from "./restore-scope.ts";
import { RepositoryName } from "./repository-name.ts";
import type { SideLoader } from "./side-loader.ts";
import { StoreOpener } from "./store-opener.ts";

export class RestorePlanner {
  private readonly databases: AppDatabases;
  private readonly describer: ChangeDescriber;
  private readonly limit: FolderLimit;
  private readonly loader: SideLoader;
  private readonly watches: FolderWatches;

  public constructor(loader: SideLoader, describer: ChangeDescriber, watches: FolderWatches, limit: FolderLimit, databases: AppDatabases) {
    this.databases = databases;
    this.describer = describer;
    this.limit = limit;
    this.loader = loader;
    this.watches = watches;
  }

  public async planAsync(
    store: FolderStore, folder: FolderReference, checkpoint: string, paths: readonly string[] | null, signal: AbortSignal
  ): Promise<PlannedRestore | NoPlan> {
    return await this.planWithAsync(store, folder, checkpoint, paths, false, signal);
  }

  // A preview of the whole folder walks only what changed when the folder's watch can vouch for the rest; the restore
  // itself walks the whole folder, as it checks and removes folders across it.
  public async previewAsync(
    store: FolderStore, folder: FolderReference, checkpoint: string, paths: readonly string[] | null, signal: AbortSignal
  ): Promise<PlannedRestore | NoPlan> {
    return await this.planWithAsync(store, folder, checkpoint, paths, true, signal);
  }

  private async planWithAsync(
    store: FolderStore, folder: FolderReference, checkpoint: string, paths: readonly string[] | null, watched: boolean, signal: AbortSignal
  ): Promise<PlannedRestore | NoPlan> {
    if (await Failures.recoverAsync(DiskFiles.promises.access(store.restoreFile).then(() => true), t => Failures.isAbsent(t), false))
      return NoPlan.HeldUp;
    const record = await StoreOpener.existsAsync(store) ? await this.loader.readRecordAsync(store, checkpoint, signal) : null;
    if (Object.isNull(record))
      return NoPlan.CheckpointMissing;
    if (!await this.limit.isFolderAsync(folder.path, signal))
      return NoPlan.FolderMissing;

    const narrowed = RestoreScope.narrow(paths, record.paths);
    const sides = (watched && Object.isNull(narrowed) ? await this.loadWatchedAsync(store, folder.path, record, signal) : null)
      ?? await this.loadWalkedAsync(store, folder.path, record, paths, narrowed, signal);
    if (Object.isNull(sides))
      return NoPlan.FolderMissing;
    const { saved, now, walk, keeps } = sides;
    const stays = RestorePlanner.findStays(now, saved, keeps);
    const canLink = await LinkProbe.canCreateLinksAsync(store.folder);
    const places = await this.databases.placesInAsync(folder.path);
    const scope = new RestoreScope(narrowed);
    const changes: PendingChange<FolderFile | SideFolder>[] = [];
    for (const change of ListingComparer.compare(now, saved).filter(t => scope.needs(t))) {
      const reason = RestorePlanner.keepReasonOf(change, saved, now, keeps, places, canLink);
      if (Object.isNull(reason))
        changes.push(change);
      else if (!stays.has(change.path))
        stays.set(change.path, reason);
    }
    const planned = RestorePlanner.leaveStaysAlone(changes, stays);
    const steps = (await this.describer.describeAsync(store, folder.path, planned, signal)).map(t => RestorePlanner.stepOf(t));
    const kept = [...stays].filter(([t]) => !RestorePlanner.isUnderStay(t, stays) && scope.reports(t)).map(([t, u]) => new KeptPath(t, u));
    kept.sort((t, u) => Buffer.compare(Buffer.from(t.path), Buffer.from(u.path)));
    const earlier = new Set(record.earlierPaths);
    const plan = new RestorePlan(checkpoint, steps, kept, RestorePlanner.bytesToWrite(steps), RestorePlanner.spaceNeeded(steps), PlanState.digestOf(planned, walk), paths,
      steps.filter(t => earlier.has(t.path)).map(t => t.path));
    return new PlannedRestore(plan, record, planned, saved, walk);
  }

  private async loadWalkedAsync(
    store: FolderStore, folder: string, record: CheckpointRecord, paths: readonly string[] | null, narrowed: readonly string[] | null, signal: AbortSignal
  ): Promise<PlanSides | null> {
    const saved = await this.loader.listCheckpointAsync(store, record, signal, paths);
    const walked = await this.loader.loadFolderWalkAsync(store, folder, record.checkpoint.mode, signal, narrowed);

    return Object.isNull(walked) ? null : new PlanSides(saved, walked.listing, walked.walk, walked.walk);
  }

  // The folder is its watch's base checkpoint but for the paths changed since, as a compare takes it, so only those, the
  // paths where the checkpoint differs from that base and the paths either couldn't read or left out as too large are
  // walked and compared; what the folder keeps as it is comes from the base capture's walk but where this one walked.
  // Null to walk the whole folder: when there is no watch, it saw too much to name or started again, its base was taken in
  // another mode or is gone, the base capture's kept paths aren't the base's, or a folder that came or went changes the
  // ignore files or repositories under those paths.
  private async loadWatchedAsync(store: FolderStore, folder: string, record: CheckpointRecord, signal: AbortSignal): Promise<PlanSides | null> {
    const changes = await this.watches.changesOfAsync(store, folder);
    if (Object.isNull(changes))
      return null;
    const kept = await KeptPaths.readAsync(store.keptFile);
    if (kept?.checkpoint !== changes.checkpoint)
      return null;
    const base = await this.loader.readRecordAsync(store, changes.checkpoint, signal);
    if (base?.checkpoint.mode !== record.checkpoint.mode)
      return null;
    const paths = [...new Set([
      ...await this.loader.listChangedAsync(store, record.checkpoint.id, changes.checkpoint, signal), ...changes.paths,
      ...RestorePlanner.leftOutPaths([base, record]),
      ...RestorePlanner.differing(base.emptyFolders, record.emptyFolders)
    ])];
    const baseListing = new LoadedCheckpoint(base, await this.loader.listCheckpointAsync(store, base, signal, paths));
    const now = await this.loader.loadFolderSinceAsync(store, folder, record.checkpoint.mode, signal, paths, baseListing);
    if (Object.isNull(now) || !IgnoreRules.holdSameUnder(baseListing.listing.rules, now.walk.rules, paths))
      return null;

    return new PlanSides(await this.loader.listCheckpointAsync(store, record, signal, paths), now.listing, now.walk, kept.since(now.walk, paths, kept.checkpoint));
  }

  // Each path of one side that the other side's rules leave out stays as it is, as ignored.
  private static addExcluded(stays: Map<string, KeepReason>, side: SideListing, other: SideListing): void {
    for (const path of side.paths)
      if (!stays.has(path) && other.excludes(path, side.entryOf(path)?.kind === PathKind.Folder))
        stays.set(path, KeepReason.Ignored);
  }

  private static bytesToWrite(steps: readonly RestoreStep[]): number {
    return steps.reduce((t, u) => t + (u.after?.size ?? 0), 0);
  }

  private static differing(first: readonly string[], second: readonly string[]): readonly string[] {
    const inFirst = new Set(first);
    const inSecond = new Set(second);

    return [...first, ...second].filter(t => !inFirst.has(t) || !inSecond.has(t));
  }

  private static findStays(now: SideListing, saved: SideListing, walk: WalkKeeps): Map<string, KeepReason> {
    const stays = new Map<string, KeepReason>();
    for (const path of walk.repositoryPaths)
      stays.set(path, KeepReason.Repository);
    for (const path of walk.repositoryFolders)
      stays.set(path, KeepReason.RepositoryFolder);
    for (const path of walk.ignoredPaths)
      stays.set(path, KeepReason.Ignored);
    RestorePlanner.addExcluded(stays, now, saved);
    RestorePlanner.addExcluded(stays, saved, now);

    return stays;
  }

  private static isUnderStay(relativePath: string, stays: ReadonlyMap<string, KeepReason>): boolean {
    for (let folder = RelativePath.parentOf(relativePath); folder !== ""; folder = RelativePath.parentOf(folder)) {
      const reason = stays.get(folder);
      if (!Object.isUndefined(reason) && reason !== KeepReason.RepositoryFolder)
        return true;
    }
    return false;
  }

  private static keepReasonOf(change: PendingChange, saved: SideListing, now: SideListing, walk: WalkKeeps, places: DatabasePlaces, canLink: boolean): KeepReason | null {
    if (change.status === ChangeStatus.Unknown)
      return [saved, now].some(t => t.unreadReasonOf(change.path) === UnreadReason.TooLarge) ? KeepReason.TooLarge : KeepReason.Unread;
    if (places.includes(change.path))
      return KeepReason.Unread;
    if (walk.repositoryFolders.has(change.path))
      return KeepReason.RepositoryFolder;
    if (change.path.split(Resources.relativePathSeparator).some(t => RepositoryName.matches(t)))
      return KeepReason.Repository;
    if ((change.after?.kind === PathKind.Link || change.before?.kind === PathKind.Link) && !canLink)
      return KeepReason.LinkUnsupported;
    return null;
  }

  private static leaveStaysAlone(changes: readonly PendingChange<FolderFile | SideFolder>[], stays: Map<string, KeepReason>): readonly PendingChange<FolderFile | SideFolder>[] {
    const above = new Map<string, KeepReason>();
    for (const [path, reason] of stays)
      for (let folder = RelativePath.parentOf(path); folder !== "" && !above.has(folder); folder = RelativePath.parentOf(folder))
        above.set(folder, reason);
    return changes.filter(t => {
      if (RestorePlanner.isUnderStay(t.path, stays))
        return false;
      const reason = t.before?.kind === PathKind.Folder ? above.get(t.path) : undefined;
      if (!Object.isUndefined(reason))
        stays.set(t.path, reason);
      return Object.isUndefined(reason);
    });
  }

  // The paths the checkpoints couldn't read or left out as too large, which a walk of the whole folder tries again; a
  // checkpoint's large files are among its unread paths.
  private static leftOutPaths(records: readonly CheckpointRecord[]): readonly string[] {
    const paths: string[] = [];
    for (const record of records)
      for (const unread of record.checkpoint.unreadPaths)
        paths.push(unread.path);

    return paths;
  }

  private static spaceNeeded(steps: readonly RestoreStep[]): number {
    return RestorePlanner.bytesToWrite(steps) + steps.reduce((t, u) => t + (u.before?.size ?? 0), 0);
  }

  private static stepOf(change: Change): RestoreStep {
    const action = change.status === ChangeStatus.Added ? RestoreAction.Write : change.status === ChangeStatus.Deleted ? RestoreAction.Delete : RestoreAction.Replace;
    return new RestoreStep(change.path, action, change.before, change.after);
  }
}
