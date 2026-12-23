CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key UNIQUE (email),
  -- Match JavaScript trim's whitespace set and require canonical values at rest.
  CONSTRAINT users_email_normalized CHECK (
    email <> '' AND email COLLATE "C" = lower(btrim(email,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
  ),
  CONSTRAINT users_role_valid CHECK (role IN ('fan', 'admin'))
);

CREATE TABLE teams (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  short_name text NOT NULL,
  CONSTRAINT teams_name_key UNIQUE (name),
  CONSTRAINT teams_short_name_key UNIQUE (short_name)
);

CREATE TABLE players (
  id uuid PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  name text NOT NULL,
  role text NOT NULL,
  CONSTRAINT players_team_name_key UNIQUE (team_id, name)
);

CREATE TABLE matches (
  id text PRIMARY KEY,
  home_team_id uuid NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  away_team_id uuid NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  current_cycle_id uuid,
  last_seq bigint NOT NULL DEFAULT 0,
  status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matches_distinct_teams CHECK (home_team_id <> away_team_id),
  CONSTRAINT matches_last_seq_valid CHECK (last_seq >= 0),
  CONSTRAINT matches_status_valid CHECK (status IN ('scheduled', 'live', 'finished'))
);

CREATE TABLE match_cycles (
  id uuid PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches (id) ON DELETE RESTRICT,
  cycle_no integer NOT NULL,
  status text NOT NULL,
  current_innings smallint NOT NULL,
  first_seq bigint NOT NULL,
  last_seq bigint,
  target integer,
  winner_team_id uuid REFERENCES teams (id) ON DELETE RESTRICT,
  started_at timestamptz,
  ended_at timestamptz,
  CONSTRAINT match_cycles_number_key UNIQUE (match_id, cycle_no),
  CONSTRAINT match_cycles_match_id_key UNIQUE (match_id, id),
  CONSTRAINT match_cycles_number_valid CHECK (cycle_no > 0),
  CONSTRAINT match_cycles_status_valid CHECK (status IN ('scheduled', 'live', 'completed')),
  CONSTRAINT match_cycles_current_innings_valid CHECK (current_innings BETWEEN 1 AND 2),
  CONSTRAINT match_cycles_seq_valid CHECK (first_seq > 0 AND (last_seq IS NULL OR last_seq >= first_seq)),
  CONSTRAINT match_cycles_target_valid CHECK (target > 0)
);

-- The nullable pointer lets the match exist before its first cycle.
ALTER TABLE matches ADD CONSTRAINT matches_current_cycle_fkey
  FOREIGN KEY (id, current_cycle_id) REFERENCES match_cycles (match_id, id) ON DELETE RESTRICT;

CREATE TABLE innings (
  cycle_id uuid NOT NULL REFERENCES match_cycles (id) ON DELETE RESTRICT,
  number smallint NOT NULL,
  batting_team_id uuid NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  bowling_team_id uuid NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  runs integer NOT NULL DEFAULT 0,
  wickets integer NOT NULL DEFAULT 0,
  legal_balls integer NOT NULL DEFAULT 0,
  extras integer NOT NULL DEFAULT 0,
  striker_id uuid REFERENCES players (id) ON DELETE RESTRICT,
  non_striker_id uuid REFERENCES players (id) ON DELETE RESTRICT,
  bowler_id uuid REFERENCES players (id) ON DELETE RESTRICT,
  next_batter_index integer NOT NULL,
  status text NOT NULL,
  first_seq bigint,
  final_seq bigint,
  PRIMARY KEY (cycle_id, number),
  CONSTRAINT innings_number_valid CHECK (number BETWEEN 1 AND 2),
  CONSTRAINT innings_distinct_teams CHECK (batting_team_id <> bowling_team_id),
  CONSTRAINT innings_runs_valid CHECK (runs >= 0 AND extras BETWEEN 0 AND runs),
  CONSTRAINT innings_wickets_valid CHECK (wickets BETWEEN 0 AND 10),
  CONSTRAINT innings_legal_balls_valid CHECK (legal_balls BETWEEN 0 AND 120),
  CONSTRAINT innings_next_batter_valid CHECK (next_batter_index >= 0),
  CONSTRAINT innings_status_valid CHECK (status IN ('scheduled', 'live', 'completed')),
  CONSTRAINT innings_seq_valid CHECK (
    (first_seq IS NULL OR first_seq > 0)
    AND (final_seq IS NULL OR (first_seq IS NOT NULL AND final_seq >= first_seq))
  )
);

CREATE TABLE overs (
  cycle_id uuid NOT NULL,
  innings smallint NOT NULL,
  over_no smallint NOT NULL,
  status text NOT NULL,
  runs integer NOT NULL DEFAULT 0,
  legal_balls smallint NOT NULL DEFAULT 0,
  first_seq bigint,
  final_seq bigint,
  opens_at timestamptz NOT NULL,
  locked_at timestamptz,
  actual_bucket text,
  PRIMARY KEY (cycle_id, innings, over_no),
  CONSTRAINT overs_innings_fkey FOREIGN KEY (cycle_id, innings)
    REFERENCES innings (cycle_id, number) ON DELETE RESTRICT,
  CONSTRAINT overs_number_valid CHECK (over_no BETWEEN 1 AND 20),
  CONSTRAINT overs_status_valid CHECK (status IN ('open', 'locked', 'completed', 'scored', 'cancelled')),
  CONSTRAINT overs_runs_valid CHECK (runs >= 0),
  CONSTRAINT overs_legal_balls_valid CHECK (legal_balls BETWEEN 0 AND 6),
  CONSTRAINT overs_seq_valid CHECK (
    (first_seq IS NULL OR first_seq > 0)
    AND (final_seq IS NULL OR (first_seq IS NOT NULL AND final_seq >= first_seq))
  ),
  CONSTRAINT overs_bucket_valid CHECK (actual_bucket IN ('0-5', '6-10', '11+'))
);

CREATE TABLE player_stats (
  cycle_id uuid NOT NULL,
  innings smallint NOT NULL,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE RESTRICT,
  bat_runs integer NOT NULL DEFAULT 0,
  balls_faced integer NOT NULL DEFAULT 0,
  fours integer NOT NULL DEFAULT 0,
  sixes integer NOT NULL DEFAULT 0,
  wickets integer NOT NULL DEFAULT 0,
  bowling_legal_balls integer NOT NULL DEFAULT 0,
  runs_conceded integer NOT NULL DEFAULT 0,
  dots integer NOT NULL DEFAULT 0,
  is_out boolean NOT NULL DEFAULT false,
  PRIMARY KEY (cycle_id, innings, player_id),
  CONSTRAINT player_stats_innings_fkey FOREIGN KEY (cycle_id, innings)
    REFERENCES innings (cycle_id, number) ON DELETE RESTRICT,
  CONSTRAINT player_stats_counters_valid CHECK (
    bat_runs >= 0 AND balls_faced >= 0 AND fours >= 0 AND sixes >= 0 AND wickets >= 0
    AND bowling_legal_balls >= 0 AND runs_conceded >= 0 AND dots >= 0
  )
);

CREATE TABLE balls (
  match_id text NOT NULL,
  seq bigint NOT NULL,
  cycle_id uuid NOT NULL,
  innings smallint NOT NULL,
  over_no smallint NOT NULL,
  delivery_in_over integer NOT NULL,
  legal_ball_no smallint NOT NULL,
  batter_id uuid NOT NULL REFERENCES players (id) ON DELETE RESTRICT,
  non_striker_id uuid NOT NULL REFERENCES players (id) ON DELETE RESTRICT,
  bowler_id uuid NOT NULL REFERENCES players (id) ON DELETE RESTRICT,
  bat_runs smallint NOT NULL,
  extra_runs smallint NOT NULL,
  extra_type text NOT NULL,
  is_legal boolean NOT NULL,
  is_wicket boolean NOT NULL,
  dismissed_batter_id uuid REFERENCES players (id) ON DELETE RESTRICT,
  dismissal_type text,
  total_runs smallint NOT NULL,
  event_payload jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id, seq),
  CONSTRAINT balls_delivery_position_key UNIQUE (cycle_id, innings, over_no, delivery_in_over),
  CONSTRAINT balls_match_cycle_fkey FOREIGN KEY (match_id, cycle_id)
    REFERENCES match_cycles (match_id, id) ON DELETE RESTRICT,
  CONSTRAINT balls_over_fkey FOREIGN KEY (cycle_id, innings, over_no)
    REFERENCES overs (cycle_id, innings, over_no) ON DELETE RESTRICT,
  CONSTRAINT balls_seq_valid CHECK (seq > 0 AND delivery_in_over > 0),
  CONSTRAINT balls_legal_ball_valid CHECK (legal_ball_no BETWEEN 0 AND 6),
  CONSTRAINT balls_extra_type_valid CHECK (extra_type IN ('none', 'wide', 'no_ball', 'byes', 'leg_byes')),
  CONSTRAINT balls_total_runs_valid CHECK (
    bat_runs >= 0 AND extra_runs >= 0 AND total_runs = bat_runs::integer + extra_runs
  ),
  CONSTRAINT balls_payload_valid CHECK (jsonb_typeof(event_payload) = 'object')
);

