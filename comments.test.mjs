import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './comments.js';

function createMockEnv(overrides = {}) {
  const insertedRows = [];
  return {
    insertedRows,
    TURNSTILE_SECRET: 'test-secret',
    TURNSTILE_HOSTNAMES: 'michaelkato.work',
    EMAIL_API_KEY: 're_test_key',
    NOTIFICATION_EMAIL: 'contact@michaelkato.work',
    DB: {
      prepare(sql) {
        return {
          bind(...params) {
            return {
              async run() {
                insertedRows.push({ sql, params });
                return { success: true };
              },
              async all() {
                return { results: [] };
              },
            };
          },
        };
      },
    },
    ...overrides,
  };
}

function createCommentRequest(body = {}) {
  return new Request('https://portfolio-comments.mkato.workers.dev/comments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.10',
    },
    body: JSON.stringify({
      slug: 'test-post',
      author: 'Reader',
      text: 'Great post!',
      turnstileToken: 'valid-token',
      ...body,
    }),
  });
}

function createMockCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(Promise.resolve(promise));
    },
  };
}

test('POST /comments returns HTTP 200 before a 500ms Resend request completes and schedules it with ctx.waitUntil', async (t) => {
  const originalFetch = globalThis.fetch;
  let resendStarted = false;
  let resendFinished = false;
  let resendOptions = null;

  globalThis.fetch = async (url, options) => {
    if (String(url).includes('turnstile')) {
      return Response.json({
        success: true,
        action: 'comment',
        hostname: 'michaelkato.work',
      });
    }
    if (String(url) === 'https://api.resend.com/emails') {
      resendStarted = true;
      resendOptions = options;
      await new Promise((resolve) => setTimeout(resolve, 500));
      resendFinished = true;
      return Response.json({ id: 'email_123' }, { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = createMockEnv();
  const ctx = createMockCtx();

  const start = performance.now();
  const response = await worker.fetch(createCommentRequest(), env, ctx);
  const elapsedMs = performance.now() - start;

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(env.insertedRows.length, 1);
  assert.equal(resendStarted, true, 'Resend request should have been initiated');
  assert.equal(resendFinished, false, 'POST /comments should return before the 500ms Resend call completes');
  assert.ok(elapsedMs < 200, `Expected POST /comments to return in <200ms, took ${elapsedMs.toFixed(1)}ms`);
  assert.equal(ctx.pending.length, 1, 'Notification promise should be registered via ctx.waitUntil');
  assert.ok(resendOptions?.signal instanceof AbortSignal, 'Resend fetch should receive an AbortSignal timeout');

  await Promise.all(ctx.pending);
  assert.equal(resendFinished, true, 'Background Resend request should complete when ctx.waitUntil settles');
});

test('POST /comments returns HTTP 200 and logs error when Resend throws a network error', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const errors = [];

  console.error = (...args) => errors.push(args);
  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile')) {
      return Response.json({
        success: true,
        action: 'comment',
        hostname: 'michaelkato.work',
      });
    }
    if (String(url) === 'https://api.resend.com/emails') {
      throw new TypeError('fetch failed');
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  });

  const env = createMockEnv();
  const ctx = createMockCtx();

  const response = await worker.fetch(createCommentRequest(), env, ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(ctx.pending.length, 1);

  await assert.doesNotReject(() => Promise.all(ctx.pending));
  assert.ok(errors.length >= 1, 'Network failure should be logged with console.error');
});

test('POST /comments returns HTTP 200 and logs error when Resend times out', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const errors = [];

  console.error = (...args) => errors.push(args);
  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile')) {
      return Response.json({
        success: true,
        action: 'comment',
        hostname: 'michaelkato.work',
      });
    }
    if (String(url) === 'https://api.resend.com/emails') {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  });

  const env = createMockEnv();
  const ctx = createMockCtx();

  const response = await worker.fetch(createCommentRequest(), env, ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(ctx.pending.length, 1);

  await assert.doesNotReject(() => Promise.all(ctx.pending));
  assert.ok(errors.length >= 1, 'Timeout failure should be logged with console.error');
});

test('sendNotification warns and skips fetch when EMAIL_API_KEY or NOTIFICATION_EMAIL is missing', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const warnings = [];
  let fetchCalled = false;

  console.warn = (...args) => warnings.push(args);
  globalThis.fetch = async () => {
    fetchCalled = true;
    return Response.json({ id: 'unexpected' });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  });

  await worker.sendNotification({ EMAIL_API_KEY: '', NOTIFICATION_EMAIL: 'a@example.com' }, { slug: 's', author: 'a', text: 't', sessionHash: 'h' });
  await worker.sendNotification({ EMAIL_API_KEY: 'key', NOTIFICATION_EMAIL: '' }, { slug: 's', author: 'a', text: 't', sessionHash: 'h' });

  assert.equal(fetchCalled, false, 'Resend fetch should not be called when email config is incomplete');
  assert.equal(warnings.length, 2, 'Missing config should log a warning each time');
});

test('POST /comments succeeds without throwing when ctx is omitted', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile')) {
      return Response.json({
        success: true,
        action: 'comment',
        hostname: 'michaelkato.work',
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = createMockEnv();
  const response = await worker.fetch(createCommentRequest(), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(env.insertedRows.length, 1);
});

test('POST /comments preserves 400, 403, and 500 error responses', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile')) {
      return Response.json({ success: false });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const env = createMockEnv();
  const ctx = createMockCtx();

  const badReq = await worker.fetch(createCommentRequest({ slug: '', text: '' }), env, ctx);
  assert.equal(badReq.status, 400);

  const forbiddenReq = await worker.fetch(createCommentRequest(), env, ctx);
  assert.equal(forbiddenReq.status, 403);

  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile')) {
      return Response.json({
        success: true,
        action: 'comment',
        hostname: 'michaelkato.work',
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  const dbErrorEnv = createMockEnv({
    DB: {
      prepare() {
        return {
          bind() {
            return {
              async run() {
                throw new Error('D1 write failed');
              },
            };
          },
        };
      },
    },
  });
  const dbErrRes = await worker.fetch(createCommentRequest(), dbErrorEnv, ctx);
  assert.equal(dbErrRes.status, 500);
});
