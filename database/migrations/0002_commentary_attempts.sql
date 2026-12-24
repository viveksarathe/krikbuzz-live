CREATE TABLE commentary_attempts (
  match_id text NOT NULL,
  seq bigint NOT NULL,
  attempts smallint NOT NULL CHECK (attempts BETWEEN 1 AND 3),
  retry_at timestamptz NOT NULL,
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls (match_id, seq) ON DELETE RESTRICT
);
