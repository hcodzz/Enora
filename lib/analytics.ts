import type {
  BaselineStats,
  FatigueAlert,
  HeatmapCell,
  PeriodSummary,
  PostMetricsRow,
  PostSummaryItem,
  PostWithDetails,
  StyleRollupItem,
  TopSlot,
  WeeklyTrendPoint,
} from "./types";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function round(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatHourIst(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${period} IST`;
}

export function toIstDayAndHour(isoTimestamp: string): { day: number; hour: number } {
  const utcMs = new Date(isoTimestamp).getTime();
  const istDate = new Date(utcMs + IST_OFFSET_MS);
  return {
    day: istDate.getUTCDay(),
    hour: istDate.getUTCHours(),
  };
}

export function engagementRate(
  metrics: Pick<PostMetricsRow, "likes" | "comments" | "shares" | "saves" | "reach">
): number {
  if (!metrics.reach || metrics.reach <= 0) return 0;
  const total = metrics.likes + metrics.comments + metrics.shares + metrics.saves;
  return total / metrics.reach;
}

export function getBaselines(posts: PostWithDetails[]): BaselineStats {
  if (posts.length === 0) {
    return {
      avgViews: 0,
      avgEngagementRate: 0,
      avgWatchPct: 0,
      totalPosts: 0,
    };
  }

  let sumViews = 0;
  let sumEng = 0;
  const reelWatchPcts: number[] = [];

  for (const post of posts) {
    sumViews += post.metrics.views;
    sumEng += engagementRate(post.metrics);
    if (post.format === "reel" && post.metrics.avg_watch_pct > 0) {
      reelWatchPcts.push(post.metrics.avg_watch_pct);
    }
  }

  const avgWatchPct =
    reelWatchPcts.length > 0
      ? reelWatchPcts.reduce((s, v) => s + v, 0) / reelWatchPcts.length
      : posts.reduce((s, p) => s + p.metrics.avg_watch_pct, 0) / posts.length;

  return {
    avgViews: Math.round(sumViews / posts.length),
    avgEngagementRate: round(sumEng / posts.length, 4),
    avgWatchPct: round(avgWatchPct, 2),
    totalPosts: posts.length,
  };
}

export function buildHeatmap(posts: PostWithDetails[]): {
  heatmap: HeatmapCell[];
  topSlots: TopSlot[];
} {
  const baseline = getBaselines(posts).avgEngagementRate;
  const buckets = new Map<string, { sumEng: number; count: number }>();

  for (const post of posts) {
    const { day, hour } = toIstDayAndHour(post.posted_at);
    const key = `${day}-${hour}`;
    const cur = buckets.get(key) ?? { sumEng: 0, count: 0 };
    cur.sumEng += engagementRate(post.metrics);
    cur.count += 1;
    buckets.set(key, cur);
  }

  const heatmap: HeatmapCell[] = [];
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const bucket = buckets.get(`${day}-${hour}`);
      const postCount = bucket?.count ?? 0;
      const avgEng = postCount > 0 ? bucket!.sumEng / postCount : null;
      const score =
        postCount >= 2 && baseline > 0 && avgEng !== null
          ? round(avgEng / baseline, 2)
          : null;

      heatmap.push({
        day,
        dayName: DAY_NAMES[day],
        hour,
        score,
        avgEngagementRate: avgEng !== null ? round(avgEng, 4) : null,
        postCount,
      });
    }
  }

  const topSlots: TopSlot[] = heatmap
    .filter((cell): cell is HeatmapCell & { score: number; avgEngagementRate: number } =>
      cell.score !== null && cell.avgEngagementRate !== null && cell.postCount >= 2
    )
    .sort((a, b) => b.score - a.score || b.postCount - a.postCount)
    .slice(0, 3)
    .map((cell) => ({
      day: cell.day,
      dayName: cell.dayName,
      hour: cell.hour,
      label: `${cell.dayName} ${formatHourIst(cell.hour)}`,
      score: cell.score,
      avgEngagementRate: cell.avgEngagementRate,
      postCount: cell.postCount,
    }));

  return { heatmap, topSlots };
}

export function styleRollup(posts: PostWithDetails[]): StyleRollupItem[] {
  const baseline = getBaselines(posts).avgEngagementRate;
  if (posts.length === 0 || baseline <= 0) return [];

  const groups = new Map<
    string,
    { label: string; dimension: StyleRollupItem["dimension"]; sumEng: number; count: number }
  >();

  const addToGroup = (
    dimension: StyleRollupItem["dimension"],
    rawLabel: string | null | undefined,
    eng: number
  ) => {
    const clean = rawLabel?.trim();
    if (!clean) return;
    const displayLabel = dimension === "hook_style" ? `${clean} hook` : clean;
    const key = `${dimension}:${clean}`;
    const cur = groups.get(key) ?? {
      label: displayLabel,
      dimension,
      sumEng: 0,
      count: 0,
    };
    cur.sumEng += eng;
    cur.count += 1;
    groups.set(key, cur);
  };

  for (const post of posts) {
    const eng = engagementRate(post.metrics);
    addToGroup("hook_style", post.tags?.hook_style, eng);
    addToGroup("format", post.format, eng);
    addToGroup("style", post.style, eng);
    addToGroup("topic", post.tags?.topic, eng);
  }

  return Array.from(groups.values())
    .filter((g) => g.count >= 2)
    .map((g) => {
      const avgEngagement = g.sumEng / g.count;
      return {
        label: g.label,
        dimension: g.dimension,
        avgEngagement: round(avgEngagement, 4),
        multiplier: round(avgEngagement / baseline, 2),
        postCount: g.count,
      };
    })
    .sort((a, b) => b.multiplier - a.multiplier);
}

export function detectFatigue(
  posts: PostWithDetails[],
  referenceDate: Date = new Date()
): FatigueAlert[] {
  const refMs = referenceDate.getTime();
  const groups = new Map<
    string,
    { label: string; dimension: FatigueAlert["dimension"]; posts: PostWithDetails[] }
  >();

  const add = (
    dimension: FatigueAlert["dimension"],
    rawLabel: string | null | undefined,
    post: PostWithDetails
  ) => {
    const clean = rawLabel?.trim();
    if (!clean) return;
    const key = `${dimension}:${clean}`;
    const entry = groups.get(key) ?? { label: clean, dimension, posts: [] };
    entry.posts.push(post);
    groups.set(key, entry);
  };

  for (const post of posts) {
    add("format", post.format, post);
    add("style", post.style, post);
    add("topic", post.tags?.topic, post);
  }

  const alerts: FatigueAlert[] = [];

  for (const group of groups.values()) {
    if (group.posts.length < 8) continue;

    const recent14d: PostWithDetails[] = [];
    const prior14d: PostWithDetails[] = [];
    const weekBuckets: PostWithDetails[][] = [[], [], [], []]; // [W-4, W-3, W-2, W-1]

    for (const post of group.posts) {
      const daysAgo = (refMs - new Date(post.posted_at).getTime()) / DAY_MS;
      if (daysAgo < 0 || daysAgo >= 28) continue;

      if (daysAgo < 14) {
        recent14d.push(post);
      } else {
        prior14d.push(post);
      }

      if (daysAgo >= 21) weekBuckets[0].push(post);
      else if (daysAgo >= 14) weekBuckets[1].push(post);
      else if (daysAgo >= 7) weekBuckets[2].push(post);
      else weekBuckets[3].push(post);
    }

    if (recent14d.length === 0 || prior14d.length === 0) continue;

    const meanEng = (items: PostWithDetails[]) =>
      items.reduce((s, p) => s + engagementRate(p.metrics), 0) / items.length;

    const recentAvg = meanEng(recent14d);
    const priorAvg = meanEng(prior14d);
    if (priorAvg <= 0) continue;

    const dropPct = ((priorAvg - recentAvg) / priorAvg) * 100;
    if (dropPct < 25) continue;

    const weeklyLabels = ["W-4", "W-3", "W-2", "W-1"];
    const weeklyTrend: WeeklyTrendPoint[] = weekBuckets.map((items, idx) => ({
      weekLabel: weeklyLabels[idx],
      avgEngagement: items.length > 0 ? round(meanEng(items), 4) : 0,
      postCount: items.length,
    }));

    alerts.push({
      label: group.label,
      dimension: group.dimension,
      recent14dAvg: round(recentAvg, 4),
      prior14dAvg: round(priorAvg, 4),
      dropPct: round(dropPct, 1),
      postCount: group.posts.length,
      weeklyTrend,
    });
  }

  return alerts.sort((a, b) => b.dropPct - a.dropPct);
}

function toPostSummaryItem(post: PostWithDetails): PostSummaryItem {
  return {
    id: post.id,
    title: post.title,
    format: post.format,
    style: post.style,
    postedAt: post.posted_at,
    views: post.metrics.views,
    reach: post.metrics.reach,
    engagementRate: round(engagementRate(post.metrics), 4),
  };
}

export function summarize(
  posts: PostWithDetails[],
  days: number,
  referenceDate: Date = new Date()
): PeriodSummary {
  const refMs = referenceDate.getTime();
  const currentPosts: PostWithDetails[] = [];
  const previousPosts: PostWithDetails[] = [];

  for (const post of posts) {
    const daysAgo = (refMs - new Date(post.posted_at).getTime()) / DAY_MS;
    if (daysAgo >= 0 && daysAgo <= days) {
      currentPosts.push(post);
    } else if (daysAgo > days && daysAgo <= days * 2) {
      previousPosts.push(post);
    }
  }

  const totalReach = currentPosts.reduce((s, p) => s + p.metrics.reach, 0);
  const avgEngagementRate =
    currentPosts.length > 0
      ? currentPosts.reduce((s, p) => s + engagementRate(p.metrics), 0) / currentPosts.length
      : 0;

  const prevTotalReach = previousPosts.reduce((s, p) => s + p.metrics.reach, 0);
  const prevAvgEng =
    previousPosts.length > 0
      ? previousPosts.reduce((s, p) => s + engagementRate(p.metrics), 0) / previousPosts.length
      : 0;

  const reachChangePct =
    prevTotalReach > 0
      ? round(((totalReach - prevTotalReach) / prevTotalReach) * 100, 1)
      : null;

  const engagementChangePct =
    prevAvgEng > 0
      ? round(((avgEngagementRate - prevAvgEng) / prevAvgEng) * 100, 1)
      : null;

  const sortedByEng = [...currentPosts].sort(
    (a, b) => engagementRate(b.metrics) - engagementRate(a.metrics)
  );

  return {
    days,
    postCount: currentPosts.length,
    totalReach,
    avgEngagementRate: round(avgEngagementRate, 4),
    reachChangePct,
    engagementChangePct,
    bestPost: sortedByEng[0] ? toPostSummaryItem(sortedByEng[0]) : null,
    worstPost: sortedByEng.length > 0 ? toPostSummaryItem(sortedByEng[sortedByEng.length - 1]) : null,
  };
}
