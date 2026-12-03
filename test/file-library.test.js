const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { buildSync } = require("esbuild");
const { Miniflare } = require("miniflare");

const auth = { Authorization: "Bearer library-test" };
const partSize = 20 * 1024 * 1024;
const digest = (algorithm, bytes) =>
  createHash(algorithm).update(bytes).digest("hex");
const filePath = (key) => `/file/${encodeURIComponent(key)}`;

describe("File library with the content index", function () {
  this.timeout(30_000);
  let local, bucket, kv, database, script;

  const start = async (bindings = {}, outboundService) => {
    const worker = new Miniflare({
      modules: true,
      script,
      compatibilityDate: "2026-01-01",
      d1Databases: ["FILE_CONTENT_DB"],
      kvNamespaces: ["oh_file_url"],
      r2Buckets: ["oh_file_r2"],
      bindings: {
        API_TOKEN: "library-test",
        JWT_SECRET: "test-only-secret",
        ...bindings,
      },
      outboundService,
    });
    const db = await worker.getD1Database("FILE_CONTENT_DB");
    await db.exec(
      readFileSync("migrations/0001_file_content.sql", "utf8")
        .split(";")
        .map((sql) => sql.trim().replace(/\s+/g, " "))
        .filter(Boolean)
        .join("\n")
    );
    return worker;
  };
  const send = async (path, options = {}, worker = local) => {
    if (options.body instanceof FormData) {
      const multipart = new Response(options.body);
      options = {
        ...options,
        body: Buffer.from(await multipart.arrayBuffer()),
        headers: {
          ...options.headers,
          "Content-Type": multipart.headers.get("Content-Type"),
        },
      };
    }
    return worker.dispatchFetch(`http://library.example${path}`, options);
  };
  const json = async (response, status = 200) => {
    const raw = await response.text();
    assert.equal(response.status, status, raw);
    return JSON.parse(raw).data;
  };
  const upload = async (
    bytes,
    name,
    tags = [],
    worker = local,
    mimeType = "text/plain"
  ) => {
    const body = new FormData();
    body.set("file", new File([bytes], name, { type: mimeType }));
    body.set("tags", JSON.stringify(tags));
    return json(
      await send("/upload", { method: "POST", headers: auth, body }, worker)
    );
  };
  const checkDownload = async (key, name, bytes, worker = local) => {
    const response = await send(
      `${filePath(key)}/download`,
      { headers: auth },
      worker
    );
    assert.equal(response.status, 200);
    const disposition = response.headers.get("Content-Disposition");
    assert.match(disposition, /^attachment; filename="/);
    assert.equal(
      decodeURIComponent(disposition.split("filename*=UTF-8''")[1]),
      name
    );
    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      Buffer.from(bytes)
    );
  };

  before(async () => {
    script = buildSync({
      stdin: {
        contents: 'import { app } from "./functions/app"; export default app;',
        resolveDir: process.cwd(),
      },
      bundle: true,
      format: "esm",
      target: "es2022",
      tsconfig: "functions/tsconfig.json",
      write: false,
    }).outputFiles[0].text;
    local = await start();
    bucket = await local.getR2Bucket("oh_file_r2");
    kv = await local.getKVNamespace("oh_file_url");
    database = await local.getD1Database("FILE_CONTENT_DB");
  });

  after(async () => local?.dispose());

  it("keeps three independent names and permissions against one R2 object and cleans up the last reference", async () => {
    const bytes = Buffer.from("contents " + randomUUID());
    const name = "中文 空格 (原稿)+!.txt";
    const [one, two, three] = await Promise.all([
      upload(bytes, name, ["private"]),
      upload(bytes, name),
      upload(bytes, "separate.txt"),
    ]);
    assert.equal(new Set([one, two, three]).size, 3);
    const md5 = digest("md5", bytes);
    const sha256 = digest("sha256", bytes);
    const physicalKey = `content/r2:${md5}:${sha256}`;
    const { objects } = await bucket.list({ prefix: "content/" });
    assert.deepEqual(
      objects.map((object) => object.key),
      [physicalKey]
    );
    const listed = await json(
      await send("/file/list?fileType=doc", { headers: auth })
    );
    for (const key of [one, two, three]) {
      const { metadata } = listed.keys.find((item) => item.name === key);
      assert.equal(metadata.fileType, "doc");
      assert.equal(metadata.fileSize, bytes.length);
      assert.ok(metadata.uploadedAt > 0);
      assert.equal(metadata.md5, md5);
      assert.equal(metadata.sha256, sha256);
    }
    assert.equal((await send(`${filePath(one)}/download`)).status, 401);
    await checkDownload(one, name, bytes);
    await checkDownload(three, "separate.txt", bytes);

    const different = await upload("different bytes", name);
    await checkDownload(different, name, "different bytes");
    assert.equal((await bucket.list({ prefix: "content/" })).objects.length, 2);
    const image = await upload(
      bytes,
      "same-bytes.svg",
      [],
      local,
      "image/svg+xml"
    );
    const images = await json(
      await send("/file/list?fileType=img", { headers: auth })
    );
    assert.deepEqual(
      images.keys.map((item) => item.name),
      [image]
    );
    assert.ok(!listed.keys.some((item) => item.name === image));
    await checkDownload(image, "same-bytes.svg", bytes);
    await json(
      await send(`${filePath(three)}/meta`, {
        method: "PATCH",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: "renamed.txt" }),
      })
    );
    await checkDownload(three, "separate.txt", bytes);

    await json(
      await send(`/trash/${encodeURIComponent(one)}/move`, {
        method: "POST",
        headers: auth,
      })
    );
    await checkDownload(`trash:${one}`, name, bytes);
    await json(
      await send(filePath(`trash:${one}`), { method: "DELETE", headers: auth })
    );
    await Promise.all(
      [two, image].map(async (key) =>
        json(await send(filePath(key), { method: "DELETE", headers: auth }))
      )
    );
    await checkDownload(three, "separate.txt", bytes);
    await json(
      await send(filePath(three), { method: "DELETE", headers: auth })
    );
    assert.equal(await bucket.head(physicalKey), null);
    await checkDownload(different, name, "different bytes");
  });

  it("lists and downloads a legacy R2 record and returns 404 for missing stored bytes", async () => {
    const legacy = "audio:old-entry.mp3";
    await kv.put(legacy, "", {
      metadata: {
        fileName: "旧录音.mp3",
        fileSize: 5,
        liked: false,
        uploadedAt: 1,
      },
    });
    await bucket.put(legacy, "audio");
    const listed = await json(
      await send("/file/list?fileType=audio", { headers: auth })
    );
    assert.deepEqual(
      listed.keys.map((item) => item.name),
      [legacy]
    );
    await checkDownload(legacy, "旧录音.mp3", "audio");

    const missing = Buffer.from("unavailable " + randomUUID());
    const key = await upload(missing, "missing.txt");
    await bucket.delete(
      `content/r2:${digest("md5", missing)}:${digest("sha256", missing)}`
    );
    const response = await send(`${filePath(key)}/download`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("Content-Disposition"), null);
    const body = new FormData();
    body.set("file", new File([missing], "unavailable.txt"));
    assert.equal(
      (await send("/upload", { method: "POST", headers: auth, body })).status,
      503
    );
  });

  it("shares resumable chunks while hashing the full file in byte order", async () => {
    const parts = [
      Buffer.alloc(partSize, 0x61),
      Buffer.from("tail " + randomUUID()),
    ];
    const bytes = Buffer.concat(parts);
    const begin = async (fileName) =>
      json(
        await send("/upload/chunk/init", {
          method: "POST",
          headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName,
            fileType: "doc",
            fileSize: bytes.length,
            totalChunks: 2,
          }),
        })
      );
    const push = async (key, index) => {
      const form = new FormData();
      form.set("key", key);
      form.set("chunkIndex", String(index));
      form.set("chunkFile", new File([parts[index]], "part"));
      form.set("returnReceipt", "true");
      return (
        await json(
          await send("/upload/chunk", {
            method: "POST",
            headers: auth,
            body: form,
          })
        )
      ).receipt;
    };
    const complete = async (key, receipts) =>
      json(
        await send("/upload/chunk/complete", {
          method: "POST",
          headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({ key, receipts }),
        })
      );
    const keys = await Promise.all([begin("分片.bin"), begin("another.bin")]);
    for (const index of [1, 0]) {
      const receipts = await Promise.all(keys.map((key) => push(key, index)));
      if (index === 1) {
        for (const [i, receipt] of receipts.entries()) {
          await json(
            await send("/upload/chunk/complete", {
              method: "POST",
              headers: { ...auth, "Content-Type": "application/json" },
              body: JSON.stringify({ key: keys[i], receipts: [receipt] }),
            }),
            400
          );
        }
      } else {
        const result = await Promise.all(
          keys.map((key, i) => complete(key, [receipts[i]]))
        );
        for (const metadata of result) {
          assert.equal(metadata.md5, digest("md5", bytes));
          assert.equal(metadata.sha256, digest("sha256", bytes));
        }
      }
    }
    await checkDownload(keys[0], "分片.bin", bytes);
    const stored = await database
      .prepare(
        "SELECT count(DISTINCT block_id) AS blocks, count(*) AS refs FROM file_content_parts WHERE record_key IN (?, ?)"
      )
      .bind(...keys)
      .first();
    assert.deepEqual(stored, { blocks: 2, refs: 4 });
    await json(
      await send(filePath(keys[0]), { method: "DELETE", headers: auth })
    );
    const smallRange = await send(`${filePath(keys[1])}/download`, {
      headers: { ...auth, Range: `bytes=${partSize - 2}-${partSize + 3}` },
    });
    assert.equal(smallRange.status, 206);
    assert.equal(await smallRange.text(), "aatail");
    const tail = parts[1];
    await bucket.delete(
      `content/r2:${digest("md5", tail)}:${digest("sha256", tail)}`
    );
    assert.equal((await send(`${filePath(keys[1])}/download`)).status, 404);
  });

  it("sends Telegram documents only once and deletes the message after the last record", async () => {
    let sent = 0;
    let deleted = 0;
    let stored;
    const telegram = await start(
      {
        TG_BOT_TOKEN: "test-token",
        TG_CHAT_ID: "-100123",
        TG_API_BASE_URL: "https://telegram.example",
      },
      async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname.endsWith("/sendDocument")) {
          sent++;
          const multipart = await request.formData();
          stored = await multipart.get("document").arrayBuffer();
          return Response.json({
            ok: true,
            result: {
              document: {
                file_id: "test-document",
                file_size: stored.byteLength,
              },
              message_id: 42,
              chat: { id: -100123 },
            },
          });
        }
        if (pathname.endsWith("/getFile"))
          return stored
            ? Response.json({
                ok: true,
                result: { file_path: "documents/stored" },
              })
            : new Response(null, { status: 404 });
        if (pathname.endsWith("/documents/stored"))
          return stored
            ? new Response(stored)
            : new Response(null, { status: 404 });
        if (pathname.endsWith("/deleteMessage")) {
          const message = await request.json();
          assert.equal(message.message_id, 42);
          deleted++;
          stored = undefined;
          return Response.json({ ok: true, result: true });
        }
        return new Response(null, { status: 404 });
      }
    );
    try {
      const bytes = Buffer.from("unchanged photo bytes");
      const [one, two] = await Promise.all([
        upload(bytes, "照片.png", [], telegram, "image/png"),
        upload(bytes, "document.dat", [], telegram, "application/octet-stream"),
      ]);
      assert.equal(sent, 1);
      await checkDownload(one, "照片.png", bytes, telegram);
      await json(
        await send(filePath(one), { method: "DELETE", headers: auth }, telegram)
      );
      assert.equal(deleted, 0);
      await checkDownload(two, "document.dat", bytes, telegram);
      await json(
        await send(filePath(two), { method: "DELETE", headers: auth }, telegram)
      );
      assert.equal(deleted, 1);
    } finally {
      await telegram.dispose();
    }
  });

  it("records the actual bytes and upstream filename for a streamed URL upload", async () => {
    const bytes = "remote body without length";
    const name = "远程 原稿.txt";
    const worker = await start(
      {},
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(bytes));
              controller.close();
            },
          }),
          {
            headers: {
              "Content-Type": "text/plain",
              "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
            },
          }
        )
    );
    try {
      const direct = await upload(bytes, "direct.txt", [], worker);
      const result = await json(
        await send(
          "/upload/by-url",
          {
            method: "POST",
            headers: { ...auth, "Content-Type": "application/json" },
            body: JSON.stringify({ url: "https://origin.example/download" }),
          },
          worker
        )
      );
      assert.notEqual(result.key, direct);
      assert.equal(result.fileSize, Buffer.byteLength(bytes));
      const storage = await worker.getR2Bucket("oh_file_r2");
      assert.equal(
        (await storage.list({ prefix: "content/" })).objects.length,
        1
      );
      await checkDownload(result.key, name, bytes, worker);
    } finally {
      await worker.dispose();
    }
  });
});
