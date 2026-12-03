// Local, in-process comparison. No Cloudflare bindings or Telegram credentials.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const Module = require("node:module");
const path = require("node:path");
const filename = path.join(__dirname, "optimization-entry.ts");
const bundle = buildSync({
  entryPoints: [filename],
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  tsconfig: "frontend/tsconfig.json",
});
const compiled = new Module(filename, module);
compiled.paths = module.paths;
compiled._compile(bundle.outputFiles[0].text, filename);
const { app, MAX_CHUNK_SIZE, parseRangeHeader } = compiled.exports;
const zero = () => ({
  worker: 0,
  kvRead: 0,
  kvList: 0,
  kvWrite: 0,
  r2Get: 0,
  r2Head: 0,
  r2Put: 0,
  cacheMatch: 0,
  cachePut: 0,
  tgSend: 0,
});

function fixture() {
  const records = new Map(),
    objects = new Map(),
    cached = new Map();
  const tasks = [];
  let counts = zero();
  const env = {
    API_TOKEN: "mock",
    JWT_SECRET: "mock-secret",
    oh_file_url: {
      async get(key, type) {
        counts.kvRead++;
        const value = records.get(key)?.value ?? null;
        return type === "json" && value ? JSON.parse(value) : value;
      },
      async getWithMetadata(key) {
        counts.kvRead++;
        return records.get(key) ?? { value: null, metadata: null };
      },
      async put(key, value, options) {
        counts.kvWrite++;
        records.set(key, { value, metadata: options.metadata });
      },
      async list({ prefix }) {
        counts.kvList++;
        return {
          list_complete: true,
          keys: [...records]
            .filter(([key]) => key.startsWith(prefix))
            .map(([name, { metadata }]) => ({ name, metadata })),
        };
      },
    },
    oh_file_r2: {
      async put(key, data, options) {
        counts.r2Put++;
        if (options?.onlyIf && objects.has(key)) return null;
        const blob = data instanceof Blob ? data : new Blob([data]);
        objects.set(key, blob);
        return { size: blob.size };
      },
      async head(key) {
        counts.r2Head++;
        const blob = objects.get(key);
        return blob && { size: blob.size };
      },
      async get(key, options) {
        counts.r2Get++;
        const blob = objects.get(key);
        if (!blob) return null;
        const range =
          options?.range instanceof Headers
            ? parseRangeHeader(options.range.get("Range"), blob.size)
            : options?.range;
        const offset = range?.offset ?? range?.start ?? 0;
        const length =
          range?.length ?? (range ? range.end - offset + 1 : blob.size);
        return {
          size: blob.size,
          body: blob.slice(offset, offset + length).stream(),
          httpEtag: '"mock"',
          writeHttpMetadata() {},
        };
      },
    },
  };
  global.caches = {
    async open() {
      return {
        async put(req, res) {
          counts.cachePut++;
          cached.set(req.url, {
            headers: res.headers,
            bytes: await res.arrayBuffer(),
          });
        },
        async match(req) {
          counts.cacheMatch++;
          const hit = cached.get(req.url);
          if (!hit) return;
          const range = parseRangeHeader(
            req.headers.get("Range"),
            hit.bytes.byteLength
          );
          if (!range) return new Response(hit.bytes, { headers: hit.headers });
          const { start, end } = range;
          return new Response(hit.bytes.slice(start, end + 1), {
            status: 206,
            headers: {
              ...Object.fromEntries(hit.headers),
              "Content-Range": `bytes ${start}-${end}/${hit.bytes.byteLength}`,
              "Content-Length": end - start + 1,
            },
          });
        },
      };
    },
  };
  const send = (url, { method = "GET", body, headers } = {}) => {
    counts.worker++;
    return app.request(
      url,
      { method, body, headers: { Authorization: "Bearer mock", ...headers } },
      env,
      {
        waitUntil(promise) {
          tasks.push(promise);
        },
      }
    );
  };
  const json = (url, body) =>
    send(url, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
  const data = async (promise) => {
    const res = await promise;
    const out = await res.json();
    assert.equal(out.success, true, JSON.stringify(out));
    return out.data;
  };
  async function single(size) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(size)]), "test.bin");
    return data(send("/upload", { method: "POST", body: form }));
  }
  async function large() {
    const key = await data(
      json("/upload/chunk/init", {
        fileType: "doc",
        fileName: "large.bin",
        fileSize: MAX_CHUNK_SIZE + 8,
        totalChunks: 2,
      })
    );
    const receipts = await Promise.all(
      [MAX_CHUNK_SIZE, 8].map(async (size, i) => {
        const form = new FormData();
        form.append("key", key);
        form.append("chunkIndex", String(i));
        form.append("returnReceipt", "true");
        form.append(
          "chunkFile",
          new Blob([new Uint8Array(size).fill(i + 1)]),
          "part"
        );
        return (
          await data(send("/upload/chunk", { method: "POST", body: form }))
        ).receipt;
      })
    );
    await data(json("/upload/chunk/complete", { key, receipts }));
    return key;
  }
  const run = async (name, step) => {
    counts = zero();
    const start = performance.now();
    const result = await step();
    await Promise.all(tasks.splice(0));
    console.log(
      JSON.stringify({
        name,
        ms: Math.round(performance.now() - start),
        ...counts,
      })
    );
    return result;
  };
  return {
    run,
    send,
    data,
    single,
    large,
    env,
    flush: () => Promise.all(tasks.splice(0)),
    countTelegram: () => counts.tgSend++,
  };
}

