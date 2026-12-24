import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Database } from '../db/types.js';
import type { EventBus, WsEvent } from '../services/bus.js';
import { BallRingBuffer, type BufferedBallEvent } from './ringBuffer.js';

interface TrackedSocket extends WebSocket {
  isAlive: boolean;
  matchId: string;
  lastSentSeq: number;
  replaying: boolean;
  replayBuffer: WsEvent[];
}

const MAX_BUFFERED_BYTES = 2 * 1024 * 1024; // Protect hub from slow clients
const RING_BUFFER_CAPACITY = 300; // Last 300 balls kept hot in RAM per match

/**
 * High-fan-out WebSocket hub mounted at /ws?matchId=<id>&since=<seq>.
 *
 * Race-free replay algorithm:
 *  1. Subscribe socket to the match EventBus immediately and buffer live events.
 *  2. Serve missed balls (seq > since) from the hot in-memory BallRingBuffer
 *     (O(1) RAM hit, zero DB query), falling back to DB only for older ranges.
 *  3. Send missed balls first, tracking lastSentSeq.
 *  4. Drain buffered live events, skipping any ball with seq <= lastSentSeq (dedupe).
 *  5. Switch socket to direct streaming mode.
 */
export class MatchWebSocketHub {
  private wss: WebSocketServer;
  private matchSockets = new Map<string, Set<TrackedSocket>>();
  private busUnsubs = new Map<string, () => void>();
  private ringBuffers = new Map<string, BallRingBuffer>();
  private replayStats = { ringBufferHits: 0, dbFallbacks: 0 };
  private heartbeatTimer: NodeJS.Timeout;

  constructor(
    server: http.Server,
    private readonly db: Database,
    private readonly bus: EventBus,
  ) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws as TrackedSocket, req));

    this.heartbeatTimer = setInterval(() => {
      for (const ws of this.wss.clients) {
        const sock = ws as TrackedSocket;
        if (!sock.isAlive) {
          sock.terminate();
          continue;
        }
        sock.isAlive = false;
        sock.ping();
      }
    }, 25_000);
  }

  getViewerCount(matchId: string): number {
    return this.matchSockets.get(matchId)?.size ?? 0;
  }

  getReplayStats() {
    let bufferedBalls = 0;
    for (const buf of this.ringBuffers.values()) {
      bufferedBalls += buf.size;
    }
    return {
      ...this.replayStats,
      bufferedBalls,
      capacityPerMatch: RING_BUFFER_CAPACITY,
    };
  }

  private getRingBuffer(matchId: string): BallRingBuffer {
    let buf = this.ringBuffers.get(matchId);
    if (!buf) {
      buf = new BallRingBuffer(RING_BUFFER_CAPACITY);
      this.ringBuffers.set(matchId, buf);
    }
    return buf;
  }

  private ensureBusSubscription(matchId: string): void {
    if (this.busUnsubs.has(matchId)) return;
    const unsub = this.bus.subscribe(matchId, (event) => {
      this.fanOutLocal(matchId, event);
    });
    this.busUnsubs.set(matchId, unsub);
  }

  private sendJson(ws: TrackedSocket, payload: unknown): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      ws.close(1008, 'Client too slow');
      return;
    }
    ws.send(JSON.stringify(payload));
  }

  private fanOutLocal(matchId: string, event: WsEvent): void {
    // Keep per-match ring buffer hot even before the first WS client connects
    if (event.type === 'ball') {
      this.getRingBuffer(matchId).push(event as BufferedBallEvent);
    } else if (event.type === 'commentary') {
      this.getRingBuffer(matchId).patchCommentary(event.seq, event.commentary, event.aiGenerated);
    }

    const sockets = this.matchSockets.get(matchId);
    if (!sockets || sockets.size === 0) return;

    // Pre-serialize once for all ready streaming clients (O(1) JSON.stringify for 1000s of clients)
    const encoded = JSON.stringify(event);
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;

      if (ws.replaying) {
        ws.replayBuffer.push(event);
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= ws.lastSentSeq) continue;
        ws.lastSentSeq = event.seq;
      }

      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        ws.close(1008, 'Client too slow');
        continue;
      }
      ws.send(encoded);
    }
  }

  private async handleConnection(ws: TrackedSocket, req: http.IncomingMessage): Promise<void> {
    const parsedUrl = new URL(req.url || '/ws', 'http://localhost');
    const matchId = parsedUrl.searchParams.get('matchId')?.trim() || 'demo';
    const rawSince = parsedUrl.searchParams.get('since');
    const since =
      rawSince !== null && /^\d+$/.test(rawSince.trim()) ? Number.parseInt(rawSince.trim(), 10) : 0;

    ws.isAlive = true;
    ws.matchId = matchId;
    ws.lastSentSeq = since;
    ws.replaying = true;
    ws.replayBuffer = [];

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // Register socket & subscribe to live bus BEFORE reading DB so zero balls are dropped in the gap
    let set = this.matchSockets.get(matchId);
    if (!set) {
      set = new Set();
      this.matchSockets.set(matchId, set);
    }
    set.add(ws);
    this.ensureBusSubscription(matchId);

    const cleanup = () => {
      const current = this.matchSockets.get(matchId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          this.matchSockets.delete(matchId);
          this.busUnsubs.get(matchId)?.();
          this.busUnsubs.delete(matchId);
        }
      }
      this.broadcastPresence(matchId);
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    try {
      // Fast path: serve missed balls straight from the hot RAM ring buffer (0 DB queries!)
      const ramMissed = this.getRingBuffer(matchId).getSince(since);
      let missed: BufferedBallEvent[];
      let replaySource: 'ring-buffer' | 'database';

      if (ramMissed !== null) {
        missed = ramMissed;
        replaySource = 'ring-buffer';
        this.replayStats.ringBufferHits += 1;
      } else {
        // Cold buffer or older `since`: fall back cleanly to DB and warm the buffer
        const dbMissed = await this.db.getBallsSince(matchId, since, 500);
        const buf = this.getRingBuffer(matchId);
        missed = dbMissed.map((ball) => {
          const ev: BufferedBallEvent = { ...ball, type: 'ball' };
          buf.push(ev);
          return ev;
        });
        replaySource = 'database';
        this.replayStats.dbFallbacks += 1;
      }

      for (const ball of missed) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ball.seq > ws.lastSentSeq) {
          this.sendJson(ws, { ...ball, type: 'ball', replayed: true });
          ws.lastSentSeq = ball.seq;
        }
      }

      // Send replay completion marker so UI can show "Synced +N balls"
      if (ws.readyState === WebSocket.OPEN) {
        this.sendJson(ws, {
          type: 'replay_done',
          matchId,
          replayedCount: missed.length,
          lastSeq: ws.lastSentSeq,
          source: replaySource,
        });
      }

      // Flush buffered live events that arrived during DB read (deduplicated strictly by seq)
      for (const ev of ws.replayBuffer) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ev.type === 'ball') {
          if (ev.seq <= ws.lastSentSeq) continue;
          ws.lastSentSeq = ev.seq;
        }
        this.sendJson(ws, ev);
      }
    } catch (err) {
      console.error('[ws] Replay failed:', err);
    } finally {
      ws.replayBuffer = [];
      ws.replaying = false;
    }

    this.broadcastPresence(matchId);
  }

  private broadcastPresence(matchId: string): void {
    const viewers = this.getViewerCount(matchId);
    this.fanOutLocal(matchId, { type: 'presence', matchId, viewers });
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const unsub of this.busUnsubs.values()) unsub();
    this.busUnsubs.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
