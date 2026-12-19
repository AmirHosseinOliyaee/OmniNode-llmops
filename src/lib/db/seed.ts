'use client';

import {
  toApiKeyId,
  toModelId,
  toPolicyId,
  toProviderId,
  toSpanId,
  toTraceId,
} from '@/types/common';
import type { ModelId, PolicyId, ProviderId } from '@/types/common';
import type {
  ApiKeyCredential,
  LatencyHeatmapCell,
  LLMModelSpec,
  ProviderVendor,
  TokenBurnPoint,
} from '@/types/fleet';
import type {
  FallbackRouteNode,
  FallbackRouteRole,
  FallbackRoutingPolicy,
  TriggerConditionType,
} from '@/types/routing';
import type {
  AgentExecutionTrace,
  SpanKind,
  SpanOutcome,
  TraceOverallStatus,
  TraceSpan,
} from '@/types/traces';
import { getDatabase } from './dexie';

const MINUTE_MS = 60_000;

const VENDORS: readonly ProviderVendor[] = [
  'deepseek',
  'openai',
  'anthropic',
  'google',
  'groq',
];

/** Canonical provider tenant id per vendor. */
export const PROVIDER_ID_BY_VENDOR: Readonly<Record<ProviderVendor, ProviderId>> = {
  deepseek: toProviderId('provider-deepseek'),
  openai: toProviderId('provider-openai'),
  anthropic: toProviderId('provider-anthropic'),
  google: toProviderId('provider-google'),
  groq: toProviderId('provider-groq'),
};

/** Resolves the vendor that owns a provider tenant id. */
export function vendorForProviderId(providerId: ProviderId): ProviderVendor {
  const match = VENDORS.find((vendor) => PROVIDER_ID_BY_VENDOR[vendor] === providerId);
  return match ?? 'deepseek';
}

export const SEEDED_MODELS: readonly LLMModelSpec[] = [
  {
    id: toModelId('deepseek-v4.1-flash'),
    providerId: PROVIDER_ID_BY_VENDOR.deepseek,
    vendor: 'deepseek',
    displayName: 'DeepSeek V4.1 Flash',
    inputCostPerMillion: 0.14,
    outputCostPerMillion: 0.28,
    maxContextTokens: 128_000,
    defaultRpmLimit: 3_000,
    defaultTpmLimit: 6_000_000,
  },
  {
    id: toModelId('gpt-4o'),
    providerId: PROVIDER_ID_BY_VENDOR.openai,
    vendor: 'openai',
    displayName: 'GPT-4o',
    inputCostPerMillion: 2.5,
    outputCostPerMillion: 10,
    maxContextTokens: 128_000,
    defaultRpmLimit: 1_500,
    defaultTpmLimit: 3_000_000,
  },
  {
    id: toModelId('claude-3-7-sonnet'),
    providerId: PROVIDER_ID_BY_VENDOR.anthropic,
    vendor: 'anthropic',
    displayName: 'Claude 3.7 Sonnet',
    inputCostPerMillion: 3,
    outputCostPerMillion: 15,
    maxContextTokens: 200_000,
    defaultRpmLimit: 1_000,
    defaultTpmLimit: 1_200_000,
  },
  {
    id: toModelId('gemini-2.5-pro'),
    providerId: PROVIDER_ID_BY_VENDOR.google,
    vendor: 'google',
    displayName: 'Gemini 2.5 Pro',
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 10,
    maxContextTokens: 1_048_576,
    defaultRpmLimit: 800,
    defaultTpmLimit: 4_000_000,
  },
  {
    id: toModelId('llama-3.3-70b-groq'),
    providerId: PROVIDER_ID_BY_VENDOR.groq,
    vendor: 'groq',
    displayName: 'Llama 3.3 70B (Groq)',
    inputCostPerMillion: 0.59,
    outputCostPerMillion: 0.79,
    maxContextTokens: 131_072,
    defaultRpmLimit: 4_000,
    defaultTpmLimit: 8_000_000,
  },
];

const MODEL_BY_ID: ReadonlyMap<ModelId, LLMModelSpec> = new Map(
  SEEDED_MODELS.map((model) => [model.id, model] as const),
);

const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const costForTokens = (modelId: ModelId, promptTokens: number, completionTokens: number): number => {
  const model = MODEL_BY_ID.get(modelId);
  if (model === undefined) {
    return 0;
  }
  return roundTo(
    (promptTokens / 1_000_000) * model.inputCostPerMillion +
      (completionTokens / 1_000_000) * model.outputCostPerMillion,
    6,
  );
};

/* -------------------------------------------------------------------------- */
/* Latency heatmap                                                            */
/* -------------------------------------------------------------------------- */

interface HeatmapVendorProfile {
  readonly vendor: ProviderVendor;
  readonly baseP50Ms: number;
  readonly baseP95Ms: number;
  readonly baseP99Ms: number;
  readonly peakVolume: number;
}

const HEATMAP_PROFILES: readonly HeatmapVendorProfile[] = [
  { vendor: 'deepseek', baseP50Ms: 178, baseP95Ms: 312, baseP99Ms: 428, peakVolume: 5_400 },
  { vendor: 'openai', baseP50Ms: 418, baseP95Ms: 762, baseP99Ms: 1_142, peakVolume: 3_900 },
  { vendor: 'anthropic', baseP50Ms: 506, baseP95Ms: 918, baseP99Ms: 1_364, peakVolume: 2_700 },
  { vendor: 'google', baseP50Ms: 372, baseP95Ms: 664, baseP99Ms: 1_018, peakVolume: 2_150 },
  { vendor: 'groq', baseP50Ms: 92, baseP95Ms: 158, baseP99Ms: 236, peakVolume: 6_200 },
];

/**
 * Builds the 24h x 5 vendor latency matrix.
 *
 * Fully deterministic: values derive from a fixed per-vendor profile plus a
 * peak-hour (14:00-20:00) load curve, so the same matrix is produced on every
 * reset. DeepSeek and Groq keep their characteristic low P50/P95 profile while
 * every vendor degrades during peak traffic.
 */
