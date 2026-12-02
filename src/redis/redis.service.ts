import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Redis Service
 *
 * Provides Redis caching functionality with graceful degradation.
 * If Redis is unavailable, the service will log warnings but allow the app to continue.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private isConnected = false;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    const redisEnabled =
      this.configService.get<string>('REDIS_ENABLED', 'true') === 'true';

    if (!redisEnabled) {
      this.logger.warn('Redis is disabled via configuration');
      return;
    }

    try {
      const host = this.configService.get<string>('REDIS_HOST', 'localhost');
      const port = this.configService.get<number>('REDIS_PORT', 6379);
      const password = this.configService.get<string>('REDIS_PASSWORD');
      const db = this.configService.get<number>('REDIS_DB', 0);
      const tls =
        this.configService.get<string>('REDIS_TLS', 'false') === 'true';

      this.client = new Redis({
        host,
        port,
        password,
        db,
        tls: tls ? {} : undefined,
        connectTimeout: 5000,
        commandTimeout: 5000,
        enableOfflineQueue: false,
        retryStrategy: (times) => {
          return Math.min(times * 50, 2000);
        },
        maxRetriesPerRequest: 3,
      });

      this.client.on('ready', () => {
        this.isConnected = true;
        this.logger.log('Redis connected successfully');
      });

      this.client.on('error', (error) => {
        this.isConnected = false;
        this.logger.error(
          `Redis connection error: ${this.getErrorMessage(error)}`,
        );
      });

      this.client.on('close', () => {
        this.isConnected = false;
        this.logger.warn('Redis connection closed');
      });

      this.client.on('end', () => {
        this.isConnected = false;
      });

      // Test connection
      await this.client.ping();
      this.logger.log(`Redis connected to ${host}:${port}`);
    } catch (error) {
      this.isConnected = false;
      if (
        ['production', 'staging'].includes(
          this.configService.get('NODE_ENV', 'development'),
        )
      ) {
        this.client?.disconnect();
        this.client = null;
        throw new Error('Redis unavailable during startup', { cause: error });
      }
      this.logger.error(
        `Failed to initialize Redis: ${this.getErrorMessage(error)}`,
      );
      this.logger.warn('Application will continue without Redis caching');
    }
  }

  async onModuleDestroy() {
    const client = this.client;
    this.client = null;
    this.isConnected = false;
    if (!client) {
      return;
    }

    try {
      await client.quit();
      this.logger.log('Redis connection closed');
    } catch (error) {
      client.disconnect();
      this.logger.error(
        `Failed to close Redis gracefully: ${this.getErrorMessage(error)}`,
      );
    }
  }

  /** Atomic commands used by authentication must fail closed on outages. */
  async eval(
    script: string,
    numberOfKeys: number,
    ...args: (string | number)[]
  ): Promise<unknown> {
    if (!this.client || !this.isConnected) {
      throw new Error('Redis unavailable for atomic operation');
    }
    return this.client.eval(script, numberOfKeys, ...args);
  }

  async scan(
    cursor: string,
    options: { match: string; count: number },
  ): Promise<{ cursor: string; keys: string[] }> {
    if (!this.client || !this.isConnected) {
      throw new Error('Redis unavailable for scan');
    }
    if (
      !/^\d+$/.test(cursor) ||
      !Number.isSafeInteger(options.count) ||
      options.count < 1
    ) {
      throw new Error('Invalid Redis scan options');
    }
    const [nextCursor, keys] = await this.client.scan(
      cursor,
      'MATCH',
      options.match,
      'COUNT',
      options.count,
    );
    return { cursor: nextCursor, keys };
  }

  /**
   * Get a value from Redis
   */
  async get(key: string): Promise<string | null> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping GET for key: ${key}`);
      return null;
    }

    try {
      return await this.client.get(key);
    } catch (error) {
      this.logger.error(
        `Redis GET error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      return null;
    }
  }

  /**
   * Set a value in Redis with optional TTL
   */
  async set(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping SET for key: ${key}`);
      return false;
    }

    try {
      if (ttlSeconds) {
        await this.client.setex(key, ttlSeconds, value);
      } else {
        await this.client.set(key, value);
      }
      return true;
    } catch (error) {
      this.logger.error(
        `Redis SET error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  /**
   * Set a key only if it does not exist (SETNX) with optional TTL.
   *
   * `true` means Redis definitely created the key. `false` means the key
   * already existed OR the attempt could not be verified (Redis unavailable or
   * errored). Callers must never treat `false` as permission to send; a failed
   * Redis claim can only be compensated by a durable database claim.
   */
  async setnx(
    key: string,
    value: string,
    ttlSeconds?: number,
  ): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(
        `Redis unavailable, SETNX failed closed for key: ${key}`,
      );
      return false;
    }

    try {
      let res: 'OK' | null;
      if (ttlSeconds) {
        res = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
      } else {
        res = await this.client.set(key, value, 'NX');
      }
      return res === 'OK';
    } catch (error) {
      this.logger.error(
        `Redis SETNX error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  /**
   * Delete a key from Redis
   */
  async del(key: string): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping DEL for key: ${key}`);
      return false;
    }

    try {
      await this.client.del(key);
      return true;
    } catch (error) {
      this.logger.error(
        `Redis DEL error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  /**
   * Add one or more members to a Redis set
   */
  async sAdd(key: string, ...members: string[]): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping SADD for key: ${key}`);
      return false;
    }

    try {
      await this.client.sadd(key, ...members);
      return true;
    } catch (error) {
      this.logger.error(
        `Redis SADD error for key ${key}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  /**
   * Remove one or more members from a Redis set
   */
  async sRemove(key: string, ...members: string[]): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping SREM for key: ${key}`);
      return false;
    }

    try {
      await this.client.srem(key, ...members);
      return true;
    } catch (error) {
      this.logger.error(
        `Redis SREM error for key ${key}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  /**
   * Get all members of a Redis set (empty array when unavailable)
   */
  async sMembers(key: string): Promise<string[]> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping SMEMBERS for key: ${key}`);
      return [];
    }

    try {
      return await this.client.smembers(key);
    } catch (error) {
      this.logger.error(
        `Redis SMEMBERS error for key ${key}: ${(error as Error).message}`,
      );
      return [];
    }
  }

  /**
   * Return remaining TTL in seconds for a key (-1 = no TTL, -2 = missing, null = unavailable)
   */
  async ttl(key: string): Promise<number | null> {
    if (!this.client || !this.isConnected) {
      this.logger.debug(`Redis unavailable, skipping TTL for key: ${key}`);
      return null;
    }

    try {
      return await this.client.ttl(key);
    } catch (error) {
      this.logger.error(
        `Redis TTL error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      return null;
    }
  }

  /**
   * Execute a Lua script via the client's defineCommand-free script runner.
   * The script is loaded with SCRIPT LOAD and executed with EVALSHA, so no
   * dynamic string evaluation is performed on the Node side.
   */
  async runScript(
    script: string,
    numKeys: number,
    ...args: (string | Buffer | number)[]
  ): Promise<unknown> {
    if (!this.client || !this.isConnected) {
      this.logger.error('Redis unavailable, failing closed for script');
      throw new Error('Redis unavailable (Fail Closed)');
    }

    try {
      const sha = await this.client.script('LOAD', script);
      return await this.client.evalsha(sha as string, numKeys, ...args);
    } catch (error) {
      this.logger.error(`Redis script error: ${this.getErrorMessage(error)}`);
      throw new Error('Redis operation failed (Fail Closed)', {
        cause: error,
      });
    }
  }

  /**
   * Return remaining TTL in milliseconds for a key
   */
  async pttl(key: string): Promise<number> {
    if (!this.client || !this.isConnected) {
      this.logger.error('Redis unavailable, failing closed for rate limit');
      throw new Error('Redis unavailable (Fail Closed)');
    }

    try {
      return await this.client.pttl(key);
    } catch (error) {
      this.logger.error(
        `Redis PTTL error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      throw new Error('Redis operation failed (Fail Closed)', {
        cause: error,
      });
    }
  }

  /**
   * Check if key exists
   */
  async exists(key: string): Promise<number> {
    if (!this.client || !this.isConnected) {
      this.logger.error('Redis unavailable, failing closed for rate limit');
      throw new Error('Redis unavailable (Fail Closed)');
    }

    try {
      return await this.client.exists(key);
    } catch (error) {
      this.logger.error(
        `Redis EXISTS error for key ${key}: ${this.getErrorMessage(error)}`,
      );
      throw new Error('Redis operation failed (Fail Closed)', {
        cause: error,
      });
    }
  }

  /**
   * Check if Redis is healthy and connected
   */
  async isHealthy(): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      return false;
    }

    try {
      const result = await this.client.ping();
      return result === 'PONG';
    } catch (error) {
      this.logger.error(
        `Redis health check failed: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  /**
   * Flush all Redis data (use with extreme caution)
   */
  async flushall(): Promise<boolean> {
    if (!this.client || !this.isConnected) {
      this.logger.warn('Redis unavailable, skipping FLUSHALL');
      return false;
    }

    try {
      await this.client.flushall();
      this.logger.warn('Redis flushed all data');
      return true;
    } catch (error) {
      this.logger.error(`Redis FLUSHALL error: ${this.getErrorMessage(error)}`);
      return false;
    }
  }

  /**
   * Get Redis connection status
   */
  getStatus(): { connected: boolean; enabled: boolean } {
    return {
      connected: this.isConnected,
      enabled: this.client !== null,
    };
  }

  /**
   * Get the underlying Redis client (use with caution)
   */
  getClient(): Redis | null {
    return this.client;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
