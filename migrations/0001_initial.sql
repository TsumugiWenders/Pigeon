CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('root','admin','user')),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1)),
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX one_root ON users(role) WHERE role='root';

CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);
CREATE INDEX user_sessions ON sessions(user_id);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  visibility INTEGER NOT NULL CHECK (visibility IN (0,1,2)),
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  updated INTEGER
);
CREATE INDEX posts_author ON posts(author_id,id);
CREATE INDEX posts_visibility ON posts(visibility,id);

CREATE TABLE limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX limit_expiry ON limits(expires);

CREATE TABLE verifications (
  email TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX verification_expiry ON verifications(expires);
