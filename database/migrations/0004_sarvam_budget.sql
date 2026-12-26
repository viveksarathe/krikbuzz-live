CREATE TABLE sarvam_budget (
  singleton boolean PRIMARY KEY CHECK (singleton),
  used_microrupees bigint NOT NULL DEFAULT 0 CHECK (used_microrupees >= 0)
);

INSERT INTO sarvam_budget (singleton) VALUES (true);
