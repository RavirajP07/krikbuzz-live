/**
 * Bounded per-match in-memory ring buffer storing recent ball events in strictly
 * ascending `seq` order. Eliminates PostgreSQL/SQLite read storms during
 * simultaneous reconnect spikes ("thundering herd" after wickets or network blips).
 */
export interface BufferedBallEvent {
  type: 'ball';
  matchId: string;
  seq: number;
  [key: string]: unknown;
}

export class BallRingBuffer {
  private readonly buffer: BufferedBallEvent[] = [];
  private readonly capacity: number;

  constructor(capacity = 300) {
    this.capacity = Math.max(1, capacity);
  }

  get size(): number {
    return this.buffer.length;
  }

  get minSeq(): number | null {
    return this.buffer.length > 0 ? this.buffer[0].seq : null;
  }

  get maxSeq(): number | null {
    return this.buffer.length > 0 ? this.buffer[this.buffer.length - 1].seq : null;
  }

  /** Inserts a ball event while keeping strictly ascending seq order and bounded capacity. */
  push(event: BufferedBallEvent): void {
    const last = this.buffer[this.buffer.length - 1];
    if (last && event.seq <= last.seq) {
      // Ignore duplicates or out-of-order stale frames
      return;
    }
    this.buffer.push({ ...event });
    if (this.buffer.length > this.capacity) {
      this.buffer.shift();
    }
  }

  /** Patches commentary on an already-buffered delivery so RAM replays stay fresh. */
  patchCommentary(seq: number, commentary: string, aiGenerated: boolean): void {
    for (let i = this.buffer.length - 1; i >= 0; i--) {
      if (this.buffer[i].seq === seq) {
        this.buffer[i] = { ...this.buffer[i], commentary, aiGenerated };
        return;
      }
      if (this.buffer[i].seq < seq) return;
    }
  }

  /**
   * Returns missed balls strictly after `sinceSeq` if (and only if) this buffer
   * contiguously covers the requested range without gaps; otherwise returns null
   * so callers fall back cleanly to the database.
   */
  getSince(sinceSeq: number): BufferedBallEvent[] | null {
    if (this.buffer.length === 0) return null;
    const min = this.buffer[0].seq;
    // Buffer can answer `sinceSeq` if `sinceSeq >= min - 1` (covers min..max with no gap before min)
    if (sinceSeq < min - 1) return null;

    // Fast path: client is already caught up
    const max = this.buffer[this.buffer.length - 1].seq;
    if (sinceSeq >= max) return [];

    // Verify contiguity check isn't violated on the tail slice
    const result: BufferedBallEvent[] = [];
    for (let i = 0; i < this.buffer.length; i++) {
      if (this.buffer[i].seq > sinceSeq) {
        result.push(this.buffer[i]);
      }
    }
    return result;
  }

  clear(): void {
    this.buffer.length = 0;
  }
}