(async () => {
  const f = fixture();
  const key = await f.run("single 128 KiB", () => f.single(128 << 10));
  await f.run("three concurrent 128 KiB uploads", () =>
    Promise.all(Array.from({ length: 3 }, () => f.single(128 << 10)))
  );
  const largeKey = await f.run(
    "20 MiB + 8 B upload, two concurrent chunks",
    f.large
  );
  await f.run("completed upload progress", () =>
    f.data(f.send(`/upload/chunk/progress?key=${largeKey}`))
  );
  await f.run("cold cross-chunk 4-byte range", async () => {
    const start = performance.now();
    const res = await f.send(`/file/${largeKey}/download`, {
      headers: { Range: `bytes=${MAX_CHUNK_SIZE - 2}-${MAX_CHUNK_SIZE + 1}` },
    });
    const reader = res.body.getReader();
    const first = await reader.read();
    console.log(
      JSON.stringify({
        name: "cross-chunk range first body read",
        ms: Math.round(performance.now() - start),
      })
    );
    const rest = await reader.read();
    assert.equal(res.status, 206);
    assert.deepEqual([...first.value, ...rest.value], [1, 1, 2, 2]);
    assert.equal((await reader.read()).done, true);
  });
  await (await f.send(`/file/${key}`)).arrayBuffer();
  await f.flush();
  await f.run("warm public preview suffix range", async () => {
    const res = await f.send(`/file/${key}`, {
      headers: { Range: "bytes=-4" },
    });
    assert.equal(res.status, 206);
    assert.equal((await res.arrayBuffer()).byteLength, 4);
  });
  const originalFetch = global.fetch;
  try {
    f.env.TG_BOT_TOKEN = "mock";
    f.env.TG_CHAT_ID = "mock";
    let attempt = 0;
    global.fetch = async () => {
      f.countTelegram();
      return ++attempt === 1
        ? new Response("gateway", { status: 502 })
        : Response.json({
            ok: true,
            result: {
              message_id: 1,
              document: { file_id: "mock", file_size: 128 << 10 },
            },
          });
    };
    await f.run("Telegram send with ambiguous 502", async () => {
      try {
        await f.single(128 << 10);
      } catch (err) {
        if (attempt !== 1) throw err;
      }
    });
  } finally {
    global.fetch = originalFetch;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
