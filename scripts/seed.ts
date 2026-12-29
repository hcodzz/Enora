import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

// --- Deterministic PRNG so planted patterns are tunable & reproducible ---
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20261216);

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// +/- 17.5% noise (right inside 15-20%)
function withNoise(value: number, spread = 0.175): number {
  const factor = 1 - spread + rng() * (spread * 2);
  return value * factor;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

// Build an ISO timestamp in IST (+05:30) for N days ago at a specific IST hour/minute
function makeIstTimestamp(daysAgo: number, hourIst: number, minuteIst: number): {
  postedAt: string;
  dayOfWeek: number;
  hourOfDay: number;
} {
  const now = new Date();
  // Shift to IST wall-clock components safely
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(now.getTime() + istOffsetMs);
  const targetIst = new Date(
    Date.UTC(
      nowIst.getUTCFullYear(),
      nowIst.getUTCMonth(),
      nowIst.getUTCDate() - daysAgo,
      hourIst,
      minuteIst,
      0
    )
  );
  const utcDate = new Date(targetIst.getTime() - istOffsetMs);
  return {
    postedAt: utcDate.toISOString(),
    dayOfWeek: targetIst.getUTCDay(),
    hourOfDay: hourIst,
  };
}

function makeDateDaysAgo(daysAgo: number): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const targetIst = new Date(now.getTime() + istOffsetMs - daysAgo * 86400 * 1000);
  return targetIst.toISOString().slice(0, 10);
}

// --- Content pools (Telugu / Hinglish food & cooking creator from Hyderabad) ---
const TOPICS_BY_STYLE: Record<string, string[]> = {
  Tutorial: [
    "Hyderabadi Chicken Dum Biryani",
    "Gongura Pachadi",
    "Mirchi Ka Salan",
    "Crispy Pesarattu Dosa",
    "Irani Chai & Osmania Biscuit",
    "Baghara Baingan",
  ],
  "Quick Recipe": [
    "10-Min Tomato Pappu",
    "Garlic Butter Naan on Tawa",
    "Punugulu Evening Snack",
    "Egg Bhurji Pav",
    "Curd Rice Tadka",
    "Instant Peanut Chutney",
  ],
  "Day in my life": [
    "Charminar Market Run & Lunch Prep",
    "Sunday Family Feast Prep",
    "Kitchen Reset + Spice Box Refill",
    "Grocery Haul at Begum Bazaar",
    "Rainy Evening Chai & Pakoda Vlog",
  ],
  "Street Food Review": [
    "Old City Late-Night Haleem",
    "Madhapur Dosa Bandi Hunt",
    "Secunderabad Chaat Corner",
    "Koti Shawarma & Chai Stop",
  ],
  "Kitchen Hack": [
    "Zero-Tear Onion Chopping Trick",
    "How to Season a Cast Iron Tawa",
    "Keep Curry Leaves Fresh 3 Weeks",
    "Perfect Non-Sticky Biryani Rice",
  ],
};

const HOOK_STYLES = ["question", "bold_claim", "visual_tease", "story_open", "listicle"] as const;
const TONES = ["warm_hinglish", "energetic_telugu", "educational", "casual_vlog"] as const;
const CTA_TYPES = ["save_recipe", "comment_question", "share_foodie", "follow_series"] as const;

const CAPTION_TEMPLATES: Record<string, string[]> = {
  Tutorial: [
    "Step-by-step {topic} bilkul ghar jaisa! Amma ki secret tip end mein hai — save zaroor karo.",
    "{topic} perfect banana hai? Ee 3 chinna tricks follow cheyandi, restaurant style guarantee!",
    "Full {topic} tutorial with exact spice measurements. Try chesthe tag cheyandi!",
  ],
  "Quick Recipe": [
    "Busy weekday? {topic} sirf 10 mins mein ready! Bachelor & hostel friendly recipe.",
    "Dinner ki time leda? Instant {topic} cheskondi, super tasty untundi!",
    "No fancy ingredients — just pantry staples for {topic}. Save for tonight!",
  ],
  "Day in my life": [
    "Day in my life in Hyderabad: subah ki chai se dinner prep tak, chalo kitchen mein!",
    "Aaj ka vlog: Begum Bazaar shopping, spice grinding, and evening {topic}.",
    "Real behind-the-scenes of shooting 3 recipes in one humid afternoon — {topic}.",
  ],
  "Street Food Review": [
    "Hyderabad hidden gem: {topic}! Worth the hype ya overrated? Watch till the last bite.",
    "Midnight food walk in Hyderabad — {topic} ka taste next level tha!",
  ],
  "Kitchen Hack": [
    "Stop doing this mistake in your kitchen! {topic} will save you 20 mins every day.",
    "Chinna kitchen hack for {topic} — ek baar try karo, daily use karoge!",
  ],
};

