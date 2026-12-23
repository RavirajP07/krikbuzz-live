import { Redis } from 'ioredis';
import { config } from '../config.js';

export type WsEvent =
  | { type: 'ball'; matchId: string; seq: number; [key: string]: unknown }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string; aiGenerated: boolean }
  | { type: 'scorecard'; matchId: string; scorecard: unknown }
  | { type: 'chat'; matchId: string; message: unknown }
  | { type: 'prediction_scored'; matchId: string; innings: number; over: number; actualRuns: number; actualBucket: string; updates: unknown[] }
  | { type: 'innings_summary'; matchId: string; summary: unknown }
  | { type: 'match_reset'; matchId: string; cycle: number; lastSeq: number; message: string }
  | { type: 'presence'; matchId: string; viewers: number };

export type EventHandler = (event: WsEvent) => void;

export interface EventBus {
  readonly kind: 'memory' | 'redis';
  publish(matchId: string, event: WsEvent): Promise<void>;
  subscribe(matchId: string, handler: EventHandler): () => void;
  close(): Promise<void>;
}

class InMemoryEventBus implements EventBus {
  readonly kind = 'memory' as const;
  private listeners = new Map<string, Set<EventHandler>>();

  async publish(matchId: string, event: WsEvent): Promise<void> {
    const set = this.listeners.get(matchId);
    if (!set) return;
    for (const handler of set) {
      handler(event);
    }
  }

  subscribe(matchId: string, handler: EventHandler): () => void {
    let set = this.listeners.get(matchId);
    if (!set) {
      set = new Set();
      this.listeners.set(matchId, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) this.listeners.delete(matchId);
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

class RedisEventBus implements EventBus {
  readonly kind = 'redis' as const;
  private pub: Redis;
  private sub: Redis;
  private listeners = new Map<string, Set<EventHandler>>();
  private subscribedChannels = new Set<string>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 3, lazyConnect: false });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3, lazyConnect: false });

    this.sub.on('message', (channel: string, raw: string) => {
      if (!channel.startsWith('krikbuzz:match:')) return;
      const matchId = channel.slice('krikbuzz:match:'.length);
      const set = this.listeners.get(matchId);
      if (!set || set.size === 0) return;
      try {
        const event = JSON.parse(raw) as WsEvent;
        for (const handler of set) {
          handler(event);
        }
      } catch (err) {
        console.error('[bus] Invalid Redis message payload:', err);
      }
    });

    this.pub.on('error', (err: Error) => console.error('[bus:pub] Redis error:', err.message));
    this.sub.on('error', (err: Error) => console.error('[bus:sub] Redis error:', err.message));
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    await this.pub.publish(`krikbuzz:match:${matchId}`, JSON.stringify(event));
  }

  subscribe(matchId: string, handler: EventHandler): () => void {
    const channel = `krikbuzz:match:${matchId}`;
    let set = this.listeners.get(matchId);
    if (!set) {
      set = new Set();
      this.listeners.set(matchId, set);
    }
    set.add(handler);
    if (!this.subscribedChannels.has(channel)) {
      this.subscribedChannels.add(channel);
      this.sub.subscribe(channel).catch((err) =>
        console.error(`[bus] Failed to subscribe to ${channel}:`, err),
      );
    }

    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.listeners.delete(matchId);
        this.subscribedChannels.delete(channel);
        this.sub.unsubscribe(channel).catch(() => {});
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export function createEventBus(): EventBus {
  if (config.redisUrl) {
    console.log('[bus] Using Redis Pub/Sub event bus (multi-instance scaling enabled)');
    return new RedisEventBus(config.redisUrl);
  }
  console.log('[bus] Using in-memory event bus (single instance)');
  return new InMemoryEventBus();
}
