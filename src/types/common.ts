/**
 * Nominal/Branded type helper to enforce strict ID safety.
 *
 * A branded ID is a compile-time-only distinction: it is still a `string` at
 * runtime, but values of two different brands are not assignable to each other.
 */
export type Brand<K, T> = K & { readonly __brand: T };

/** Unique identifier for an LLM provider account/tenant. */
export type ProviderId = Brand<string, 'ProviderId'>;

/** Unique identifier for a concrete model deployed on a provider. */
export type ModelId = Brand<string, 'ModelId'>;

/** Unique identifier for a provisioned API key credential. */
export type ApiKeyId = Brand<string, 'ApiKeyId'>;

/** Unique identifier for an autonomous agent execution trace. */
export type TraceId = Brand<string, 'TraceId'>;

/** Unique identifier for a single span within an execution trace. */
export type SpanId = Brand<string, 'SpanId'>;

/** Unique identifier for a fallback routing policy. */
export type PolicyId = Brand<string, 'PolicyId'>;

/** Casts a raw string into a {@link ProviderId}. */
export const toProviderId = (value: string): ProviderId => value as ProviderId;

/** Casts a raw string into a {@link ModelId}. */
export const toModelId = (value: string): ModelId => value as ModelId;

/** Casts a raw string into an {@link ApiKeyId}. */
export const toApiKeyId = (value: string): ApiKeyId => value as ApiKeyId;

/** Casts a raw string into a {@link TraceId}. */
export const toTraceId = (value: string): TraceId => value as TraceId;

/** Casts a raw string into a {@link SpanId}. */
export const toSpanId = (value: string): SpanId => value as SpanId;

/** Casts a raw string into a {@link PolicyId}. */
export const toPolicyId = (value: string): PolicyId => value as PolicyId;

/** Rolling telemetry window selectable from the dashboard topbar. */
export type TimeWindow = '1m' | '5m' | '15m' | '1h' | '24h';

/** Coarse health classification used by fleet, keys and provider indicators. */
export type HealthStatus = 'NOMINAL' | 'DEGRADED' | 'THROTTLED' | 'CIRCUIT_OPEN';

/** Sort direction for a single column. */
export type SortDirection = 'asc' | 'desc';

/** Current sort state of a generic table/data grid. */
export interface TableSortState<TField extends string> {
  readonly field: TField;
  readonly direction: SortDirection;
}

/** One page of items plus the metadata required to render pager controls. */
export interface PaginatedResult<TItem> {
  readonly items: readonly TItem[];
  readonly totalCount: number;
  readonly pageIndex: number;
  readonly pageSize: number;
}

/** Discriminated result wrapper for operations that may fail without throwing. */
export type Result<TOk, TError> =
  | { readonly ok: true; readonly value: TOk }
  | { readonly ok: false; readonly error: TError };
