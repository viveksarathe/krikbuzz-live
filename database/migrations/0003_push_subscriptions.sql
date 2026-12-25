CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  match_id text NOT NULL REFERENCES matches(id),
  endpoint text NOT NULL UNIQUE,
  public_key text NOT NULL,
  auth_secret text NOT NULL,
  after_seq bigint NOT NULL CHECK (after_seq >= 0),
  active boolean NOT NULL DEFAULT true
);

CREATE INDEX push_subscriptions_active_match_idx ON push_subscriptions(match_id)
  WHERE active;