CREATE TABLE predictions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  cycle_id uuid NOT NULL,
  innings smallint NOT NULL,
  over_no smallint NOT NULL,
  bucket text NOT NULL,
  points smallint,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  scored_at timestamptz,
  CONSTRAINT predictions_user_over_key UNIQUE (user_id, cycle_id, innings, over_no),
  CONSTRAINT predictions_over_fkey FOREIGN KEY (cycle_id, innings, over_no)
    REFERENCES overs (cycle_id, innings, over_no) ON DELETE RESTRICT,
  CONSTRAINT predictions_bucket_valid CHECK (bucket IN ('0-5', '6-10', '11+')),
  CONSTRAINT predictions_points_valid CHECK (points IN (0, 3, 10)),
  CONSTRAINT predictions_status_valid CHECK (status IN ('pending', 'scored', 'cancelled'))
);

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY,
  match_id text NOT NULL,
  cycle_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_messages_match_cycle_fkey FOREIGN KEY (match_id, cycle_id)
    REFERENCES match_cycles (match_id, id) ON DELETE RESTRICT
);

CREATE TABLE ball_commentary (
  match_id text NOT NULL,
  seq bigint NOT NULL,
  text text NOT NULL,
  source text NOT NULL,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  CONSTRAINT ball_commentary_ball_fkey FOREIGN KEY (match_id, seq)
    REFERENCES balls (match_id, seq) ON DELETE RESTRICT,
  CONSTRAINT ball_commentary_source_valid CHECK (source IN ('ai', 'fallback'))
);

