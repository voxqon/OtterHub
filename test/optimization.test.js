const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const http = require("node:http");
const Module = require("node:module");
const path = require("node:path");
const { buildSync } = require("esbuild");

class MemoryKV {
  records = new Map();
  writes = [];
  reads = 0;
  hideReceiptList = false;
  async put(key, value, options = {}) {
    this.writes.push(key);
    this.records.set(key, {
      value,
      metadata: structuredClone(options.metadata),
      expirationTtl: options.expirationTtl,
    });
  }
  async get(key, type) {
    this.reads++;
    const value = this.records.get(key)?.value ?? null;
    return type === "json" && value ? JSON.parse(value) : value;
  }
  async getWithMetadata(key) {
    this.reads++;
    const item = this.records.get(key);
    return item ? structuredClone(item) : { value: null, metadata: null };
  }
  async delete(key) {
    this.records.delete(key);
  }
  async list({ prefix = "", limit = 1000 } = {}) {
    return {
      keys: [...this.records]
        .filter(([key]) => key.startsWith(prefix))
        .filter(([key]) => !this.hideReceiptList || !key.startsWith("upload:"))
        .slice(0, limit)
        .map(([name, record]) => ({
          name,
          metadata: structuredClone(record.metadata),
        })),
      list_complete: true,
    };
  }
}

function memoryCaches() {
  const entries = new Map();
  return {
    async open() {
      return {
        async match(request) {
          return entries.get(request.url)?.clone();
        },
        async put(request, response) {
          entries.set(request.url, response.clone());
        },
        async delete(request) {
          return entries.delete(request.url);
        },
      };
    },
  };
}

