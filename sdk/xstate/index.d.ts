import type {
  CheckResult,
  ItfTrace,
  Model,
  ModelMetadata,
  StepResult,
  TraceOptions,
  TraceResult,
  VarDiff,
} from "@tiger-tla/core";

export interface XStateActorRefLike {
  readonly id?: string;
  readonly sessionId?: string;
}

export interface XStateSnapshotLike {
  readonly status?: string;
  readonly value?: unknown;
  readonly context?: Record<string, unknown>;
  readonly output?: unknown;
  readonly error?: unknown;
}

export interface XStateEventLike {
  readonly type: string;
  readonly [key: string]: unknown;
}

export interface XStateActorInspectionEvent {
  readonly type: "@xstate.actor";
  readonly rootId: string;
  readonly id: string;
  readonly actorRef: XStateActorRefLike;
  readonly parentRef?: XStateActorRefLike;
  readonly src?: unknown;
  readonly snapshot: XStateSnapshotLike;
}

export interface XStateTransitionInspectionEvent {
  readonly type: "@xstate.transition";
  readonly rootId: string;
  readonly actorRef: XStateActorRefLike;
  readonly sourceRef?: XStateActorRefLike;
  readonly targetRef?: XStateActorRefLike;
  readonly eventType: string;
  readonly event: XStateEventLike;
  readonly snapshot: XStateSnapshotLike;
  readonly microsteps?: readonly unknown[];
  readonly actions?: readonly { readonly type: string; readonly params?: unknown }[];
  readonly sent?: readonly {
    readonly targetId: string;
    readonly event: XStateEventLike;
    readonly delay?: number;
  }[];
  readonly rejections?: readonly unknown[];
}

export type XStateInspectionEvent =
  | XStateActorInspectionEvent
  | XStateTransitionInspectionEvent;

export interface TrackedActor {
  readonly id: string;
  readonly sessionId: string;
  readonly parentId: string | null;
  readonly parentSessionId: string | null;
  readonly isRoot: boolean;
  readonly src: string | null;
  readonly snapshot: XStateSnapshotLike;
}

export interface ProjectionContext {
  readonly kind: "init" | "transition";
  readonly actorId: string;
  readonly sessionId: string;
  readonly isRoot: boolean;
  readonly event: XStateEventLike | null;
  readonly eventType: string | null;
  readonly snapshot: XStateSnapshotLike;
  readonly actors: ReadonlyMap<string, TrackedActor>;
  readonly inspectionEvent: XStateInspectionEvent;
}

export interface XStateOracleOptions {
  readonly traceOptions?: TraceOptions | null;
  readonly project?: (ctx: ProjectionContext) => Record<string, unknown> | null | undefined;
  readonly mapAction?: (
    event: XStateEventLike,
    ctx: ProjectionContext,
  ) => string | null | undefined;
  readonly actionMap?: Readonly<Record<string, string | null>>;
  readonly ignoreEvents?: readonly string[];
  readonly ignoreUnhandled?: boolean;
  readonly includeChildActors?: boolean;
  readonly includeStopEvents?: boolean;
  readonly throwOnDiverge?: boolean;
  readonly onDivergence?: (error: XStateDivergenceError) => void;
}

export declare class XStateDivergenceError extends Error {
  readonly step: number;
  readonly stepResult: StepResult;
  readonly inspectionEvent: XStateInspectionEvent | null;
  readonly observation: Record<string, unknown> | null;
  readonly diffs: readonly VarDiff[];
  readonly candidateActions: readonly string[];
  constructor(
    stepResult: StepResult,
    inspectionEvent: XStateInspectionEvent | null,
    observation: Record<string, unknown> | null,
  );
}

export declare class XStateCoverageError extends Error {
  readonly traceResult: TraceResult;
  readonly missingActions: readonly string[];
  readonly missingFields: readonly string[];
  constructor(traceResult: TraceResult);
}

export interface XStateOracle {
  readonly inspect: (event: XStateInspectionEvent) => void;
  readonly actors: ReadonlyMap<string, TrackedActor>;
  readonly steps: readonly StepResult[];
  readonly session: ReturnType<Model["startTraceSession"]>;
  readonly divergence: XStateDivergenceError | null;
  assertOk(): void;
  finish(): TraceResult;
  assertFinished(): TraceResult;
  reset(): void;
  close(): void;
  [Symbol.dispose](): void;
}

export declare function createXStateOracle(
  model: Model,
  options?: XStateOracleOptions,
): XStateOracle;

export declare function serializeInspectionEvent(
  event: XStateInspectionEvent,
): Record<string, unknown> | null;

export interface XStateNdjsonRecorder {
  readonly inspect: (event: XStateInspectionEvent) => void;
  readonly lines: readonly string[];
  toNdjson(): string;
  clear(): void;
}

export declare function createXStateNdjsonRecorder(options?: {
  readonly onLine?: (line: string) => void;
}): XStateNdjsonRecorder;

export declare function validateXStateNdjson(
  model: Model,
  ndjson: string,
  options?: Omit<XStateOracleOptions, "throwOnDiverge">,
): TraceResult | StepResult;

export interface DecodedItfStep {
  readonly index: number;
  readonly action: string | null;
  readonly vars: Record<string, unknown>;
  readonly rawVars: Record<string, unknown>;
}

export interface XStateReplayAction {
  readonly event?: XStateEventLike;
  readonly advanceMs?: number;
}

