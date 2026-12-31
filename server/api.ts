import { Hono } from 'hono';
import { GameError, RiverMarketDB } from './db';
import type {
  BikePose,
  BoatStop,
  ClockHint,
  CustomerKind,
  GraphicsQuality,
  HelperDuty,
  PaymentMethod,
  PlayerPose,
  RenderScale,
  SupplierId,
  UpgradeTrack,
} from '../shared/types';

export function createApiApp(db: RiverMarketDB) {
  const api = new Hono();

  api.onError((err, c) => {
    if (err instanceof GameError) {
      return c.json({ error: err.message }, err.status as 400 | 404);
    }
    console.error('[API Error]', err);
    return c.json({ error: 'Internal server error' }, 500);
  });

  api.get('/state', (c) => {
    return c.json(db.getState());
  });

  api.post('/new-game', (c) => {
    return c.json(db.resetGame());
  });

  api.post('/save-pose', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      pose?: Partial<PlayerPose>;
      bikePose?: Partial<BikePose>;
      advanceMinutes?: number;
      day?: number;
      minuteOfDay?: number;
    };
    return c.json(db.savePoseAndClock(body));
  });

  api.post('/settings', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      graphicsQuality?: GraphicsQuality;
      renderScale?: RenderScale;
      shopCloseContext?: string;
    };
    return c.json(db.updateSettings(body));
  });

  api.post('/purchase', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      supplierId: SupplierId;
      items: Array<{ productId: string; packs: number }>;
      pose?: Partial<PlayerPose>;
      bikePose?: Partial<BikePose>;
      clock?: ClockHint;
    };
    return c.json(db.purchaseStock(body));
  });

  api.post('/bike/unload', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      pose?: Partial<PlayerPose>;
      bikePose?: Partial<BikePose>;
      clock?: ClockHint;
    };
    return c.json(db.unloadBikeCargo(body));
  });

  api.post('/travel', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      supplierId: SupplierId;
    };
    return c.json(db.travelToSupplier(body.supplierId));
  });

  api.post('/sail', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      stop: BoatStop;
      clock?: ClockHint;
    };
    return c.json(db.sailBoat(body.stop, undefined, body.clock));
  });

  api.post('/transfer', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      direction: 'load' | 'unload';
      productId: string;
      quantity: number;
    };
    return c.json(db.transferStock(body));
  });

  api.post('/sale', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      items: Array<{ productId: string; quantity: number }>;
      paymentMethod: PaymentMethod;
      cashTendered?: number;
      clock?: ClockHint;
    };
    return c.json(db.completeSale(body));
  });

  api.post('/sale/:id/void', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: 'Invalid sale ID.' }, 400);
    }
    return c.json(db.voidSale(id));
  });

  api.post('/writeoff', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      batchId: number;
      quantity: number;
      reason: string;
    };
    return c.json(db.writeOffBatch(body));
  });

  api.post('/rest', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      mode?: 'next_session' | 'next_day';
    };
    const mode = body.mode === 'next_day' ? 'next_day' : 'next_session';
    return c.json(db.rest(mode));
  });

  api.post('/upgrade', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      track: UpgradeTrack;
    };
    return c.json(db.purchaseUpgrade(body.track));
  });

  api.post('/pricing', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      productId?: string;
      customPrice?: number;
      promoDiscountPct?: number;
      resetAll?: boolean;
    };
    return c.json(db.updateProductPricing(body));
  });

  api.post('/customers/resolve', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      served: boolean;
      missingItems: number;
      timedOut: boolean;
      promoBonus?: boolean;
      customerKind?: CustomerKind;
      clock?: ClockHint;
    };
    return c.json(db.resolveCustomer(body));
  });

  api.post('/goals/claim', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { goalId?: string };
    if (!body.goalId) {
      return c.json({ error: 'Missing goalId.' }, 400);
    }
    return c.json(db.claimGoal(body.goalId));
  });

  api.post('/helper', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      action?: 'hire' | 'duty';
      duty?: HelperDuty;
    };
    const action = body.action === 'hire' ? 'hire' : 'duty';
    return c.json(db.updateHelper({ action, duty: body.duty }));
  });

  return api;
}
