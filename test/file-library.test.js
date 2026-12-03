const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { buildSync } = require("esbuild");
const { Miniflare } = require("miniflare");

const auth = { Authorization: "Bearer library-test" };
const partSize = 20 * 1024 * 1024;
const filePath = (key) => `/file/${encodeURIComponent(key)}`;

describe("File library with KV manifests", function () {
  this.timeout(30_000);
  let local, bucket, kv, script;

  const start = async (bindings = {}, outboundService) => {
    const worker = new Miniflare({
      modules: true,
      script,
      compatibilityDate: "2026-01-01",
      kvNamespaces: ["oh_file_url"],
      r2Buckets: ["oh_file_r2"],
      bindings: {
        API_TOKEN: "library-test",
        JWT_SECRET: "test-only-secret",
        ...bindings,
      },
      outboundService,
    });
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
  });

  after(async () => local?.dispose());

  it("keeps separate objects, names and permissions for identical uploads", async () => {
    const bytes = Buffer.from("contents " + randomUUID());
    const name = "中文 空格 (原稿)+!.txt";
    const [one, two, three] = await Promise.all([
      upload(bytes, name, ["private"]),
      upload(bytes, name),
      upload(bytes, "separate.txt"),
    ]);
    assert.equal(new Set([one, two, three]).size, 3);
    for (const key of [one, two, three]) assert.ok(await bucket.head(key));
    const listed = await json(
      await send("/file/list?fileType=doc", { headers: auth })
    );
    for (const key of [one, two, three]) {
      const { metadata } = listed.keys.find((item) => item.name === key);
      assert.equal(metadata.fileType, "doc");
      assert.equal(metadata.fileSize, bytes.length);
      assert.ok(metadata.uploadedAt > 0);
      assert.equal(metadata.md5, undefined);
      assert.equal(metadata.sha256, undefined);
    }
    assert.equal((await send(`${filePath(one)}/download`)).status, 401);
    await checkDownload(one, name, bytes);
    await checkDownload(three, "separate.txt", bytes);

    const different = await upload("different bytes", name);
    await checkDownload(different, name, "different bytes");
    assert.ok(await bucket.head(different));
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
    assert.equal(await bucket.head(three), null);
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
    await bucket.delete(key);
    const response = await send(`${filePath(key)}/download`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("Content-Disposition"), null);
  });

  it("resumes separate KV upload sessions and preserves byte order", async () => {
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
    const resumedReceipts = [];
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
          const progress = await json(
            await send(
              `/upload/chunk/progress?key=${encodeURIComponent(keys[i])}`,
              { headers: auth }
            )
          );
          assert.deepEqual(progress.uploadedIndices, [1]);
          resumedReceipts.push(progress.receipts[0]);
        }
      } else {
        const result = await Promise.all(
          keys.map((key, i) => complete(key, [receipts[i], resumedReceipts[i]]))
        );
        for (const metadata of result) {
          assert.deepEqual(metadata.chunkInfo.uploadedIndices, [0, 1]);
          assert.equal(metadata.sha256, undefined);
        }
      }
    }
    await checkDownload(keys[0], "分片.bin", bytes);
    const manifests = await Promise.all(
      keys.map(async (key) => JSON.parse((await kv.getWithMetadata(key)).value))
    );
    assert.equal(new Set(manifests.flat().map((part) => part.file_id)).size, 4);
    await json(
      await send(filePath(keys[0]), { method: "DELETE", headers: auth })
    );
    const smallRange = await send(`${filePath(keys[1])}/download`, {
      headers: { ...auth, Range: `bytes=${partSize - 2}-${partSize + 3}` },
    });
    assert.equal(smallRange.status, 206);
    assert.equal(await smallRange.text(), "aatail");
    await checkDownload(keys[1], "another.bin", bytes);
  });

  it("downloads old shared records from KV and preserves bytes when a reference is deleted", async () => {
    const storedKey = "content/historical-shared-object";
    const keys = ["doc:legacy-one.txt", "doc:legacy-two.txt"];
    const bytes = "previously shared bytes";
    await bucket.put(storedKey, bytes);
    for (const key of keys) {
      await kv.put(
        key,
        JSON.stringify([{ idx: 0, file_id: storedKey, size: bytes.length }]),
        {
          metadata: {
            fileName: "legacy.txt",
            fileSize: bytes.length,
            contentStorage: "r2",
          },
        }
      );
    }
    await checkDownload(keys[0], "legacy.txt", bytes);
    await json(
      await send(filePath(keys[0]), { method: "DELETE", headers: auth })
    );
    assert.equal((await kv.getWithMetadata(keys[0])).metadata, null);
    await checkDownload(keys[1], "legacy.txt", bytes);
  });

  it("stores separate Telegram messages and deletes each with its own record", async () => {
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
              message_id: sent,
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
          assert.equal(message.message_id, ++deleted);
          if (deleted === sent) stored = undefined;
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
      assert.notEqual(one, two);
      assert.equal(sent, 2);
      await checkDownload(one, "照片.png", bytes, telegram);
      await json(
        await send(filePath(one), { method: "DELETE", headers: auth }, telegram)
      );
      assert.equal(deleted, 1);
      await checkDownload(two, "document.dat", bytes, telegram);
      await json(
        await send(filePath(two), { method: "DELETE", headers: auth }, telegram)
      );
      assert.equal(deleted, 2);
    } finally {
      await telegram.dispose();
    }
  });

  it("records the actual bytes and upstream filename for a streamed URL upload", async () => {
    const bytes = Buffer.concat([
      Buffer.alloc(partSize, 0x32),
      Buffer.from("remote stream tail"),
    ]);
    const name = "远程 原稿.txt";
    const worker = await start(
      {},
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(bytes));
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
      assert.equal(result.fileSize, bytes.length);
      const records = await worker.getKVNamespace("oh_file_url");
      const { metadata } = await records.getWithMetadata(result.key);
      assert.deepEqual(metadata.chunkInfo.uploadedIndices, [0, 1]);
      await checkDownload(result.key, name, bytes, worker);
    } finally {
      await worker.dispose();
    }
  });
});
