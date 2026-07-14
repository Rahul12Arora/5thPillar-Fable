import { isProd } from '../../config/env.js';

/**
 * SMS provider abstraction. Phase 1 local dev uses the mock (M1 requirement);
 * a real gateway adapter implements this same interface later.
 */
export interface SmsProvider {
  sendOtp(phoneE164: string, otp: string): Promise<void>;
}

class MockSmsProvider implements SmsProvider {
  /** Test hook: last OTP per phone, so tests can complete the flow. */
  readonly sent = new Map<string, string>();

  async sendOtp(phoneE164: string, otp: string): Promise<void> {
    this.sent.set(phoneE164, otp);
    // Deliberate console (not pino): pino redacts otp/phone (§8.7), but the
    // local mock must show the code or nobody can log in during development.
    console.log(`[MOCK SMS] OTP for ${phoneE164}: ${otp}`);
  }
}

export const mockSms = new MockSmsProvider();

export function getSmsProvider(): SmsProvider {
  if (isProd) throw new Error('No production SMS provider configured — wire a gateway adapter');
  return mockSms;
}