export function generateInitialLatencyHeatmap(): readonly LatencyHeatmapCell[] {
  const cells: LatencyHeatmapCell[] = [];

  HEATMAP_PROFILES.forEach((profile, vendorIndex) => {
    for (let hour = 0; hour < 24; hour += 1) {
      const isPeakHour = hour >= 14 && hour <= 20;
      const peakFactor = isPeakHour ? Math.sin(((hour - 13) / 8) * Math.PI) : 0;
      const nightFactor = hour >= 2 && hour <= 5 ? 0.62 : 1;
      const jitter = ((hour * 37 + vendorIndex * 53) % 41) - 20;
      const latencyMultiplier = (1 + peakFactor * 0.42) * nightFactor;

      cells.push({
        providerVendor: profile.vendor,
        hourBucket: hour,
        p50Ms: Math.round(profile.baseP50Ms * latencyMultiplier + jitter),
        p95Ms: Math.round(profile.baseP95Ms * latencyMultiplier + jitter * 1.8),
        p99Ms: Math.round(profile.baseP99Ms * latencyMultiplier + jitter * 2.4),
        requestVolume: Math.max(
          1,
          Math.round(profile.peakVolume * (0.28 + peakFactor * 0.72) + (jitter + 20) * 3),
        ),
      });
    }
  });

  return cells;
}

/* -------------------------------------------------------------------------- */
/* API keys                                                                   */
/* -------------------------------------------------------------------------- */

interface ApiKeySeed {
  readonly id: string;
  readonly providerId: ProviderId;
  readonly label: string;
  readonly maskedKey: string;
  readonly status: ApiKeyCredential['status'];
  readonly rpmCurrent: number;
  readonly rpmLimit: number;
  readonly tpmCurrent: number;
  readonly tpmLimit: number;
  readonly monthlySpendUsd: number;
  readonly monthlyBudgetCapUsd: number;
  readonly lastUsedMsAgo: number;
}

const API_KEY_SEEDS: readonly ApiKeySeed[] = [
  {
    id: 'key-deepseek-prod-eu-west-primary',
    providerId: PROVIDER_ID_BY_VENDOR.deepseek,
    label: 'prod-eu-west-primary',
    maskedKey: 'sk-ds-4f7a91c2...9f4a',
    status: 'NOMINAL',
    rpmCurrent: 1_842,
    rpmLimit: 3_000,
    tpmCurrent: 3_420_000,
    tpmLimit: 6_000_000,
    monthlySpendUsd: 412.62,
    monthlyBudgetCapUsd: 1_200,
    lastUsedMsAgo: 8_000,
  },
  {
    id: 'key-openai-prod-us-east-realtime',
    providerId: PROVIDER_ID_BY_VENDOR.openai,
    label: 'prod-us-east-realtime',
    maskedKey: 'sk-proj-81b3de07...E7b2',
    status: 'THROTTLED',
    rpmCurrent: 1_412,
    rpmLimit: 1_500,
    tpmCurrent: 2_780_000,
    tpmLimit: 3_000_000,
    monthlySpendUsd: 2_846.18,
    monthlyBudgetCapUsd: 4_000,
    lastUsedMsAgo: 2_500,
  },
  {
    id: 'key-anthropic-staging-agent-swarm',
    providerId: PROVIDER_ID_BY_VENDOR.anthropic,
    label: 'staging-agent-swarm',
    maskedKey: 'sk-ant-2c94f6ad...4c1d',
    status: 'NOMINAL',
    rpmCurrent: 318,
    rpmLimit: 1_000,
    tpmCurrent: 402_000,
    tpmLimit: 1_200_000,
    monthlySpendUsd: 684.03,
    monthlyBudgetCapUsd: 1_500,
    lastUsedMsAgo: 41_000,
  },
  {
    id: 'key-google-prod-ap-south-batch',
    providerId: PROVIDER_ID_BY_VENDOR.google,
    label: 'prod-ap-south-batch',
    maskedKey: 'AIza-7d1e5b93...8Kq2',
    status: 'NOMINAL',
    rpmCurrent: 214,
    rpmLimit: 800,
    tpmCurrent: 1_180_000,
    tpmLimit: 4_000_000,
    monthlySpendUsd: 259.77,
    monthlyBudgetCapUsd: 900,
    lastUsedMsAgo: 126_000,
  },
  {
    id: 'key-groq-prod-us-west-realtime',
    providerId: PROVIDER_ID_BY_VENDOR.groq,
    label: 'prod-us-west-realtime',
    maskedKey: 'gsk-93ab60cf...3mZ7',
    status: 'NOMINAL',
    rpmCurrent: 2_910,
    rpmLimit: 4_000,
    tpmCurrent: 6_240_000,
    tpmLimit: 8_000_000,
    monthlySpendUsd: 96.44,
    monthlyBudgetCapUsd: 400,
    lastUsedMsAgo: 1_200,
  },
  {
    id: 'key-openai-nightly-eval-harness',
    providerId: PROVIDER_ID_BY_VENDOR.openai,
    label: 'nightly-eval-harness',
    maskedKey: 'sk-proj-5e02c7f1...aB19',
    status: 'NOMINAL',
    rpmCurrent: 118,
    rpmLimit: 1_500,
    tpmCurrent: 246_000,
    tpmLimit: 3_000_000,
    monthlySpendUsd: 128.35,
    monthlyBudgetCapUsd: 600,
    lastUsedMsAgo: 3_600_000,
  },
];

const createApiKeys = (now: number): readonly ApiKeyCredential[] =>
  API_KEY_SEEDS.map((seed) => ({
    id: toApiKeyId(seed.id),
    providerId: seed.providerId,
    label: seed.label,
    maskedKey: seed.maskedKey,
    status: seed.status,
    rpmCurrent: seed.rpmCurrent,
    rpmLimit: seed.rpmLimit,
    tpmCurrent: seed.tpmCurrent,
    tpmLimit: seed.tpmLimit,
    monthlySpendUsd: seed.monthlySpendUsd,
    monthlyBudgetCapUsd: seed.monthlyBudgetCapUsd,
    lastUsedAt: now - seed.lastUsedMsAgo,
  }));

/* -------------------------------------------------------------------------- */
/* Burn metrics                                                               */
/* -------------------------------------------------------------------------- */

