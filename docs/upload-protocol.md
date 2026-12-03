# Confirmed chunk uploads

The scoped File API exposes the same protocol at `/api/v1/upload/chunk*`, with
`files:write` required for every operation, including progress. It always waits
for chunk storage and returns receipts. Limits are 50 chunks of 20 MiB, or
1000 MiB (1,048,576,000 bytes) per file. See [File API](file-api.md) and the web
documentation at `/api-docs/`; manage dedicated keys at `/api-keys/`.

Existing `POST /upload/chunk/init` and numeric `POST /upload/chunk` responses remain
supported. New clients use this sequence:

1. `POST /upload/chunk/init` with `fileType`, `fileName`, `fileSize`,
   `totalChunks`, and optional `tags`. The response data is the file key.
   `totalChunks` must equal `ceil(fileSize / MAX_CHUNK_SIZE)`.
2. `POST /upload/chunk` as multipart form data with `key`, `chunkIndex`,
   `chunkFile`, and `returnReceipt=true`. A successful response has data
   `{ chunkIndex, receipt }` and confirms that storage accepted the chunk.
   Each non-final chunk must be exactly 20 MiB; the final chunk must match the
   remaining declared bytes. Each chunk has an independent KV receipt.
3. `POST /upload/chunk/complete` with JSON `{ key, receipts: string[] }`.
   The server verifies signed receipts, their file key and expiry, contiguous
   indices, and exact sizes before writing the parent manifest. The response data
   is the completed `FileMetadata`, including tags and uploaded indices. Completion
   can be repeated. Normal uploads need no progress polling.

All upload routes require the existing cookie or API token authentication.
Receipts use `JWT_SECRET`, are scoped to chunk completion, and expire after one
hour. An expired or forged receipt returns 400. Storage failures return 503
for the chunk endpoint. A confirmed Telegram rate limit can return 429 and
`Retry-After`. The browser backs off once for a short explicit limit.
Single-file and chunk transfers share two browser upload slots, including
resume operations. Pausing cancels queued or active browser requests, but an
already submitted storage operation may still finish. Direct uploads and
initialization are not automatically repeated after an ambiguous result.

For resume, `GET /upload/chunk/progress?key=...` returns
`{ uploadedIndices, uploaded, total, complete, receipts }`. The client uploads
missing indices and submits the recovered and new receipts to `/chunk/complete`.
Legacy asynchronous uploads can also be finalized by this progress read.
Incomplete upload sessions and their receipts expire after one hour; completed
parent records have no expiration.

After refreshing the browser, select the same original file again. The browser
uses its name, size, modification time, and a hash of three small samples to
find its original key. Local storage holds the key and which indices need
confirmation. It holds neither file bytes nor signed receipts. The sample is
a file selection guard, not a whole-file checksum. If progress is stale, the
browser waits for locally confirmed indices to appear and temporarily defers
retrying requests with unknown results. A lost or expired session cannot be
recovered through the browser checkpoint.

KV remains eventually consistent across locations. Signed receipts let completion
avoid immediately rereading every chunk receipt, but new parent records and resume
progress can still take time to propagate. Concurrent duplicate chunk requests are
coalesced within a reused adapter. R2 additionally uses a conditional create on
the existing chunk key, so a stale receipt cannot overwrite those bytes.
Telegram sends are only retried by the adapter on explicit, short rate-limit
rejections. Telegram has no atomic send-and-record operation with KV. A send
may produce an orphan if the result or receipt write is lost. Expiring KV
sessions does not delete stored blobs or Telegram messages.

File lists refresh on returning to the tab, reconnecting, or switching file type,
with a 15-second freshness window. A 65-second local mutation overlay prevents
stale list responses from undoing recent uploads, edits and deletes. This is
event-triggered refresh, not a server push subscription.
