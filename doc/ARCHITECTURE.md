# OmniNode LLMOps — Master Frontend Architecture Blueprint

> **Version:** `0.1.0-alpha`  
> **Architecture Pattern:** Local-First Reactive Telemetry + Feature-Modular App Router  
> **Target Runtime:** Next.js 15 (App Router, React 19), TypeScript 5.x (Strict), Tailwind CSS, Zustand, Dexie.js, Recharts  

---

## 1. Executive Summary & Architectural Philosophy

**OmniNode LLMOps** is an industrial-grade AI Fleet & Token Command Center built to demonstrate Staff-level frontend engineering for international engineering teams. Rather than rendering static mock JSON, OmniNode operates a **Client-Side Telemetry & Chaos Engine** backed by IndexedDB (`Dexie.js`) and reactive Zustand stores:

1. **Zero-Backend Autonomy (PWA + IndexedDB):** Recruiters and engineering managers can test full CRUD, API key rotation, rate-limit throttling, and live fallback routing directly in the browser with persistent state across reloads.
2. **Deterministic Chaos Simulation:** Includes a built-in **Fault Injection Bar** allowing users to trigger simulated provider outages (e.g., `HTTP 429 Too Many Requests` on OpenAI or latency spikes on Anthropic) and visually observe automatic failover to secondary models (e.g., `deepseek-v4.1-flash`).
3. **High-Density Industrial UI ("Obsidian Telemetry"):** Engineered around strict `tabular-nums` typography, sub-millisecond visual feedback, keyboard-first navigation (`Cmd+K`), and zero inline styles.

---

## 2. Directory Structure (`src/`)

```text
src/
├── app/                                  # Next.js 15 App Router
│   ├── (dashboard)/                      # Main Command Center Layout Group
│   │   ├── layout.tsx                    # Persistent Shell (Sidebar, Telemetry Topbar, Chaos Drawer)
│   │   ├── page.tsx                      # Route 1: Command Dashboard (Token Burn, Cost, Live Matrix)
│   │   ├── traces/
│   │   │   ├── page.tsx                  # Route 2: Agent Tracing Timeline & Gantt Inspector
│   │   │   └── [traceId]/page.tsx        # Deep-linkable Trace Span Waterfall View
│   │   ├── fleet/
│   │   │   └── page.tsx                  # Route 3: Provider Fleet Grid, Quotas & Latency Heatmap
│   │   └── routing/
│   │       └── page.tsx                  # Route 4: Visual Fallback Configurator & Chaos Simulator
│   ├── globals.css                       # Tailwind directives & CSS custom property tokens
│   ├── layout.tsx                        # Root layout, fonts (Geist Sans / Geist Mono), PWA metadata
│   └── manifest.ts                       # Next.js 15 native PWA Web App Manifest
│
├── components/
│   ├── ui/                               # Reusable Atomic Design Primitives (Strictly Typed)
│   │   ├── badge.tsx                     # Semantic status pills (Nominal, Degraded, CircuitOpen)
│   │   ├── button.tsx                    # Polymorphic action buttons with keyboard shortcut badges
│   │   ├── card.tsx                      # High-density telemetry surface containers
│   │   ├── data-grid.tsx                 # Generic virtualized/paginated table (<DataGrid<TData> />)
│   │   ├── drawer.tsx                    # Slide-over inspection panel for spans & API keys
│   │   ├── modal.tsx                     # Accessible dialog primitive
│   │   └── tooltip.tsx                   # Low-latency metric breakdown tooltips
│   │
│   ├── layout/                           # Structural Shell Components
│   │   ├── app-sidebar.tsx               # Collapsible navigation rail with live health indicators
│   │   ├── top-telemetry-bar.tsx         # Global burn rate ticker, simulation clock, Chaos toggle
│   │   └── command-palette.tsx           # Cmd+K quick navigation & fault-injection trigger
│   │
│   ├── dashboard/                        # Feature 1: Command Center Widgets
│   │   ├── token-burn-chart.tsx          # Real-time stacked area chart (Prompt vs Completion tokens)
│   │   ├── cost-velocity-cards.tsx       # KPI cards with sparklines & budget burn forecasting
│   │   └── rate-limit-matrix.tsx         # Live RPM/TPM saturation gauges per model
│   │
│   ├── traces/                           # Feature 2: Agent Execution Timeline
│   │   ├── trace-gantt-waterfall.tsx     # Hierarchical multi-depth Gantt timeline for agent steps
│   │   ├── span-detail-inspector.tsx     # Prompt/Response JSON viewer, token split, tool call payload
│   │   └── trace-filter-bar.tsx          # Faceted search by status, agent role, latency percentile
│   │
│   ├── fleet/                            # Feature 3: Provider Fleet & Key Vault
│   │   ├── provider-fleet-table.tsx      # Generic DataGrid instantiation for API keys & quotas
│   │   ├── latency-heatmap.tsx           # 24-hour x Provider P50/P95/P99 latency matrix
│   │   └── key-rotation-modal.tsx        # Key provisioning, quota capping, and emergency revocation
│   │
│   └── routing/                          # Feature 4: Fallback Configurator
│       ├── fallback-dag-canvas.tsx       # Interactive node-link graph for primary -> fallback chains
│       ├── routing-policy-editor.tsx     # Rule builder (Max Latency, HTTP Error Codes, Cost Cap)
│       └── chaos-simulator-panel.tsx     # Live fault injection controls to test fallback execution
│
├── lib/
│   ├── db/
│   │   ├── dexie.ts                      # Typed Dexie.js database instance & table definitions
│   │   └── seed.ts                       # Deterministic, realistic LLMOps seed generator
│   ├── simulation/
│   │   └── telemetry-engine.ts           # Tick-based generator simulating live LLM traffic & failover
│   └── utils/
│       ├── cn.ts                         # clsx + tailwind-merge utility
│       ├── formatters.ts                 # Currency ($0.00042), token compacting (1.42M), ms formatting
│       └── math.ts                       # P95/P99 percentile calculators & moving averages
│
├── store/                                # Modular Zustand State Slices
│   ├── use-telemetry-store.ts            # Live stream control, time window, global KPI aggregates
│   ├── use-fleet-store.ts                # Provider health, API keys, chaos outage overrides
│   ├── use-trace-store.ts                # Active trace selection, span tree expansion, filter state
│   └── use-routing-store.ts              # Fallback DAG policies, active routing simulation state
│
└── types/                                # Strict Domain Models & Utility Types
    ├── common.ts                         # Branded IDs, Result<T, E>, Pagination & Sort generics
    ├── telemetry.ts                      # Token metrics, cost ledgers, rate-limit windows
    ├── traces.ts                         # Agent traces, recursive spans, tool invocations
    ├── fleet.ts                          # Providers, models, API keys, latency buckets
    └── routing.ts                        # Fallback DAG nodes, edges, trigger conditions
```