export const BURN_TICK_INTERVAL_MS = MINUTE_MS;
export const SEEDED_BURN_TICK_COUNT = 60;

const TICK_LATENCY_P95: Readonly<Record<ProviderVendor, number>> = {
  deepseek: 336,
  openai: 812,
  anthropic: 964,
  google: 706,
  groq: 182,
};

/** Small deterministic PRNG (mulberry32) so seeded charts never reshuffle. */
const createSeededRandom = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const DEEPSEEK_FLASH_ID = toModelId('deepseek-v4.1-flash');

/**
 * Produces 60 one-minute burn samples covering the last hour.
 *
 * Samples rotate across all seeded models so every chart series is populated on
 * first paint; two ticks per hour simulate a rate-limit failover onto DeepSeek
 * V4.1 Flash.
 */
export function generateBurnMetrics(now: number): readonly TokenBurnPoint[] {
  const random = createSeededRandom(0x0_5eed_1a);
  const startTimestamp = now - (SEEDED_BURN_TICK_COUNT - 1) * BURN_TICK_INTERVAL_MS;
  const points: TokenBurnPoint[] = [];

  for (let index = 0; index < SEEDED_BURN_TICK_COUNT; index += 1) {
    const isFailover = index % 29 === 12;
    const rotatedModel = SEEDED_MODELS[index % SEEDED_MODELS.length];
    const model = isFailover ? SEEDED_MODELS[0] : rotatedModel;
    const promptTokens = Math.round(2_600 + random() * 9_400);
    const completionTokens = Math.round(420 + random() * 2_450);
    const latencyJitter = Math.round((random() - 0.4) * 90);

    points.push({
      timestamp: startTimestamp + index * BURN_TICK_INTERVAL_MS,
      providerVendor: model.vendor,
      modelId: model.id,
      promptTokens,
      completionTokens,
      costUsd: costForTokens(model.id, promptTokens, completionTokens),
      p95LatencyMs: Math.max(48, TICK_LATENCY_P95[model.vendor] + latencyJitter),
      errorCount: isFailover ? 1 + Math.round(random()) : 0,
      failoverTriggered: isFailover,
    });
  }

  return points;
}

/* -------------------------------------------------------------------------- */
/* Agent execution traces                                                     */
/* -------------------------------------------------------------------------- */

