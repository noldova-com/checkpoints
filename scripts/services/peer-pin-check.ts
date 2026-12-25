/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { LockFileUnreadableException } from "../exceptions/lock-file-unreadable.exception.ts";
import { RootManifest } from "../models/root-manifest.ts";
import { Resources } from "../resources.ts";

export class PeerPinCheck {
  private readonly report: (line: string) => void;
  private readonly root: string;

  public constructor(root: string, report: (line: string) => void) {
    this.report = report;
    this.root = root;
  }

  public async runAsync(): Promise<number> {
    const { pins } = RootManifest.parse(await readFile(path.join(this.root, Resources.manifestFile), Resources.utf8Encoding));
    const locked = PeerPinCheck.readLocked(await readFile(path.join(this.root, Resources.lockFile), Resources.utf8Encoding));
    const unpinned = new Set<string>();
    for (const [name, fields] of locked)
      for (const peer of PeerPinCheck.fieldsOf(fields.get(Resources.peerDependenciesField)).keys()) {
        const version = locked.get(peer)?.get(Resources.versionField);
        if (!peer.startsWith(Resources.noldovaPrefix) || version === undefined || pins.has(peer) || unpinned.has(peer))
          continue;
        unpinned.add(peer);
        this.report(Resources.formatPeerUnpinned(peer, name, String(version)));
      }
    return unpinned.size === 0 ? 0 : 1;
  }

  private static readLocked(text: string): ReadonlyMap<string, ReadonlyMap<string, unknown>> {
    const packages = PeerPinCheck.fieldsOf(PeerPinCheck.fieldsOf(JSON.parse(text)).get(Resources.lockPackagesField));
    if (packages.size === 0)
      throw new LockFileUnreadableException();
    return new Map([...packages].filter(([key]) => key.startsWith(Resources.lockModulesPrefix))
      .map(([key, entry]) => [key.slice(Resources.lockModulesPrefix.length), PeerPinCheck.fieldsOf(entry)]));
  }

  private static fieldsOf(json: unknown): ReadonlyMap<string, unknown> {
    return new Map<string, unknown>(typeof json === "object" && json !== null && !Array.isArray(json) ? Object.entries(json) : []);
  }
}
