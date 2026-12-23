import webPush from 'web-push';
import { config } from '../config.js';
import type { Database } from '../db/types.js';

export class PushNotificationService {
  private readonly publicKey: string;
  private enabled = false;

  constructor(private readonly db: Database) {
    if (config.vapidPublicKey && config.vapidPrivateKey) {
      this.publicKey = config.vapidPublicKey;
      webPush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
      this.enabled = true;
    } else {
      // Ephemeral keys keep Web Push functional locally & in demos without manual setup
      const generated = webPush.generateVAPIDKeys();
      this.publicKey = generated.publicKey;
      webPush.setVapidDetails(config.vapidSubject, generated.publicKey, generated.privateKey);
      this.enabled = true;
      console.log('[push] Generated ephemeral VAPID keys for Web Push (set VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY for persistence across restarts)');
    }
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  async notifyWicket(params: {
    matchId: string;
    title: string;
    body: string;
    seq: number;
  }): Promise<void> {
    if (!this.enabled) return;
    const subs = await this.db.listPushSubscriptions(params.matchId);
    if (subs.length === 0) return;

    const payload = JSON.stringify({
      title: params.title,
      body: params.body,
      url: `/?match=${encodeURIComponent(params.matchId)}`,
      tag: `wicket-${params.matchId}-${params.seq}`,
      timestamp: Date.now(),
    });

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
            { TTL: 60 },
          );
        } catch (err: unknown) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await this.db.deletePushSubscription(sub.endpoint);
          }
        }
      }),
    );
  }
}
