import path from "node:path";
import dotenv from "dotenv";
import {
  DEFAULT_MEMORY_BANK_ID,
  ensureMemoryBank,
  retainMemoriesBatch,
} from "../lib/memory";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const SEED_MEMORIES = [
  {
    content:
      "Creator goal for Q1 2027: grow @hyderabad.rasoi from 48.5k to 75k followers by focusing on high-save Hyderabadi & Telugu home-cooking reels and landing two recurring cookware brand partnerships.",
    context: "Creator long-term goal",
    tags: ["goal", "growth"],
  },
  {
    content:
      "Timing insight: Tutorial reels posted on Tuesday or Friday between 6:00 PM and 8:00 PM IST consistently achieve 2x to 2.5x baseline engagement, peaking around Friday 7:00 PM IST.",
    context: "Posting schedule analysis",
    tags: ["timing", "best-time"],
  },
  {
    content:
      "Confirmed experiment (7-second hook intro): Starting reels with a 7-second sizzling close-up and a question hook boosted average watch retention by +38% (from 49% to 67.6% across 12 reels).",
    context: "Experiment verdict: confirmed",
    tags: ["experiment", "hook", "confirmed"],
  },
  {
    content:
      "Rejected experiment (Weekend morning tiffin drops): Posting breakfast reels on Saturday and Sunday between 8 AM and 11 AM underperformed baseline by ~29% because followers are mostly active 7 PM to 10 PM IST.",
    context: "Experiment verdict: rejected",
    tags: ["experiment", "timing", "rejected"],
  },
  {
    content:
      "Inconclusive experiment (Pure Telugu vs Hinglish captions): Pure Telugu captions got +4% more saves but -3% fewer shares across 10 posts; keeping the warm Telugu + Hinglish mix works best for reach.",
    context: "Experiment verdict: inconclusive",
    tags: ["experiment", "language", "inconclusive"],
  },
  {
    content:
      "Format fatigue alert: 'Day in my life' kitchen vlogs have declined steadily over the past 4 weeks (~40% drop in engagement). Viewers are fatigued by general vlogs and respond much better to focused <20s kitchen hacks or step-by-step recipe tutorials.",
    context: "Content format fatigue",
    tags: ["fatigue", "format"],
  },
  {
    content:
      "Audience comment demand: Viewers repeatedly ask 4 things across posts — (1) written recipe measurements in English, (2) which non-stick/cast-iron pan brand is used, (3) no-onion/Jain substitutes, and (4) how many people the dish serves.",
    context: "Audience Q&A patterns",
    tags: ["audience", "comments"],
  },
  {
    content:
      "Workflow preference & constraint: Ananya prefers batch-filming 3 recipes on Wednesday afternoons in natural kitchen light and dislikes heavy studio setups or talking-head intros longer than 10 seconds.",
    context: "Creator production constraint",
    tags: ["preference", "workflow"],
  },
];

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  if (dryRun) {
    console.log(
      `[DRY RUN] Would retain ${SEED_MEMORIES.length} memories into Hindsight bank "${DEFAULT_MEMORY_BANK_ID}":`
    );
    SEED_MEMORIES.forEach((m, i) => {
      console.log(`  ${i + 1}. [${m.tags.join(", ")}] ${m.content}`);
    });
    return;
  }

  console.log(`Ensuring Hindsight bank "${DEFAULT_MEMORY_BANK_ID}"...`);
  await ensureMemoryBank(DEFAULT_MEMORY_BANK_ID);

  console.log(`Retaining ${SEED_MEMORIES.length} past experiences into "${DEFAULT_MEMORY_BANK_ID}"...`);
  const result = await retainMemoriesBatch(
    SEED_MEMORIES.map((m) => ({
      content: m.content,
      context: m.context,
      tags: m.tags,
      timestamp: new Date().toISOString(),
    })),
    DEFAULT_MEMORY_BANK_ID
  );

  console.log("Hindsight seed complete:", result);
}

main().catch((err) => {
  console.error("Memory seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
