import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import worker from '../chat.js';

const TOKEN_COUNT = 120; // Simulates a multi-sentence (~700-token) generation
const TOKEN_INTERVAL_MS = 5; // 120 * 5ms = ~600ms full-reply duration

function createTimedWorkersAiEnv() {
  const encoder = new TextEncoder();
  let finalTokenEmittedAt = null;

  const env = {
    PORTFOLIO_KV: {
      async get(key) {
        return key === 'CAREER_OVERVIEW' ? 'Career history at Meta, Apple, and Sledgehammer.' : null;
      }
    },
    DB: {
      prepare() {
        return {
          bind() {
            return { async run() { return { success: true }; } };
          }
        };
      }
    },
    AI: {
      async run(_model, params) {
        const tokens = Array.from({ length: TOKEN_COUNT }, (_, i) => (i === 0 ? 'Michael' : ` token${i}`));
        if (params.stream) {
          return new ReadableStream({
            async start(controller) {
              for (let i = 0; i < tokens.length; i++) {
                await new Promise(r => setTimeout(r, TOKEN_INTERVAL_MS));
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ response: tokens[i] })}\n\n`));
              }
              finalTokenEmittedAt = performance.now();
              controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              controller.close();
            }
          });
        }

        // Baseline buffered Workers AI call waits for all tokens before resolving
        let reply = '';
        for (const token of tokens) {
          await new Promise(r => setTimeout(r, TOKEN_INTERVAL_MS));
          reply += token;
        }
        finalTokenEmittedAt = performance.now();
        return { response: reply };
      }
    }
  };

  return { env, getFinalTokenEmittedAt: () => finalTokenEmittedAt };
}

function makeRequest(accept) {
  return new Request('https://portfolio-chat.mkato.workers.dev', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: accept },
    body: JSON.stringify({ prompt: 'Summarize career history' })
  });
}

async function runBenchmark() {
  const ctx = {
    pending: [],
    waitUntil(p) { this.pending.push(Promise.resolve(p)); }
  };

  // 1. Baseline: Buffered JSON (Accept: application/json)
  const baseline = createTimedWorkersAiEnv();
  const baselineStart = performance.now();
  const baselineRes = await worker.fetch(makeRequest('application/json'), baseline.env, ctx);
  const baselineData = await baselineRes.json();
  const baselineTtftMs = performance.now() - baselineStart;

  // 2. Post-fix: Direct SSE streaming (Accept: text/event-stream, application/json)
  const streaming = createTimedWorkersAiEnv();
  const streamStart = performance.now();
  const streamRes = await worker.fetch(makeRequest('text/event-stream, application/json'), streaming.env, ctx);
  const reader = streamRes.body.getReader();
  const decoder = new TextDecoder();

  let firstTokenRenderedAt = null;
  let assembled = '';
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const parsed = JSON.parse(payload);
      if (parsed.response) {
        if (firstTokenRenderedAt === null) {
          firstTokenRenderedAt = performance.now();
        }
        assembled += parsed.response;
      }
    }
  }

  const streamTotalMs = performance.now() - streamStart;
  const streamTtftMs = firstTokenRenderedAt - streamStart;
  const finalTokenEmittedAt = streaming.getFinalTokenEmittedAt();

  await Promise.all(ctx.pending);

  assert.equal(assembled.trim(), baselineData.reply.trim(), 'Streamed reply must match buffered reply');
  assert.ok(
    firstTokenRenderedAt < finalTokenEmittedAt,
    `Expected client to render first token (${firstTokenRenderedAt.toFixed(1)}ms) before Worker emitted final token (${finalTokenEmittedAt.toFixed(1)}ms)`
  );
  assert.ok(
    streamTtftMs < baselineTtftMs / 5,
    `Expected streaming TTFT (${streamTtftMs.toFixed(1)}ms) to be dramatically lower than baseline (${baselineTtftMs.toFixed(1)}ms)`
  );

  console.log('=== TTFT Benchmark Results (Mocked Workers AI Stream) ===');
  console.log(`Tokens simulated:                 ${TOKEN_COUNT} (${TOKEN_INTERVAL_MS}ms/token)`);
  console.log(`Baseline buffered JSON TTFT:      ${baselineTtftMs.toFixed(1)} ms`);
  console.log(`Post-fix SSE streaming TTFT:      ${streamTtftMs.toFixed(1)} ms`);
  console.log(`Post-fix SSE total stream time:   ${streamTotalMs.toFixed(1)} ms`);
  console.log(`First token ahead of final token: ${(finalTokenEmittedAt - firstTokenRenderedAt).toFixed(1)} ms`);
  console.log(`TTFT speedup:                     ${(baselineTtftMs / streamTtftMs).toFixed(1)}x`);
}

runBenchmark();
