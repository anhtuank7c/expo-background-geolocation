import type { LocationFix } from '../domain/entities';

/** Processes one driver's batch: resolve order, persist, broadcast. */
export type BatchHandler = (driverId: string, fixes: LocationFix[]) => Promise<void>;

export interface SubmitResult {
  readonly accepted: number;
  /** true → handed to a queue for async processing; false → processed inline. */
  readonly queued: boolean;
}

/**
 * The seam between accepting an upload and processing it. The inline pipeline
 * processes synchronously (single-node default); the Redis Streams pipeline
 * enqueues and acks fast, with a worker draining the stream — so a traffic spike
 * is absorbed by the stream instead of back-pressuring the HTTP layer, and
 * persistence/fan-out scale independently of ingest.
 */
export interface IngestPipeline {
  submit(driverId: string, fixes: LocationFix[]): Promise<SubmitResult>;
  /** Start the consumer (no-op for the inline pipeline). */
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Default: run the handler in the request, so the ack reflects real processing. */
export class InlineIngestPipeline implements IngestPipeline {
  constructor(private readonly handler: BatchHandler) {}

  async submit(driverId: string, fixes: LocationFix[]): Promise<SubmitResult> {
    if (fixes.length === 0) return { accepted: 0, queued: false };
    await this.handler(driverId, fixes);
    return { accepted: fixes.length, queued: false };
  }

  async start(): Promise<void> {
    /* nothing to start */
  }

  async stop(): Promise<void> {
    /* nothing to stop */
  }
}
