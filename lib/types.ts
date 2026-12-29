export type PostFormat = "reel" | "carousel" | "static";
export type CommentSentiment = "positive" | "neutral" | "negative";
export type ExperimentStatus = "planned" | "running" | "completed";
export type ExperimentVerdict = "confirmed" | "rejected" | "inconclusive";

export interface CreatorRow {
  id: string;
  handle: string;
  display_name: string;
  platform: string;
  niche: string;
  followers_count: number;
  baseline_views: number;
  baseline_engagement_rate: number;
  created_at: string;
}

export interface PostRow {
  id: string;
  creator_id: string;
  title: string;
  caption: string;
  hashtags: string[];
  format: PostFormat;
  style: string;
  duration_sec: number | null;
  posted_at: string;
  day_of_week: number;
  hour_of_day: number;
  created_at: string;
}

export interface PostMetricsRow {
  id: string;
  post_id: string;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  avg_watch_pct: number;
  engagement_rate: number;
  updated_at: string;
}

export interface PostTagRow {
  id: string;
  post_id: string;
  topic: string;
  hook_style: string;
  tone: string;
  cta_type: string;
  created_at: string;
}

export interface PostWithDetails extends PostRow {
  metrics: PostMetricsRow;
  tags: PostTagRow | null;
}

export interface LocationStat {
  location: string;
  pct: number;
}

export interface AgeGroupStat {
  range: string;
  pct: number;
}

export interface GenderStat {
  gender: string;
  pct: number;
}

export interface ActiveHourStat {
  hour: number;
  active_followers: number;
}

export interface AudienceSnapshotRow {
  id: string;
  creator_id: string;
  snapshot_date: string;
  top_locations: LocationStat[];
  age_groups: AgeGroupStat[];
  gender_split: GenderStat[];
  active_hours: ActiveHourStat[];
  created_at: string;
}

export interface CommentRow {
  id: string;
  post_id: string;
  author_handle: string;
  body: string;
  sentiment: CommentSentiment;
  is_question: boolean;
  question_topic: string | null;
  likes: number;
  created_at: string;
}

export interface ExperimentRow {
  id: string;
  creator_id: string;
  title: string;
  hypothesis: string;
  variable_tested: string;
  start_date: string;
  end_date: string | null;
  status: ExperimentStatus;
  result_summary: string | null;
  verdict: ExperimentVerdict | null;
  created_at: string;
}

export interface ChatMessageRow {
  id: string;
  creator_id: string;
  role: "user" | "assistant";
  content: string;
  tool_calls: unknown;
  created_at: string;
}

// --- Analytics & API Response Shapes ---

export interface BaselineStats {
  avgViews: number;
  avgEngagementRate: number;
  avgWatchPct: number;
  totalPosts: number;
}

export interface HeatmapCell {
  day: number; // 0 (Sunday) .. 6 (Saturday) in IST
  dayName: string;
  hour: number; // 0..23 in IST
  score: number | null; // slot engagement / baseline; null if < 2 posts
  avgEngagementRate: number | null;
  postCount: number;
}

export interface TopSlot {
  day: number;
  dayName: string;
  hour: number;
  label: string;
  score: number;
  avgEngagementRate: number;
  postCount: number;
}

export interface StyleRollupItem {
  label: string;
  dimension: "hook_style" | "format" | "style" | "topic";
  avgEngagement: number;
  multiplier: number;
  postCount: number;
}

export interface WeeklyTrendPoint {
  weekLabel: string;
  avgEngagement: number;
  postCount: number;
}

export interface FatigueAlert {
  label: string;
  dimension: "format" | "style" | "topic";
  recent14dAvg: number;
  prior14dAvg: number;
  dropPct: number;
  postCount: number;
  weeklyTrend: WeeklyTrendPoint[];
}

export interface PostSummaryItem {
  id: string;
  title: string;
  format: PostFormat;
  style: string;
  postedAt: string;
  views: number;
  reach: number;
  engagementRate: number;
}

export interface PeriodSummary {
  days: number;
  postCount: number;
  totalReach: number;
  avgEngagementRate: number;
  reachChangePct: number | null;
  engagementChangePct: number | null;
  bestPost: PostSummaryItem | null;
  worstPost: PostSummaryItem | null;
}

export interface DashboardResponse {
  creator: CreatorRow;
  baseline: BaselineStats;
  summary: PeriodSummary;
  heatmap: HeatmapCell[];
  topSlots: TopSlot[];
  styles: StyleRollupItem[];
  fatigue: FatigueAlert[];
}

export interface QuestionExample {
  id: string;
  author_handle: string;
  body: string;
  likes: number;
  created_at: string;
}

export interface QuestionCluster {
  topic: string;
  count: number;
  examples: QuestionExample[];
}

export interface AudienceResponse {
  creator: CreatorRow;
  latestSnapshot: AudienceSnapshotRow | null;
  previousSnapshot: AudienceSnapshotRow | null;
  topQuestions: QuestionCluster[];
}

export interface PostListItem extends PostWithDetails {
  engagementRate: number;
  vsBaselineMultiplier: number;
}

export interface PostsResponse {
  creator: CreatorRow;
  baseline: BaselineStats;
  posts: PostListItem[];
}

export interface MemoryItem {
  id: string;
  text: string;
  context: string | null;
  factType: string | null;
  date: string | null;
  tags?: string[];
}

export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  resultSummary: string;
}

export interface PostMortemAnalysis {
  verdict: "overperformed" | "on_baseline" | "underperformed";
  headline: string;
  explanation: string;
  drivers: Array<{
    factor: string;
    impact: "positive" | "negative" | "neutral";
    detail: string;
  }>;
  commentTakeaways: string[];
  nextAction: string;
}

export interface PostMortemResponse {
  post: PostListItem;
  baseline: BaselineStats;
  metricsVsBaseline: {
    viewsMultiplier: number;
    engagementMultiplier: number;
    watchPctDelta: number | null;
    slotScore: number | null;
  };
  commentsCount: number;
  sampleComments: CommentRow[];
  analysis: PostMortemAnalysis;
  modelUsed: string;
}

export interface MemoryListResponse {
  bankId: string;
  memories: MemoryItem[];
  warning?: string;
}

export interface ExperimentsResponse {
  creator: CreatorRow;
  experiments: ExperimentRow[];
}

export interface ChatResponse {
  assistantMessage: ChatMessageRow;
  toolCalls: ToolCallRecord[];
  memoriesUsed: MemoryItem[];
  modelUsed: string;
  memoryWarning?: string;
}