---

## 3. Core Domain Models & Advanced TypeScript Specifications

All domain entities utilize **Branded Types** to prevent accidental ID mixing at compile time and **Discriminated Unions** for exhaustive state handling.

### 3.1 Common Utility Types (`src/types/common.ts`)

```typescript
/** Nominal/Branded type helper to enforce strict ID safety */
export type Brand<K, T> = K & { readonly __brand: T };

export type ProviderId = Brand<string, 'ProviderId'>;
export type ModelId = Brand<string, 'ModelId'>;
export type ApiKeyId = Brand<string, 'ApiKeyId'>;
export type TraceId = Brand<string, 'TraceId'>;
export type SpanId = Brand<string, 'SpanId'>;
export type PolicyId = Brand<string, 'PolicyId'>;

export type TimeWindow = '1m' | '5m' | '15m' | '1h' | '24h';

export type HealthStatus = 'NOMINAL' | 'DEGRADED' | 'THROTTLED' | 'CIRCUIT_OPEN';

export interface TableSortState<TField extends string> {
  readonly field: TField;
  readonly direction: 'asc' | 'desc';
}

export interface PaginatedResult<TItem> {
  readonly items: readonly TItem[];
  readonly totalCount: number;
  readonly pageIndex: number;
  readonly pageSize: number;
}
```

### 3.2 Fleet, Models & Telemetry (`src/types/fleet.ts` & `src/types/telemetry.ts`)

