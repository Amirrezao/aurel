/**
 * The movement: turns the wall clock into hand angles the way a 28,800 vph
 * mechanical movement does. Its seconds hand does not glide; it steps eight
 * times a second, which the eye reads as a sweep. So the watch only changes
 * eight times a second, and the engine only needs to draw eight frames a
 * second while nothing else moves (a fraction of 60, for the battery).
 *
 * Time comes from Date: the visitor's own clock and time zone, including
 * daylight-saving changes, read fresh on every frame so it never drifts.
 *
 * With reduced motion the movement behaves like a dead-beat seconds: one step
 * a second, the calmest honest way to show running time.
 *
 * When the watch first appears it is "set": the hands travel forward from the
 * classic display time (10:09:30, which the static picture shows) to the real
 * time, the way a watchmaker sets a watch before handing it over.
 */

export const BEATS_PER_SECOND = 8; // 28,800 vibrations per hour

export interface HandTime {
  hours: number;
  minutes: number;
  seconds: number;
}

const DISPLAY: HandTime = { hours: 10, minutes: 9, seconds: 30 };
const SETTING_SECONDS = 1.6;

export class Movement {
  private setting = -1; // seconds into the setting animation; −1 = not started
  private settled = false;
  /** steps per second of the seconds hand */
  beats = BEATS_PER_SECOND;

  private readonly now: () => Date;

  /** `now` can be replaced for tests and for frozen screenshots. */
  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  /** Skip the setting flourish (reduced motion, or a page that should not move). */
  settleNow(): void {
    this.settled = true;
  }

  get isSetting(): boolean {
    return !this.settled;
  }

  /**
   * Advance by dt seconds and return what the hands show now. Hours include
   * the minutes and minutes include the seconds, so nothing ever jumps.
   */
  read(dt: number): HandTime {
    const live = this.live();
    if (this.settled) return live;
    if (this.setting < 0) this.setting = 0;
    this.setting += dt;
    const t = Math.min(1, this.setting / SETTING_SECONDS);
    if (t >= 1) {
      this.settled = true;
      return live;
    }
    // Forward only, like a crown pulled out and turned: from 10:09:30 to now.
    const from = toSeconds(DISPLAY);
    let to = toSeconds(live);
    if (to < from) to += 12 * 3600;
    const eased = 1 - Math.pow(1 - t, 3);
    return fromSeconds(from + (to - from) * eased);
  }

  /** Frames per second the hands need right now (0 if they do not move). */
  get framesNeeded(): number {
    return this.settled ? this.beats : 60;
  }

  private live(): HandTime {
    const d = this.now();
    const ms = d.getMilliseconds();
    // The seconds hand advances in whole beats, never between them.
    const stepped = Math.floor((ms / 1000) * this.beats) / this.beats;
    return { hours: d.getHours(), minutes: d.getMinutes(), seconds: d.getSeconds() + stepped };
  }
}

const toSeconds = (t: HandTime) => ((t.hours % 12) * 3600) + t.minutes * 60 + t.seconds;

function fromSeconds(total: number): HandTime {
  const s = ((total % 43200) + 43200) % 43200;
  return { hours: Math.floor(s / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}