const HASHTAG_POOLS = [
  "#hyderabadifood",
  "#telugucooking",
  "#hinglishrecipes",
  "#indianhomecooking",
  "#hyderabadreels",
  "#desikitchen",
  "#southindianfood",
  "#biryanilovers",
  "#quickrecipes",
  "#foodcreatorindia",
];

// Question bank with repeated topics in varied English / Hinglish / Telugu-English wording
const REPEATED_QUESTION_TOPICS: Array<{ topic: string; weight: number; variants: string[] }> = [
  {
    topic: "recipe in English?",
    weight: 30,
    variants: [
      "Can you post the recipe in English please?",
      "Recipe in English pls! Samajh nahi aaya exact quantity",
      "English lo recipe caption lo pettandi please",
      "Could you share English measurements in the description?",
      "Pls write ingredients in English, want to try tonight!",
      "English subtitles or written recipe milega kya?",
    ],
  },
  {
    topic: "which pan do you use?",
    weight: 26,
    variants: [
      "Which pan do you use? It looks super non-stick!",
      "Ye kadai/pan kaunsi brand ka hai? Link pls",
      "Ee pan ekkada konnaru? Brand cheppandi akka",
      "What pan is that — cast iron or triply steel?",
      "Pan link please! Nothing sticks to it at all",
      "Which cookware brand is that heavy-bottom pan?",
    ],
  },
  {
    topic: "can you make it without onion?",
    weight: 24,
    variants: [
      "Can you make it without onion and garlic?",
      "Onion lekunda cheyacha idi? Taste same untunda?",
      "No-onion version possible hai kya? For pooja day",
      "Can I skip onions in this gravy or use a substitute?",
      "Bina pyaz ke kaise banayein? Pls reply",
      "Jain / without onion option batado please!",
    ],
  },
  {
    topic: "how many people does this serve?",
    weight: 20,
    variants: [
      "How many people does this serve?",
      "Kitne logon ke liye hai ye quantity?",
      "Idi entha mandi ki saripotundi?",
      "Does this serve 2 or 4? Need to double for guests",
      "Portion size kitne logon ka hai roughly?",
      "How many servings does this recipe make?",
    ],
  },
];

const GENERAL_COMMENTS: Array<{ body: string; sentiment: "positive" | "neutral" | "negative" }> = [
  { body: "Super undi akka! Made this for Sunday lunch and everyone loved it", sentiment: "positive" },
  { body: "Wah, dekh ke hi bhook lag gayi 🔥 saving this right now!", sentiment: "positive" },
  { body: "Tried your gongura tip yesterday, best batch I ever made!", sentiment: "positive" },
  { body: "Chala bagundi, especially that crispy tadka sound 😍", sentiment: "positive" },
  { body: "Finally someone explains Hyderabad style properly without shortcuts!", sentiment: "positive" },
  { body: "Bhai this looks restaurant level, weekend pakka try karunga", sentiment: "positive" },
  { body: "Love the Telugu + Hinglish vibe in your reels!", sentiment: "positive" },
  { body: "Bookmarked! Going to cook this for my roommates tonight.", sentiment: "positive" },
  { body: "Okay I'll try this with brown rice instead of basmati.", sentiment: "neutral" },
  { body: "Watching at 11 PM was a mistake 😅", sentiment: "neutral" },
  { body: "Camera angle changed a bit fast in the middle, had to rewatch.", sentiment: "neutral" },
  { body: "Looks good, though I usually skip the extra ghee.", sentiment: "neutral" },
  { body: "Konchem oil ekkuva ayindi anipinchindi this time.", sentiment: "negative" },
  { body: "Audio music was a little louder than your voice in the middle.", sentiment: "negative" },
  { body: "Too many jump cuts in this vlog, prefer your calm recipe videos.", sentiment: "negative" },
];

