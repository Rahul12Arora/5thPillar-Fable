import 'dotenv/config';
import { z } from 'zod';

/**
 * All configuration comes from the environment (§11 — secrets via env only).
 * Defaults below are for local development against docker-compose services.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),

  MONGO_URI: z
    .string()
    .default('mongodb://localhost:27017/fifthpillar?replicaSet=rs0&directConnection=true'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_ACCESS_SECRET: z.string().default('dev-access-secret-change-me'),
  JWT_REFRESH_SECRET: z.string().default('dev-refresh-secret-change-me'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),

  PHONE_HASH_PEPPER: z.string().default('dev-pepper-change-me'),
  PHONE_ENC_KEY_BASE64: z.string().default('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='),

  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  /** Browser-reachable base URL for sanitized public media (bucket included). */
  S3_PUBLIC_URL: z.string().default('http://localhost:9000/media'),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('media'),
  S3_ACCESS_KEY: z.string().default('minioadmin'),
  S3_SECRET_KEY: z.string().default('minioadmin'),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  EMAIL_FROM: z.string().default('no-reply@fifthpillar.local'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
