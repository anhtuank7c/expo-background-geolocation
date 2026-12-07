import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { BatchHandler, IngestPipeline, SubmitResult } from '../../application/ingest-pipeline';
import type { Logger } from '../logger';
import { decodeFixes, encodeFixes } from '../fix-codec';

const STREAM_KEY = 'ingest:stream';
const GROUP = 'ingest:workers';
const BLOCK_MS = 5000;
const BATCH_COUNT = 20;

/**
 * Decouples accepting an upload from processing it. `submit` XADDs the batch and
 * returns immediately (the HTTP layer acks fast, so a spike is absorbed by the
 * stream rather than back-pressuring request handlers). A consumer-group worker
 * drains the stream and runs the handler — persistence and fan-out then scale
 * with the number of workers, independently of ingest.
 *
 * At-least-once: a batch is XACKed only after the handler succeeds, so a crash
 * mid-process redelivers it (idempotent writes make the retry safe). A handler
 * error is logged and the message ACKed to avoid a poison-message loop — a real
 * system would route it to a dead-letter stream instead.
 */
export class RedisStreamIngestPipeline implements IngestPipeline {
  private readonly consumer = `worker-${randomUUID()}`;
  private running = false;
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly producer: Redis,
    private readonly blocking: Redis,
    private readonly handler: BatchHandler,
    private readonly logger: Logger,
  ) {}

  async submit(driverId: string, fixes: Parameters<BatchHandler>[1]): Promise<SubmitResult> {
    if (fixes.length === 0) return { accepted: 0, queued: true };
    await this.producer.xadd(STREAM_KEY, '*', 'driverId', driverId, 'fixes', encodeFixes(fixes));
    return { accepted: fixes.length, queued: true };
  }

  async start(): Promise<void> {
    // Create the group (and the stream) if absent; ignore "already exists".
    try {
      await this.producer.xgroup('CREATE', STREAM_KEY, GROUP, '$', 'MKSTREAM');
    } catch (err) {
      if (!(err instanceof Error) || !err.message.includes('BUSYGROUP')) throw err;
    }
    this.running = true;
    this.loop = this.drain();
    this.logger.info({ consumer: this.consumer }, 'ingest stream worker started');
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop; // let the in-flight BLOCK return
  }

  private async drain(): Promise<void> {
    while (this.running) {
      let response: unknown;
      try {
        response = await this.blocking.xreadgroup(
          'GROUP',
          GROUP,
          this.consumer,
          'COUNT',
          BATCH_COUNT,
          'BLOCK',
          BLOCK_MS,
          'STREAMS',
          STREAM_KEY,
          '>',
        );
      } catch (err) {
        if (!this.running) break;
        this.logger.error({ err }, 'xreadgroup failed; backing off');
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      if (!response) continue; // BLOCK timed out — loop to re-check `running`

      for (const [, entries] of response as [string, [string, string[]][]][]) {
        for (const [id, fields] of entries) {
          await this.process(id, fields);
        }
      }
    }
  }

  private async process(id: string, fields: string[]): Promise<void> {
    try {
      const map = fieldsToMap(fields);
      const driverId = map.driverId;
      const encoded = map.fixes;
      if (driverId && encoded) {
        await this.handler(driverId, decodeFixes(encoded));
      }
    } catch (err) {
      this.logger.error({ err, id }, 'ingest handler failed; dropping message');
    } finally {
      await this.blocking.xack(STREAM_KEY, GROUP, id);
    }
  }
}

function fieldsToMap(fields: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const key = fields[i];
    const value = fields[i + 1];
    if (key !== undefined && value !== undefined) map[key] = value;
  }
  return map;
}