const AUTHOR_HANDLES = [
  "@priya.eats",
  "@rohit_hyderabad",
  "@sneha.cooks",
  "@arjun_foodie99",
  "@kavya.tastes",
  "@sameer.kitchen",
  "@divya_recipes",
  "@nikhil.cravings",
  "@farha_hyderabadi",
  "@teja_spice",
  "@meghana.plates",
  "@vikram_bakes",
];

function pickQuestionVariant(): { topic: string; body: string } {
  const totalWeight = REPEATED_QUESTION_TOPICS.reduce((sum, item) => sum + item.weight, 0);
  let r = rng() * totalWeight;
  for (const item of REPEATED_QUESTION_TOPICS) {
    r -= item.weight;
    if (r <= 0) {
      return { topic: item.topic, body: pick(item.variants) };
    }
  }
  const fallback = REPEATED_QUESTION_TOPICS[0];
  return { topic: fallback.topic, body: pick(fallback.variants) };
}

function pickPostingHour(preferWindow: "lunch" | "evening" | "weekend_morning" | "other"): number {
  if (preferWindow === "lunch") {
    return pick([12, 12, 13]);
  }
  if (preferWindow === "evening") {
    return pick([18, 18, 19, 19, 20, 21]);
  }
  if (preferWindow === "weekend_morning") {
    return pick([8, 9, 10, 11]);
  }
  return pick([7, 10, 14, 15, 16, 17, 22]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminSupabase = SupabaseClient<any, "public", any>;

async function clearExistingData(supabase: AdminSupabase) {
  // Delete children before parents to respect foreign keys
  const tables = [
    "chat_messages",
    "experiments",
    "comments",
    "audience_snapshots",
    "post_tags",
    "post_metrics",
    "posts",
    "creators",
  ] as const;

  const zeroUuid = "00000000-0000-0000-0000-000000000000";
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().neq("id", zeroUuid);
    if (error) {
      throw new Error(`Failed clearing table "${table}": ${error.message}`);
    }
  }
}

async function insertInBatches(
  supabase: AdminSupabase,
  table: string,
  rows: Record<string, unknown>[],
  batchSize = 100
) {
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const { error } = await supabase.from(table).insert(chunk);
    if (error) {
      throw new Error(`Failed inserting into "${table}" (batch ${i}): ${error.message}`);
    }
  }
}