interface SpanDraft {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly kind: SpanKind;
  readonly modelId?: ModelId;
  readonly offsetMs: number;
  readonly durationMs: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly outcome: SpanOutcome;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

interface TraceDraft {
  readonly id: string;
  readonly sessionName: string;
  readonly rootAgentName: string;
  readonly minutesAgo: number;
  readonly overallStatus: TraceOverallStatus;
  readonly spans: readonly SpanDraft[];
}

const buildTrace = (draft: TraceDraft, now: number): AgentExecutionTrace => {
  const traceId = toTraceId(draft.id);
  const startedAt = now - draft.minutesAgo * MINUTE_MS;

  const spans: readonly TraceSpan[] = draft.spans.map((span) => ({
    id: toSpanId(span.id),
    traceId,
    parentSpanId: span.parentId === null ? null : toSpanId(span.parentId),
    name: span.name,
    kind: span.kind,
    ...(span.modelId === undefined ? {} : { modelId: span.modelId }),
    startTimeMs: startedAt + span.offsetMs,
    durationMs: span.durationMs,
    promptTokens: span.promptTokens,
    completionTokens: span.completionTokens,
    costUsd:
      span.modelId === undefined
        ? 0
        : costForTokens(span.modelId, span.promptTokens, span.completionTokens),
    outcome: span.outcome,
    metadata: span.metadata,
  }));

  const totalDurationMs = spans.reduce(
    (longest, span) => Math.max(longest, span.startTimeMs - startedAt + span.durationMs),
    0,
  );
  const totalTokens = spans.reduce(
    (sum, span) => sum + span.promptTokens + span.completionTokens,
    0,
  );
  const totalCostUsd = roundTo(
    spans.reduce((sum, span) => sum + span.costUsd, 0),
    6,
  );

  return {
    id: traceId,
    sessionName: draft.sessionName,
    rootAgentName: draft.rootAgentName,
    startedAt,
    totalDurationMs,
    totalTokens,
    totalCostUsd,
    overallStatus: draft.overallStatus,
    fallbackCount: spans.filter((span) => span.kind === 'FALLBACK_SWITCH').length,
    spans,
  };
};

const GPT_4O = toModelId('gpt-4o');
const CLAUDE_SONNET = toModelId('claude-3-7-sonnet');
const GEMINI_PRO = toModelId('gemini-2.5-pro');
const GROQ_LLAMA = toModelId('llama-3.3-70b-groq');

const TRACE_DRAFTS: readonly TraceDraft[] = [
  {
    id: 'trace-pr-security-auditor-842',
    sessionName: 'Autonomous PR Security Auditor #842',
    rootAgentName: 'SentinelAuditor',
    minutesAgo: 7,
    overallStatus: 'SUCCESS',
    spans: [
      {
        id: 'span-842-planner',
        parentId: null,
        name: 'Plan review strategy',
        kind: 'AGENT_PLANNER',
        modelId: GPT_4O,
        offsetMs: 0,
        durationMs: 420,
        promptTokens: 1_480,
        completionTokens: 382,
        outcome: { status: 'SUCCESS', outputTokens: 382 },
        metadata: { promptPreview: 'Audit pull request #842 for auth bypass regressions', region: 'eu-west-1', planSteps: 4 },
      },
      {
        id: 'span-842-retrieval',
        parentId: 'span-842-planner',
        name: 'Fetch changed files & dependency graph',
        kind: 'RETRIEVAL',
        offsetMs: 380,
        durationMs: 264,
        promptTokens: 1_940,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'github.diff_index', files: 18, indexShard: 'repo-omninode-3' },
      },
      {
        id: 'span-842-llm-review',
        parentId: 'span-842-planner',
        name: 'Static review of auth middleware',
        kind: 'LLM_CALL',
        modelId: GPT_4O,
        offsetMs: 660,
        durationMs: 1_840,
        promptTokens: 4_210,
        completionTokens: 892,
        outcome: { status: 'SUCCESS', outputTokens: 892 },
        metadata: { httpStatus: 200, finishReason: 'stop', temperature: 0.1 },
      },
      {
        id: 'span-842-tool-semgrep',
        parentId: 'span-842-planner',
        name: 'Run semgrep rule pack',
        kind: 'TOOL_EXECUTION',
        offsetMs: 2_520,
        durationMs: 642,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'semgrep', findings: 3, ruleset: 'owasp-top-ten' },
      },
      {
        id: 'span-842-llm-summary',
        parentId: 'span-842-tool-semgrep',
        name: 'Summarize findings for reviewer',
        kind: 'LLM_CALL',
        modelId: CLAUDE_SONNET,
        offsetMs: 3_180,
        durationMs: 1_212,
        promptTokens: 3_120,
        completionTokens: 648,
        outcome: { status: 'SUCCESS', outputTokens: 648 },
        metadata: { httpStatus: 200, severity: 'medium', region: 'us-east-1' },
      },
    ],
  },
  {
    id: 'trace-nl2sql-warehouse-319',
    sessionName: 'NL-to-SQL Warehouse Agent #319',
    rootAgentName: 'QuerySmith',
    minutesAgo: 21,
    overallStatus: 'PARTIAL_RECOVERY',
    spans: [
      {
        id: 'span-319-planner',
        parentId: null,
        name: 'Decompose revenue question',
        kind: 'AGENT_PLANNER',
        modelId: GPT_4O,
        offsetMs: 0,
        durationMs: 386,
        promptTokens: 1_640,
        completionTokens: 418,
        outcome: { status: 'SUCCESS', outputTokens: 418 },
        metadata: { promptPreview: 'Which EU cohorts drove Q3 expansion revenue?', planSteps: 3 },
      },
      {
        id: 'span-319-retrieval',
        parentId: 'span-319-planner',
        name: 'Retrieve warehouse schema catalog',
        kind: 'RETRIEVAL',
        offsetMs: 380,
        durationMs: 312,
        promptTokens: 2_260,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'catalog.search', tablesMatched: 6, index: 'snowflake-prod' },
      },
      {
        id: 'span-319-rate-limited',
        parentId: 'span-319-planner',
        name: 'Draft SQL for cohort expansion',
        kind: 'LLM_CALL',
        modelId: GPT_4O,
        offsetMs: 700,
        durationMs: 1_900,
        promptTokens: 5_480,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'RATE_LIMIT_429',
          message: '429 rate limit exceeded for gpt-4o (retry-after: 2s)',
        },
        metadata: { httpStatus: 429, region: 'us-east-1', retryAfterMs: 2_000 },
      },
      {
        id: 'span-319-fallback',
        parentId: 'span-319-planner',
        name: 'Fallback -> DeepSeek V4.1 Flash',
        kind: 'FALLBACK_SWITCH',
        offsetMs: 2_620,
        durationMs: 42,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: {
          fromModel: 'gpt-4o',
          toModel: 'deepseek-v4.1-flash',
          reason: 'HTTP_429',
          policyId: 'policy-high-throughput-production',
        },
      },
      {
        id: 'span-319-recovered',
        parentId: 'span-319-planner',
        name: 'Draft SQL on fallback model',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 2_680,
        durationMs: 824,
        promptTokens: 5_480,
        completionTokens: 612,
        outcome: { status: 'SUCCESS', outputTokens: 612 },
        metadata: { httpStatus: 200, recovered: true, temperature: 0 },
      },
      {
        id: 'span-319-tool-sql',
        parentId: 'span-319-planner',
        name: 'Execute cohort query',
        kind: 'TOOL_EXECUTION',
        offsetMs: 3_520,
        durationMs: 1_184,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'warehouse.run_sql', rowCount: 4_821, warehouseMs: 940 },
      },
      {
        id: 'span-319-narrate',
        parentId: 'span-319-tool-sql',
        name: 'Narrate revenue drivers',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 4_740,
        durationMs: 562,
        promptTokens: 2_940,
        completionTokens: 384,
        outcome: { status: 'SUCCESS', outputTokens: 384 },
        metadata: { httpStatus: 200, citations: 3 },
      },
    ],
  },
  {
    id: 'trace-multimodal-rag-104',
    sessionName: 'Multi-Modal RAG Synthesizer #104',
    rootAgentName: 'VisionWeaver',
    minutesAgo: 46,
    overallStatus: 'PARTIAL_RECOVERY',
    spans: [
      {
        id: 'span-104-planner',
        parentId: null,
        name: 'Plan evidence synthesis',
        kind: 'AGENT_PLANNER',
        modelId: GEMINI_PRO,
        offsetMs: 0,
        durationMs: 452,
        promptTokens: 2_120,
        completionTokens: 506,
        outcome: { status: 'SUCCESS', outputTokens: 506 },
        metadata: { promptPreview: 'Summarize the attached compliance PDFs and diagrams', region: 'europe-west4' },
      },
      {
        id: 'span-104-retrieval',
        parentId: 'span-104-planner',
        name: 'Vector search across document shards',
        kind: 'RETRIEVAL',
        offsetMs: 450,
        durationMs: 724,
        promptTokens: 4_860,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'vector.search', documents: 24, embeddingModel: 'mpnet-768' },
      },
      {
        id: 'span-104-timeout',
        parentId: 'span-104-planner',
        name: 'Synthesize multimodal answer',
        kind: 'LLM_CALL',
        modelId: GEMINI_PRO,
        offsetMs: 1_180,
        durationMs: 2_400,
        promptTokens: 7_340,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'TIMEOUT_504',
          message: 'Upstream gateway timed out after 2400ms',
        },
        metadata: { httpStatus: 504, region: 'europe-west4', timeoutMs: 2_400 },
      },
      {
        id: 'span-104-fallback',
        parentId: 'span-104-planner',
        name: 'Fallback -> DeepSeek V4.1 Flash',
        kind: 'FALLBACK_SWITCH',
        offsetMs: 3_600,
        durationMs: 55,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: {
          fromModel: 'gemini-2.5-pro',
          toModel: 'deepseek-v4.1-flash',
          reason: 'TIMEOUT_504',
          policyId: 'policy-high-throughput-production',
        },
      },
      {
        id: 'span-104-recovered',
        parentId: 'span-104-planner',
        name: 'Re-synthesize on fallback model',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 3_670,
        durationMs: 1_452,
        promptTokens: 7_340,
        completionTokens: 1_104,
        outcome: { status: 'SUCCESS', outputTokens: 1_104 },
        metadata: { httpStatus: 200, recovered: true, truncated: true },
      },
      {
        id: 'span-104-citations',
        parentId: 'span-104-recovered',
        name: 'Extract citation anchors',
        kind: 'TOOL_EXECUTION',
        offsetMs: 5_140,
        durationMs: 382,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'citation.extract', anchors: 11, pages: 38 },
      },
    ],
  },
  {
    id: 'trace-escalation-triage-977',
    sessionName: 'Customer Escalation Triage Swarm #977',
    rootAgentName: 'TriageMarshal',
    minutesAgo: 82,
    overallStatus: 'SUCCESS',
    spans: [
      {
        id: 'span-977-planner',
        parentId: null,
        name: 'Classify escalation severity',
        kind: 'AGENT_PLANNER',
        modelId: CLAUDE_SONNET,
        offsetMs: 0,
        durationMs: 364,
        promptTokens: 1_320,
        completionTokens: 296,
        outcome: { status: 'SUCCESS', outputTokens: 296 },
        metadata: { promptPreview: 'Triage 42 stale enterprise escalations', severityModel: 'p0-p3' },
      },
      {
        id: 'span-977-llm-triage',
        parentId: 'span-977-planner',
        name: 'Draft remediation plan per ticket',
        kind: 'LLM_CALL',
        modelId: CLAUDE_SONNET,
        offsetMs: 360,
        durationMs: 1_706,
        promptTokens: 6_180,
        completionTokens: 1_242,
        outcome: { status: 'SUCCESS', outputTokens: 1_242 },
        metadata: { httpStatus: 200, tickets: 12, finishReason: 'stop' },
      },
      {
        id: 'span-977-tool-crm',
        parentId: 'span-977-planner',
        name: 'Sync ticket metadata to CRM',
        kind: 'TOOL_EXECUTION',
        offsetMs: 2_080,
        durationMs: 524,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'crm.upsert_tickets', updated: 12, region: 'us-east-1' },
      },
      {
        id: 'span-977-llm-brief',
        parentId: 'span-977-tool-crm',
        name: 'Generate on-call brief',
        kind: 'LLM_CALL',
        modelId: GROQ_LLAMA,
        offsetMs: 2_620,
        durationMs: 486,
        promptTokens: 2_460,
        completionTokens: 522,
        outcome: { status: 'SUCCESS', outputTokens: 522 },
        metadata: { httpStatus: 200, tokensPerSecond: 412 },
      },
    ],
  },
  {
    id: 'trace-postmortem-writer-512',
    sessionName: 'DevOps Incident Postmortem Writer #512',
    rootAgentName: 'AfterActionScribe',
    minutesAgo: 143,
    overallStatus: 'PARTIAL_RECOVERY',
    spans: [
      {
        id: 'span-512-planner',
        parentId: null,
        name: 'Plan postmortem outline',
        kind: 'AGENT_PLANNER',
        modelId: GROQ_LLAMA,
        offsetMs: 0,
        durationMs: 302,
        promptTokens: 1_180,
        completionTokens: 264,
        outcome: { status: 'SUCCESS', outputTokens: 264 },
        metadata: { promptPreview: 'Draft postmortem for INC-4412 checkout latency', incidentId: 'INC-4412' },
      },
      {
        id: 'span-512-retrieval',
        parentId: 'span-512-planner',
        name: 'Pull Loki logs & alert history',
        kind: 'RETRIEVAL',
        offsetMs: 300,
        durationMs: 546,
        promptTokens: 3_680,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'loki.query', streams: 5, windowMinutes: 90 },
      },
      {
        id: 'span-512-timeout',
        parentId: 'span-512-planner',
        name: 'Correlate root cause narrative',
        kind: 'LLM_CALL',
        modelId: GPT_4O,
        offsetMs: 860,
        durationMs: 2_200,
        promptTokens: 8_120,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'TIMEOUT_504',
          message: 'Request exceeded 2200ms gateway deadline',
        },
        metadata: { httpStatus: 504, region: 'us-east-1', deadlineMs: 2_200 },
      },
      {
        id: 'span-512-fallback',
        parentId: 'span-512-planner',
        name: 'Fallback -> DeepSeek V4.1 Flash',
        kind: 'FALLBACK_SWITCH',
        offsetMs: 3_080,
        durationMs: 36,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: {
          fromModel: 'gpt-4o',
          toModel: 'deepseek-v4.1-flash',
          reason: 'LATENCY_EXCEEDS_MS',
          policyId: 'policy-high-throughput-production',
        },
      },
      {
        id: 'span-512-recovered',
        parentId: 'span-512-planner',
        name: 'Rebuild root cause timeline',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 3_130,
        durationMs: 994,
        promptTokens: 8_120,
        completionTokens: 1_486,
        outcome: { status: 'SUCCESS', outputTokens: 1_486 },
        metadata: { httpStatus: 200, recovered: true, retries: 1 },
      },
      {
        id: 'span-512-llm-polish',
        parentId: 'span-512-recovered',
        name: 'Executive summary polish',
        kind: 'LLM_CALL',
        modelId: CLAUDE_SONNET,
        offsetMs: 4_140,
        durationMs: 1_320,
        promptTokens: 4_260,
        completionTokens: 786,
        outcome: { status: 'SUCCESS', outputTokens: 786 },
        metadata: { httpStatus: 200, tone: 'executive' },
      },
    ],
  },
  {
    id: 'trace-contract-compliance-228',
    sessionName: 'Contract Compliance Extractor #228',
    rootAgentName: 'ClauseReferee',
    minutesAgo: 197,
    overallStatus: 'SUCCESS',
    spans: [
      {
        id: 'span-228-planner',
        parentId: null,
        name: 'Plan clause extraction',
        kind: 'AGENT_PLANNER',
        modelId: GEMINI_PRO,
        offsetMs: 0,
        durationMs: 414,
        promptTokens: 1_540,
        completionTokens: 342,
        outcome: { status: 'SUCCESS', outputTokens: 342 },
        metadata: { promptPreview: 'Extract GDPR-relevant clauses from 14 vendor MSAs', jurisdiction: 'EU' },
      },
      {
        id: 'span-228-retrieval',
        parentId: 'span-228-planner',
        name: 'Retrieve clause embeddings',
        kind: 'RETRIEVAL',
        offsetMs: 410,
        durationMs: 886,
        promptTokens: 5_240,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'vector.search', contracts: 14, topK: 40 },
      },
      {
        id: 'span-228-llm-extract',
        parentId: 'span-228-planner',
        name: 'Extract & normalize clause set',
        kind: 'LLM_CALL',
        modelId: GEMINI_PRO,
        offsetMs: 1_300,
        durationMs: 2_104,
        promptTokens: 9_640,
        completionTokens: 1_820,
        outcome: { status: 'SUCCESS', outputTokens: 1_820 },
        metadata: { httpStatus: 200, clauses: 63, finishReason: 'stop' },
      },
      {
        id: 'span-228-tool-diff',
        parentId: 'span-228-planner',
        name: 'Diff against control template',
        kind: 'TOOL_EXECUTION',
        offsetMs: 3_440,
        durationMs: 704,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'clause.diff', deviations: 7, templateVersion: 'v12' },
      },
      {
        id: 'span-228-llm-report',
        parentId: 'span-228-tool-diff',
        name: 'Write compliance memo',
        kind: 'LLM_CALL',
        modelId: CLAUDE_SONNET,
        offsetMs: 4_160,
        durationMs: 982,
        promptTokens: 3_980,
        completionTokens: 664,
        outcome: { status: 'SUCCESS', outputTokens: 664 },
        metadata: { httpStatus: 200, riskLevel: 'medium' },
      },
    ],
  },
  {
    id: 'trace-cost-anomaly-661',
    sessionName: 'Infra Cost Anomaly Hunter #661',
    rootAgentName: 'SpendSleuth',
    minutesAgo: 268,
    overallStatus: 'FAILED',
    spans: [
      {
        id: 'span-661-planner',
        parentId: null,
        name: 'Plan anomaly sweep',
        kind: 'AGENT_PLANNER',
        modelId: GPT_4O,
        offsetMs: 0,
        durationMs: 352,
        promptTokens: 1_260,
        completionTokens: 288,
        outcome: { status: 'SUCCESS', outputTokens: 288 },
        metadata: { promptPreview: 'Find token spend anomalies across 5 vendors', scanWindow: '24h' },
      },
      {
        id: 'span-661-retrieval',
        parentId: 'span-661-planner',
        name: 'Pull billing exports',
        kind: 'RETRIEVAL',
        offsetMs: 350,
        durationMs: 628,
        promptTokens: 2_980,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'billing.export', vendors: 5, granularity: 'hourly' },
      },
      {
        id: 'span-661-rate-limited',
        parentId: 'span-661-planner',
        name: 'Analyze spend deltas',
        kind: 'LLM_CALL',
        modelId: GPT_4O,
        offsetMs: 990,
        durationMs: 2_400,
        promptTokens: 12_480,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'RATE_LIMIT_429',
          message: '429 rate limit exceeded for gpt-4o on tokens-per-minute quota',
        },
        metadata: { httpStatus: 429, region: 'us-east-1', tpmLimit: 3_000_000 },
      },
      {
        id: 'span-661-fallback',
        parentId: 'span-661-planner',
        name: 'Fallback -> DeepSeek V4.1 Flash',
        kind: 'FALLBACK_SWITCH',
        offsetMs: 3_400,
        durationMs: 40,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: {
          fromModel: 'gpt-4o',
          toModel: 'deepseek-v4.1-flash',
          reason: 'HTTP_429',
          policyId: 'policy-high-throughput-production',
        },
      },
      {
        id: 'span-661-overflow',
        parentId: 'span-661-planner',
        name: 'Analyze spend deltas on fallback',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 3_450,
        durationMs: 1_810,
        promptTokens: 142_000,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'CONTEXT_OVERFLOW',
          message: 'Batch payload exceeded 128k context window after double failover',
        },
        metadata: { httpStatus: 400, requestedTokens: 142_000, contextWindow: 128_000 },
      },
      {
        id: 'span-661-tool-abort',
        parentId: 'span-661-overflow',
        name: 'Abort analysis run',
        kind: 'TOOL_EXECUTION',
        offsetMs: 5_260,
        durationMs: 902,
        promptTokens: 0,
        completionTokens: 0,
        outcome: {
          status: 'ERROR',
          errorCode: 'TIMEOUT_504',
          message: 'Warehouse statement cancelled after upstream failure',
        },
        metadata: { toolName: 'warehouse.cancel', cancelled: true },
      },
    ],
  },
  {
    id: 'trace-voice-latency-probe-043',
    sessionName: 'Realtime Voice Agent Latency Probe #043',
    rootAgentName: 'EchoProbe',
    minutesAgo: 331,
    overallStatus: 'SUCCESS',
    spans: [
      {
        id: 'span-043-planner',
        parentId: null,
        name: 'Plan probe sequence',
        kind: 'AGENT_PLANNER',
        modelId: GROQ_LLAMA,
        offsetMs: 0,
        durationMs: 184,
        promptTokens: 940,
        completionTokens: 196,
        outcome: { status: 'SUCCESS', outputTokens: 196 },
        metadata: { promptPreview: 'Measure TTFB across voice regions', regions: 3 },
      },
      {
        id: 'span-043-llm-turn',
        parentId: 'span-043-planner',
        name: 'Stream first conversational turn',
        kind: 'LLM_CALL',
        modelId: GROQ_LLAMA,
        offsetMs: 180,
        durationMs: 246,
        promptTokens: 1_120,
        completionTokens: 218,
        outcome: { status: 'SUCCESS', outputTokens: 218 },
        metadata: { httpStatus: 200, ttfbMs: 84, tokensPerSecond: 640 },
      },
      {
        id: 'span-043-tool-probe',
        parentId: 'span-043-planner',
        name: 'Probe edge gateway latency',
        kind: 'TOOL_EXECUTION',
        offsetMs: 440,
        durationMs: 308,
        promptTokens: 0,
        completionTokens: 0,
        outcome: { status: 'SUCCESS' },
        metadata: { toolName: 'net.measure', region: 'us-west-2', ttfbMs: 41 },
      },
      {
        id: 'span-043-llm-verify',
        parentId: 'span-043-tool-probe',
        name: 'Verify transcript alignment',
        kind: 'LLM_CALL',
        modelId: DEEPSEEK_FLASH_ID,
        offsetMs: 770,
        durationMs: 522,
        promptTokens: 1_680,
        completionTokens: 246,
        outcome: { status: 'SUCCESS', outputTokens: 246 },
        metadata: { httpStatus: 200, driftMs: 12 },
      },
      {
        id: 'span-043-llm-critical',
        parentId: 'span-043-llm-verify',
        name: 'Escalate anomaly wording check',
        kind: 'LLM_CALL',
        modelId: CLAUDE_SONNET,
        offsetMs: 1_310,
        durationMs: 892,
        promptTokens: 1_460,
        completionTokens: 312,
        outcome: { status: 'SUCCESS', outputTokens: 312 },
        metadata: { httpStatus: 200, tone: 'neutral' },
      },
    ],
  },
];

