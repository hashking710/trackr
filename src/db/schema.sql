CREATE TABLE IF NOT EXISTS packages (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  carrier                TEXT,                 -- nullable: unknown until TrackingMore auto-detects it
  tracking_number        TEXT    NOT NULL,
  owner_channel          TEXT    NOT NULL,     -- 'discord' | 'imessage'
  owner_ref              TEXT    NOT NULL,     -- discord user id, or imessage chat guid
  label                  TEXT,                 -- optional user-supplied nickname
  tier                   TEXT    NOT NULL DEFAULT 'IN_TRANSIT',
  next_poll_at           INTEGER NOT NULL,     -- unix ms
  expected_delivery_date TEXT,                 -- ISO date, nullable until known
  last_status            TEXT,
  last_scan_at           INTEGER,              -- unix ms of most recent carrier scan
  settled_at             INTEGER,              -- unix ms when it entered SETTLED (delivered/exception)
  polling_disabled       INTEGER NOT NULL DEFAULT 0,
  created_at             INTEGER NOT NULL,

  -- 'milestones' (default): only notify on tier transitions (in transit ->
  -- out for delivery -> delivered, etc). 'detailed': notify on every new
  -- scan event, including intermediate facility-to-facility transit scans.
  notify_mode            TEXT    NOT NULL DEFAULT 'milestones',

  -- Which backend services this package: 'official' (direct carrier API) or
  -- 'trackingmore' (free-tier aggregator, budget-limited on registration).
  client_source          TEXT    NOT NULL DEFAULT 'official',
  -- TrackingMore's courier code for this package; null until known (either
  -- supplied at add-time, or filled in after TrackingMore auto-detects it).
  courier_code           TEXT,
  -- Whether we've already spent a TrackingMore credit registering this
  -- package. Must only ever go 0 -> 1, once, or we burn credits for nothing.
  trackingmore_registered INTEGER NOT NULL DEFAULT 0,

  -- carrier is excluded here (nullable for trackingmore-sourced packages
  -- until auto-detected) — client_source distinguishes duplicate adds instead.
  UNIQUE (tracking_number, owner_channel, owner_ref, client_source)
);

CREATE INDEX IF NOT EXISTS idx_packages_due
  ON packages (next_poll_at)
  WHERE polling_disabled = 0;

CREATE TABLE IF NOT EXISTS scan_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  package_id   INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  occurred_at  INTEGER NOT NULL,   -- unix ms, from carrier data when available
  location     TEXT,
  description  TEXT,
  raw_status   TEXT,
  recorded_at  INTEGER NOT NULL    -- unix ms, when we polled it
);

CREATE INDEX IF NOT EXISTS idx_scan_events_package
  ON scan_events (package_id, occurred_at);

-- Tracks TrackingMore registration credits spent per calendar month
-- (month_key = 'YYYY-MM'), so we can refuse new registrations once the
-- free-tier monthly allotment is used up.
CREATE TABLE IF NOT EXISTS trackingmore_usage (
  month_key     TEXT PRIMARY KEY,
  credits_used  INTEGER NOT NULL DEFAULT 0
);