```typescript
export type ProviderVendor = 'deepseek' | 'openai' | 'anthropic' | 'google' | 'groq';

export interface LLMModelSpec {
  readonly id: ModelId;
  readonly providerId: ProviderId;
  readonly vendor: ProviderVendor;
  readonly displayName: string; // e.g., "DeepSeek V4.1 Flash", "GPT-4o", "Claude 3.7 Sonnet"
  readonly inputCostPerMillion: number;  // USD per 1M prompt tokens
  readonly outputCostPerMillion: number; // USD per 1M completion tokens
  readonly maxContextTokens: number;
  readonly defaultRpmLimit: number;
  readonly defaultTpmLimit: number;
}

export interface ApiKeyCredential {
  readonly id: ApiKeyId;
  readonly providerId: ProviderId;
  readonly label: string;                // e.g., "prod-eu-west-primary"
  readonly maskedKey: string;            // e.g., "sk-ds-...9f4a"
  readonly status: HealthStatus;
  readonly rpmCurrent: number;
  readonly rpmLimit: number;
  readonly tpmCurrent: number;
  readonly tpmLimit: number;
  readonly monthlySpendUsd: number;
  readonly monthlyBudgetCapUsd: number;
  readonly lastUsedAt: number;           // Unix epoch ms
}

export interface TokenBurnPoint {
  readonly timestamp: number;
  readonly providerVendor: ProviderVendor;
  readonly modelId: ModelId;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly costUsd: number;
  readonly p95LatencyMs: number;
  readonly errorCount: number;
  readonly failoverTriggered: boolean;
}

export interface LatencyHeatmapCell {
  readonly providerVendor: ProviderVendor;
  readonly hourBucket: number; // 0..23
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly requestVolume: number;
}
```

### 3.3 Autonomous Agent Tracing (`src/types/traces.ts`)

```typescript
export type SpanKind = 'AGENT_PLANNER' | 'LLM_CALL' | 'TOOL_EXECUTION' | 'RETRIEVAL' | 'FALLBACK_SWITCH';

/** Discriminated union for Span execution outcome */
export type SpanOutcome =
  | { readonly status: 'SUCCESS'; readonly outputTokens?: number }
  | { readonly status: 'ERROR'; readonly errorCode: 'RATE_LIMIT_429' | 'TIMEOUT_504' | 'CONTEXT_OVERFLOW'; readonly message: string }
  | { readonly status: 'RUNNING'; readonly progressPct: number };

export interface TraceSpan {
  readonly id: SpanId;
  readonly traceId: TraceId;
  readonly parentSpanId: SpanId | null;
  readonly name: string;                 // e.g., "Synthesize SQL Query", "Fallback -> DeepSeek V4.1"
  readonly kind: SpanKind;
  readonly modelId?: ModelId;
  readonly startTimeMs: number;          // Relative offset or epoch
  readonly durationMs: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly costUsd: number;
  readonly outcome: SpanOutcome;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

export interface AgentExecutionTrace {
  readonly id: TraceId;
  readonly sessionName: string;          // e.g., "Autonomous Code Reviewer #842"
  readonly rootAgentName: string;
  readonly startedAt: number;
  readonly totalDurationMs: number;
  readonly totalTokens: number;
  readonly totalCostUsd: number;
  readonly overallStatus: 'SUCCESS' | 'PARTIAL_RECOVERY' | 'FAILED';
  readonly fallbackCount: number;
  readonly spans: readonly TraceSpan[];
}
```

### 3.4 Fallback Routing DAG (`src/types/routing.ts`)

```typescript
export type TriggerConditionType = 'HTTP_429' | 'HTTP_5XX' | 'LATENCY_EXCEEDS_MS' | 'BUDGET_EXCEEDED';

export interface RoutingTriggerRule {
  readonly condition: TriggerConditionType;
  readonly thresholdValue?: number; // e.g., 1800 (ms) for LATENCY_EXCEEDS_MS
}

export interface FallbackRouteNode {
  readonly id: string;
  readonly role: 'PRIMARY' | 'SECONDARY_FALLBACK' | 'TERTIARY_EMERGENCY';
  readonly modelId: ModelId;
  readonly weightPct: number;       // For canary/split routing
  readonly maxRetries: number;
  readonly timeoutMs: number;
}

export interface FallbackRoutingPolicy {
  readonly id: PolicyId;
  readonly name: string;            // e.g., "High-Throughput Production Pipeline"
  readonly isActive: boolean;
  readonly nodes: readonly FallbackRouteNode[];
  readonly triggers: readonly RoutingTriggerRule[];
  readonly updatedAt: number;
}
```

---

## 4. Local-First Persistence (`src/lib/db/dexie.ts`)

Dexie.js provides indexed, asynchronous client-side storage so all user modifications (rotating keys, editing fallback chains, recording new simulated traces) persist across sessions:

