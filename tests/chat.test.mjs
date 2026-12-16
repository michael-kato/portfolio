import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import worker from '../chat.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeSseStream(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    }
  });
}

function createMockEnv({ aiRun, careerOverview = 'Worked at Meta, Apple, and Sledgehammer.' } = {}) {
  const d1Calls = [];
  const env = {
    PORTFOLIO_KV: {
      async get(key) {
        return key === 'CAREER_OVERVIEW' ? careerOverview : null;
      }
    },
    DB: {
      prepare(sql) {
        return {
          bind(...params) {
            return {
              async run() {
                d1Calls.push({ sql, params });
                return { success: true };
              }
            };
          }
        };
      }
    },
    AI: {
      run: aiRun
    },
    EMAIL_API_KEY: 'test-resend-key',
    NOTIFICATION_EMAIL: 'contact@michaelkato.work'
  };

  return { env, d1Calls };
}

function createMockCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(Promise.resolve(promise));
    },
    async flush() {
      await Promise.all(pending);
    }
  };
}

function makeChatRequest({ prompt = 'Tell me about Michael', accept = 'text/event-stream, application/json' } = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'cf-connecting-ip': '203.0.113.10'
  });
  if (accept !== null) {
    headers.set('Accept', accept);
  }
  return new Request('https://portfolio-chat.mkato.workers.dev', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt,
      timestamp: '2026-12-16T12:00:00.000Z',
      userAgent: 'TestAgent/1.0',
      language: 'en-US',
      timezone: 'America/Los_Angeles',
      screenRes: '1440x900',
      deviceMemory: 8,
      cores: 8
    })
  });
}

