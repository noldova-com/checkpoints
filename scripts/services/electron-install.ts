/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";
import { setTimeout } from "node:timers/promises";

import { Resources } from "../resources.ts";
import type { ProcessRunner } from "./process-runner.ts";

// Downloads the program of the `electron` package, which one test starts, where it is missing; a download that fails, as when
// the network does, is tried again.
export class ElectronInstall {
  private readonly report: (line: string) => void;
  private readonly retryWait: number;
  private readonly root: string;
  private readonly runner: ProcessRunner;

  public constructor(root: string, runner: ProcessRunner, report: (line: string) => void, retryWait: number = Resources.electronRetryWait) {
    this.report = report;
    this.retryWait = retryWait;
    this.root = root;
    this.runner = runner;
  }

  public async runAsync(): Promise<number> {
    for (let attempt = 1; ; attempt++) {
      const exitCode = await this.runner.runAsync(process.execPath, [path.join(this.root, ...Resources.electronInstaller)], this.root, Resources.downloadTimeout);
      if (exitCode === 0)
        return 0;
      this.report(Resources.formatElectronNotInstalled(attempt, Resources.electronAttempts));
      if (attempt === Resources.electronAttempts)
        return exitCode;
      await setTimeout(this.retryWait);
    }
  }
}