CREATE TABLE innings_summaries (
  cycle_id uuid NOT NULL,
  innings smallint NOT NULL,
  final_seq bigint NOT NULL,
  highlights jsonb NOT NULL,
  source text NOT NULL,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cycle_id, innings),
  CONSTRAINT innings_summaries_innings_fkey FOREIGN KEY (cycle_id, innings)
    REFERENCES innings (cycle_id, number) ON DELETE RESTRICT,
  CONSTRAINT innings_summaries_seq_valid CHECK (final_seq > 0),
  CONSTRAINT innings_summaries_highlights_valid CHECK (
    CASE WHEN jsonb_typeof(highlights) = 'array' THEN jsonb_array_length(highlights) = 3 ELSE false END
  ),
  CONSTRAINT innings_summaries_source_valid CHECK (source IN ('ai', 'fallback'))
);

CREATE TABLE outbox_events (
  id uuid PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches (id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  dedupe_key text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  lease_until timestamptz,
  lease_token uuid,
  last_error text,
  CONSTRAINT outbox_events_dedupe_key UNIQUE (dedupe_key),
  CONSTRAINT outbox_events_attempts_valid CHECK (attempts >= 0),
  CONSTRAINT outbox_events_payload_valid CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX balls_cycle_innings_seq_idx ON balls (cycle_id, innings, seq);
CREATE INDEX predictions_cycle_user_idx ON predictions (cycle_id, user_id);
CREATE INDEX predictions_over_idx ON predictions (cycle_id, innings, over_no);
CREATE INDEX chat_messages_match_created_id_idx ON chat_messages (match_id, created_at, id);
CREATE INDEX outbox_events_pending_idx ON outbox_events (available_at, created_at)
  WHERE published_at IS NULL;
