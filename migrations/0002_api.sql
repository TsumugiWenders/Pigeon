ALTER TABLE users ADD COLUMN api_digest TEXT;
CREATE UNIQUE INDEX publishing_tokens ON users(api_digest);
ALTER TABLE users ADD COLUMN avatar TEXT;