describe('chat.js Worker SSE streaming and compatibility', () => {
  it('tees the Workers AI stream to the client immediately and logs the full reply to D1 and Resend in ctx.waitUntil', async () => {
    const rawChunks = [
      'data: {"response":"Michael built "}\n\n',
      'data: {"response":"pipeline ',
      'tools at Meta"}\n\n',
      'data: {"response":" and Apple."}\n\n',
      'data: [DONE]\n\n'
    ];

    const aiCalls = [];
    const { env, d1Calls } = createMockEnv({
      async aiRun(model, params) {
        aiCalls.push({ model, params });
        return makeSseStream(rawChunks);
      }
    });

    const resendRequests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      resendRequests.push({ url, init, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
    };

    try {
      const ctx = createMockCtx();
      const response = await worker.fetch(makeChatRequest({ prompt: 'Pipeline experience?' }), env, ctx);

      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Type'), 'text/event-stream');
      assert.equal(response.headers.get('Cache-Control'), 'no-cache');
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');

      assert.equal(aiCalls.length, 1);
      assert.equal(aiCalls[0].model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
      assert.equal(aiCalls[0].params.stream, true);
      assert.equal(aiCalls[0].params.temperature, 0.3);
      assert.equal(aiCalls[0].params.max_tokens, 700);

      // Client receives the exact raw SSE chunks
      const clientText = await response.text();
      assert.equal(clientText, rawChunks.join(''));

      // Background logging finishes via ctx.waitUntil
      await ctx.flush();

      assert.equal(d1Calls.length, 1);
      assert.equal(d1Calls[0].sql, 'INSERT INTO chat_logs (prompt, reply, model) VALUES (?, ?, ?)');
      assert.deepEqual(d1Calls[0].params, [
        'Pipeline experience?',
        'Michael built pipeline tools at Meta and Apple.',
        '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
      ]);

      assert.equal(resendRequests.length, 1);
      assert.equal(resendRequests[0].url, 'https://api.resend.com/emails');
      assert.equal(resendRequests[0].body.to, 'contact@michaelkato.work');
      assert.match(resendRequests[0].body.subject, /^Portfolio Activity \[Session: [0-9a-f]{16}\]$/);
      assert.ok(
        resendRequests[0].body.html.includes('Michael built pipeline tools at Meta and Apple.'),
        'Resend email should include assembled reply'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('does not write to D1 or send Resend notification when logStream finishes empty', async () => {
    const { env, d1Calls } = createMockEnv({
      async aiRun() {
        return makeSseStream(['data: {"response":"   "}\n\ndata: [DONE]\n\n']);
      }
    });

    const resendRequests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      resendRequests.push({ url, init });
      return new Response('{}', { status: 200 });
    };

    try {
      const ctx = createMockCtx();
      const response = await worker.fetch(makeChatRequest(), env, ctx);
      assert.equal(response.status, 200);
      await response.text();
      await ctx.flush();

      assert.equal(d1Calls.length, 0);
      assert.equal(resendRequests.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('falls back from llama-3.3-70b-instruct-fp8-fast to llama-4-scout-17b-16e-instruct when primary model throws', async () => {
    const triedModels = [];
    const { env, d1Calls } = createMockEnv({
      async aiRun(model, params) {
        triedModels.push({ model, stream: params.stream });
        if (model === '@cf/meta/llama-3.3-70b-instruct-fp8-fast') {
          throw new Error('Primary model overloaded');
        }
        return makeSseStream([
          'data: {"response":"Fallback "}\n\n',
          'data: {"response":"stream reply"}\n\n',
          'data: [DONE]\n\n'
        ]);
      }
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('{}', { status: 200 });

    try {
      const ctx = createMockCtx();
      const response = await worker.fetch(makeChatRequest({ prompt: 'Fallback test' }), env, ctx);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Type'), 'text/event-stream');

      const body = await response.text();
      assert.ok(body.includes('"Fallback "'));
      assert.ok(body.includes('"stream reply"'));

      await ctx.flush();

      assert.deepEqual(triedModels, [
        { model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', stream: true },
        { model: '@cf/meta/llama-4-scout-17b-16e-instruct', stream: true }
      ]);
      assert.equal(d1Calls.length, 1);
      assert.deepEqual(d1Calls[0].params, [
        'Fallback test',
        'Fallback stream reply',
        '@cf/meta/llama-4-scout-17b-16e-instruct'
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns HTTP 200 JSON { reply, modelUsed } for Accept: application/json callers', async () => {
    const aiCalls = [];
    const { env, d1Calls } = createMockEnv({
      async aiRun(model, params) {
        aiCalls.push({ model, params });
        return { response: '  Michael led pipeline automation at Meta.  ' };
      }
    });

    const resendRequests = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      resendRequests.push({ url, body: JSON.parse(init.body) });
      return new Response('{}', { status: 200 });
    };

    try {
      const ctx = createMockCtx();
      const response = await worker.fetch(
        makeChatRequest({ prompt: 'JSON caller', accept: 'application/json' }),
        env,
        ctx
      );

      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Type'), 'application/json');
      assert.equal(aiCalls.length, 1);
      assert.equal(aiCalls[0].params.stream, undefined);

      const json = await response.json();
      assert.deepEqual(json, {
        reply: 'Michael led pipeline automation at Meta.',
        modelUsed: '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
      });

      await ctx.flush();
      assert.equal(d1Calls.length, 1);
      assert.equal(resendRequests.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/* ===== Lightweight DOM harness for testing index.js handleSend ===== */
class MockElement {
  constructor(tagName, id = '') {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.className = '';
    this._textContent = '';
    this._innerHTML = '';
    this.value = '';
    this.disabled = false;
    this.focused = false;
    this.scrollTop = 0;
    this.scrollHeight = 100;
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.classList = {
      _set: new Set(),
      toggle(cls, force) {
        if (force === undefined) {
          if (this._set.has(cls)) { this._set.delete(cls); return false; }
          this._set.add(cls); return true;
        }
        if (force) this._set.add(cls);
        else this._set.delete(cls);
        return force;
      },
      contains(cls) { return this._set.has(cls); },
      add(cls) { this._set.add(cls); }
    };
  }

  get textContent() {
    return this._textContent;
  }

  set textContent(val) {
    this._textContent = String(val ?? '');
    this._innerHTML = this._textContent
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
    this.onMutate?.('textContent', this._textContent);
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val) {
    this._innerHTML = String(val ?? '');
    this._textContent = this._innerHTML.replace(/<[^>]+>/g, '');
    this.onMutate?.('innerHTML', this._innerHTML);
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    this.scrollHeight += 40;
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx !== -1) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  removeAttribute(name) {
    if (name === 'id') this.id = '';
    this.attributes.delete(name);
  }

  setAttribute(name, value) {
    if (name === 'id') this.id = value;
    this.attributes.set(name, String(value));
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  async dispatch(type, event = {}) {
    const fns = this.listeners.get(type) || [];
    for (const fn of fns) {
      await fn(event);
    }
  }

  focus() {
    this.focused = true;
  }
}

function loadClientChatHarness({ fetchImpl, markedParse }) {
  const toggle = new MockElement('button', 'chat-toggle');
  const chatWindow = new MockElement('div', 'chat-window');
  const close = new MockElement('button', 'close-chat');
  const send = new MockElement('button', 'send-chat');
  const input = new MockElement('input', 'chat-input');
  const messages = new MockElement('div', 'chat-messages');

  const byId = new Map([
    ['chat-toggle', toggle],
    ['chat-window', chatWindow],
    ['close-chat', close],
    ['send-chat', send],
    ['chat-input', input],
    ['chat-messages', messages]
  ]);

  let domReadyCb = null;

  const document = {
    body: new MockElement('body'),
    title: '',
    addEventListener(type, fn) {
      if (type === 'DOMContentLoaded') domReadyCb = fn;
    },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      return messages.children.find(c => c.id === id) || null;
    },
    createElement(tag) {
      return new MockElement(tag);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };

  const sandbox = {
    document,
    window: {
      location: { pathname: '/' },
      screen: { width: 1440, height: 900 },
      artData: {}
    },
    navigator: {
      userAgent: 'TestBrowser/1.0',
      language: 'en-US',
      deviceMemory: 8,
      hardwareConcurrency: 8
    },
    fetch: fetchImpl,
    marked: markedParse ? { parse: markedParse } : undefined,
    TextDecoder,
    TextEncoder,
    ReadableStream,
    Headers,
    Response,
    Intl,
    Date,
    setTimeout,
    clearTimeout,
    console
  };

  const code = fs.readFileSync(path.join(REPO_ROOT, 'index.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'index.js' });
  domReadyCb();

  return { toggle, chatWindow, close, send, input, messages };
}

describe('index.js handleSend client streaming regression tests', () => {
  it('streams incremental SSE tokens, escapes raw HTML before final marked.parse, and re-enables #chat-input', async () => {
    const encoder = new TextEncoder();
    const observedRenders = [];
    let fetchRequestInit = null;

    let releaseSecondChunk;
    const secondChunkGate = new Promise(resolve => { releaseSecondChunk = resolve; });

    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(encoder.encode('data: {"response":"Hello **Michael**"}\n\n'));
        await secondChunkGate;
        controller.enqueue(encoder.encode('data: {"response":" <script>alert(1)</script>'));
        controller.enqueue(encoder.encode(' done!"}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    });

    const markedCalls = [];
    const harness = loadClientChatHarness({
      fetchImpl: async (url, init) => {
        fetchRequestInit = { url, init };
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        });
      },
      markedParse: (md) => {
        markedCalls.push(md);
        return `<p>${md.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`;
      }
    });

    harness.input.value = 'What did Michael build?';

    // Capture incremental updates on the bot bubble
    const origAppend = harness.messages.appendChild.bind(harness.messages);
    harness.messages.appendChild = (child) => {
      if (child.className.includes('bot-message')) {
        child.onMutate = (prop, val) => observedRenders.push({ prop, val });
      }
      return origAppend(child);
    };

    const sendPromise = harness.send.dispatch('click');

    // Wait briefly for first chunk to arrive while second chunk is still blocked
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.equal(harness.input.disabled, true, '#chat-input should stay disabled during streaming');
    assert.equal(fetchRequestInit.init.headers.Accept, 'text/event-stream, application/json');
    assert.ok(
      observedRenders.some(r => r.prop === 'textContent' && r.val === 'Hello **Michael**'),
      'First token should render incrementally before stream completes'
    );

    releaseSecondChunk();
    await sendPromise;

    // Verify raw HTML/script was escaped via textContent during streaming
    const streamedScriptRender = observedRenders.find(
      r => r.prop === 'textContent' && r.val.includes('<script>alert(1)</script>')
    );
    assert.ok(streamedScriptRender, 'Incremental streaming should use textContent to prevent script execution');

    // Verify final render used marked.parse
    const botBubble = harness.messages.children[harness.messages.children.length - 1];
    assert.equal(botBubble.id, '');
    assert.ok(botBubble.innerHTML.includes('<strong>Michael</strong>'));
    assert.equal(markedCalls.at(-1), 'Hello **Michael** <script>alert(1)</script> done!');
    assert.equal(harness.input.disabled, false, '#chat-input must be re-enabled on completion');
    assert.equal(harness.input.focused, true);
    assert.equal(harness.messages.scrollTop, harness.messages.scrollHeight);
  });

  it('retains the application/json response rendering path', async () => {
    const harness = loadClientChatHarness({
      fetchImpl: async () => new Response(
        JSON.stringify({ reply: 'JSON **reply**', modelUsed: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
      markedParse: (md) => `<p>${md.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`
    });

    harness.input.value = 'Test JSON';
    await harness.send.dispatch('click');

    const botBubble = harness.messages.children[harness.messages.children.length - 1];
    assert.equal(botBubble.innerHTML, '<p>JSON <strong>reply</strong></p>');
    assert.equal(harness.input.disabled, false);
  });

  it('re-enables #chat-input and displays escaped error on network failure', async () => {
    const harness = loadClientChatHarness({
      fetchImpl: async () => {
        throw new Error('Network down <img onerror=alert(1)>');
      },
      markedParse: (md) => `<p>${md}</p>`
    });

    harness.input.value = 'Will this fail?';
    await harness.send.dispatch('click');

    const errBubble = harness.messages.children[harness.messages.children.length - 1];
    assert.ok(errBubble.innerHTML.includes('<strong>Connection error:</strong>'));
    assert.ok(errBubble.innerHTML.includes('&lt;img onerror=alert(1)&gt;'));
    assert.equal(harness.input.disabled, false, '#chat-input must be re-enabled on network error');
    assert.equal(harness.input.focused, true);
  });
});
