import { useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useNavigate,
} from '@tanstack/react-router';
import {
  advanceClock,
  getCurrentVillageRoute,
  getMarketContextKey,
  getMarketScheduleOpen,
  getVillageVisitPhase,
  isMarketOpenEffective,
  VILLAGE_VISIT_CLOSING_END_MINUTE,
  VILLAGE_VISIT_END_MINUTE,
  VILLAGE_VISIT_START_MINUTE,
} from '../shared/calendar';
import type { InteractionZone } from '../shared/collision';
import { formatRupiah } from '../shared/rules';
import { computeRestockSuggestions } from '../shared/market';
import type {
  ActiveCustomerData,
  BikePose,
  BoatStop,
  GraphicsQuality,
  HelperDuty,
  RenderScale,
  PaymentMethod,
  PlayerPose,
  ProjectedCustomerOrder,
  RideStatus,
  SupplierId,
  UpgradeTrack,
  VillageVisitSummary,
} from '../shared/types';
import {
  BIKE_HOME,
  isNearSupplierCounter,
  isNearWarehouseBikeBay,
  SUPPLIER_WORLD,
} from '../shared/supplierLocations';
import { playPromoChime } from './game/audio';
import { getWeatherState, type WeatherState } from '../shared/weather';
import { savePoseKeepalive, useGameMutations, useGameState } from './api/client';
import { HousePanel } from './components/HousePanel';
import { HudOverlay } from './components/HudOverlay';
import { PauseMenu } from './components/PauseMenu';
import { PosPanel } from './components/PosPanel';
import { SupplierPanel } from './components/SupplierPanel';
import { TitleOverlay } from './components/TitleOverlay';
import { VisitSummaryModal } from './components/VisitSummaryModal';
import { WarehousePanel } from './components/WarehousePanel';
import { isAudioMuted, setAudioMuted, unlockAudio } from './game/audio';
import { RiverMarketEngine, type EngineCallbacks, type EngineStats } from './game/RiverMarketEngine';

type PanelId = null | 'pos' | 'warehouse' | 'supplier' | 'house' | 'pause' | 'visit';

const SEEN_VISITS_KEY = 'rivermarket.seenVillageVisits';