```typescript
import Dexie, { type EntityTable } from 'dexie';
import type { ApiKeyCredential, LLMModelSpec, TokenBurnPoint } from '@/types/fleet';
import type { AgentExecutionTrace } from '@/types/traces';
import type { FallbackRoutingPolicy } from '@/types/routing';

export class OmniNodeDatabase extends Dexie {
  models!: EntityTable<LLMModelSpec, 'id'>;
  apiKeys!: EntityTable<ApiKeyCredential, 'id'>;
  burnMetrics!: EntityTable<TokenBurnPoint, 'timestamp'>;
  traces!: EntityTable<AgentExecutionTrace, 'id'>;
  routingPolicies!: EntityTable<FallbackRoutingPolicy, 'id'>;

  constructor() {
    super('OmniNodeLLMOpsDB_v1');
    this.version(1).stores({
      models: 'id, providerId, vendor',
      apiKeys: 'id, providerId, status',
      burnMetrics: 'timestamp, providerVendor, modelId',
      traces: 'id, startedAt, overallStatus, rootAgentName',
      routingPolicies: 'id, isActive, updatedAt',
    });
  }
}
```

---

## 5. Zustand State Store Interfaces (`src/store/`)

### 5.1 `useTelemetryStore` (`src/store/use-telemetry-store.ts`)

```typescript
export interface TelemetryStoreState {
  readonly isHydrated: boolean;
  readonly isSimulationRunning: boolean;
  readonly simulationSpeedMs: 1000 | 2500 | 5000;
  readonly selectedWindow: TimeWindow;
  readonly burnSeries: readonly TokenBurnPoint[];
  readonly activeRpmTotal: number;
  readonly activeTpmTotal: number;
  readonly projectedMonthlyCostUsd: number;

  // Actions
  readonly hydrateFromDb: () => Promise<void>;
  readonly toggleSimulation: () => void;
  readonly setSimulationSpeed: (speedMs: 1000 | 2500 | 5000) => void;
  readonly setTimeWindow: (window: TimeWindow) => void;
  readonly appendBurnTick: (point: TokenBurnPoint) => Promise<void>;
  readonly resetDatabaseToSeed: () => Promise<void>;
}
```

### 5.2 `useFleetStore` (`src/store/use-fleet-store.ts`)

```typescript
export interface FleetStoreState {
  readonly models: readonly LLMModelSpec[];
  readonly apiKeys: readonly ApiKeyCredential[];
  readonly latencyHeatmap: readonly LatencyHeatmapCell[];
  readonly chaosOutageVendors: ReadonlySet<ProviderVendor>; // Active fault injections

  // Actions
  readonly loadFleetData: () => Promise<void>;
  readonly rotateApiKey: (keyId: ApiKeyId) => Promise<void>;
  readonly updateKeyQuota: (keyId: ApiKeyId, newRpmLimit: number, newBudgetCap: number) => Promise<void>;
  readonly revokeApiKey: (keyId: ApiKeyId) => Promise<void>;
  readonly toggleVendorChaosOutage: (vendor: ProviderVendor) => void;
}
```

### 5.3 `useTraceStore` (`src/store/use-trace-store.ts`)

```typescript
export interface TraceStoreState {
  readonly traces: readonly AgentExecutionTrace[];
  readonly activeTraceId: TraceId | null;
  readonly selectedSpanId: SpanId | null;
  readonly statusFilter: 'ALL' | 'SUCCESS' | 'PARTIAL_RECOVERY' | 'FAILED';
  readonly searchQuery: string;

  // Actions
  readonly loadTraces: () => Promise<void>;
  readonly selectTrace: (traceId: TraceId) => void;
  readonly selectSpan: (spanId: SpanId | null) => void;
  readonly setStatusFilter: (status: 'ALL' | 'SUCCESS' | 'PARTIAL_RECOVERY' | 'FAILED') => void;
  readonly setSearchQuery: (query: string) => void;
  readonly injectSimulatedTrace: (trace: AgentExecutionTrace) => Promise<void>;
}
```

### 5.4 `useRoutingStore` (`src/store/use-routing-store.ts`)

```typescript
export interface RoutingStoreState {
  readonly policies: readonly FallbackRoutingPolicy[];
  readonly selectedPolicyId: PolicyId | null;
  readonly lastFailoverEvent: {
    readonly timestamp: number;
    readonly fromModel: ModelId;
    readonly toModel: ModelId;
    readonly reason: TriggerConditionType;
  } | null;

  // Actions
  readonly loadPolicies: () => Promise<void>;
  readonly selectPolicy: (policyId: PolicyId) => void;
  readonly reorderFallbackNodes: (policyId: PolicyId, orderedNodeIds: readonly string[]) => Promise<void>;
  readonly updateNodeTimeout: (policyId: PolicyId, nodeId: string, timeoutMs: number) => Promise<void>;
  readonly toggleTriggerCondition: (policyId: PolicyId, rule: RoutingTriggerRule) => Promise<void>;
  readonly recordFailoverEvent: (fromModel: ModelId, toModel: ModelId, reason: TriggerConditionType) => void;
}
```

