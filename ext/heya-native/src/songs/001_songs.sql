-- What this device keeps to play music without the server. Every *_at is Unix
-- time in milliseconds, and every *_key is a value of the server.

-- One row per sign-in place, so that signing out removes everything below it.
CREATE TABLE accounts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    server_url TEXT NOT NULL,
    username   TEXT NOT NULL,
    UNIQUE (server_url, username)
) STRICT;

-- One row per song file on disk, with what the player needs to start it alone.
CREATE TABLE audio_files (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id       INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    item_key         TEXT NOT NULL,              -- the song
    file_key         TEXT NOT NULL,              -- the server's file
    kbps             INTEGER NOT NULL CHECK (kbps >= 0),  -- 0 is the original
    version_key      TEXT NOT NULL,              -- changes when the file is replaced
    size_bytes       INTEGER NOT NULL CHECK (size_bytes > 0),
    completed_at     INTEGER,                    -- null while it downloads
    used_at          INTEGER NOT NULL,           -- last played, or added
    duration_ms      INTEGER NOT NULL CHECK (duration_ms >= 0),
    delay_samples    INTEGER,
    padding_samples  INTEGER,
    audible_start_ms INTEGER,
    audible_end_ms   INTEGER,
    track_gain_db    REAL,
    track_peak       REAL,
    album_gain_db    REAL,
    album_peak       REAL,
    measured_lufs    REAL,
    measured_peak_db REAL,
    UNIQUE (account_id, file_key, kbps)
) STRICT;
CREATE INDEX audio_files_item ON audio_files (account_id, item_key);
CREATE INDEX audio_files_used ON audio_files (used_at);

-- One row per play the server has not confirmed. Accepted rows are deleted.
CREATE TABLE listens (
    id           TEXT PRIMARY KEY,               -- UUIDv7, becomes play_events.id
    account_id   INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    item_key     TEXT NOT NULL,
    file_key     TEXT NOT NULL,
    started_at   INTEGER NOT NULL,
    observed_at  INTEGER NOT NULL CHECK (observed_at >= started_at),
    position_ms  INTEGER NOT NULL CHECK (position_ms >= 0),
    listened_ms  INTEGER NOT NULL CHECK (listened_ms >= 0),
    finished     INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1))
) STRICT;
CREATE INDEX listens_account ON listens (account_id, observed_at);