/** Builds the seeded traces relative to `now`; sorted newest first. */
export function generateInitialTraces(now: number): readonly AgentExecutionTrace[] {
  return TRACE_DRAFTS.map((draft) => buildTrace(draft, now)).sort(
    (left, right) => right.startedAt - left.startedAt,
  );
}

/**
 * Creates a fresh PARTIAL_RECOVERY trace for the live simulation: a primary
 * model fails, traffic switches to the fallback, and the retry succeeds.
 */
export function createSimulatedFailoverTrace(
  startedAt: number,
  sequence: number,
): AgentExecutionTrace {
  const traceId = toTraceId(`trace-live-failover-${startedAt}-${sequence}`);
  const sessionLabel = (sequence * 7 + 101).toString().padStart(3, '0');
  const primaryModel = sequence % 2 === 0 ? GPT_4O : GEMINI_PRO;
  const promptTokens = 3_200 + (sequence % 5) * 640;
  const startedOffset = startedAt + (sequence % 3) * 1_000;

  const spans: readonly TraceSpan[] = [
    {
      id: toSpanId(`span-live-${sequence}-planner`),
      traceId,
      parentSpanId: null,
      name: 'Plan autonomous remediation',
      kind: 'AGENT_PLANNER',
      modelId: primaryModel,
      startTimeMs: startedOffset,
      durationMs: 318,
      promptTokens: 1_180,
      completionTokens: 264,
      costUsd: costForTokens(primaryModel, 1_180, 264),
      outcome: { status: 'SUCCESS', outputTokens: 264 },
      metadata: { promptPreview: 'Live chaos drill: reroute degraded traffic', sequence },
    },
    {
      id: toSpanId(`span-live-${sequence}-error`),
      traceId,
      parentSpanId: toSpanId(`span-live-${sequence}-planner`),
      name: 'Invoke primary model',
      kind: 'LLM_CALL',
      modelId: primaryModel,
      startTimeMs: startedOffset + 318,
      durationMs: 1_840,
      promptTokens,
      completionTokens: 0,
      costUsd: 0,
      outcome: {
        status: 'ERROR',
        errorCode: sequence % 2 === 0 ? 'RATE_LIMIT_429' : 'TIMEOUT_504',
        message:
          sequence % 2 === 0
            ? '429 rate limit exceeded during injected outage'
            : 'Gateway deadline exceeded during injected outage',
      },
      metadata: { httpStatus: sequence % 2 === 0 ? 429 : 504, injectedOutage: true },
    },
    {
      id: toSpanId(`span-live-${sequence}-fallback`),
      traceId,
      parentSpanId: toSpanId(`span-live-${sequence}-planner`),
      name: 'Fallback -> DeepSeek V4.1 Flash',
      kind: 'FALLBACK_SWITCH',
      startTimeMs: startedOffset + 2_158,
      durationMs: 38,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      outcome: { status: 'SUCCESS' },
      metadata: {
        fromModel: primaryModel,
        toModel: 'deepseek-v4.1-flash',
        reason: sequence % 2 === 0 ? 'HTTP_429' : 'LATENCY_EXCEEDS_MS',
        policyId: 'policy-high-throughput-production',
      },
    },
    {
      id: toSpanId(`span-live-${sequence}-recovered`),
      traceId,
      parentSpanId: toSpanId(`span-live-${sequence}-planner`),
      name: 'Recovered generation on fallback',
      kind: 'LLM_CALL',
      modelId: DEEPSEEK_FLASH_ID,
      startTimeMs: startedOffset + 2_196,
      durationMs: 864,
      promptTokens,
      completionTokens: 612,
      costUsd: costForTokens(DEEPSEEK_FLASH_ID, promptTokens, 612),
      outcome: { status: 'SUCCESS', outputTokens: 612 },
      metadata: { httpStatus: 200, recovered: true, sequence },
    },
    {
      id: toSpanId(`span-live-${sequence}-tool`),
      traceId,
      parentSpanId: toSpanId(`span-live-${sequence}-recovered`),
      name: 'Record failover evidence',
      kind: 'TOOL_EXECUTION',
      startTimeMs: startedOffset + 3_060,
      durationMs: 412,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      outcome: { status: 'SUCCESS' },
      metadata: { toolName: 'telemetry.record_failover', sequence },
    },
  ];

  const totalDurationMs = spans.reduce(
    (longest, span) => Math.max(longest, span.startTimeMs - startedOffset + span.durationMs),
    0,
  );
  const totalTokens = spans.reduce(
    (sum, span) => sum + span.promptTokens + span.completionTokens,
    0,
  );

  return {
    id: traceId,
    sessionName: `Live Failover Drill #${sessionLabel}`,
    rootAgentName: 'ChaosOrchestrator',
    startedAt: startedOffset,
    totalDurationMs,
    totalTokens,
    totalCostUsd: roundTo(
      spans.reduce((sum, span) => sum + span.costUsd, 0),
      6,
    ),
    overallStatus: 'PARTIAL_RECOVERY',
    fallbackCount: 1,
    spans,
  };
}

