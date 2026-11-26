// ---------------------------------------------------------------------------
// ComfyUI API typings (checked against ComfyUI 0.43 server.py / execution.py)
// ---------------------------------------------------------------------------

/** Node ids in an API prompt are string keys ("3", "lora_1", ...). */
export type NodeId = string;

/** A connection: [source node id, source output index]. */
export type Link = [NodeId, number];

export type Primitive = string | number | boolean | null;
export type InputValue = Primitive | Link | Primitive[] | Record<string, unknown>;

export interface ApiNode {
  class_type: string;
  inputs: Record<string, InputValue>;
  _meta?: { title?: string };
}

/** API-format prompt ("Save (API)" export): node id -> node. */
export type ApiPrompt = Record<NodeId, ApiNode>;

export function isLink(v: unknown): v is Link {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number';
}

// ---------------------------------------------------------------------------
// REST payloads
// ---------------------------------------------------------------------------

export type PreviewMethod = 'default' | 'none' | 'auto' | 'latent2rgb' | 'taesd';

export interface PromptRequest {
  prompt: ApiPrompt;
  client_id: string;
  /** Put the prompt at the front of the queue. */
  front?: boolean;
  extra_data?: {
    /** Per-prompt preview override (execution.py -> set_preview_method). */
    preview_method?: PreviewMethod;
    extra_pnginfo?: Record<string, unknown>;
    [k: string]: unknown;
  };
}

export interface PromptResponse {
  prompt_id: string;
  number: number;
  node_errors: Record<NodeId, NodeError>;
}

export interface NodeErrorDetail {
  type: string;
  message: string;
  details: string;
  extra_info?: Record<string, unknown>;
}

export interface NodeError {
  errors: NodeErrorDetail[];
  dependent_outputs: NodeId[];
  class_type: string;
}

export interface PromptErrorResponse {
  error: { type: string; message: string; details: string; extra_info?: unknown };
  node_errors: Record<NodeId, NodeError>;
}

export interface ImageRef {
  filename: string;
  subfolder: string;
  type: 'output' | 'temp' | 'input';
}

export interface UploadResponse {
  name: string;
  subfolder: string;
  type: 'input' | 'temp' | 'output';
}

/** queue entries: [number, prompt_id, prompt, extra_data, outputs_to_execute, ...] */
export type QueueEntry = [number, string, ApiPrompt, Record<string, unknown>, NodeId[], ...unknown[]];

export interface QueueState {
  queue_running: QueueEntry[];
  queue_pending: QueueEntry[];
}

export interface HistoryEntry {
  prompt: QueueEntry;
  outputs: Record<NodeId, { images?: ImageRef[]; [k: string]: unknown }>;
  status: { status_str: 'success' | 'error'; completed: boolean; messages: [string, Record<string, unknown>][] };
}

export type History = Record<string, HistoryEntry>;

// ---------------------------------------------------------------------------
// /object_info
// ---------------------------------------------------------------------------

/** Legacy combo: [string[], opts]; v3 combo: ["COMBO", {options}]; scalar: ["INT", opts]. */
export type InputSpec = [string | string[], Record<string, unknown>?];

export interface NodeDef {
  input: {
    required?: Record<string, InputSpec>;
    optional?: Record<string, InputSpec>;
    hidden?: Record<string, unknown>;
  };
  input_order?: { required?: string[]; optional?: string[] };
  output: string[];
  output_name: string[];
  name: string;
  display_name: string;
  category: string;
  output_node: boolean;
}

export type ObjectInfo = Record<string, NodeDef>;

// ---------------------------------------------------------------------------
// WebSocket messages (JSON frames)
// ---------------------------------------------------------------------------

export interface WsStatus {
  type: 'status';
  data: { status: { exec_info: { queue_remaining: number } }; sid?: string };
}
export interface WsExecutionStart {
  type: 'execution_start';
  data: { prompt_id: string; timestamp: number };
}
export interface WsExecutionCached {
  type: 'execution_cached';
  data: { prompt_id: string; nodes: NodeId[]; timestamp: number };
}
export interface WsExecuting {
  type: 'executing';
  /** node === null means the prompt finished. */
  data: { prompt_id: string; node: NodeId | null; display_node?: NodeId };
}
export interface WsProgress {
  type: 'progress';
  data: { prompt_id: string; node: NodeId; value: number; max: number };
}
export interface WsProgressState {
  type: 'progress_state';
  data: {
    prompt_id: string;
    nodes: Record<NodeId, { value: number; max: number; state: 'pending' | 'running' | 'finished' | 'error'; node_id: NodeId; display_node_id?: NodeId }>;
  };
}
export interface WsExecuted {
  type: 'executed';
  data: { prompt_id: string; node: NodeId; display_node?: NodeId; output: { images?: ImageRef[]; [k: string]: unknown } };
}
export interface WsExecutionSuccess {
  type: 'execution_success';
  data: { prompt_id: string; timestamp: number };
}
export interface WsExecutionError {
  type: 'execution_error';
  data: {
    prompt_id: string;
    node_id: NodeId;
    node_type: string;
    exception_message: string;
    exception_type: string;
    traceback: string[];
  };
}
export interface WsExecutionInterrupted {
  type: 'execution_interrupted';
  data: { prompt_id: string; node_id: NodeId; node_type: string; executed: NodeId[] };
}

export type WsMessage =
  | WsStatus
  | WsExecutionStart
  | WsExecutionCached
  | WsExecuting
  | WsProgress
  | WsProgressState
  | WsExecuted
  | WsExecutionSuccess
  | WsExecutionError
  | WsExecutionInterrupted;

/** Binary frames: 4-byte big-endian event type, then payload (server.py BinaryEventTypes). */
export enum BinaryEventType {
  PreviewImage = 1,
  UnencodedPreviewImage = 2,
  Text = 3,
  PreviewImageWithMetadata = 4,
}

export interface PreviewFrame {
  blob: Blob;
  promptId?: string;
  nodeId?: NodeId;
}

// ---------------------------------------------------------------------------
// Studio domain types
// ---------------------------------------------------------------------------
