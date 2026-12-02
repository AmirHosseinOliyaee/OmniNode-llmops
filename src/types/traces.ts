import type { ModelId, SpanId, TraceId } from './common';

/** Role of a span inside an autonomous agent execution. */
export type SpanKind =
  | 'AGENT_PLANNER'
  | 'LLM_CALL'
  | 'TOOL_EXECUTION'
  | 'RETRIEVAL'
  | 'FALLBACK_SWITCH';

/** Terminal or in-flight outcome codes surfaced by the span inspector. */
export type SpanErrorCode = 'RATE_LIMIT_429' | 'TIMEOUT_504' | 'CONTEXT_OVERFLOW';

/** Discriminated union describing how a span finished (or that it is still running). */
export type SpanOutcome =
  | { readonly status: 'SUCCESS'; readonly outputTokens?: number }
  | {
      readonly status: 'ERROR';
      readonly errorCode: SpanErrorCode;
      readonly message: string;
    }
  | { readonly status: 'RUNNING'; readonly progressPct: number };

/** Overall status of a full agent trace. */
export type TraceOverallStatus = 'SUCCESS' | 'PARTIAL_RECOVERY' | 'FAILED';

/** A single node of the agent execution waterfall. */
export interface TraceSpan {
  readonly id: SpanId;
  readonly traceId: TraceId;
  readonly parentSpanId: SpanId | null;
  /** Step label, e.g. "Synthesize SQL Query", "Fallback -> DeepSeek V4.1". */
  readonly name: string;
  readonly kind: SpanKind;
  readonly modelId?: ModelId;
  /** Epoch milliseconds marking the start of the span. */
  readonly startTimeMs: number;
  readonly durationMs: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly costUsd: number;
  readonly outcome: SpanOutcome;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

/** A complete agent session: metadata plus the flat list of spans it produced. */
export interface AgentExecutionTrace {
  readonly id: TraceId;
  /** Session name, e.g. "Autonomous Code Reviewer #842". */
  readonly sessionName: string;
  readonly rootAgentName: string;
  /** Epoch milliseconds of the first span. */
  readonly startedAt: number;
  readonly totalDurationMs: number;
  readonly totalTokens: number;
  readonly totalCostUsd: number;
  readonly overallStatus: TraceOverallStatus;
  readonly fallbackCount: number;
  readonly spans: readonly TraceSpan[];
}
