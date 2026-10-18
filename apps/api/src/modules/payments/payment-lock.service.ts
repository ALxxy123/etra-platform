import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Client, Pool } from "pg";
import { databaseConnection } from "../../database/database-tls";

/** A separate pool keeps lifecycle locks from starving normal ORM transactions. */
@Injectable()
export class PaymentLockService implements OnModuleDestroy {
  private readonly logger = new Logger(PaymentLockService.name);
  private readonly pool = new Pool({
    ...databaseConnection(
      process.env.DATABASE_URL,
      process.env.DATABASE_CA_CERT,
    ),
    max: 2,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    application_name: "etra-payment-locks",
  });

  constructor() {
    this.pool.on("error", (error) =>
      this.logger.error(`Payment lock connection failed: ${error.message}`),
    );
  }

  async run<T>(paymentId: string, work: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let locked = false;
    let destroy = false;
    try {
      const result = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [`etra:payment:${paymentId}`],
      );
      locked = result.rows[0]?.locked === true;
      if (!locked)
        throw new ServiceUnavailableException(
          "تجري معالجة العملية الآن، حاول بعد قليل.",
        );
      return await work();
    } finally {
      if (locked) {
        try {
          await client.query(
            "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
            [`etra:payment:${paymentId}`],
          );
        } catch {
          destroy = true;
        }
      }
      client.release(destroy);
    }
  }
  /**
   * Runs `work` only if no other worker (any process) is running the job
   * `name`; otherwise returns `{ skipped: true }` without waiting.
   *
   * Uses its own connection, not the two-connection lock pool: a job run can
   * last minutes and must not halve the capacity webhooks need for `run()`.
   */
  async runSingleton<T>(
    name: string,
    work: () => Promise<T>,
  ): Promise<{ skipped: true } | { skipped: false; result: T }> {
    const client = new Client({
      ...databaseConnection(process.env.DATABASE_URL, process.env.DATABASE_CA_CERT),
      application_name: `etra-job-${name}`,
      connectionTimeoutMillis: 5000,
    });
    await client.connect();
    const key = `etra:job:${name}`;
    try {
      const result = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [key],
      );
      if (result.rows[0]?.locked !== true) return { skipped: true };
      try {
        return { skipped: false, result: await work() };
      } finally {
        await client
          .query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [key])
          .catch(() => undefined);
      }
    } finally {
      // Ending the session also releases the lock if the unlock failed.
      await client.end().catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