/* -------------------------------------------------------------------------- */
/* Routing policies                                                           */
/* -------------------------------------------------------------------------- */

interface PolicySeed {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
  readonly nodes: readonly FallbackRouteNode[];
  readonly triggers: readonly {
    readonly condition: TriggerConditionType;
    readonly thresholdValue?: number;
  }[];
}

const routeNode = (
  id: string,
  role: FallbackRouteRole,
  modelId: ModelId,
  weightPct: number,
  maxRetries: number,
  timeoutMs: number,
): FallbackRouteNode => ({ id, role, modelId, weightPct, maxRetries, timeoutMs });

const POLICY_SEEDS: readonly PolicySeed[] = [
  {
    id: 'policy-high-throughput-production',
    name: 'High-Throughput Production Pipeline',
    isActive: true,
    nodes: [
      routeNode('node-htpp-primary', 'PRIMARY', GPT_4O, 100, 2, 1_800),
      routeNode('node-htpp-secondary', 'SECONDARY_FALLBACK', DEEPSEEK_FLASH_ID, 0, 1, 1_800),
      routeNode('node-htpp-tertiary', 'TERTIARY_EMERGENCY', GROQ_LLAMA, 0, 0, 2_500),
    ],
    triggers: [
      { condition: 'HTTP_429' },
      { condition: 'HTTP_5XX' },
      { condition: 'LATENCY_EXCEEDS_MS', thresholdValue: 1_800 },
    ],
  },
  {
    id: 'policy-cost-optimized-batch',
    name: 'Cost-Optimized Batch Summarizer',
    isActive: false,
    nodes: [
      routeNode('node-cob-primary', 'PRIMARY', DEEPSEEK_FLASH_ID, 80, 2, 4_000),
      routeNode('node-cob-secondary', 'SECONDARY_FALLBACK', GEMINI_PRO, 20, 1, 5_000),
      routeNode('node-cob-tertiary', 'TERTIARY_EMERGENCY', GROQ_LLAMA, 0, 0, 6_000),
    ],
    triggers: [
      { condition: 'HTTP_5XX' },
      { condition: 'BUDGET_EXCEEDED', thresholdValue: 250 },
    ],
  },
  {
    id: 'policy-latency-critical-voice',
    name: 'Latency-Critical Voice Agent',
    isActive: false,
    nodes: [
      routeNode('node-lcv-primary', 'PRIMARY', GROQ_LLAMA, 100, 1, 450),
      routeNode('node-lcv-secondary', 'SECONDARY_FALLBACK', DEEPSEEK_FLASH_ID, 0, 2, 900),
      routeNode('node-lcv-tertiary', 'TERTIARY_EMERGENCY', GEMINI_PRO, 0, 0, 1_800),
    ],
    triggers: [
      { condition: 'HTTP_429' },
      { condition: 'LATENCY_EXCEEDS_MS', thresholdValue: 450 },
    ],
  },
];