---

## 6. Phased Development Breakdown (Phases 1 to 5)

To maintain strict repository hygiene, zero broken builds, and clean Git checkpoints (`checkpoint-v0.1` through `checkpoint-v0.5`), implementation is divided into five sequential phases:

### Phase 1: Foundation, Design Tokens, Types & Local-First Telemetry Engine
- Configure Next.js 15, strict TypeScript (`tsconfig.json`), Tailwind CSS Obsidian Telemetry theme tokens (`globals.css`), and `.gitignore` hygiene.
- Implement all core domain types (`src/types/*.ts`) with Branded IDs and Discriminated Unions.
- Build the `OmniNodeDatabase` (`src/lib/db/dexie.ts`) and deterministic seed generator (`src/lib/db/seed.ts`) covering DeepSeek V4.1 Flash, OpenAI GPT-4o, Claude 3.7 Sonnet, and Gemini 2.5 Pro.
- Implement the 4 Zustand stores (`src/store/*.ts`) and the live tick simulation engine (`src/lib/simulation/telemetry-engine.ts`).
- **Git Milestone:** `checkpoint-v0.1`

### Phase 2: Global App Shell, Command Palette & Real-Time Command Dashboard (`/`)
- Build atomic UI primitives (`Card`, `Badge`, `Button`, `Tooltip`, `Modal`, `Drawer`).
- Build the persistent dashboard layout: `AppSidebar`, `TopTelemetryBar` (with live simulation play/pause, speed selector, and database nuke/reset button), and `CommandPalette` (`Cmd+K`).
- Implement Route 1 (`src/app/(dashboard)/page.tsx`):
  - `CostVelocityCards` (Real-time token burn rate, projected monthly spend, failover savings).
  - `TokenBurnChart` (Recharts stacked area visualization comparing prompt vs. completion token velocity across providers).
  - `RateLimitMatrix` (Live RPM/TPM saturation bars with thermal threshold warnings).
- **Git Milestone:** `checkpoint-v0.2`

### Phase 3: Autonomous Agent Tracing Timeline & Gantt Waterfall (`/traces`)
- Build Route 2 (`src/app/(dashboard)/traces/page.tsx`).
- Implement `TraceFilterBar` (search by session, filter by recovery/error status).
- Build `TraceGanttWaterfall`: A custom interactive timeline rendering parent-child `TraceSpan` execution trees, visual latency bars, token cost annotations, and inline `FALLBACK_SWITCH` markers showing exact millisecond recovery when an LLM times out.
- Build `SpanDetailInspector`: Slide-over drawer inspecting raw system prompts, tool invocation JSON payloads, and token cost breakdowns.
- **Git Milestone:** `checkpoint-v0.3`

### Phase 4: Provider Fleet Grid, Key Rotation Vault & Latency Heatmap (`/fleet`)
- Build a reusable, strictly typed generic `<DataGrid<TData> />` component supporting multi-column sorting, client-side pagination, and custom cell renderers.
- Implement Route 3 (`src/app/(dashboard)/fleet/page.tsx`):
  - `ProviderFleetTable`: Manages API keys, live RPM/TPM progress bars, budget caps, one-click key rotation, and emergency key revocation.
  - `LatencyHeatmap`: 24-hour matrix visualizing P50/P95/P99 latency distributions across LLM vendors.
  - `KeyRotationModal`: Interactive workflow for provisioning or updating API key quotas in Dexie.js.
- **Git Milestone:** `checkpoint-v0.4`

### Phase 5: Interactive Fallback Configurator, Chaos Simulator & PWA Polish (`/routing`)
- Implement Route 4 (`src/app/(dashboard)/routing/page.tsx`):
  - `FallbackDagCanvas`: Interactive node-chain visualizer where users can reorder Primary, Secondary, and Tertiary fallback models and tune timeout/retry thresholds.
  - `RoutingPolicyEditor`: Trigger condition configurator (`HTTP 429`, `5XX`, latency spikes).
  - `ChaosSimulatorPanel`: Interactive fault-injection console allowing users to simulate an outage on any provider and watch live traffic reroute to `deepseek-v4.1-flash` across the entire dashboard.
- Add Next.js 15 PWA `manifest.ts` and comprehensive `README.md` documentation tailored for international technical recruiters.
- **Git Milestone:** `checkpoint-v0.5`