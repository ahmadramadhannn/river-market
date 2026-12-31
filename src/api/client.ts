import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BikePose,
  BoatStop,
  ClockHint,
  CustomerKind,
  GameStateSnapshot,
  GraphicsQuality,
  HelperDuty,
  PaymentMethod,
  PlayerPose,
  RenderScale,
  SaleRecord,
  SupplierId,
  UpgradeTrack,
} from '../../shared/types';

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const STATE_QUERY_KEY = ['game-state'] as const;

export function useGameState() {
  return useQuery({
    queryKey: STATE_QUERY_KEY,
    queryFn: () => apiRequest<GameStateSnapshot>('/state'),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

export function useGameMutations() {
  const qc = useQueryClient();
  const setSnapshot = (snapshot: GameStateSnapshot) => {
    qc.setQueryData(STATE_QUERY_KEY, snapshot);
  };

  const purchase = useMutation({
    mutationFn: (payload: {
      supplierId: SupplierId;
      items: Array<{ productId: string; packs: number }>;
      pose?: Partial<PlayerPose>;
      bikePose?: Partial<BikePose>;
      clock?: ClockHint;
    }) => apiRequest<GameStateSnapshot>('/purchase', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: setSnapshot,
  });

  const unloadBike = useMutation({
    mutationFn: (payload: { pose?: Partial<PlayerPose>; bikePose?: Partial<BikePose>; clock?: ClockHint } = {}) =>
      apiRequest<GameStateSnapshot>('/bike/unload', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: setSnapshot,
  });

  const travel = useMutation({
    mutationFn: (supplierId: SupplierId) =>
      apiRequest<{ snapshot: GameStateSnapshot; tripMinutes: number }>('/travel', {
        method: 'POST',
        body: JSON.stringify({ supplierId }),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const sail = useMutation({
    mutationFn: (payload: { stop: BoatStop; clock?: ClockHint }) =>
      apiRequest<{ snapshot: GameStateSnapshot; tripMinutes: number; stop: BoatStop }>('/sail', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const transfer = useMutation({
    mutationFn: (payload: { direction: 'load' | 'unload'; productId: string; quantity: number }) =>
      apiRequest<GameStateSnapshot>('/transfer', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: setSnapshot,
  });

  const completeSale = useMutation({
    mutationFn: (payload: {
      items: Array<{ productId: string; quantity: number }>;
      paymentMethod: PaymentMethod;
      cashTendered?: number;
      clock?: ClockHint;
    }) =>
      apiRequest<{ snapshot: GameStateSnapshot; sale: SaleRecord }>('/sale', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const voidSale = useMutation({
    mutationFn: (saleId: number) =>
      apiRequest<GameStateSnapshot>(`/sale/${saleId}/void`, { method: 'POST' }),
    onSuccess: setSnapshot,
  });

  const writeOff = useMutation({
    mutationFn: (payload: { batchId: number; quantity: number; reason: string }) =>
      apiRequest<GameStateSnapshot>('/writeoff', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: setSnapshot,
  });

  const rest = useMutation({
    mutationFn: (mode: 'next_session' | 'next_day') =>
      apiRequest<{ snapshot: GameStateSnapshot; spoiledUnits: number }>('/rest', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const updateSettings = useMutation({
    mutationFn: (payload: { graphicsQuality?: GraphicsQuality; renderScale?: RenderScale; shopCloseContext?: string }) =>
      apiRequest<GameStateSnapshot>('/settings', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: setSnapshot,
  });

  const resolveCustomer = useMutation({
    mutationFn: (payload: {
      served: boolean;
      missingItems: number;
      timedOut: boolean;
      promoBonus?: boolean;
      customerKind?: CustomerKind;
      clock?: ClockHint;
    }) =>
      apiRequest<{ snapshot: GameStateSnapshot; delta: number }>('/customers/resolve', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const purchaseUpgrade = useMutation({
    mutationFn: (track: UpgradeTrack) =>
      apiRequest<GameStateSnapshot>('/upgrade', {
        method: 'POST',
        body: JSON.stringify({ track }),
      }),
    onSuccess: setSnapshot,
  });

  const updatePricing = useMutation({
    mutationFn: (payload: {
      productId?: string;
      customPrice?: number;
      promoDiscountPct?: number;
      resetAll?: boolean;
    }) =>
      apiRequest<GameStateSnapshot>('/pricing', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: setSnapshot,
  });

  const claimGoal = useMutation({
    mutationFn: (goalId: string) =>
      apiRequest<{ snapshot: GameStateSnapshot; rewardCash: number; rewardRep: number }>('/goals/claim', {
        method: 'POST',
        body: JSON.stringify({ goalId }),
      }),
    onSuccess: (res) => setSnapshot(res.snapshot),
  });

  const updateHelper = useMutation({
    mutationFn: (payload: { action: 'hire' | 'duty'; duty?: HelperDuty }) =>
      apiRequest<GameStateSnapshot>('/helper', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: setSnapshot,
  });

  const newGame = useMutation({
    mutationFn: () => apiRequest<GameStateSnapshot>('/new-game', { method: 'POST' }),
    onSuccess: setSnapshot,
  });

  return {
    purchase,
    unloadBike,
    travel,
    sail,
    transfer,
    completeSale,
    voidSale,
    writeOff,
    rest,
    updateSettings,
    resolveCustomer,
    purchaseUpgrade,
    updatePricing,
    claimGoal,
    updateHelper,
    newGame,
    setSnapshot,
  };
}

export async function savePoseKeepalive(payload: {
  pose?: PlayerPose;
  bikePose?: BikePose;
  advanceMinutes?: number;
  day?: number;
  minuteOfDay?: number;
}): Promise<void> {
  try {
    await fetch('/api/save-pose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Silent auto-save fallback; next tick retries
  }
}
