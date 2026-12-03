CREATE TABLE file_content_blocks (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('writing', 'ready', 'deleting')),
  owner TEXT NOT NULL,
  pointer TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE file_content_uploads (
  record_key TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('uploading', 'complete', 'deleted')),
  md5 TEXT,
  sha256 TEXT
);

CREATE INDEX file_content_hashes ON file_content_uploads (md5, sha256)
  WHERE state = 'complete';

CREATE TABLE file_content_parts (
  record_key TEXT NOT NULL REFERENCES file_content_uploads(record_key),
  part INTEGER NOT NULL,
  block_id TEXT NOT NULL REFERENCES file_content_blocks(id),
  PRIMARY KEY (record_key, part)
);

CREATE INDEX file_content_references ON file_content_parts (block_id);