function readSeenVisitIds(): number[] {
  try {
    const raw = window.localStorage.getItem(SEEN_VISITS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

function writeSeenVisitIds(ids: number[]): void {
  try {
    window.localStorage.setItem(SEEN_VISITS_KEY, JSON.stringify(ids.slice(-20)));
  } catch {
    // localStorage unavailable — summary simply re-shows next reload
  }
}

function RiverMarketShell() {
  const { data: serverState, isLoading, isError, refetch } = useGameState();
  const mutations = useGameMutations();

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RiverMarketEngine | null>(null);
  const marketTogglePendingRef = useRef(false);
  const latestClockRef = useRef<{ day: number; minuteOfDay: number; pendingAdvance: number }>({
    day: 1,
    minuteOfDay: 360,
    pendingAdvance: 0,
  });

  const [mode, setMode] = useState<'title' | 'playing'>(() => {
    if (typeof window === 'undefined') return 'title';
    return new URLSearchParams(window.location.search).get('autostart') === '1' ? 'playing' : 'title';
  });
  const [panel, setPanel] = useState<PanelId>(null);
  const [activeSupplier, setActiveSupplier] = useState<SupplierId | null>(null);
  const [waypoint, setWaypoint] = useState<SupplierId | null>(null);
  const [rideStatus, setRideStatus] = useState<RideStatus>({
    riding: false,
    bikeX: BIKE_HOME.x,
    bikeZ: BIKE_HOME.z,
    speedKmh: 0,
    waypointSupplier: null,
  });
  const [playerPos, setPlayerPos] = useState<{ x: number; z: number }>({ x: BIKE_HOME.x, z: BIKE_HOME.z + 2 });
  const [nearestZone, setNearestZone] = useState<InteractionZone | null>(null);
  const [customers, setCustomers] = useState<ActiveCustomerData[]>([]);
  const [orderPreviews, setOrderPreviews] = useState<ProjectedCustomerOrder[]>([]);
  const [viewMode, setViewMode] = useState<'first' | 'third'>('first');
  const [weather, setWeather] = useState<WeatherState>(() => getWeatherState(1, 360));
  const [muted, setMuted] = useState(isAudioMuted());
  const [showF3, setShowF3] = useState(false);
  const [showFpsCounter, setShowFpsCounter] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('rivermarket.showFps') !== '0';
  });
  const [stats, setStats] = useState<EngineStats>({ fps: 60, drawCalls: 0, triangles: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [visitReport, setVisitReport] = useState<VillageVisitSummary | null>(null);
  const [displayClock, setDisplayClock] = useState<{ day: number; minuteOfDay: number }>({
    day: 1,
    minuteOfDay: 360,
  });

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  // Sync document.body.dataset.state for clean testability & state machine reflection
  useEffect(() => {
    document.body.dataset.state = panel === 'pause' ? 'paused' : mode;
  }, [mode, panel]);

  // Enter/Space starts the game from Title Screen
  useEffect(() => {
    if (mode !== 'title') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        unlockAudio();
        setMode('playing');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  // Sync server clock into local ref whenever a business mutation returns
  useEffect(() => {
    if (!serverState) return;
    latestClockRef.current = {
      day: serverState.day,
      minuteOfDay: serverState.minuteOfDay,
      pendingAdvance: 0,
    };
    setDisplayClock({ day: serverState.day, minuteOfDay: serverState.minuteOfDay });
    setViewMode(serverState.pose.viewMode);
    engineRef.current?.syncState({
      shopCloseContext: serverState.shopCloseContext,
      day: serverState.day,
      minuteOfDay: serverState.minuteOfDay,
      reputation: serverState.reputation,
      graphicsQuality: serverState.graphicsQuality,
      renderScale: serverState.renderScale,
      boatStop: serverState.boatStop,
      engineTier: serverState.engineTier,
      helperHired: serverState.helperHired,
      helperDuty: serverState.helperDuty,
      batches: serverState.batches,
      pricing: serverState.pricing,
    });
  }, [serverState]);

  // Shop helper auto-restock loop (uses real SQLite transfer endpoint every 14s when on 'restock' duty)
  useEffect(() => {
    if (!serverState || !serverState.helperHired || serverState.helperDuty !== 'restock') return;
    if (mode !== 'playing' || panel !== null) return;
    const id = window.setInterval(() => {
      if (mutations.transfer.isPending) return;
      const suggestions = computeRestockSuggestions(
        serverState.batches,
        serverState.day,
        serverState.boatStop,
        4
      );
      const pick = suggestions.find((s) => s.suggestedLoad > 0);
      if (!pick) return;
      mutations.transfer.mutate(
        {
          direction: 'load',
          productId: pick.productId,
          quantity: Math.min(2, pick.suggestedLoad),
        },
        {
          onSuccess: () => {
            showNotice(`Bu Dewi restocked ${Math.min(2, pick.suggestedLoad)}× ${pick.productName} onto the boat.`);
          },
          onError: () => {
            // Silently ignore if cargo/cooler is currently full
          },
        }
      );
    }, 14_000);
    return () => window.clearInterval(id);
  }, [serverState, mode, panel, mutations.transfer]);

  // Show the village visit summary once per completed/missed visit
  useEffect(() => {
    if (!serverState || mode !== 'playing' || panel !== null) return;
    const visit = serverState.villageVisit;
    if (!visit || visit.id === null) return;
    if (visit.status !== 'completed' && visit.status !== 'missed') return;
    const seen = readSeenVisitIds();
    if (seen.includes(visit.id)) return;
    writeSeenVisitIds([...seen, visit.id]);
    setVisitReport(visit);
    setPanel('visit');
  }, [serverState, mode, panel]);

  const callbacksRef = useRef<EngineCallbacks>({
    onInteractionChange: () => {},
    onAction: () => {},
    onCustomersChange: () => {},
    onCustomerTimeout: () => {},
    onClockTick: () => {},
    onPoseSave: () => {},
    onRideStatusChange: () => {},
    onStatsUpdate: () => {},
    onDebugToggle: () => {},
    onViewModeChange: () => {},
    onEscape: () => {},
  });

  callbacksRef.current = {
    onInteractionChange: (zone) => {
      setNearestZone(zone);
      const p = engineRef.current?.getPose();
      if (p) setPlayerPos({ x: p.x, z: p.z });
    },
    onAction: (zone) => {
      if (zone.action === 'pos') setPanel('pos');
      else if (zone.action === 'warehouse') setPanel('warehouse');
      else if (zone.action === 'house') setPanel('house');
      else if (zone.action === 'supplier' && zone.supplierId) {
        setActiveSupplier(zone.supplierId);
        setPanel('supplier');
      } else if (zone.action === 'sail') {
        const nextStop: BoatStop = serverState?.boatStop === 'village' ? 'dock' : 'village';
        void handleSailStop(nextStop);
      }
    },
    onRideStatusChange: (status) => {
      setRideStatus(status);
      if (status.riding) {
        setPlayerPos({ x: status.bikeX, z: status.bikeZ });
        if (waypoint && isNearSupplierCounter(waypoint, status.bikeX, status.bikeZ)) {
          setWaypoint(null);
        }
      } else {
        const p = engineRef.current?.getPose();
        if (p) setPlayerPos({ x: p.x, z: p.z });
      }
    },
    onCustomersChange: (list) => setCustomers(list),
    onOrderPreviewsChange: (list) => setOrderPreviews(list),
    onCustomerTimeout: (customerId) => {
      const cust = customers.find((c) => c.id === customerId);
      const cur = latestClockRef.current;
      mutations.resolveCustomer.mutate({
        served: false,
        missingItems: 1,
        timedOut: true,
        customerKind: cust?.customerKind,
        clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
      });
      showNotice(
        serverState?.boatStop === 'village'
          ? 'A village shopper left after waiting too long (-4 rep).'
          : 'A paddle-boat customer left after waiting too long (-4 rep).'
      );
    },
    onClockTick: (deltaMinutes) => {
      const cur = latestClockRef.current;
      const prevDay = cur.day;
      const prevMin = cur.minuteOfDay;
      const next = advanceClock(cur.day, cur.minuteOfDay, deltaMinutes);
      cur.day = next.day;
      cur.minuteOfDay = next.minuteOfDay;
      cur.pendingAdvance += deltaMinutes;
      setDisplayClock({ day: next.day, minuteOfDay: next.minuteOfDay });
      if (engineRef.current && serverState) {
        engineRef.current.syncState({
          shopCloseContext: serverState.shopCloseContext,
          day: next.day,
          minuteOfDay: next.minuteOfDay,
          reputation: serverState.reputation,
          graphicsQuality: serverState.graphicsQuality,
          renderScale: serverState.renderScale,
          boatStop: serverState.boatStop,
          engineTier: serverState.engineTier,
          helperHired: serverState.helperHired,
          helperDuty: serverState.helperDuty,
          batches: serverState.batches,
          pricing: serverState.pricing,
        });
      }
      // Flush the server clock at village visit boundaries so 06:30/08:00/08:30 transitions persist
      const prevTotal = prevDay * 1440 + prevMin;
      const nextTotal = next.day * 1440 + next.minuteOfDay;
      let crossesVisitBoundary = false;
      for (let d = prevDay; d <= next.day; d++) {
        for (const m of [
          VILLAGE_VISIT_START_MINUTE,
          VILLAGE_VISIT_END_MINUTE,
          VILLAGE_VISIT_CLOSING_END_MINUTE,
        ]) {
          const t = d * 1440 + m;
          if (prevTotal < t && t <= nextTotal) crossesVisitBoundary = true;
        }
      }
      // Flush clock auto-save every 10 game minutes (or immediately if day rolled over)
      if (cur.pendingAdvance >= 10 || next.daysCrossed > 0 || crossesVisitBoundary) {
        const adv = cur.pendingAdvance;
        cur.pendingAdvance = 0;
        const savePromise = savePoseKeepalive({
          pose: engineRef.current?.getPose(),
          bikePose: engineRef.current?.getBikePose(),
          advanceMinutes: adv,
        });
        if (crossesVisitBoundary) {
          void savePromise.then(() => refetch());
        }
      }
    },
    onPoseSave: (pose: PlayerPose, bikePose?: BikePose) => {
      const adv = latestClockRef.current.pendingAdvance;
      latestClockRef.current.pendingAdvance = 0;
      savePoseKeepalive({
        pose,
        bikePose: bikePose ?? engineRef.current?.getBikePose(),
        advanceMinutes: adv > 0 ? adv : undefined,
      });
    },
    onStatsUpdate: (s) => setStats(s),
    onDebugToggle: (which) => {
      if (which === 'f3') setShowF3((v) => !v);
    },
    onViewModeChange: (v) => setViewMode(v),
    onToggleShopOpen: () => {
      void handleToggleMarketOpen();
    },
    onWeatherChange: (w) => setWeather(w),
    onEscape: () => {
      if (panel !== null) {
        setPanel(null);
      } else if (mode === 'playing') {
        setPanel('pause');
      }
    },
  };

  // Mount Three.js WebGLRenderer once when initial serverState arrives (never torn down on HUD updates!)
  useEffect(() => {
    if (!serverState || !canvasMountRef.current || engineRef.current) return;
    const engine = new RiverMarketEngine(
      canvasMountRef.current,
      serverState.pose,
      callbacksRef,
      serverState.boatStop,
      serverState.minuteOfDay,
      serverState.bikePose
    );
    engine.syncState({
      shopCloseContext: serverState.shopCloseContext,
      day: serverState.day,
      minuteOfDay: serverState.minuteOfDay,
      reputation: serverState.reputation,
      graphicsQuality: serverState.graphicsQuality,
      renderScale: serverState.renderScale,
      boatStop: serverState.boatStop,
      engineTier: serverState.engineTier,
      helperHired: serverState.helperHired,
      helperDuty: serverState.helperDuty,
      batches: serverState.batches,
      pricing: serverState.pricing,
    });
    engine.setMode(mode);
    engine.setPanelState(panel !== null, panel !== null && panel !== 'pos');
    engineRef.current = engine;
    setRideStatus(engine.getRideStatus());
    const initialP = engine.getPose();
    setPlayerPos({ x: initialP.x, z: initialP.z });

    const handleBeforeUnload = () => {
      const adv = latestClockRef.current.pendingAdvance;
      latestClockRef.current.pendingAdvance = 0;
      savePoseKeepalive({
        pose: engine.getPose(),
        bikePose: engine.getBikePose(),
        advanceMinutes: adv > 0 ? adv : undefined,
      });
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(serverState)]);

  // Keep engine mode and clock pause rules synced (clock pauses in menus, NOT while serving at the POS!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setMode(mode);
    const isPos = panel === 'pos';
    engine.setPanelState(panel !== null, panel !== null && !isPos);
    if (panel !== null || mode !== 'playing') {
      setOrderPreviews([]);
    }
  }, [mode, panel]);

  useEffect(() => {
    engineRef.current?.setWaypoint(waypoint);
  }, [waypoint, Boolean(serverState)]);

  const handleStart = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    unlockAudio();
    setMode('playing');
  };

  const handleNewGame = async () => {
    const fresh = await mutations.newGame.mutateAsync();
    setWaypoint(null);
    setActiveSupplier(null);
    engineRef.current?.setWaypoint(null);
    engineRef.current?.setBoatStopImmediate(fresh.boatStop);
    engineRef.current?.setPose(fresh.pose);
    engineRef.current?.setBikePose(fresh.bikePose);
    try {
      window.localStorage.removeItem(SEEN_VISITS_KEY);
    } catch {
      // ignore
    }
    setVisitReport(null);
    setPanel(null);
    showNotice('Started a fresh River Market save.');
  };

  const handleSailStop = async (stop: BoatStop) => {
    engineRef.current?.sailToStop(stop);
    const cur = latestClockRef.current;
    const res = await mutations.sail.mutateAsync({
      stop,
      clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
    });
    if (stop === 'village') {
      const { day, minuteOfDay } = res.snapshot;
      const phase = getVillageVisitPhase(day, minuteOfDay);
      const route = getCurrentVillageRoute(day, minuteOfDay);
      const extra = res.tripMinutes > 0 ? ` (+${res.tripMinutes}m)` : '';
      if (route?.id === 'morning_visit') {
        showNotice(`Moored at Halte Desa Seberang — families & kids are walking to the landing stage (visit closes 08:00${extra}).`);
      } else if (route?.id === 'afternoon_families') {
        showNotice(`Moored at Halte Desa Seberang — families are walking down for dinner${extra}.`);
      } else if (phase === 'upcoming' || phase === 'scheduled') {
        showNotice(`Moored early at Halte Desa Seberang — the morning village visit opens at 06:30${extra}.`);
      } else {
        showNotice('Village Stop is closed — morning visit 06:30–08:00, afternoon family run 15:00–19:00 (Mon–Sat).');
      }
    } else {
      showNotice(`Moored back at Home Dock${res.tripMinutes > 0 ? ` (+${res.tripMinutes}m)` : ''}.`);
    }
  };

  const handleSetGraphics = async (q: GraphicsQuality) => {
    await mutations.updateSettings.mutateAsync({ graphicsQuality: q });
    showNotice(`Graphics set to ${q === 'high' ? 'High (reflections on)' : 'Low (faster)'}.`);
  };

  const handleSetRenderScale = async (scale: RenderScale) => {
    await mutations.updateSettings.mutateAsync({ renderScale: scale });
    showNotice(`Render scale set to ${scale}%.`);
  };

  const handleToggleMarketOpen = async () => {
    if (!serverState || marketTogglePendingRef.current) return;
    const { day, minuteOfDay } = latestClockRef.current;
    const { boatStop } = serverState;
    const effOpen = isMarketOpenEffective(boatStop, day, minuteOfDay, serverState.shopCloseContext);
    const scheduleOpen = getMarketScheduleOpen(boatStop, day, minuteOfDay);

    if (!effOpen && !scheduleOpen) {
      showNotice(
        boatStop === 'village'
          ? 'Village Stop is closed right now — morning visit 06:30–08:00, afternoon family run 15:00–19:00 (Mon–Sat).'
          : 'Outside selling sessions — market auto-opens Mon–Sat at 06:00, 11:00 and 16:00.'
      );
      return;
    }

    marketTogglePendingRef.current = true;
    try {
      await mutations.updateSettings.mutateAsync({
        shopCloseContext: effOpen ? getMarketContextKey(boatStop, day, minuteOfDay) : '',
      });
      showNotice(
        effOpen
          ? 'Market closed — doors & window shutters shut, outside shoppers turned away. Inside shoppers can still pay at POS.'
          : 'Market open — doors & shutters open, customers arriving again.'
      );
    } finally {
      marketTogglePendingRef.current = false;
    }
  };

  const handlePurchase = async (payload: {
    supplierId: SupplierId;
    items: Array<{ productId: string; packs: number }>;
  }) => {
    const engine = engineRef.current;
    if (!engine) throw new Error('World is still loading. Try again in a moment.');
    const pose = engine.getPose();
    const bikePose = engine.getBikePose();
    const site = SUPPLIER_WORLD[payload.supplierId];
    if (!isNearSupplierCounter(payload.supplierId, pose.x, pose.z)) {
      throw new Error(`Walk up to the ${site.signTitle} counter to shop here.`);
    }
    if (Math.hypot(bikePose.x - site.counter.x, bikePose.z - site.counter.z) > site.bikeMaxDistance) {
      throw new Error('Your motorbike is too far away — bring it near the counter to load cargo.');
    }
    const cur = latestClockRef.current;
    await mutations.purchase.mutateAsync({
      ...payload,
      pose,
      bikePose,
      clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
    });
    showNotice('Goods loaded onto your motorbike — ride to the warehouse bike bay to unload.');
  };

  const handleUnloadBike = async () => {
    const engine = engineRef.current;
    if (!engine) throw new Error('World is still loading. Try again in a moment.');
    const pose = engine.getPose();
    const bikePose = engine.getBikePose();
    if (!isNearWarehouseBikeBay(pose.x, pose.z, false)) {
      throw new Error('Stand at the warehouse unloading bay to unload motorbike cargo.');
    }
    if (!isNearWarehouseBikeBay(bikePose.x, bikePose.z, true)) {
      throw new Error('Your motorbike is not parked near the warehouse unloading bay. Park it on the yellow bay first.');
    }
    const cur = latestClockRef.current;
    await mutations.unloadBike.mutateAsync({
      pose,
      bikePose,
      clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
    });
  };

  const handleTransfer = async (payload: {
    direction: 'load' | 'unload';
    productId: string;
    quantity: number;
  }) => {
    await mutations.transfer.mutateAsync(payload);
  };

  const handleCompleteSale = async (payload: {
    items: Array<{ productId: string; quantity: number }>;
    paymentMethod: PaymentMethod;
    cashTendered?: number;
  }) => {
    const cur = latestClockRef.current;
    const res = await mutations.completeSale.mutateAsync({
      ...payload,
      clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
    });
    return res.sale;
  };

  const handleVoidSale = async (saleId: number) => {
    await mutations.voidSale.mutateAsync(saleId);
    showNotice('Sale voided — cash and stock restored.');
  };

  const handleWriteOff = async (payload: { batchId: number; quantity: number; reason: string }) => {
    await mutations.writeOff.mutateAsync(payload);
    showNotice('Batch write-off recorded in ledger.');
  };

  const handleRest = async (restMode: 'next_session' | 'next_day') => {
    const res = await mutations.rest.mutateAsync(restMode);
    return { spoiledUnits: res.spoiledUnits };
  };

  const handlePurchaseUpgrade = async (track: UpgradeTrack) => {
    await mutations.purchaseUpgrade.mutateAsync(track);
    showNotice('Boat upgrade installed!');
  };

  const handleUpdatePricing = async (payload: {
    productId?: string;
    customPrice?: number;
    promoDiscountPct?: number;
    resetAll?: boolean;
  }) => {
    await mutations.updatePricing.mutateAsync(payload);
  };

  const handleClaimGoal = async (goalId: string) => {
    const res = await mutations.claimGoal.mutateAsync(goalId);
    playPromoChime();
    showNotice(`Goal reward claimed! +${formatRupiah(res.rewardCash)} & +${res.rewardRep} rep.`);
  };

  const handleUpdateHelper = async (payload: { action: 'hire' | 'duty'; duty?: HelperDuty }) => {
    await mutations.updateHelper.mutateAsync(payload);
    if (payload.action === 'hire') {
      showNotice('Bu Dewi joined your floating minimarket crew!');
    }
  };

  const handleServeCustomer = (customerId: string, happy: boolean, missingItems: number) => {
    engineRef.current?.resolveCustomer(customerId, happy);
    const servedCust = customers.find((c) => c.id === customerId);
    const promoBonus = Boolean(
      happy &&
        servedCust?.items.some(
          (item) => (serverState?.pricing[item.productId]?.promoDiscountPct ?? 0) > 0
        )
    );
    const cur = latestClockRef.current;
    mutations.resolveCustomer.mutate({
      served: true,
      missingItems,
      timedOut: false,
      promoBonus,
      customerKind: servedCust?.customerKind,
      clock: { day: cur.day, minuteOfDay: cur.minuteOfDay },
    });
  };

  const mergedState = serverState
    ? {
        ...serverState,
        day: displayClock.day,
        minuteOfDay: displayClock.minuteOfDay,
        shopOpen: isMarketOpenEffective(
          serverState.boatStop,
          displayClock.day,
          displayClock.minuteOfDay,
          serverState.shopCloseContext
        ),
      }
    : null;

  const liveEnginePose = engineRef.current?.getPose();
  const liveEngineBikePose = engineRef.current?.getBikePose();
  const nearBikeBay =
    isNearWarehouseBikeBay(liveEnginePose?.x ?? playerPos.x, liveEnginePose?.z ?? playerPos.z, false) &&
    isNearWarehouseBikeBay(liveEngineBikePose?.x ?? rideStatus.bikeX, liveEngineBikePose?.z ?? rideStatus.bikeZ, true);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Permanent isolated 3D WebGL mount */}
      <div
        ref={canvasMountRef}
        data-testid="river-canvas-mount"
        className={`fixed inset-0 z-0 ${mode === 'playing' && panel === null ? 'cursor-crosshair' : ''}`}
      />

      {isLoading && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#c8dce6] text-teak-950">
          <div className="text-center">
            <h1 className="text-3xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              River Market
            </h1>
            <p className="text-xs text-teak-700 mt-1">Preparing floating shop...</p>
          </div>
        </div>
      )}

      {isError && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#c8dce6] p-4">
          <div className="rounded-2xl p-6 bg-paper-50 border border-rattan-200 max-w-sm text-center">
            <h2 className="text-lg font-bold mb-1">Could not connect to shop server</h2>
            <p className="text-xs text-teak-700 mb-4">Make sure the local game server is running and try again.</p>
            <button
              type="button"
              onClick={() => refetch()}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-paper-50 bg-river-700 cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {mergedState && mode === 'title' && (
        <TitleOverlay
          day={mergedState.day}
          minuteOfDay={mergedState.minuteOfDay}
          cash={mergedState.cash}
          onStart={handleStart}
          onNewGame={async () => {
            await handleNewGame();
            setMode('playing');
          }}
          busy={mutations.newGame.isPending}
        />
      )}

      {mergedState && mode === 'playing' && panel === null && (
        <HudOverlay
          state={mergedState}
          nearestZone={panel === null ? nearestZone : null}
          waitingCustomerCount={customers.length}
          orderPreviews={orderPreviews}
          viewMode={viewMode}
          weather={weather}
          muted={muted}
          showF3={showF3}
          showFpsCounter={showFpsCounter}
          stats={stats}
          sailing={mutations.sail.isPending}
          rideStatus={rideStatus}
          waypoint={waypoint}
          playerPos={playerPos}
          onSetWaypoint={(id) => setWaypoint(id)}
          onToggleRide={() => engineRef.current?.toggleBikeMountOrDismount()}
          onOpenPanel={(p) => {
            if (p === 'supplier') setActiveSupplier(null);
            setPanel(p);
          }}
          onSailStop={(stop) => {
            void handleSailStop(stop);
          }}
          onInteract={() => engineRef.current?.triggerNearestInteraction()}
          onToggleView={() => engineRef.current?.toggleViewMode()}
          onToggleMute={() => {
            const next = !muted;
            setMuted(next);
            setAudioMuted(next);
          }}
          onToggleMarketOpen={() => {
            void handleToggleMarketOpen();
          }}
          onClaimGoal={handleClaimGoal}
          marketToggleBusy={mutations.updateSettings.isPending}
          onToggleF3={() => setShowF3((prev) => !prev)}
          onTouchMove={(x, z) => engineRef.current?.setTouchMove(x, z)}
          notice={notice}
        />
      )}

      {mergedState && panel === 'pos' && (
        <PosPanel
          state={mergedState}
          customers={customers}
          onClose={() => setPanel(null)}
          onCompleteSale={handleCompleteSale}
          onVoidSale={handleVoidSale}
          onServeCustomer={handleServeCustomer}
          onUpdatePricing={handleUpdatePricing}
        />
      )}

      {mergedState && panel === 'warehouse' && (
        <WarehousePanel
          state={mergedState}
          onClose={() => setPanel(null)}
          onTransfer={handleTransfer}
          onUnloadBike={handleUnloadBike}
          nearBikeBay={nearBikeBay}
          onWriteOff={handleWriteOff}
          onPurchaseUpgrade={handlePurchaseUpgrade}
          onUpdateHelper={handleUpdateHelper}
        />
      )}

      {mergedState && panel === 'supplier' && (
        <SupplierPanel
          state={mergedState}
          supplierId={activeSupplier}
          playerPos={playerPos}
          waypoint={waypoint}
          onSetWaypoint={(id) => setWaypoint(id)}
          onSelectSupplier={(id) => setActiveSupplier(id)}
          onClose={() => setPanel(null)}
          onPurchase={handlePurchase}
        />
      )}

      {mergedState && panel === 'house' && (
        <HousePanel
          state={mergedState}
          onClose={() => setPanel(null)}
          onRest={handleRest}
          onNewGame={handleNewGame}
        />
      )}

      {mergedState && panel === 'visit' && visitReport && (
        <VisitSummaryModal visit={visitReport} onClose={() => setPanel(null)} />
      )}

      {mergedState && panel === 'pause' && (
        <PauseMenu
          graphicsQuality={mergedState.graphicsQuality}
          renderScale={mergedState.renderScale}
          showFpsCounter={showFpsCounter}
          onResume={() => setPanel(null)}
          onSetGraphics={handleSetGraphics}
          onSetRenderScale={handleSetRenderScale}
          onToggleFpsCounter={() => {
            setShowFpsCounter((prev) => {
              const next = !prev;
              window.localStorage.setItem('rivermarket.showFps', next ? '1' : '0');
              return next;
            });
          }}
          onNewGame={handleNewGame}
          onReturnTitle={() => {
            setPanel(null);
            setMode('title');
          }}
        />
      )}
    </div>
  );
}

// TanStack Router setup (keeping the 3D shell mounted across routes)
function RootLayout() {
  return (
    <>
      <RiverMarketShell />
      <Outlet />
    </>
  );
}

function EmptyRouteView() {
  const navigate = useNavigate();
  void navigate;
  return null;
}

const rootRoute = createRootRoute({ component: RootLayout });
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: EmptyRouteView,
});
const routeTree = rootRoute.addChildren([indexRoute]);
const router = createRouter({ routeTree });
const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
