/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import type { Clock } from "./clock.ts";

export class PhaseTimes {
  private readonly clock: Clock;
  private readonly counts: string[] = [];
  private last: number;
  private readonly phases: string[] = [];

  public constructor(clock: Clock) {
    this.clock = clock;
    this.last = clock.elapsed();
  }

  public end(phase: string): void {
    const now = this.clock.elapsed();
    this.phases.push(Resources.formatPhaseTime(phase, Math.round(now - this.last)));
    this.last = now;
  }

  public count(name: string, value: number): void {
    this.counts.push(Resources.formatPhaseCount(name, value));
  }

  public format(): string {
    return [this.phases, this.counts].filter(t => t.length > 0).map(t => t.join(Resources.phaseSeparator)).join(Resources.phaseCountsSeparator);
  }
}
