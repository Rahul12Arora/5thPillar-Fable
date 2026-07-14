import { z } from 'zod';
import { phoneE164Schema } from '@fifth-pillar/shared';

export const otpRequestSchema = z.object({
  phone: phoneE164Schema,
});

export const otpVerifySchema = z.object({
  phone: phoneE164Schema,
  otp: z.string().regex(/^\d{6}$/, 'OTP is 6 digits'),
});

export const emailAttachSchema = z.object({
  email: z.string().email().max(254),
});

export const emailVerifySchema = z.object({
  token: z.string().min(10),
});
