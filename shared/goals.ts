import { PRODUCT_MAP } from './catalog';
import type { DailyReport, GoalProgress, SaleRecord, VillageVisitSummary } from './types';

export const HELPER_HIRE_COST = 150000;

interface GoalTemplate {
  id: string;
  scope: 'daily' | 'weekly';
  title: string;
  description: string;
  target: number;
  rewardCash: number;
  rewardRep: number;
  unit: 'rp' | 'count';
  progress: number;
}

export function getWeekNumber(day: number): number {
  return Math.max(1, Math.floor((Math.max(1, Math.floor(day)) - 1) / 7) + 1);
}

function countPromoUnitsToday(sales: SaleRecord[], day: number): number {
  let count = 0;
  for (const s of sales) {
    if (s.day !== day || s.status !== 'completed') continue;
    for (const item of s.items) {
      const p = PRODUCT_MAP[item.productId];
      if (p && item.unitPrice < p.sellPrice) {
        count += item.quantity;
      }
    }
  }
  return count;
}

export function computeGoals(params: {
  day: number;
  todayReport: DailyReport;
  pastReports: DailyReport[];
  sales: SaleRecord[];
  villageVisit: VillageVisitSummary | null;
  claimedGoalIds: ReadonlySet<string>;
}): GoalProgress[] {
  const { day, todayReport, pastReports, sales, villageVisit, claimedGoalIds } = params;
  const safeDay = Math.max(1, Math.floor(day));
  const week = getWeekNumber(safeDay);
  const weekStartDay = (week - 1) * 7 + 1;
  const weekEndDay = weekStartDay + 6;

  // Daily revenue scales gently with day progression
  const revTarget = safeDay === 1 ? 60000 : 80000 + Math.min(8, safeDay - 1) * 15000;
  const salesTarget = safeDay === 1 ? 3 : 4 + Math.min(5, Math.floor(safeDay / 2));
  const promoSoldToday = countPromoUnitsToday(sales, safeDay);
  const visitSales = villageVisit?.day === safeDay ? villageVisit.salesCount : 0;

  let weekRevenue = todayReport.revenue;
  let weekProfit = todayReport.grossProfit;
  for (const r of pastReports) {
    if (r.day >= weekStartDay && r.day <= weekEndDay && r.day !== safeDay) {
      weekRevenue += r.revenue;
      weekProfit += r.grossProfit;
    }
  }

  const templates: GoalTemplate[] = [
    {
      id: `d${safeDay}_rev`,
      scope: 'daily',
      title: `Daily Revenue`,
      description: `Earn Rp ${revTarget.toLocaleString('id-ID')} in sales today`,
      target: revTarget,
      rewardCash: 25000,
      rewardRep: 2,
      unit: 'rp',
      progress: todayReport.revenue,
    },
    {
      id: `d${safeDay}_sales`,
      scope: 'daily',
      title: 'Steady Service',
      description: `Complete ${salesTarget} receipts today`,
      target: salesTarget,
      rewardCash: 18000,
      rewardRep: 2,
      unit: 'count',
      progress: todayReport.salesCount,
    },
    {
      id: safeDay % 2 === 1 ? `d${safeDay}_visit` : `d${safeDay}_promo`,
      scope: 'daily',
      title: safeDay % 2 === 1 ? 'Village Stop Run' : 'Promo Buzz',
      description:
        safeDay % 2 === 1
          ? 'Serve 1 shopper during the morning village visit'
          : 'Sell 3 items below base price using promos or deals',
      target: safeDay % 2 === 1 ? 1 : 3,
      rewardCash: 22000,
      rewardRep: 3,
      unit: 'count',
      progress: safeDay % 2 === 1 ? visitSales : promoSoldToday,
    },
    {
      id: `w${week}_profit`,
      scope: 'weekly',
      title: `Week ${week} Profit Goal`,
      description: 'Reach Rp 180.000 gross profit this week',
      target: 180000,
      rewardCash: 85000,
      rewardRep: 6,
      unit: 'rp',
      progress: Math.max(0, weekProfit),
    },
    {
      id: `w${week}_rev`,
      scope: 'weekly',
      title: `Week ${week} Revenue Milestone`,
      description: 'Reach Rp 450.000 total sales this week',
      target: 450000,
      rewardCash: 100000,
      rewardRep: 8,
      unit: 'rp',
      progress: Math.max(0, weekRevenue),
    },
  ];

  return templates.map((g) => ({
    id: g.id,
    scope: g.scope,
    title: g.title,
    description: g.description,
    target: g.target,
    progress: Math.min(g.target, g.progress),
    rewardCash: g.rewardCash,
    rewardRep: g.rewardRep,
    unit: g.unit,
    completed: g.progress >= g.target,
    claimed: claimedGoalIds.has(g.id),
  }));
}