export function generateSeedDataset() {
  const creatorId = crypto.randomUUID();

  // --- 1. Build 120 post blueprints (70% reel = 84, 20% carousel = 24, 10% static = 12) ---
  const formatPlan: Array<"reel" | "carousel" | "static"> = shuffle([
    ...Array(84).fill("reel"),
    ...Array(24).fill("carousel"),
    ...Array(12).fill("static"),
  ]);

  // Reserve explicit slots so every planted pattern has strong statistical support
  interface PostBlueprint {
    daysAgo: number;
    format: "reel" | "carousel" | "static";
    style: string;
    hookStyle: (typeof HOOK_STYLES)[number];
    hourIst: number;
    forceDayOfWeek?: number;
  }

  const blueprints: PostBlueprint[] = [];

  // A) 16 "Day in my life" reels across the last 4 weeks (4 per week) + 4 earlier = 20 total
  for (let week = 0; week < 4; week++) {
    for (let k = 0; k < 4; k++) {
      const daysAgo = week * 7 + Math.min(6, k * 2 + Math.floor(rng() * 2));
      blueprints.push({
        daysAgo,
        format: "reel",
        style: "Day in my life",
        hookStyle: pick(["story_open", "visual_tease"] as const),
        hourIst: pickPostingHour(rng() < 0.65 ? "evening" : "lunch"),
      });
    }
  }
  for (let k = 0; k < 4; k++) {
    blueprints.push({
      daysAgo: 32 + k * 14 + Math.floor(rng() * 5),
      format: "reel",
      style: "Day in my life",
      hookStyle: "story_open",
      hourIst: pickPostingHour("evening"),
    });
  }

  // B) 14 Tutorial reels posted Tuesday (2) or Friday (5) between 6 and 8 PM (hours 18-19)
  for (let i = 0; i < 14; i++) {
    const targetDow = i % 2 === 0 ? 2 : 5;
    const baseDaysAgo = Math.floor((i / 14) * 84) + 1;
    // Align daysAgo to targetDow in IST
    const probe = makeIstTimestamp(baseDaysAgo, 18, 15);
    const diff = (probe.dayOfWeek - targetDow + 7) % 7;
    const rawDaysAgo = baseDaysAgo + diff;
    const daysAgo = rawDaysAgo > 89 ? rawDaysAgo - 7 : rawDaysAgo;
    blueprints.push({
      daysAgo,
      format: "reel",
      style: "Tutorial",
      hookStyle: rng() < 0.45 ? "question" : pick(["bold_claim", "visual_tease", "listicle"]),
      hourIst: pick([18, 18, 19, 19]),
      forceDayOfWeek: targetDow,
    });
  }

  // C) 12 Weekend morning posts (Sat=6 or Sun=0, 8-11 AM)
  for (let i = 0; i < 12; i++) {
    const targetDow = i % 2 === 0 ? 0 : 6;
    const baseDaysAgo = Math.floor((i / 12) * 82) + 2;
    const probe = makeIstTimestamp(baseDaysAgo, 9, 30);
    const diff = (probe.dayOfWeek - targetDow + 7) % 7;
    const rawDaysAgo = baseDaysAgo + diff;
    const daysAgo = rawDaysAgo > 89 ? rawDaysAgo - 7 : rawDaysAgo;
    blueprints.push({
      daysAgo,
      format: rng() < 0.5 ? "reel" : rng() < 0.8 ? "carousel" : "static",
      style: pick(["Quick Recipe", "Street Food Review", "Kitchen Hack"]),
      hookStyle: pick(["visual_tease", "story_open", "listicle"]),
      hourIst: pickPostingHour("weekend_morning"),
      forceDayOfWeek: targetDow,
    });
  }

  // D) Fill remaining up to 120 posts matching the exact 84 / 24 / 12 format quota
  const remainingCount = 120 - blueprints.length;
  const usedReels = blueprints.filter((b) => b.format === "reel").length;
  const usedCarousels = blueprints.filter((b) => b.format === "carousel").length;
  const usedStatic = blueprints.filter((b) => b.format === "static").length;

  const remainingFormats: Array<"reel" | "carousel" | "static"> = shuffle([
    ...Array(Math.max(0, 84 - usedReels)).fill("reel"),
    ...Array(Math.max(0, 24 - usedCarousels)).fill("carousel"),
    ...Array(Math.max(0, 12 - usedStatic)).fill("static"),
  ]);

  // Adjust if reserved slots slightly differed
  while (remainingFormats.length < remainingCount) {
    remainingFormats.push(formatPlan[remainingFormats.length]);
  }

  const nonFatigueStyles = ["Tutorial", "Quick Recipe", "Street Food Review", "Kitchen Hack"];

  for (let i = 0; i < remainingCount; i++) {
    const fmt = remainingFormats[i];
    const daysAgo = Math.floor((i / remainingCount) * 89);
    const windowRoll = rng();
    const timeWindow =
      windowRoll < 0.46 ? "evening" : windowRoll < 0.74 ? "lunch" : "other";
    let hourIst = pickPostingHour(timeWindow);
    const probe = makeIstTimestamp(daysAgo, hourIst, 0);
    // Avoid accidentally landing in weekend morning for general posts
    if ((probe.dayOfWeek === 0 || probe.dayOfWeek === 6) && hourIst >= 7 && hourIst <= 11) {
      hourIst = pickPostingHour("evening");
    }
    const style =
      fmt === "reel"
        ? pick(["Tutorial", "Quick Recipe", "Quick Recipe", "Street Food Review", "Kitchen Hack"])
        : pick(nonFatigueStyles);

    blueprints.push({
      daysAgo,
      format: fmt,
      style,
      hookStyle: rng() < 0.3 ? "question" : pick(HOOK_STYLES),
      hourIst,
    });
  }

  // Sort oldest to newest
  blueprints.sort((a, b) => b.daysAgo - a.daysAgo);

  // --- 2. Materialize posts, metrics, tags ---
  const postsRows: Array<Record<string, unknown>> = [];
  const metricsRows: Array<Record<string, unknown>> = [];
  const tagsRows: Array<Record<string, unknown>> = [];

  for (let idx = 0; idx < blueprints.length; idx++) {
    const bp = blueprints[idx];
    const postId = crypto.randomUUID();
    const minuteIst = Math.floor(rng() * 50) + 5;
    const { postedAt, dayOfWeek, hourOfDay } = makeIstTimestamp(bp.daysAgo, bp.hourIst, minuteIst);

    const topics = TOPICS_BY_STYLE[bp.style] ?? TOPICS_BY_STYLE["Quick Recipe"];
    const topic = pick(topics);
    const template = pick(CAPTION_TEMPLATES[bp.style] ?? CAPTION_TEMPLATES["Quick Recipe"]);
    const caption = template.replace("{topic}", topic);
    const hashtags = shuffle([...HASHTAG_POOLS]).slice(0, 4 + Math.floor(rng() * 3));

    const isShortReel = bp.format === "reel" && rng() < 0.42;
    const durationSec =
      bp.format === "reel"
        ? isShortReel
          ? 11 + Math.floor(rng() * 8) // 11-18s (< 20s)
          : 24 + Math.floor(rng() * 32) // 24-55s (>= 20s)
        : null;

    // --- Planted patterns ---
    let baseViews = bp.format === "reel" ? 13500 : bp.format === "carousel" ? 10500 : 8200;
    let baseEngRate = bp.format === "reel" ? 0.052 : bp.format === "carousel" ? 0.048 : 0.039;
    let baseWatchPct =
      bp.format === "reel"
        ? durationSec !== null && durationSec < 20
          ? 74
          : 48
        : 0;

    // 1. Tutorial reels posted Tue (2) or Fri (5) between 6 and 8 PM (hours 18-20) -> ~2.5x baseline engagement
    const isTueOrFriEvening =
      (dayOfWeek === 2 || dayOfWeek === 5) && hourOfDay >= 18 && hourOfDay <= 20;
    if (bp.format === "reel" && bp.style === "Tutorial" && isTueOrFriEvening) {
      baseEngRate *= 2.5;
      baseViews *= 2.15;
      baseWatchPct += 12;
    }

    // 2. "question" hook style beats other hooks by ~40%
    if (bp.hookStyle === "question") {
      baseEngRate *= 1.4;
      baseViews *= 1.24;
    }

    // 4. "Day in my life" steady decline over last 4 weeks (fatigue)
    if (bp.style === "Day in my life") {
      if (bp.daysAgo <= 7) {
        baseEngRate *= 0.45;
        baseViews *= 0.48;
        baseWatchPct *= 0.72;
      } else if (bp.daysAgo <= 14) {
        baseEngRate *= 0.62;
        baseViews *= 0.65;
        baseWatchPct *= 0.82;
      } else if (bp.daysAgo <= 21) {
        baseEngRate *= 0.78;
        baseViews *= 0.8;
        baseWatchPct *= 0.9;
      } else if (bp.daysAgo <= 28) {
        baseEngRate *= 0.95;
        baseViews *= 0.96;
      } else {
        baseEngRate *= 1.12;
        baseViews *= 1.1;
      }
    }

    // 5. Weekend morning posts (Sat/Sun 7-11 AM) underperform by ~30%
    const isWeekendMorning = (dayOfWeek === 0 || dayOfWeek === 6) && hourOfDay >= 7 && hourOfDay <= 11;
    if (isWeekendMorning) {
      baseEngRate *= 0.7;
      baseViews *= 0.72;
      baseWatchPct *= 0.85;
    }

    // Apply 15-20% random noise
    const views = Math.max(1200, Math.round(withNoise(baseViews, 0.18)));
    const engagementRate = Math.min(0.24, Math.max(0.015, Number(withNoise(baseEngRate, 0.16).toFixed(4))));
    const reach = Math.round(views * (0.74 + rng() * 0.14));
    const totalEngagements = Math.round(views * engagementRate);

    const likes = Math.round(totalEngagements * 0.66);
    const saves = Math.round(totalEngagements * 0.17);
    const shares = Math.round(totalEngagements * 0.11);
    const commentsCount = Math.max(3, totalEngagements - likes - saves - shares);

    const avgWatchPct =
      bp.format === "reel"
        ? Number(Math.min(96, Math.max(22, withNoise(baseWatchPct, 0.15))).toFixed(2))
        : 0;

    postsRows.push({
      id: postId,
      creator_id: creatorId,
      title: `${bp.style}: ${topic}`,
      caption,
      hashtags,
      format: bp.format,
      style: bp.style,
      duration_sec: durationSec,
      posted_at: postedAt,
      day_of_week: dayOfWeek,
      hour_of_day: hourOfDay,
    });

    metricsRows.push({
      id: crypto.randomUUID(),
      post_id: postId,
      views,
      reach,
      likes,
      comments: commentsCount,
      shares,
      saves,
      avg_watch_pct: avgWatchPct,
      engagement_rate: engagementRate,
    });

    tagsRows.push({
      id: crypto.randomUUID(),
      post_id: postId,
      topic,
      hook_style: bp.hookStyle,
      tone: pick(TONES),
      cta_type: pick(CTA_TYPES),
    });
  }

  const avgViews = Math.round(
    metricsRows.reduce((s, m) => s + (m.views as number), 0) / metricsRows.length
  );
  const avgEngRate = Number(
    (
      metricsRows.reduce((s, m) => s + (m.engagement_rate as number), 0) /
      metricsRows.length
    ).toFixed(4)
  );

  const creatorRow = {
    id: creatorId,
    handle: "@hyderabad.rasoi",
    display_name: "Ananya Rao",
    platform: "instagram",
    niche: "Telugu & Hinglish Home Cooking / Hyderabad Food",
    followers_count: 48500,
    baseline_views: avgViews,
    baseline_engagement_rate: avgEngRate,
  };

  // --- 3. ~500 comments (30% questions with repeated topics) ---
  const commentsRows: Array<Record<string, unknown>> = [];
  const targetComments = 500;
  for (let i = 0; i < targetComments; i++) {
    const post = postsRows[i % postsRows.length];
    const postTime = new Date(post.posted_at as string).getTime();
    const commentTime = new Date(postTime + (10 + Math.floor(rng() * 1440)) * 60000).toISOString();

    const isQuestion = rng() < 0.3;
    let body: string;
    let sentiment: "positive" | "neutral" | "negative";
    let questionTopic: string | null = null;

    if (isQuestion) {
      const q = pickQuestionVariant();
      body = q.body;
      questionTopic = q.topic;
      sentiment = rng() < 0.65 ? "neutral" : "positive";
    } else {
      const c = pick(GENERAL_COMMENTS);
      body = c.body;
      sentiment = c.sentiment;
    }

    commentsRows.push({
      id: crypto.randomUUID(),
      post_id: post.id,
      author_handle: pick(AUTHOR_HANDLES),
      body,
      sentiment,
      is_question: isQuestion,
      question_topic: questionTopic,
      likes: Math.floor(rng() * 45),
      created_at: commentTime,
    });
  }

  // --- 4. 3 weekly audience_snapshots ---
  const activeHoursCurve = [
    180, 110, 75, 55, 50, 70, 140, 320, 560, 740, 820, 910,
    1380, 1490, 1080, 920, 1020, 1340, 1980, 2950, 3680, 3920, 3140, 1420,
  ];

  const audienceRows = [14, 7, 0].map((daysAgo, idx) => ({
    id: crypto.randomUUID(),
    creator_id: creatorId,
    snapshot_date: makeDateDaysAgo(daysAgo),
    top_locations: [
      { location: "Hyderabad", pct: 38 + idx * 0.4 },
      { location: "Bengaluru", pct: 19 },
      { location: "Chennai", pct: 14 },
      { location: "Dubai", pct: 12 },
      { location: "Mumbai", pct: 10 },
      { location: "Other", pct: Number((7 - idx * 0.4).toFixed(1)) },
    ],
    age_groups: [
      { range: "13-17", pct: 4 },
      { range: "18-24", pct: 38 },
      { range: "25-34", pct: 39 },
      { range: "35-44", pct: 13 },
      { range: "45+", pct: 6 },
    ],
    gender_split: [
      { gender: "Female", pct: 58 },
      { gender: "Male", pct: 40 },
      { gender: "Other", pct: 2 },
    ],
    active_hours: activeHoursCurve.map((val, hour) => ({
      hour,
      active_followers: Math.round(val * (1 + idx * 0.03)),
    })),
  }));

  // --- 5. 3 past experiments (confirmed, rejected, inconclusive) ---
  const experimentsRows = [
    {
      id: crypto.randomUUID(),
      creator_id: creatorId,
      title: "7-second hook intro",
      hypothesis: "Starting reels with a 7-second sizzling close-up + question hook instead of a 15s greeting increases watch retention.",
      variable_tested: "hook_duration",
      start_date: makeDateDaysAgo(62),
      end_date: makeDateDaysAgo(42),
      status: "completed",
      result_summary: "+38% retention (avg watch % climbed from 49% to 67.6% across 12 reels).",
      verdict: "confirmed",
    },
    {
      id: crypto.randomUUID(),
      creator_id: creatorId,
      title: "Weekend morning tiffin drops",
      hypothesis: "Posting breakfast dosa/idli reels on Saturday & Sunday at 9 AM captures morning cooking intent.",
      variable_tested: "post_time",
      start_date: makeDateDaysAgo(40),
      end_date: makeDateDaysAgo(22),
      status: "completed",
      result_summary: "-29% engagement vs baseline; audience active hours peak sharply between 7-10 PM.",
      verdict: "rejected",
    },
    {
      id: crypto.randomUUID(),
      creator_id: creatorId,
      title: "Pure Telugu vs Hinglish captions",
      hypothesis: "Writing captions purely in Telugu script increases recipe saves compared to Hinglish.",
      variable_tested: "caption_language",
      start_date: makeDateDaysAgo(20),
      end_date: makeDateDaysAgo(6),
      status: "completed",
      result_summary: "+4% saves on Telugu captions, -3% shares; difference within normal noise across 10 posts.",
      verdict: "inconclusive",
    },
  ];

  return {
    creatorRow,
    postsRows,
    metricsRows,
    tagsRows,
    commentsRows,
    audienceRows,
    experimentsRows,
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!dryRun && (!supabaseUrl || !serviceKey)) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local.\n" +
        "Copy .env.example to .env.local and fill your Supabase keys, or run with --dry-run to preview."
    );
    process.exit(1);
  }

  const {
    creatorRow,
    postsRows,
    metricsRows,
    tagsRows,
    commentsRows,
    audienceRows,
    experimentsRows,
  } = generateSeedDataset();

  // --- 6. Write to Supabase unless --dry-run ---
  if (!dryRun) {
    const supabase = createClient(supabaseUrl!, serviceKey!, {
      auth: { persistSession: false },
    });

    console.log("Clearing existing Supabase rows (FK-safe order)...");
    await clearExistingData(supabase);

    console.log("Inserting demo creator, 120 posts, metrics, tags, comments, audience, experiments...");
    const { error: creatorErr } = await supabase.from("creators").insert(creatorRow);
    if (creatorErr) throw new Error(`Creator insert failed: ${creatorErr.message}`);

    await insertInBatches(supabase, "posts", postsRows, 100);
    await insertInBatches(supabase, "post_metrics", metricsRows, 100);
    await insertInBatches(supabase, "post_tags", tagsRows, 100);
    await insertInBatches(supabase, "comments", commentsRows, 100);
    await insertInBatches(supabase, "audience_snapshots", audienceRows, 50);
    await insertInBatches(supabase, "experiments", experimentsRows, 50);
  } else {
    console.log("[DRY RUN] Skipping Supabase write; printing generated dataset summary.\n");
  }

  // --- 7. Compute & print summary ---
  const metricsByPost = new Map(metricsRows.map((m) => [m.post_id as string, m]));
  const tagsByPost = new Map(tagsRows.map((t) => [t.post_id as string, t]));

  const slotAgg = new Map<string, { sumEng: number; count: number; day: number; hour: number }>();
  for (const p of postsRows) {
    const m = metricsByPost.get(p.id as string)!;
    const key = `${p.day_of_week}-${p.hour_of_day}`;
    const cur = slotAgg.get(key) ?? {
      sumEng: 0,
      count: 0,
      day: p.day_of_week as number,
      hour: p.hour_of_day as number,
    };
    cur.sumEng += m.engagement_rate as number;
    cur.count += 1;
    slotAgg.set(key, cur);
  }

  let bestSlot = { day: 0, hour: 0, avgEng: 0, count: 0 };
  for (const s of slotAgg.values()) {
    if (s.count < 2) continue;
    const avg = s.sumEng / s.count;
    if (avg > bestSlot.avgEng) {
      bestSlot = { day: s.day, hour: s.hour, avgEng: avg, count: s.count };
    }
  }

  // Pattern diagnostics
  const avgOf = (items: typeof postsRows, fn: (m: Record<string, unknown>) => number) =>
    items.length
      ? items.reduce((s, p) => s + fn(metricsByPost.get(p.id as string)!), 0) / items.length
      : 0;

  const tueFriTut = postsRows.filter(
    (p) =>
      p.format === "reel" &&
      p.style === "Tutorial" &&
      (p.day_of_week === 2 || p.day_of_week === 5) &&
      (p.hour_of_day as number) >= 18 &&
      (p.hour_of_day as number) <= 20
  );
  const questionPosts = postsRows.filter(
    (p) => tagsByPost.get(p.id as string)?.hook_style === "question"
  );
  const nonQuestionPosts = postsRows.filter(
    (p) => tagsByPost.get(p.id as string)?.hook_style !== "question"
  );
  const shortReels = postsRows.filter(
    (p) => p.format === "reel" && (p.duration_sec as number) < 20
  );
  const longReels = postsRows.filter(
    (p) => p.format === "reel" && (p.duration_sec as number) >= 20
  );
  const weekendMorning = postsRows.filter(
    (p) =>
      (p.day_of_week === 0 || p.day_of_week === 6) &&
      (p.hour_of_day as number) >= 7 &&
      (p.hour_of_day as number) <= 11
  );

  console.log("=== Seed Summary ===");
  console.log(`Creator: ${creatorRow.display_name} (${creatorRow.handle})`);
  console.log(`Baseline views: ${creatorRow.baseline_views}, Baseline eng rate: ${(creatorRow.baseline_engagement_rate * 100).toFixed(2)}%`);
  console.log("\nRow counts per table:");
  console.log(`  creators:           1`);
  console.log(`  posts:              ${postsRows.length}`);
  console.log(`  post_metrics:       ${metricsRows.length}`);
  console.log(`  post_tags:          ${tagsRows.length}`);
  console.log(`  comments:           ${commentsRows.length}`);
  console.log(`  audience_snapshots: ${audienceRows.length}`);
  console.log(`  experiments:        ${experimentsRows.length}`);
  console.log(`  chat_messages:      0`);

  console.log(
    `\nBest day/hour (min 2 posts): ${DAY_NAMES[bestSlot.day]} ${bestSlot.hour}:00 IST ` +
      `(${(bestSlot.avgEng * 100).toFixed(2)}% avg engagement across ${bestSlot.count} posts)`
  );

  console.log("\nPlanted pattern verification:");
  console.log(
    `  Tue/Fri 6-8 PM Tutorial reels (${tueFriTut.length}): ${(avgOf(tueFriTut, (m) => m.engagement_rate as number) * 100).toFixed(2)}% eng`
  );
  console.log(
    `  Question hook (${questionPosts.length}) vs others (${nonQuestionPosts.length}): ` +
      `${(avgOf(questionPosts, (m) => m.engagement_rate as number) * 100).toFixed(2)}% vs ` +
      `${(avgOf(nonQuestionPosts, (m) => m.engagement_rate as number) * 100).toFixed(2)}%`
  );
  console.log(
    `  Reels <20s (${shortReels.length}) vs >=20s (${longReels.length}) watch %: ` +
      `${avgOf(shortReels, (m) => m.avg_watch_pct as number).toFixed(1)}% vs ` +
      `${avgOf(longReels, (m) => m.avg_watch_pct as number).toFixed(1)}%`
  );
  console.log(
    `  Weekend morning (${weekendMorning.length}): ${(avgOf(weekendMorning, (m) => m.engagement_rate as number) * 100).toFixed(2)}% eng`
  );

  const nowMs = Date.now();
  const dimlWeeks = [3, 2, 1, 0].map((weekIdx) => {
    const startDays = (weekIdx + 1) * 7;
    const endDays = weekIdx * 7;
    const postsInWeek = postsRows.filter((p) => {
      if (p.style !== "Day in my life") return false;
      const daysAgo = (nowMs - new Date(p.posted_at as string).getTime()) / 86400000;
      return daysAgo >= endDays && daysAgo < startDays;
    });
    return `W-${weekIdx + 1}: ${(avgOf(postsInWeek, (m) => m.engagement_rate as number) * 100).toFixed(2)}% (${postsInWeek.length})`;
  });
  console.log(`  "Day in my life" 4-week trend (oldest -> newest): ${dimlWeeks.join(" -> ")}`);
}

const isDirectRun = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/seed.ts");
if (isDirectRun) {
  main().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}