describe("Optimization regressions", function () {
  this.timeout(15_000);
  let api;
  let server;
  let origin;
  let listHandler;
  let uploadHandler;
  let requestCounts;
  const backgroundTasks = [];
  const deletionNotices = [];
  const originalWindow = global.window;
  const originalStorage = global.localStorage;
  const originalCaches = global.caches;
  const simulation = process.env.TG_SIM_URL;
  const auth = { Authorization: "Bearer test-token" };
  const context = {
    waitUntil(promise) {
      backgroundTasks.push(promise.catch(() => undefined));
    },
    passThroughOnException() {},
  };
  const finishBackgroundTasks = () => Promise.all(backgroundTasks.splice(0));
  const makeMetadata = (size, total = 1) => ({
    fileName: "test.bin",
    fileSize: size,
    uploadedAt: Date.now(),
    liked: false,
    tags: ["private"],
    chunkInfo: { total, uploadedIndices: [] },
  });
  const makeEnv = (kv = new MemoryKV()) => ({
    oh_file_url: kv,
    JWT_SECRET: "test-secret-for-chunk-receipt-validation",
    API_TOKEN: "test-token",
    TG_BOT_TOKEN: "ok",
    TG_CHAT_ID: "test-chat",
    TG_API_BASE_URL: simulation,
  });
  const send = (env, url, options = {}) =>
    api.app.request(
      url,
      {
        ...options,
        headers: { ...auth, ...options.headers },
      },
      env,
      context
    );

  before(async () => {
    requestCounts = {};
    server = http.createServer(async (req, res) => {
      requestCounts[req.url] = (requestCounts[req.url] || 0) + 1;
      if (req.url.startsWith("/file/list")) return listHandler(req, res);
      if (req.url.startsWith("/upload/") && uploadHandler)
        return uploadHandler(req, res);
      if (req.url === "/botdisconnect/deleteMessage")
        return req.socket.destroy();
      if (req.url === "/bottimeout/deleteMessage") return;
      if (/^\/bot(?:disconnect|timeout)\/sendMessage$/.test(req.url)) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        deletionNotices.push(JSON.parse(Buffer.concat(chunks).toString()));
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
      const transient =
        req.url === "/transient" && requestCounts[req.url] === 1;
      res.writeHead(
        req.url === "/write" || transient
          ? 503
          : req.url === "/unauthorized"
            ? 401
            : 200,
        { "Content-Type": "application/json", "Retry-After": "0" }
      );
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    global.window = {
      location: { origin, hostname: "127.0.0.1", pathname: "/" },
    };
    const storage = new Map();
    global.localStorage = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    };
    global.caches = memoryCaches();
    const bundled = buildSync({
      entryPoints: [path.join(__dirname, "optimization-entry.ts")],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
      tsconfig: path.join(__dirname, "../frontend/tsconfig.json"),
      logLevel: "silent",
    });
    const compiled = new Module(
      path.join(__dirname, "optimization-entry.cjs"),
      module
    );
    compiled.filename = path.join(__dirname, "optimization-entry.cjs");
    compiled.paths = module.paths;
    compiled._compile(bundled.outputFiles[0].text, compiled.filename);
    api = compiled.exports;
  });

  after(async () => {
    global.window = originalWindow;
    global.localStorage = originalStorage;
    global.caches = originalCaches;
    server?.closeAllConnections();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it("coalesces simultaneous reads while keeping response bodies independently readable", async () => {
    const request = api.createApiFetch();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => request(`${origin}/read`))
    );
    assert.equal(requestCounts["/read"], 1);
    assert.deepEqual(
      await Promise.all(responses.map((response) => response.json())),
      Array.from({ length: 5 }, () => ({ ok: true }))
    );
  });

  it("streams a single response without an unused copy and lets followers read immediately", async () => {
    let copies = 0;
    const request = api.createApiFetch(async () => {
      const response = new Response("payload");
      const clone = response.clone.bind(response);
      response.clone = () => {
        copies++;
        return clone();
      };
      return response;
    });
    const read = async () => (await request(`${origin}/stream`)).text();
    assert.equal(await read(), "payload");
    assert.equal(copies, 0);
    assert.deepEqual(
      await Promise.all([read(), read(), read()]),
      Array(3).fill("payload")
    );
    assert.equal(copies, 2);
  });

  it("keeps file navigations, shares and range requests out of offline shell storage", async () => {
    const listeners = {};
    const stored = [];
    const source = fs.readFileSync(
      path.join(__dirname, "../frontend/public/sw.js"),
      "utf8"
    );
    vm.runInNewContext(source, {
      URL,
      self: {
        location: { origin },
        addEventListener: (name, handle) => {
          listeners[name] = handle;
        },
      },
      caches: { open: async () => ({ put: (key) => stored.push(key) }) },
      fetch: async () =>
        new Response("page", { headers: { "Content-Type": "text/html" } }),
    });
    const pending = [];
    const navigate = (path, headers = {}) => {
      let result;
      listeners.fetch({
        request: {
          url: origin + path,
          mode: "navigate",
          method: "GET",
          headers: new Headers(headers),
        },
        respondWith: (response) => {
          result = response;
        },
        waitUntil: (promise) => pending.push(promise),
      });
      return result;
    };
    assert.equal(navigate("/file/doc%3Alarge.bin"), undefined);
    assert.equal(navigate("/file/doc%3Alarge.bin/download"), undefined);
    assert.equal(navigate("/s?k=secret"), undefined);
    assert.equal(navigate("/", { Range: "bytes=1-2" }), undefined);
    assert.equal(
      await (await navigate("/login/?redirect=private")).text(),
      "page"
    );
    await Promise.all(pending);
    assert.deepEqual(stored, ["/login"]);
  });

  it("searches across normalized names, descriptions and tags, with natural numeric order", () => {
    const files = [10, 2, 12].map((n) => ({
      name: `doc:uuid-${n}`,
      metadata: {
        ...makeMetadata(n),
        fileName: `Report ${n}.pdf`,
        originalFileName: `简报 ${n}.pdf`,
        desc: "年度 预算",
        tags: n === 12 ? [] : ["private"],
        liked: n === 2,
        uploadedAt: n,
      },
    }));
    const sorted = api.sortFiles(files, "name", "asc");
    assert.deepEqual(sorted, [files[1], files[0], files[2]]);
    const filters = {
      searchQuery: "ＲＥＰＯＲＴ　私有 预算 简报",
      filterTags: [],
      filterDateRange: {},
    };
    assert.deepEqual(api.filterFiles(sorted, filters), [files[1], files[0]]);
    assert.deepEqual(
      api.filterFiles(sorted, { ...filters, filterLiked: true }),
      [files[1]]
    );
    assert.deepEqual(
      api.filterFiles(sorted, {
        ...filters,
        filterDateRange: { start: 10, end: 10 },
      }),
      [files[0]]
    );
    assert.deepEqual(
      api.filterFiles(sorted, {
        ...filters,
        searchQuery: "uuid-12",
        filterTags: ["private"],
      }),
      []
    );
    const edited = {
      ...files[0],
      metadata: { ...files[0].metadata, desc: "其他" },
    };
    assert.deepEqual(api.filterFiles([edited], filters), []);
  });

  it("skips empty library pages within a fixed KV budget without changing legacy results", async () => {
    const env = makeEnv();
    const metadata = {
      ...makeMetadata(8),
      telegramMessages: [{ chatId: "internal", messageId: 1 }],
    };
    const records = ["share:1", "trash:doc:old", "upload:1", "doc:readme"];
    let calls = 0;
    env.oh_file_url.list = async ({ cursor = "0", limit }) => {
      calls++;
      assert.equal(limit, 1);
      const next = Number(cursor) + 1;
      return {
        keys: [{ name: records[Number(cursor)], metadata }],
        cursor: String(next),
        list_complete: next === records.length,
      };
    };
    const list = async (params) =>
      (await (await send(env, `/file/list?limit=1&${params}`)).json()).data;
    const empty = await list("view=library");
    assert.equal(calls, 3);
    assert.deepEqual(empty, {
      keys: [],
      cursor: "3",
      list_complete: false,
      scanned: 3,
    });
    const next = await list(`view=library&cursor=${empty.cursor}`);
    assert.equal(calls, 4);
    assert.equal(next.keys[0].name, "doc:readme");
    assert.equal(next.keys[0].metadata.telegramMessages, undefined);
    assert.deepEqual(next.keys[0].metadata.tags, ["private"]);
    assert.equal(next.list_complete, true);
    const legacy = await list("cursor=1");
    assert.equal(legacy.keys[0].name, "trash:doc:old");
    assert.deepEqual(legacy.keys[0].metadata, metadata);
    assert.equal(env.oh_file_url.reads, 0);
  });

  it("reuses unchanged rows, backs off focus refreshes and refreshes the whole loaded range", async () => {
    const store = api.useFileDataStore;
    const requests = [];
    const file = { name: "audio:test.mp3", metadata: makeMetadata(42) };
    listHandler = (req, res) => {
      requests.push(new URL(req.url, origin).searchParams);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          success: true,
          data: { keys: [file], list_complete: true, scanned: 32 },
        })
      );
    };
    const original = store.getState();
    try {
      await original.setActiveType("audio");
      const bucket = () => store.getState().buckets.audio;
      const items = bucket().items;
      await original.fetchBucket("audio", true);
      assert.equal(requests[1].get("limit"), "32");
      assert.equal(requests[1].get("view"), "library");
      assert.equal(bucket().items, items);
      assert.equal(bucket().refreshDelay, 30_000);
      await original.refreshActiveBucket();
      assert.equal(requests.length, 2);
      await original.fetchBucket("audio", true);
      assert.equal(bucket().refreshDelay, 60_000);
      file.metadata.liked = true;
      await original.fetchBucket("audio", true);
      assert.equal(bucket().items[0].metadata.liked, true);
      assert.equal(bucket().refreshDelay, 15_000);
    } finally {
      store.setState(original);
    }
  });

  it("only derives type tabs locally from a complete fresh library, never from a partial page", async () => {
    const store = api.useFileDataStore;
    const original = store.getState();
    const files = ["doc:report.txt", "video:trip.mp4"].map((name) => ({
      name,
      metadata: makeMetadata(5),
    }));
    const requests = [];
    listHandler = (req, res) => {
      const type = new URL(req.url, origin).searchParams.get("fileType");
      requests.push(type);
      const keys = type
        ? files.filter((item) => item.name.startsWith(`${type}:`))
        : files;
      res.end(
        JSON.stringify({ success: true, data: { keys, list_complete: true } })
      );
    };
    try {
      await original.fetchBucket("all");
      await original.setActiveType("doc");
      assert.deepEqual(requests, [null]);
      assert.deepEqual(store.getState().buckets.doc.items, [files[0]]);
      const { buckets } = store.getState();
      store.setState({
        buckets: {
          ...buckets,
          all: { ...buckets.all, hasMore: true, cursor: "more" },
        },
      });
      await original.setActiveType("video");
      assert.deepEqual(requests, [null, "video"]);
    } finally {
      store.setState(original);
    }
  });

  it("retries a transient read once and never repeats a write or an unauthorized read", async () => {
    const request = api.createApiFetch();
    assert.equal((await request(`${origin}/transient`)).status, 200);
    assert.equal(requestCounts["/transient"], 2);
    assert.equal(
      (await request(`${origin}/write`, { method: "POST", body: "payload" }))
        .status,
      503
    );
    assert.equal(requestCounts["/write"], 1);
    assert.equal((await request(`${origin}/unauthorized`)).status, 401);
    assert.equal(requestCounts["/unauthorized"], 1);
  });

  it("does not merge reads with different credentials or caller cancellation", async () => {
    const request = api.createApiFetch();
    const controller = new AbortController();
    const cancelled = request(`${origin}/cancel`, {
      signal: controller.signal,
    });
    const independent = request(`${origin}/cancel`);
    controller.abort();
    await assert.rejects(cancelled);
    assert.equal((await independent).status, 200);
    await Promise.all(
      ["one", "two"].map((value) =>
        request(`${origin}/auth`, { headers: { Authorization: value } })
      )
    );
    assert.equal(requestCounts["/auth"], 2);
  });

  it("only redirects login to paths on the current origin", () => {
    const base = "https://app.example";
    assert.equal(api.getSafeRedirectPath(null, base), "/");
    assert.equal(
      api.getSafeRedirectPath("/?tab=doc#files", base),
      "/?tab=doc#files"
    );
    assert.equal(
      api.getSafeRedirectPath(`${base}/s?k=token`, base),
      "/s?k=token"
    );
    for (const redirect of [
      "//evil.example",
      "/\\evil.example",
      "https://app.example.evil.example",
      "https://app.example@evil.example",
      "https://app.example//evil.example",
      "javascript:alert(1)",
    ]) {
      assert.equal(api.getSafeRedirectPath(redirect, base), "/", redirect);
    }
  });

  it("uses the configured backend for every frontend hostname", () => {
    for (const backend of ["http://localhost:8788/", ""]) {
      const bundled = buildSync({
        entryPoints: [path.join(__dirname, "../frontend/lib/api/config.ts")],
        bundle: true,
        write: false,
        platform: "node",
        format: "cjs",
        define: {
          "process.env.NEXT_PUBLIC_BACKEND_URL": JSON.stringify(backend),
        },
        logLevel: "silent",
      });
      const compiled = new Module(
        path.join(__dirname, "api-config.cjs"),
        module
      );
      compiled.filename = path.join(__dirname, "api-config.cjs");
      compiled._compile(bundled.outputFiles[0].text, compiled.filename);
      assert.equal(
        compiled.exports.API_URL,
        backend ? "http://localhost:8788" : origin
      );
    }
  });

  it("keeps adapter instances isolated between environments", () => {
    const first = makeEnv();
    const second = makeEnv();
    assert.equal(
      api.DBAdapterFactory.getAdapter(first),
      api.DBAdapterFactory.getAdapter(first)
    );
    assert.notEqual(
      api.DBAdapterFactory.getAdapter(first),
      api.DBAdapterFactory.getAdapter(second)
    );
  });

  it("bounds upload concurrency across files and releases slots after a failure", async () => {
    const run = api.createUploadQueue(2);
    let active = 0;
    let peak = 0;
    const results = await Promise.allSettled(
      Array.from({ length: 7 }, (_, index) =>
        run(async () => {
          active++;
          peak = Math.max(peak, active);
          try {
            await new Promise((resolve) => setImmediate(resolve));
            if (index === 1) throw new Error("upload failed");
            return index;
          } finally {
            active--;
          }
        })
      )
    );
    assert.equal(peak, 2);
    assert.equal(active, 0);
    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      6
    );
    assert.equal(await run(async () => "next"), "next");
  });

  it("returns null for missing file metadata", async () => {
    const adapter = new api.TGAdapter(makeEnv(), "oh_file_url");
    assert.equal(await adapter.getFileMetadataWithValue("missing"), null);
    await assert.rejects(adapter.moveToTrash("missing"), /File not found/);
  });

  it("reuses the first R2 bytes when the receipt is missing and rejects writes with the wrong length", async () => {
    const kv = new MemoryKV();
    const key = "doc:chunk_recovery.bin";
    await kv.put(key, "", { metadata: makeMetadata(4) });
    let object;
    let heads = 0;
    const bucket = {
      async put(_, bytes, options) {
        assert.equal(options.onlyIf.get("If-None-Match"), "*");
        if (object) return null;
        object = bytes;
        return { size: object.size };
      },
      async head() {
        heads++;
        return { size: object.size };
      },
    };
    const first = new api.R2Adapter(
      { oh_file_url: kv, oh_file_r2: bucket },
      "oh_file_r2",
      "oh_file_url"
    );
    await first.uploadChunk(key, 0, new Blob(["abcd"]));
    await kv.delete(api.chunkReceiptKey(key, 0));
    const retry = await first.uploadChunk(key, 0, new Blob(["efgh"]));
    assert.equal(await object.text(), "abcd");
    assert.equal(retry.chunk.size, 4);
    assert.equal(heads, 1);
    await kv.delete(api.chunkReceiptKey(key, 0));
    object = new Blob(["shorter metadata"]);
    await assert.rejects(
      first.uploadChunk(key, 0, new Blob(["efgh"])),
      /Stored chunk size/
    );
  });

  it("cleans up incomplete R2 parts on explicit permanent deletion", async () => {
    const kv = new MemoryKV();
    const key = "trash:doc:chunk_id.bin";
    await kv.put(key, "", {
      metadata: makeMetadata(api.MAX_CHUNK_SIZE + 4, 2),
    });
    let deleted;
    const adapter = new api.R2Adapter(
      {
        oh_file_url: kv,
        oh_file_r2: {
          async delete(keys) {
            deleted = keys;
          },
        },
      },
      "oh_file_r2",
      "oh_file_url"
    );
    assert.deepEqual(await adapter.delete(key), { isDeleted: true });
    assert.deepEqual(deleted, [
      "doc:chunk_id.bin",
      "chunk_id.bin_0",
      "chunk_id.bin_1",
    ]);
  });

  it("limits cache reuse to authorized public bytes and never caches a partial response", async () => {
    const kv = new MemoryKV();
    const env = { ...makeEnv(kv), TG_BOT_TOKEN: undefined };
    const key = "doc:range-cache.txt";
    const file = {
      fileName: "test.txt",
      fileSize: 6,
      uploadedAt: Date.now(),
      tags: [],
    };
    await kv.put(key, "", { metadata: file });
    const bytes = new Blob(["ABCDEF"]);
    let reads = 0;
    let puts = 0;
    let matches = 0;
    let full;
    const original = global.caches;
    global.caches = {
      async open() {
        return {
          async match(request) {
            matches++;
            if (!full) return;
            if (!request.headers.has("Range"))
              return new Response(full, { headers: { ETag: '"fixture"' } });
            assert.equal(request.headers.get("Range"), "bytes=4-5");
            return new Response(full.slice(4), {
              status: 206,
              headers: { "Content-Range": "bytes 4-5/6" },
            });
          },
          async put(_request, response) {
            puts++;
            full = await response.text();
          },
        };
      },
    };
    env.oh_file_r2 = {
      async get(_, options) {
        reads++;
        return {
          size: bytes.size,
          httpEtag: '"fixture"',
          writeHttpMetadata() {},
          body: (options ? bytes.slice(4) : bytes).stream(),
        };
      },
    };
    const pending = [];
    const get = (headers = {}) =>
      api.app.request(`/file/${key}`, { headers }, env, {
        waitUntil(promise) {
          pending.push(promise);
        },
      });
    try {
      assert.equal(await (await get({ Range: "bytes=-2" })).text(), "EF");
      assert.equal(puts, 0);
      assert.equal(await (await get()).text(), "ABCDEF");
      await Promise.all(pending);
      assert.equal(puts, 1);
      const hot = await get({ Range: "bytes=-2" });
      assert.equal(hot.status, 206);
      assert.equal(await hot.text(), "EF");
      assert.equal(reads, 2, "hot range has no origin read");
      const unchanged = await get({ "If-None-Match": '"old", W/"fixture"' });
      assert.equal(unchanged.status, 304);
      assert.equal(unchanged.body, null);
      assert.equal(unchanged.headers.get("ETag"), '"fixture"');
      assert.equal(unchanged.headers.get("Cache-Control"), "no-cache");
      assert.equal(
        await (await get({ "If-None-Match": '"old"' })).text(),
        "ABCDEF"
      );
      assert.equal(reads, 2, "hot validation has no origin read");
      const publicMatches = matches;
      await kv.put(key, "", { metadata: { ...file, tags: ["private"] } });
      assert.equal((await get({ "If-None-Match": '"fixture"' })).status, 401);
      assert.equal((await get({ Range: "bytes=-2" })).status, 401);
      const privateRange = await get({ ...auth, Range: "bytes=-2" });
      assert.equal(await privateRange.text(), "EF");
      assert.match(
        privateRange.headers.get("Cache-Control"),
        /private, no-store/
      );
      assert.equal(matches, publicMatches);
      assert.equal(puts, 1);
    } finally {
      global.caches = original;
    }
  });

  it("removes a paused upload from the queue before it reaches the network", async () => {
    const submit = api.createUploadQueue(1);
    let release;
    const first = submit(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const controller = new AbortController();
    const cancelled = submit(
      () => assert.fail("cancelled task went online"),
      controller.signal
    );
    const next = submit(() => "next");
    controller.abort();
    await assert.rejects(cancelled, { name: "AbortError" });
    release();
    await first;
    assert.equal(await next, "next");
  });

  it("resumes the same browser session after a lost chunk response and skips confirmed bytes", async () => {
    const originalXhr = global.XMLHttpRequest;
    const key = "doc:chunk_mock.bin";
    const file = new File(
      [new Uint8Array(api.MAX_CHUNK_SIZE), "rest"],
      "resume.bin",
      { lastModified: 42 }
    );
    const payload = {
      fileType: "doc",
      fileName: file.name,
      fileSize: file.size,
      totalChunks: 2,
    };
    const sent = [];
    let initializations = 0;
    let progressReads = 0;
    let failSecond = true;
    const storageKey = `otterhub:upload:${origin}:${api.fileCheckpointKey(file)}`;
    uploadHandler = async (request, response) => {
      const url = new URL(request.url, origin);
      const json = (data) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ success: true, data }));
      };
      if (url.pathname.endsWith("/init")) {
        initializations++;
        return json(key);
      }
      if (url.pathname.endsWith("/progress")) {
        progressReads++;
        assert.equal(url.searchParams.get("key"), key);
        return json({ total: 2, uploadedIndices: [0], receipts: ["first"] });
      }
      const parts = [];
      for await (const entry of request) parts.push(entry);
      const body = JSON.parse(Buffer.concat(parts));
      assert.deepEqual(body, { key, receipts: ["first", "second"] });
      return json({ fileName: file.name });
    };
    global.XMLHttpRequest = class {
      upload = {};
      open() {}
      getResponseHeader() {
        return null;
      }
      send(body) {
        const index = Number(body.get("chunkIndex"));
        assert.equal(body.get("key"), key);
        sent.push(index);
        queueMicrotask(() => {
          this.status = index === 1 && failSecond ? 503 : 200;
          this.responseText = JSON.stringify({
            success: this.status === 200,
            data: {
              chunkIndex: index,
              receipt: index === 0 ? "first" : "second",
            },
          });
          this.onload();
          this.onloadend();
        });
      }
    };
    try {
      const start = () =>
        api.runChunkUpload(file, payload, {
          signal: new AbortController().signal,
        });
      await assert.rejects(start());
      assert.deepEqual(sent, [0, 1]);
      await assert.rejects(start());
      assert.deepEqual(
        sent,
        [0, 1],
        "an uncertain part is not immediately resent"
      );
      const saved = JSON.parse(global.localStorage.getItem(storageKey));
      assert.equal(saved.key, key);
      assert.equal(Object.hasOwn(saved, "receipts"), false);
      saved.uncertainUntil[1] = 0;
      global.localStorage.setItem(storageKey, JSON.stringify(saved));
      failSecond = false;
      assert.equal((await start()).key, key);
      assert.deepEqual(sent, [0, 1, 1]);
      assert.equal(initializations, 1);
      assert.equal(progressReads, 3);
      assert.equal(global.localStorage.getItem(storageKey), null);
    } finally {
      global.localStorage.removeItem(storageKey);
      uploadHandler = undefined;
      global.XMLHttpRequest = originalXhr;
    }
  });

  it("requires authentication for file mutations and trash reads with static-looking extensions", async () => {
    const env = makeEnv();
    const key = "img:protected.svg";
    await env.oh_file_url.put(key, "", {
      metadata: { ...makeMetadata(3), chunkInfo: undefined, tags: [] },
    });
    for (const [url, method] of [
      [`/file/${key}`, "DELETE"],
      [`/trash/trash:${key}`, "GET"],
      ["/share/revoke/token.json", "DELETE"],
    ]) {
      const response = await api.app.request(url, { method }, env, context);
      assert.equal(response.status, 401, `${method} ${url}`);
    }
    assert.ok(env.oh_file_url.records.has(key));
  });

  it("does not accept a chunk receipt as an administrator session", async () => {
    const env = makeEnv();
    const key = "doc:receipt.bin";
    const receipt = await api.signChunkReceipt(
      key,
      { idx: 0, file_id: "stored", size: 3 },
      env.JWT_SECRET
    );
    await env.oh_file_url.put(key, "", { metadata: makeMetadata(3) });
    const headers = { Cookie: `auth=${receipt}` };
    for (const url of ["/file/list", `/file/${key}`]) {
      const response = await api.app.request(url, { headers }, env, context);
      assert.equal(response.status, 401, url);
    }
    const response = await api.app.request(
      "/file/list",
      { headers: { Cookie: "session=must-not-be-reflected" } },
      env,
      context
    );
    assert.equal(response.status, 401);
    assert.ok(!(await response.text()).includes("must-not-be-reflected"));
  });

  it("fails closed when the Telegram webhook secret is absent or incorrect", async () => {
    const env = makeEnv();
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ update_id: 1 }),
    };
    const sendWebhook = (headers = {}) =>
      api.app.request(
        "/telegram/webhook",
        { ...options, headers: { ...options.headers, ...headers } },
        env,
        context
      );
    assert.equal((await sendWebhook()).status, 503);
    env.TG_WEBHOOK_SECRET = "webhook-secret";
    assert.equal((await sendWebhook()).status, 401);
    assert.equal(
      (await sendWebhook({ "X-Telegram-Bot-Api-Secret-Token": "wrong" }))
        .status,
      401
    );
    assert.equal(
      (
        await sendWebhook({
          "X-Telegram-Bot-Api-Secret-Token": env.TG_WEBHOOK_SECRET,
        })
      ).status,
      200
    );
  });

  it("keeps trashed public files private on raw and download routes", async () => {
    const env = makeEnv();
    const key = "trash:doc:public.txt";
    await env.oh_file_url.put(key, "", {
      metadata: { ...makeMetadata(3), chunkInfo: undefined, tags: [] },
    });
    for (const url of [`/file/${key}`, `/file/${key}/download`]) {
      const response = await api.app.request(url, {}, env, context);
      assert.equal(response.status, 401, url);
    }
  });

  it("rejects invalid trash transitions without deleting or nesting records", async () => {
    const env = makeEnv();
    const key = "doc:live.txt";
    const trashKey = `trash:${key}`;
    await env.oh_file_url.put(key, "live", { metadata: makeMetadata(4) });
    await env.oh_file_url.put(trashKey, "trash", { metadata: makeMetadata(5) });
    assert.equal(
      (await send(env, `/trash/${key}/restore`, { method: "POST" })).status,
      400
    );
    assert.equal(await env.oh_file_url.get(key), "live");
    assert.equal(
      (await send(env, `/trash/${trashKey}/move`, { method: "POST" })).status,
      400
    );
    assert.equal(await env.oh_file_url.get(trashKey), "trash");
    assert.ok(!env.oh_file_url.records.has(`trash:${trashKey}`));
  });

  it("permanently deletes the original R2 object when removing a trash record", async () => {
    const env = makeEnv();
    const key = "doc:stored.txt";
    const trashKey = `trash:${key}`;
    await env.oh_file_url.put(trashKey, "", {
      metadata: { ...makeMetadata(3), chunkInfo: undefined },
    });
    const deleted = [];
    env.oh_file_r2 = {
      async delete(name) {
        deleted.push(name);
      },
    };
    const adapter = new api.R2Adapter(env, "oh_file_r2", "oh_file_url");
    assert.deepEqual(await adapter.delete(trashKey), { isDeleted: true });
    assert.deepEqual(deleted, [key]);
    assert.ok(!env.oh_file_url.records.has(trashKey));
  });

  it("hides expired share records even when KV still returns their values", async () => {
    const env = makeEnv();
    await env.oh_file_url.put(
      "share:expired",
      JSON.stringify({
        type: "bundle",
        fileKeys: ["doc:old.txt"],
        files: [{ key: "doc:old.txt", name: "old.txt", size: 3 }],
        totalSize: 3,
        createdAt: Date.now() - 120_000,
        expiresAt: Date.now() - 1,
      })
    );
    for (const path of ["meta", "raw?file=doc:old.txt", "download-all"]) {
      assert.equal(
        (await api.app.request(`/share/expired/${path}`, {}, env, context))
          .status,
        404,
        path
      );
    }
    const response = await send(env, "/share/list");
    assert.deepEqual((await response.json()).data, []);
  });

  it("rejects share lifetimes that KV cannot store", async () => {
    const env = makeEnv();
    for (const expireIn of [-1, 1, 59, 60.5]) {
      const response = await send(env, "/share/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileKey: "doc:missing.txt", expireIn }),
      });
      assert.equal(response.status, 400, `expireIn=${expireIn}`);
    }
  });

  it("lists shares across KV pages including empty intermediate pages", async () => {
    const env = makeEnv();
    const data = {
      type: "single",
      fileKey: "doc:shared.txt",
      fileName: "shared.txt",
      fileSize: 3,
      createdAt: Date.now(),
    };
    await env.oh_file_url.put("share:page-two", JSON.stringify(data));
    const cursors = [];
    env.oh_file_url.list = async ({ cursor }) => {
      cursors.push(cursor);
      return cursor
        ? { keys: [{ name: "share:page-two" }], list_complete: true }
        : { keys: [], list_complete: false, cursor: "second-page" };
    };
    const response = await send(env, "/share/list");
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, [
      { token: "page-two", ...data },
    ]);
    assert.deepEqual(cursors, [undefined, "second-page"]);
  });

  it("does not allow browsers or proxies to cache share responses after revocation", async () => {
    const env = makeEnv();
    delete env.TG_BOT_TOKEN;
    const key = "doc:shared.txt";
    await env.oh_file_url.put(key, "", {
      metadata: { ...makeMetadata(3), chunkInfo: undefined },
    });
    await env.oh_file_url.put(
      "share:active",
      JSON.stringify({
        type: "single",
        fileKey: key,
        fileName: "shared.txt",
        fileSize: 3,
        createdAt: Date.now(),
      })
    );
    env.oh_file_r2 = {
      async get() {
        return {
          size: 3,
          body: new Blob(["abc"]).stream(),
          httpEtag: "test",
          writeHttpMetadata(headers) {
            headers.set("Cache-Control", "public, max-age=3600");
          },
        };
      },
    };
    for (const path of ["meta", "raw"]) {
      const response = await api.app.request(
        `/share/active/${path}`,
        {},
        env,
        context
      );
      assert.equal(response.status, 200);
      assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
      await response.arrayBuffer();
    }
  });

  it("supports suffix ranges, clamps the end, and rejects malformed ranges", () => {
    assert.deepEqual(api.parseRangeHeader("bytes=-3", 10), {
      start: 7,
      end: 9,
    });
    assert.deepEqual(api.parseRangeHeader("bytes=3-99", 10), {
      start: 3,
      end: 9,
    });
    assert.equal(api.parseRangeHeader("bytes=10-", 10), null);
    assert.equal(api.parseRangeHeader("bytes=0-1,3-4", 10), null);
  });

  it("loads download chunks on demand and stops upstream reads after cancellation", async () => {
    let opened = 0;
    let signal;
    const chunks = Array.from({ length: 20 }, (_, idx) => ({
      idx,
      file_id: String(idx),
      size: 1,
    }));
    const stream = api.createChunkStream(
      chunks,
      0,
      19,
      async (_chunk, _range, abortSignal) => {
        opened++;
        signal = abortSignal;
        return new Blob(["a"]).stream();
      }
    );
    const reader = stream.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), "a");
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(opened <= 2);
    await reader.cancel();
    const afterCancel = opened;
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(opened, afterCancel);
    assert.ok(signal.aborted);
  });

  it("does not lose simultaneous chunks or reupload a confirmed chunk", async () => {
    const kv = new MemoryKV();
    const key = "doc:chunk_concurrent.bin";
    await kv.put(key, "", {
      metadata: makeMetadata(api.MAX_CHUNK_SIZE + 3, 2),
      expirationTtl: 3600,
    });
    let uploads = 0;
    class Adapter extends api.BaseAdapter {
      async uploadToTarget(_file, _key, index) {
        uploads++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return `chunk-${index}`;
      }
    }
    const adapter = new Adapter({ oh_file_url: kv }, "oh_file_url");
    const first = new Blob([new Uint8Array(api.MAX_CHUNK_SIZE)]);
    const final = new Blob(["end"]);
    const [a, b, duplicate] = await Promise.all([
      adapter.uploadChunk(key, 0, first),
      adapter.uploadChunk(key, 1, final),
      adapter.uploadChunk(key, 0, first),
    ]);
    assert.equal(uploads, 2);
    assert.deepEqual(a.chunk, duplicate.chunk);
    assert.equal(kv.writes.filter((name) => name === key).length, 1);
    await adapter.uploadChunk(key, 0, first);
    assert.equal(uploads, 2);
    const metadata = await api.finalizeUpload(
      kv,
      key,
      await kv.getWithMetadata(key),
      [b.chunk, a.chunk]
    );
    assert.deepEqual(metadata.chunkInfo.uploadedIndices, [0, 1]);
    assert.deepEqual(metadata.tags, ["private"]);
    assert.equal(kv.records.get(key).expirationTtl, undefined);
    await api.finalizeUpload(kv, key, await kv.getWithMetadata(key), [
      a.chunk,
      b.chunk,
    ]);
    assert.equal(kv.writes.filter((name) => name === key).length, 2);
  });

  it("rejects wrong chunk sizes and indices before touching upstream storage", async () => {
    const kv = new MemoryKV();
    const key = "doc:chunk_invalid.bin";
    await kv.put(key, "", { metadata: makeMetadata(3) });
    let uploads = 0;
    class Adapter extends api.BaseAdapter {
      async uploadToTarget() {
        uploads++;
        return "unused";
      }
    }
    const adapter = new Adapter({ oh_file_url: kv }, "oh_file_url");
    await assert.rejects(
      adapter.uploadChunk(key, -1, new Blob(["abc"])),
      /Invalid chunk/
    );
    await assert.rejects(
      adapter.uploadChunk(key, 0, new Blob(["ab"])),
      /Invalid chunk/
    );
    assert.equal(uploads, 0);
  });

  it("verifies receipt signatures and binds them to a file", async () => {
    const chunk = { idx: 0, file_id: "stored", size: 3 };
    const receipt = await api.signChunkReceipt("doc:one.bin", chunk, "secret");
    assert.deepEqual(
      await api.verifyChunkReceipt("doc:one.bin", receipt, "secret"),
      chunk
    );
    await assert.rejects(
      api.verifyChunkReceipt("doc:two.bin", receipt, "secret")
    );
    await assert.rejects(
      api.verifyChunkReceipt("doc:one.bin", receipt, "wrong")
    );
    await assert.rejects(
      api.verifyChunkReceipt("doc:one.bin", `${receipt}x`, "secret")
    );
  });

  it("finalizes with signed receipts even when KV receipt listing is stale", async () => {
    const env = makeEnv();
    const key = "doc:chunk_stale.bin";
    await env.oh_file_url.put(key, "", { metadata: makeMetadata(3) });
    env.oh_file_url.hideReceiptList = true;
    const receipt = await api.signChunkReceipt(
      key,
      { idx: 0, file_id: "stored", size: 3 },
      env.JWT_SECRET
    );
    const response = await send(env, "/upload/chunk/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, receipts: [receipt] }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(
      (await response.json()).data.chunkInfo.uploadedIndices,
      [0]
    );
  });

  it("validates list limits and chunk declarations, and hides internal receipts", async () => {
    const env = makeEnv();
    assert.equal((await send(env, "/file/list?limit=nan")).status, 400);
    assert.equal((await send(env, "/file/list?limit=2oops")).status, 400);
    const response = await send(env, "/upload/chunk/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileType: "doc",
        fileName: "invalid.bin",
        fileSize: 3,
        totalChunks: 2,
      }),
    });
    assert.equal(response.status, 400);
    await env.oh_file_url.put("upload:internal:0", "{}", { metadata: {} });
    await env.oh_file_url.put("doc:valid.bin", "", {
      metadata: makeMetadata(3),
    });
    const list = await (await send(env, "/file/list")).json();
    assert.deepEqual(
      list.data.keys.map((item) => item.name),
      ["doc:valid.bin"]
    );
  });

  it("reads R2 ranges with one storage read and reuses authorized metadata", async () => {
    const env = makeEnv();
    delete env.TG_BOT_TOKEN;
    const key = "doc:single.bin";
    await env.oh_file_url.put(key, "", {
      metadata: { ...makeMetadata(6), chunkInfo: undefined },
    });
    let reads = 0;
    env.oh_file_r2 = {
      async get(_key, options) {
        reads++;
        const range = options?.range.get("Range");
        assert.equal(range, "bytes=1-3");
        return {
          size: 6,
          body: new Blob(["bcd"]).stream(),
          httpEtag: "test",
          writeHttpMetadata() {},
        };
      },
    };
    const response = await send(env, `/file/${key}`, {
      headers: { Range: "bytes=1-3" },
    });
    assert.equal(response.status, 206);
    assert.equal(await response.text(), "bcd");
    assert.equal(reads, 1);
    assert.equal(env.oh_file_url.reads, 1);
    assert.equal(
      response.headers.get("Cache-Control"),
      "private, no-store, max-age=0"
    );
  });

  it("retains local uploads and deletes while an older list response is in flight", async () => {
    let reply;
    listHandler = async (_req, res) => {
      await new Promise((resolve) => {
        reply = resolve;
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          success: true,
          data: {
            keys: [{ name: "img:deleted.png", metadata: makeMetadata(3) }],
            list_complete: true,
          },
        })
      );
    };
    const store = api.useFileDataStore;
    const loading = store.getState().fetchBucket(api.FileType.Image);
    while (!reply) await new Promise((resolve) => setImmediate(resolve));
    const added = { name: "img:local.png", metadata: makeMetadata(3) };
    store.getState().addFileLocal(added, api.FileType.Image);
    store.getState().addFileLocal(added, api.FileType.Image);
    store.getState().deleteFilesLocal(["img:deleted.png"]);
    reply();
    await loading;
    assert.deepEqual(
      store.getState().buckets.img.items.map((item) => item.name),
      ["img:local.png"]
    );
    const file = store.getState().buckets.img.items[0];
    await store.getState().moveToTrashLocal(file);
    assert.equal(file.name, "img:local.png");
    assert.equal(
      store.getState().buckets.trash.items[0].name,
      "trash:img:local.png"
    );
  });

  it("sends an unquoted reminder for legacy files and quotes the original after a connection failure", async () => {
    const env = {
      ...makeEnv(),
      TG_BOT_TOKEN: "disconnect",
      TG_API_BASE_URL: origin,
    };
    for (const telegramMessages of [
      [{ chatId: -100123, messageId: 1 }],
      undefined,
    ]) {
      const key = "trash:doc:telegram-test.txt";
      await env.oh_file_url.put(key, "", {
        metadata: {
          ...makeMetadata(4),
          fileName: "report <draft>.txt",
          chunkInfo: undefined,
          telegramMessages,
        },
      });
      const response = await send(env, `/file/${key}`, { method: "DELETE" });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).success, true);
      assert.equal((await env.oh_file_url.getWithMetadata(key)).metadata, null);
    }
    assert.equal(requestCounts["/botdisconnect/deleteMessage"], 1);
    await finishBackgroundTasks();
    const quoted = deletionNotices.find((notice) => notice.chat_id === -100123);
    assert.deepEqual(quoted.reply_parameters, {
      message_id: 1,
      allow_sending_without_reply: true,
    });
    const legacy = deletionNotices.find(
      (notice) => notice.chat_id === "test-chat"
    );
    assert.equal(legacy.reply_parameters, undefined);
    assert.ok(legacy.text.includes("report &lt;draft&gt;.txt"));
  });

  it("can still send a reply after the Telegram deletion deadline", async () => {
    const originalTimeout = AbortSignal.timeout;
    AbortSignal.timeout = (ms) => originalTimeout(ms === 15_000 ? 100 : ms);
    try {
      const env = {
        ...makeEnv(),
        TG_BOT_TOKEN: "timeout",
        TG_API_BASE_URL: origin,
      };
      const key = "doc:telegram-timeout.txt";
      await env.oh_file_url.put(key, "", {
        metadata: {
          ...makeMetadata(4),
          chunkInfo: undefined,
          telegramMessages: [{ chatId: -100456, messageId: 2 }],
        },
      });
      const response = await send(env, `/file/${key}`, { method: "DELETE" });
      assert.equal(response.status, 200);
      assert.equal((await env.oh_file_url.getWithMetadata(key)).metadata, null);
      await finishBackgroundTasks();
      assert.equal(requestCounts["/bottimeout/deleteMessage"], 1);
      const notice = deletionNotices.find((item) => item.chat_id === -100456);
      assert.equal(notice.reply_parameters.message_id, 2);
    } finally {
      AbortSignal.timeout = originalTimeout;
    }
  });

  (simulation ? describe : describe.skip)(
    "Telegram HTTP simulation",
    function () {
      beforeEach(async () => {
        global.caches = memoryCaches();
        await fetch(`${simulation}/__reset`);
      });
      const stats = async () => (await fetch(`${simulation}/__stats`)).json();

      it("completes an upload through actual HTTP without any progress polling", async () => {
        const env = makeEnv();
        const initialized = await send(env, "/upload/chunk/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileType: "doc",
            fileName: "test.bin",
            fileSize: 4,
            totalChunks: 1,
            tags: ["private"],
          }),
        });
        const key = (await initialized.json()).data;
        const form = new FormData();
        form.append("key", key);
        form.append("chunkIndex", "0");
        form.append("chunkFile", new File(["test"], "part"));
        form.append("returnReceipt", "true");
        const uploaded = await send(env, "/upload/chunk", {
          method: "POST",
          body: form,
        });
        assert.equal(uploaded.status, 200);
        const { receipt } = (await uploaded.json()).data;
        const completed = await send(env, "/upload/chunk/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, receipts: [receipt] }),
        });
        assert.equal(completed.status, 200);
        assert.deepEqual((await completed.json()).data.tags, ["private"]);
        const manifest = JSON.parse(
          (await env.oh_file_url.getWithMetadata(key)).value
        );
        assert.deepEqual(manifest[0].telegramMessage, {
          chatId: "test-chat",
          messageId: 1,
        });
        assert.equal((await stats()).uploads, 1);
        assert.equal(
          env.oh_file_url.writes.filter((name) => name === key).length,
          2
        );
      });

      it("honors a confirmed Telegram rate limit without resending an ambiguous gateway failure", async () => {
        const upload = (token) =>
          new api.TGAdapter(
            { ...makeEnv(), TG_BOT_TOKEN: token },
            "oh_file_url"
          ).uploadFile(new File(["test"], "test.bin"), makeMetadata(4));
        await upload("rate");
        await assert.rejects(upload("html"), /outcome is unknown/);
        const calls = (await stats()).calls;
        assert.equal(
          calls.filter((call) => call.path === "/botrate/sendDocument").length,
          2
        );
        assert.equal(
          calls.filter((call) => call.path === "/bothtml/sendDocument").length,
          1
        );
      });

      it("returns a long Telegram rate limit with Retry-After instead of resending", async () => {
        const env = { ...makeEnv(), TG_BOT_TOKEN: "long-rate" };
        const form = new FormData();
        form.append("file", new File(["test"], "test.bin"));
        const response = await send(env, "/upload", {
          method: "POST",
          body: form,
        });
        assert.equal(response.status, 429);
        assert.equal(response.headers.get("Retry-After"), "40");
        assert.equal(
          (await stats()).calls.filter(
            (call) => call.path === "/botlong-rate/sendDocument"
          ).length,
          1
        );
      });

      it("streams only the requested bytes even when Telegram ignores a cross-part range", async () => {
        const env = { ...makeEnv(), TG_BOT_TOKEN: "ignore-range" };
        const key = "doc:chunk_ignored.bin";
        await env.oh_file_url.put(
          key,
          JSON.stringify([
            { idx: 0, size: 6, file_id: "part-0" },
            { idx: 1, size: 9, file_id: "part-1" },
          ]),
          {
            metadata: {
              ...makeMetadata(15, 2),
              chunkInfo: { total: 2, uploadedIndices: [0, 1] },
            },
          }
        );
        const response = await send(env, `/file/${key}/download`, {
          headers: { Range: "bytes=4-8" },
        });
        assert.equal(response.status, 206);
        assert.equal(response.headers.get("Content-Range"), "bytes 4-8/15");
        assert.equal(await response.text(), "EF123");
      });

      it("does not repeat requests rejected for authorization or bad input", async () => {
        for (const token of ["denied", "badrequest"]) {
          const adapter = new api.TGAdapter(
            { ...makeEnv(), TG_BOT_TOKEN: token },
            "oh_file_url"
          );
          await assert.rejects(
            adapter.uploadFile(new File(["test"], "test.bin"), makeMetadata(4))
          );
          const calls = (await stats()).calls.filter(
            (call) => call.path === `/bot${token}/sendDocument`
          );
          assert.equal(calls.length, 1);
        }
      });

      it("fetches correct byte ranges across Telegram chunks", async () => {
        const env = makeEnv();
        const key = "doc:chunk_range.bin";
        const chunks = [
          { idx: 0, file_id: "part-0", size: 6 },
          { idx: 1, file_id: "part-1", size: 9 },
        ];
        await env.oh_file_url.put(key, JSON.stringify(chunks), {
          metadata: {
            ...makeMetadata(15, 2),
            chunkInfo: { total: 2, uploadedIndices: [0, 1] },
          },
        });
        const response = await send(env, `/file/${key}`, {
          headers: { Range: "bytes=3-10" },
        });
        assert.equal(response.status, 206);
        assert.equal(await response.text(), "DEF12345");
        assert.equal(response.headers.get("Content-Length"), "8");
        assert.equal(env.oh_file_url.reads, 1);
        const downloads = (await stats()).calls.filter((call) =>
          call.path.startsWith("/file/")
        );
        assert.deepEqual(
          downloads.map((call) => call.range),
          ["bytes=3-5", "bytes=0-4"]
        );
      });

      it("caches thumbnail bytes and shares concurrent getFile lookups", async () => {
        const env = makeEnv();
        const responses = await Promise.all(
          Array.from({ length: 4 }, () => send(env, "/file/thumb/thumb"))
        );
        assert.deepEqual(
          await Promise.all(responses.map((response) => response.text())),
          ["jpeg", "jpeg", "jpeg", "jpeg"]
        );
        const calls = (await stats()).calls.filter(
          (call) => call.path === "/botok/getFile"
        );
        assert.equal(calls.length, 1);
        const response = await send(env, "/file/thumb/thumb");
        assert.equal(await response.text(), "jpeg");
        const after = await stats();
        assert.equal(
          after.calls.filter((call) => call.path === "/botok/getFile").length,
          1
        );
      });

      it("deletes an uploaded file's chat message before removing its trash record", async () => {
        const env = makeEnv();
        const adapter = new api.TGAdapter(env, "oh_file_url");
        const { key } = await adapter.uploadFile(
          new File(["test"], "test.bin"),
          {
            ...makeMetadata(4),
            chunkInfo: undefined,
          }
        );
        assert.deepEqual(
          JSON.parse((await env.oh_file_url.getWithMetadata(key)).value)[0]
            .telegramMessage,
          { chatId: "test-chat", messageId: 1 }
        );
        await adapter.moveToTrash(key);
        assert.equal((await stats()).deleted.length, 0);
        const response = await send(env, `/file/trash:${key}`, {
          method: "DELETE",
        });
        assert.equal(response.status, 200);
        assert.equal(
          (await env.oh_file_url.getWithMetadata(`trash:${key}`)).metadata,
          null
        );
        const calls = (await stats()).calls.filter((call) =>
          call.path.endsWith("/deleteMessage")
        );
        assert.deepEqual(
          calls.map((call) => call.body),
          [{ chat_id: "test-chat", message_id: 1 }]
        );
      });

      it("keeps independent records when Telegram returns the same file identifier", async () => {
        const env = { ...makeEnv(), TG_BOT_TOKEN: "duplicate" };
        const adapter = new api.TGAdapter(env, "oh_file_url");
        const upload = () =>
          adapter.uploadFile(new File(["test"], "test.bin"), {
            ...makeMetadata(4),
            chunkInfo: undefined,
          });
        const first = await upload();
        const second = await upload();
        assert.notEqual(first.key, second.key);
        assert.deepEqual(await adapter.delete(first.key), { isDeleted: true });
        assert.deepEqual((await stats()).deleted, ["test-chat:1"]);
        assert.equal((await adapter.get(second.key)).status, 200);
        assert.deepEqual(await adapter.delete(second.key), { isDeleted: true });
        assert.deepEqual((await stats()).deleted, [
          "test-chat:1",
          "test-chat:2",
        ]);
      });

      it("removes every finalized chunk message and upload receipt from trash", async () => {
        const env = makeEnv();
        const key = "doc:chunk_delete.bin";
        const chunks = [
          {
            idx: 0,
            file_id: "one",
            size: api.MAX_CHUNK_SIZE,
            telegramMessage: { chatId: -100123, messageId: 1 },
          },
          {
            idx: 1,
            file_id: "two",
            size: 4,
            telegramMessage: { chatId: -100123, messageId: 2 },
          },
        ];
        await env.oh_file_url.put(key, "", {
          metadata: makeMetadata(api.MAX_CHUNK_SIZE + 4, 2),
        });
        for (const chunk of chunks) {
          await env.oh_file_url.put(
            api.chunkReceiptKey(key, chunk.idx),
            JSON.stringify(chunk),
            { metadata: chunk }
          );
        }
        await api.finalizeUpload(
          env.oh_file_url,
          key,
          await env.oh_file_url.getWithMetadata(key),
          chunks
        );
        const adapter = new api.TGAdapter(env, "oh_file_url");
        await adapter.moveToTrash(key);
        assert.deepEqual(await adapter.delete(`trash:${key}`), {
          isDeleted: true,
        });
        assert.deepEqual((await stats()).deleted, ["-100123:1", "-100123:2"]);
        assert.equal(
          await env.oh_file_url.get(api.chunkReceiptKey(key, 0)),
          null
        );
        assert.equal(
          await env.oh_file_url.get(api.chunkReceiptKey(key, 1)),
          null
        );
        assert.equal(
          (await env.oh_file_url.getWithMetadata(`trash:${key}`)).metadata,
          null
        );
      });

      it("removes records and sends a reminder even when Telegram rejects deletion", async () => {
        for (const token of ["expired", "nodelete"]) {
          const env = { ...makeEnv(), TG_BOT_TOKEN: token };
          const key = `doc:${token}.txt`;
          await env.oh_file_url.put(key, "", {
            metadata: {
              ...makeMetadata(4),
              chunkInfo: undefined,
              telegramMessages: [{ chatId: -100123, messageId: 1 }],
            },
          });
          const response = await send(env, `/file/${key}`, {
            method: "DELETE",
          });
          assert.equal(response.status, 200);
          assert.equal((await response.json()).success, true);
          assert.equal(
            (await env.oh_file_url.getWithMetadata(key)).metadata,
            null
          );
          await finishBackgroundTasks();
          const calls = (await stats()).calls;
          const reminders = calls.filter(
            (call) => call.path === `/bot${token}/sendMessage`
          );
          assert.equal(reminders.length, token === "expired" ? 2 : 1);
          assert.equal(reminders[0].body.chat_id, -100123);
          assert.equal(reminders[0].body.reply_parameters.message_id, 1);
          if (token === "expired") {
            assert.equal(reminders[1].body.chat_id, -100123);
            assert.equal(reminders[1].body.reply_parameters, undefined);
          }
        }
      });

      it("attempts later messages and clears chunk receipts after a partial Telegram failure", async () => {
        const env = { ...makeEnv(), TG_BOT_TOKEN: "partial" };
        const key = "doc:partial_delete.bin";
        const chunks = [1, 2, 3].map((messageId, idx) => ({
          idx,
          file_id: `part-${idx}`,
          size: idx === 2 ? 4 : api.MAX_CHUNK_SIZE,
          telegramMessage: { chatId: -100123, messageId },
        }));
        await env.oh_file_url.put(key, JSON.stringify(chunks), {
          metadata: {
            ...makeMetadata(api.MAX_CHUNK_SIZE * 2 + 4, 3),
            chunkInfo: { total: 3, uploadedIndices: [0, 1, 2] },
            telegramMessages: [chunks[0].telegramMessage],
          },
        });
        for (const chunk of chunks) {
          await env.oh_file_url.put(
            api.chunkReceiptKey(key, chunk.idx),
            JSON.stringify(chunk),
            { metadata: chunk }
          );
        }
        const adapter = new api.TGAdapter(env, "oh_file_url");
        assert.deepEqual(await adapter.delete(key), { isDeleted: true });
        assert.equal(
          (await env.oh_file_url.getWithMetadata(key)).metadata,
          null
        );
        for (const chunk of chunks) {
          assert.equal(
            await env.oh_file_url.get(api.chunkReceiptKey(key, chunk.idx)),
            null
          );
        }
        const state = await stats();
        assert.deepEqual(state.deleted, ["-100123:1", "-100123:3"]);
        assert.equal(
          state.calls.filter((call) => call.path.endsWith("/deleteMessage"))
            .length,
          3
        );
        assert.deepEqual(
          state.calls
            .filter((call) => call.path.endsWith("/sendMessage"))
            .map((call) => call.body.reply_parameters.message_id),
          [2]
        );
      });

      it("tracks imported messages and notices, including repeats while the file is in trash", async () => {
        const env = { ...makeEnv(), TG_WEBHOOK_SECRET: "webhook-secret" };
        const imported = async (messageId) => {
          const response = await send(env, "/telegram/webhook", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Telegram-Bot-Api-Secret-Token": "webhook-secret",
            },
            body: JSON.stringify({
              channel_post: {
                message_id: messageId,
                chat: { id: -100123 },
                document: {
                  file_id: "imported",
                  file_name: "imported.txt",
                  file_size: 4,
                },
              },
            }),
          });
          assert.equal(response.status, 200);
          return (await response.json()).data.key;
        };
        const key = await imported(11);
        await imported(11);
        assert.equal(
          (await stats()).calls.filter((call) =>
            call.path.endsWith("/sendMessage")
          ).length,
          1
        );
        const adapter = new api.TGAdapter(env, "oh_file_url");
        await adapter.moveToTrash(key);
        await imported(12);
        assert.equal(
          (await env.oh_file_url.getWithMetadata(key)).metadata,
          null
        );
        assert.deepEqual(
          (await env.oh_file_url.getWithMetadata(`trash:${key}`)).metadata
            .telegramMessages,
          [
            { chatId: -100123, messageId: 11 },
            { chatId: -100123, messageId: 1001 },
            { chatId: -100123, messageId: 12 },
            { chatId: -100123, messageId: 1002 },
          ]
        );
        assert.deepEqual(await adapter.delete(`trash:${key}`), {
          isDeleted: true,
        });
        assert.deepEqual((await stats()).deleted, [
          "-100123:11",
          "-100123:1001",
          "-100123:12",
          "-100123:1002",
        ]);
      });
    }
  );
});
