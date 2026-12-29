-- Enora - Supabase Postgres Schema
-- 8 tables: creators, posts, post_metrics, post_tags, audience_snapshots, comments, experiments, chat_messages
-- Note: memory_notes is intentionally omitted; long-term memory lives in Hindsight (bank: "creator-demo").

create extension if not exists "pgcrypto";

create table if not exists creators (
  id uuid primary key default gen_random_uuid(),
  handle text unique not null,
  display_name text not null,
  platform text not null default 'instagram',
  niche text not null,
  followers_count integer not null default 0,
  baseline_views integer not null default 0,
  baseline_engagement_rate numeric(6,4) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  title text not null,
  caption text not null default '',
  hashtags text[] not null default '{}',
  format text not null check (format in ('reel', 'carousel', 'static')),
  style text not null,
  duration_sec integer,
  posted_at timestamptz not null,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  hour_of_day smallint not null check (hour_of_day between 0 and 23),
  created_at timestamptz not null default now()
);

create table if not exists post_metrics (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references posts(id) on delete cascade,
  views integer not null default 0,
  reach integer not null default 0,
  likes integer not null default 0,
  comments integer not null default 0,
  shares integer not null default 0,
  saves integer not null default 0,
  avg_watch_pct numeric(5,2) not null default 0,
  engagement_rate numeric(6,4) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists post_tags (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references posts(id) on delete cascade,
  topic text not null,
  hook_style text not null,
  tone text not null,
  cta_type text not null,
  created_at timestamptz not null default now()
);

create table if not exists audience_snapshots (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  snapshot_date date not null,
  top_locations jsonb not null default '[]'::jsonb,
  age_groups jsonb not null default '[]'::jsonb,
  gender_split jsonb not null default '[]'::jsonb,
  active_hours jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  author_handle text not null,
  body text not null,
  sentiment text not null default 'positive' check (sentiment in ('positive', 'neutral', 'negative')),
  is_question boolean not null default false,
  question_topic text,
  likes integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists experiments (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  title text not null,
  hypothesis text not null,
  variable_tested text not null,
  start_date date not null,
  end_date date,
  status text not null default 'planned' check (status in ('planned', 'running', 'completed')),
  result_summary text,
  verdict text check (verdict in ('confirmed', 'rejected', 'inconclusive')),
  created_at timestamptz not null default now()
);

create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_posts_creator_posted on posts (creator_id, posted_at desc);
create index if not exists idx_post_tags_post on post_tags (post_id);
create index if not exists idx_audience_creator_date on audience_snapshots (creator_id, snapshot_date desc);
create index if not exists idx_comments_post on comments (post_id);
create index if not exists idx_comments_question_topic on comments (question_topic) where is_question = true;
create index if not exists idx_experiments_creator_start on experiments (creator_id, start_date desc);
create index if not exists idx_chat_messages_creator_created on chat_messages (creator_id, created_at asc);

alter table creators enable row level security;
alter table posts enable row level security;
alter table post_metrics enable row level security;
alter table post_tags enable row level security;
alter table audience_snapshots enable row level security;
alter table comments enable row level security;
alter table experiments enable row level security;
alter table chat_messages enable row level security;

grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.creators,
  public.posts,
  public.post_metrics,
  public.post_tags,
  public.audience_snapshots,
  public.comments,
  public.experiments,
  public.chat_messages
to service_role;