const createPolicies = (now: number): readonly FallbackRoutingPolicy[] =>
  POLICY_SEEDS.map((seed, index) => ({
    id: toPolicyId(seed.id),
    name: seed.name,
    isActive: seed.isActive,
    nodes: seed.nodes,
    triggers: seed.triggers,
    updatedAt: now - (index + 1) * 3_600_000,
  }));

/* -------------------------------------------------------------------------- */
/* Seeding                                                                    */
/* -------------------------------------------------------------------------- */

const ALL_TABLES = (database: ReturnType<typeof getDatabase>) =>
  [
    database.models,
    database.apiKeys,
    database.burnMetrics,
    database.traces,
    database.routingPolicies,
  ] as const;

/**
 * Writes the deterministic demo dataset.
 *
 * With `forceReset` the five tables are emptied first (used by the dashboard
 * "reset database" control). Without it, seeding is skipped when models are
 * already present, so reloads never duplicate rows.
 */
export async function seedDatabase(forceReset = false): Promise<void> {
  const database = getDatabase();

  if (forceReset) {
    const [models, apiKeys, burnMetrics, traces, routingPolicies] = ALL_TABLES(database);
    await database.transaction('rw', models, apiKeys, burnMetrics, traces, routingPolicies, async () => {
      await models.clear();
      await apiKeys.clear();
      await burnMetrics.clear();
      await traces.clear();
      await routingPolicies.clear();
    });
  }

  const existingModels = await database.models.count();
  if (existingModels > 0) {
    return;
  }

  const now = Date.now();
  const models = SEEDED_MODELS;
  const apiKeys = createApiKeys(now);
  const burnMetrics = generateBurnMetrics(now);
  const traces = generateInitialTraces(now);
  const policies = createPolicies(now);

  const [modelsTable, apiKeysTable, burnMetricsTable, tracesTable, policiesTable] =
    ALL_TABLES(database);

  await database.transaction(
    'rw',
    modelsTable,
    apiKeysTable,
    burnMetricsTable,
    tracesTable,
    policiesTable,
    async () => {
      await modelsTable.bulkPut([...models]);
      await apiKeysTable.bulkPut([...apiKeys]);
      await burnMetricsTable.bulkPut([...burnMetrics]);
      await tracesTable.bulkPut([...traces]);
      await policiesTable.bulkPut([...policies]);
    },
  );
}

let seedPromise: Promise<void> | null = null;

/**
 * Idempotent, concurrency-safe seeding used by every store hydration path.
 * The pending promise is shared so parallel hydration performs a single write.
 */
export function ensureSeededDatabase(): Promise<void> {
  if (seedPromise === null) {
    seedPromise = seedDatabase(false).catch((error: unknown) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

/** Test/tooling helper: model lookup against the seeded catalog. */
export function findSeededModel(modelId: ModelId): LLMModelSpec | undefined {
  return MODEL_BY_ID.get(modelId);
}

/** All seeded routing policy ids, in display order. */
export const SEEDED_POLICY_IDS: readonly PolicyId[] = POLICY_SEEDS.map((seed) =>
  toPolicyId(seed.id),
);