export interface TraceToXStatePlanOptions {
  readonly actionToEvent?: (
    step: DecodedItfStep,
    prevStep: DecodedItfStep,
  ) => XStateReplayAction | readonly XStateReplayAction[] | null | undefined;
  readonly initialInput?: unknown | ((initStep: DecodedItfStep) => unknown);
  readonly machineId?: string;
  readonly machineVersion?: string;
  readonly mode?: "pure" | "executed";
  readonly expectFailure?: boolean;
}

export interface XStateReplayStep {
  readonly traceIndex: number;
  readonly action: string | null;
  readonly tlaVars: Record<string, unknown>;
  readonly advanceMs?: number;
  readonly event?: XStateEventLike;
}

export interface PortableReplayFixture {
  readonly formatVersion: 2;
  readonly machine?: { readonly id?: string; readonly version?: string };
  readonly start: { readonly type: "input"; readonly input: unknown };
  readonly mode: "pure" | "executed";
  readonly timeline: readonly (
    | {
        readonly kind: "event";
        readonly command: {
          readonly type: "event";
          readonly event: XStateEventLike;
          readonly phase: "generated";
          readonly origin: "generator";
        };
      }
    | {
        readonly kind: "command";
        readonly command: {
          readonly type: "advance";
          readonly milliseconds: number;
          readonly deliveredEvents: readonly XStateEventLike[];
        };
      }
  )[];
  readonly failedAt?: number;
}

export interface XStateReplayPlan {
  readonly status: string | null;
  readonly violated: string | null;
  readonly loopTo: number | null;
  readonly vars: readonly string[];
  readonly initStep: DecodedItfStep;
  readonly initialInput: unknown;
  readonly steps: readonly XStateReplayStep[];
  readonly fixture: PortableReplayFixture;
  toVitestCode(options?: {
    readonly machineImport?: string;
    readonly machineExport?: string;
    readonly testName?: string;
  }): string;
}

export declare function decodeItfValue(value: unknown): unknown;

export declare function traceToXStatePlan(
  checkOrItf: CheckResult | ItfTrace,
  options?: TraceToXStatePlanOptions,
): XStateReplayPlan;

export interface ReplayWithClockOptions {
  readonly createActor?: (
    machine: unknown,
    options?: Record<string, unknown>,
  ) => {
    start(): void;
    send(event: XStateEventLike): void;
    getSnapshot(): XStateSnapshotLike;
    stop(): void;
  };
  readonly SimulatedClock?: new () => {
    increment(ms: number): void;
    now(): number;
  };
  readonly inspect?: (event: XStateInspectionEvent) => void;
  readonly assertState?: (
    snapshot: XStateSnapshotLike,
    step: DecodedItfStep | XStateReplayStep,
    sequenceIndex: number,
  ) => void;
  readonly lassoCycles?: number;
}

export interface ReplayWithClockResult {
  readonly snapshots: readonly XStateSnapshotLike[];
  readonly finalSnapshot: XStateSnapshotLike;
  readonly clockNow: number;
}

export declare function replayWithClock(
  machine: unknown,
  plan: XStateReplayPlan,
  options?: ReplayWithClockOptions,
): Promise<ReplayWithClockResult>;

export interface MachineTransitionEdge {
  readonly from: string;
  readonly event: string;
  readonly targets: readonly string[];
  readonly dynamic?: boolean;
}

export interface MachineStructure {
  readonly id: string;
  readonly version: string | null;
  readonly initial: string | null;
  readonly states: readonly string[];
  readonly atomicStates: readonly string[];
  readonly events: readonly string[];
  readonly internalEvents: readonly string[];
  readonly delays: readonly string[];
  readonly transitions: readonly MachineTransitionEdge[];
}

export interface CheckMachineDriftOptions {
  readonly eventToAction?:
    | Readonly<Record<string, string>>
    | ((event: string) => string | null | undefined);
  readonly ignoreMachineEvents?: readonly string[];
  readonly ignoreSpecActions?: readonly string[];
  readonly specStates?: readonly string[] | null;
  readonly stateMap?: Readonly<Record<string, string>>;
  readonly ignoreMachineStates?: readonly string[];
}

export interface MachineDriftReport {
  readonly ok: boolean;
  readonly machineId: string;
  readonly module: string;
  readonly structure: MachineStructure;
  readonly metadata: ModelMetadata;
  readonly unmappedMachineEvents: readonly string[];
  readonly unmappedSpecActions: readonly string[];
  readonly unmappedMachineStates: readonly string[];
  readonly unmappedSpecStates: readonly string[];
  readonly summary: string;
}

export interface MachineJsonLike {
  readonly id?: string;
  readonly version?: string;
  readonly initial?: string;
  readonly states?: Record<string, unknown>;
  readonly on?: Record<string, unknown>;
  readonly after?: Record<string, unknown>;
  readonly invoke?: unknown;
  readonly context?: unknown;
}

export declare function extractMachineStructure(
  machineJson: MachineJsonLike,
): MachineStructure;

export declare function checkMachineDrift(
  machineJson: MachineJsonLike,
  modelOrMetadata: Model | ModelMetadata,
  options?: CheckMachineDriftOptions,
): MachineDriftReport;

export declare function machineToTlaSkeleton(
  machineJson: MachineJsonLike,
  options?: {
    readonly moduleName?: string;
    readonly stateVar?: string;
  },
): {
  readonly moduleName: string;
  readonly tla: string;
  readonly cfg: string;
  readonly structure: MachineStructure;
};
