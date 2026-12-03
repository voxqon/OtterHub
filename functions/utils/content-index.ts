import type { UploadedChunk } from "@shared/types";
import type { ContentDatabase } from "../types/hono";
import { ContentUploadError, type ContentHashes } from "./content-digests";

type Block = { id: string; pointer: string };
type Part = Block & { part: number };
type Pointer = Omit<UploadedChunk, "idx">;
export type ContentStorage = "r2" | "telegram";

export class ContentIndex {
  constructor(private db: ContentDatabase) {}

  async start(key: string) {
    await this.db
      .prepare(
        "INSERT INTO file_content_uploads (record_key, state) VALUES (?, 'uploading')"
      )
      .bind(key)
      .run();
  }

  async parts(key: string): Promise<UploadedChunk[]> {
    const { results } = await this.db
      .prepare(
        `
      SELECT p.part, b.pointer FROM file_content_parts p
      JOIN file_content_blocks b ON b.id = p.block_id
      WHERE p.record_key = ? AND b.state = 'ready' ORDER BY p.part
    `
      )
      .bind(key)
      .all<Part>();
    return results.map(({ part, pointer }) => ({
      ...JSON.parse(pointer),
      idx: part,
    }));
  }

  async storePart(
    key: string,
    part: number,
    storage: ContentStorage,
    hashes: ContentHashes,
    write: (id: string) => Promise<Pointer>
  ): Promise<UploadedChunk> {
    const id = `${storage}:${hashes.md5}:${hashes.sha256}`;
    const owner = crypto.randomUUID();
    const deadline = Date.now() + 30_000;
    for (;;) {
      // Attach and claim are conditional writes against D1's primary. A
      // deleting block cannot acquire references while storage is removed.
      await this.db
        .prepare(
          `
        INSERT OR IGNORE INTO file_content_parts (record_key, part, block_id)
        SELECT u.record_key, ?, b.id FROM file_content_uploads u
        JOIN file_content_blocks b ON b.id = ? AND b.state = 'ready'
        WHERE u.record_key = ? AND u.state = 'uploading'
      `
        )
        .bind(part, id, key)
        .run();
      const attached = await this.db
        .prepare(
          `
        SELECT b.id, b.pointer FROM file_content_parts p
        JOIN file_content_blocks b ON b.id = p.block_id
        WHERE p.record_key = ? AND p.part = ?
      `
        )
        .bind(key, part)
        .first<Block>();
      if (attached) {
        if (attached.id !== id)
          throw new Error("Chunk content does not match the stored chunk");
        return { ...JSON.parse(attached.pointer), idx: part };
      }

      const claim = await this.db
        .prepare(
          `
        INSERT OR IGNORE INTO file_content_blocks (id, state, owner, updated_at)
        SELECT ?, 'writing', ?, ? FROM file_content_uploads
        WHERE record_key = ? AND state = 'uploading'
        RETURNING id
      `
        )
        .bind(id, owner, Date.now(), key)
        .first<{ id: string }>();
      if (claim) {
        let pointer: Pointer;
        try {
          pointer = await write(id);
        } catch (error) {
          // Telegram may have accepted an upload whose response was lost.
          // Keep that claim for reconciliation instead of sending it again.
          if (
            !(
              error instanceof Error &&
              error.message === "Telegram upload outcome is unknown"
            )
          ) {
            await this.db
              .prepare(
                "DELETE FROM file_content_blocks WHERE id = ? AND owner = ? AND state = 'writing'"
              )
              .bind(id, owner)
              .run();
          }
          throw error;
        }
        // Keep the claim if persisting the provider's response fails. A second
        // producer must never upload another copy while the outcome is unknown.
        await this.db
          .prepare(
            `
          UPDATE file_content_blocks SET state = 'ready', pointer = ?, updated_at = ?
          WHERE id = ? AND owner = ? AND state = 'writing'
        `
          )
          .bind(JSON.stringify(pointer), Date.now(), id, owner)
          .run();
        continue;
      }
      // While another request owns this block, poll with a single database
      // query instead of repeatedly attempting writes.
      for (;;) {
        const status = await this.db
          .prepare(
            `
            SELECT u.state AS upload_state, b.state AS block_state
            FROM file_content_uploads u
            LEFT JOIN file_content_blocks b ON b.id = ?
            WHERE u.record_key = ?
          `
          )
          .bind(id, key)
          .first<{ upload_state: string; block_state: string | null }>();
        if (status?.upload_state !== "uploading")
          throw new ContentUploadError("Upload is no longer active");
        if (status.block_state === null || status.block_state === "ready")
          break;
        if (Date.now() >= deadline)
          throw new ContentUploadError(
            "File content is being stored or removed. Try again shortly"
          );
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }

  async complete(key: string, hashes: ContentHashes, total: number) {
    // An identical complete file may have a different logical name, key and
    // access settings. Its ordered parts must already refer to the same bytes.
    const duplicate = await this.db
      .prepare(
        `
      SELECT record_key FROM file_content_uploads
      WHERE state = 'complete' AND md5 = ? AND sha256 = ? AND record_key <> ?
        AND EXISTS (
          SELECT 1 FROM file_content_parts p JOIN file_content_blocks b ON b.id = p.block_id
          WHERE p.record_key = file_content_uploads.record_key
            AND substr(b.id, 1, instr(b.id, ':')) = (
              SELECT substr(block_id, 1, instr(block_id, ':')) FROM file_content_parts
              WHERE record_key = ? AND part = 0
            )
        )
      LIMIT 1
    `
      )
      .bind(hashes.md5, hashes.sha256, key, key)
      .first<{ record_key: string }>();
    if (duplicate) {
      const mismatch = await this.db
        .prepare(
          `
        SELECT p.part FROM file_content_parts p LEFT JOIN file_content_parts other
          ON other.record_key = ? AND other.part = p.part
        WHERE p.record_key = ? AND other.block_id IS NOT NULL
          AND other.block_id <> p.block_id LIMIT 1
      `
        )
        .bind(duplicate.record_key, key)
        .first();
      if (mismatch)
        throw new ContentUploadError(
          "Stored content does not match the uploaded file"
        );
    }
    const row = await this.db
      .prepare(
        `
      UPDATE file_content_uploads SET state = 'complete', md5 = ?, sha256 = ?
      WHERE record_key = ?
        AND (state = 'uploading' OR (state = 'complete' AND md5 = ? AND sha256 = ?))
        AND (SELECT count(*) FROM file_content_parts WHERE record_key = ?) = ?
      RETURNING record_key
    `
      )
      .bind(
        hashes.md5,
        hashes.sha256,
        key,
        hashes.md5,
        hashes.sha256,
        key,
        total
      )
      .first();
    if (!row) throw new ContentUploadError("Upload could not be committed");
  }

  async remove(
    key: string,
    removeBlocks: (pointers: Pointer[]) => Promise<string[]>
  ) {
    const [blocks] = await this.db.batch<Block>([
      this.db
        .prepare(
          `
        UPDATE file_content_blocks SET state = 'deleting', updated_at = ?
        WHERE state = 'ready'
          AND id IN (SELECT block_id FROM file_content_parts WHERE record_key = ?)
          AND NOT EXISTS (
            SELECT 1 FROM file_content_parts
            WHERE block_id = file_content_blocks.id AND record_key <> ?
          )
        RETURNING id, pointer
      `
        )
        .bind(Date.now(), key, key),
      this.db
        .prepare(
          "UPDATE file_content_uploads SET state = 'deleted' WHERE record_key = ?"
        )
        .bind(key),
      this.db
        .prepare("DELETE FROM file_content_parts WHERE record_key = ?")
        .bind(key),
    ]);
    if (!blocks.results.length) return;
    try {
      const pointers = blocks.results.map(
        ({ pointer }) => JSON.parse(pointer) as Pointer
      );
      const removed = new Set(await removeBlocks(pointers));
      const ids = blocks.results
        .filter((_, index) => removed.has(pointers[index].file_id))
        .map(({ id }) => id);
      if (!ids.length) return;
      await this.db
        .prepare(
          `
        DELETE FROM file_content_blocks WHERE state = 'deleting'
          AND id IN (${ids.map(() => "?").join(",")})
      `
        )
        .bind(...ids)
        .run();
    } catch (error) {
      console.error("Content cleanup failed", key, error);
    }
  }
}
