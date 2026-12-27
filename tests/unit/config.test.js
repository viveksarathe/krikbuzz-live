import { describe, expect, it } from 'vitest';
import { readConfig, readAuthConfig } from '../../apps/api/src/config.js';
import { randomBytes } from 'node:crypto';

describe('configuration', () => {
  it('has local defaults', () => expect(readConfig({}).PORT).toBe(3000));
  it('binds to loopback by default and permits a container bind', () => {
    expect(readConfig({}).API_HOST).toBe('127.0.0.1');
    expect(readConfig({ API_HOST: '0.0.0.0' }).API_HOST).toBe('0.0.0.0');
    expect(() => readConfig({ API_HOST: 'example.test' })).toThrow('API_HOST');
  });
  it('accepts a valid port string', () => expect(readConfig({ PORT: '4000' }).PORT).toBe(4000));
  it('rejects invalid ports', () => expect(() => readConfig({ PORT: 'broken' })).toThrow('PORT'));
  it('rejects invalid pool size', () => expect(() => readConfig({ DB_POOL_MAX: '0' })).toThrow('DB_POOL_MAX'));
});

describe('authentication configuration', () => {
  it('requires a canonical base64url secret encoding 32 random bytes, without echoing the input', () => {
    expect(() => readAuthConfig({})).toThrow('JWT_SECRET');
    expect(() => readAuthConfig({ JWT_SECRET: 'short-test-value' })).toThrow(/^Invalid configuration: JWT_SECRET$/);
    expect(() => readAuthConfig({ JWT_SECRET: randomBytes(31).toString('base64url') })).toThrow('JWT_SECRET');
  });

  it('defaults to a one-hour TTL and rejects an invalid duration', () => {
    const secret = randomBytes(32);
    const env = { JWT_SECRET: secret.toString('base64url') };
    expect(readAuthConfig(env)).toEqual({ secret, ttl: '1h', fanTtl: '24h' });
    expect(readAuthConfig({ ...env, JWT_TTL: '2h' }).fanTtl).toBe('2h');
    expect(readAuthConfig({ ...env, FAN_JWT_TTL: '12h' }).fanTtl).toBe('12h');
    expect(() => readAuthConfig({ ...env, JWT_TTL: '0s' })).toThrow('JWT_TTL');
  });
});

it('defaults to a two-second tick and rejects invalid simulator cadence', () => {
  expect(readConfig({}).SIM_INTERVAL_MS).toBe(2000);
  expect(readConfig({ SIM_INTERVAL_MS: '2500' }).SIM_INTERVAL_MS).toBe(2500);
  expect(readConfig({ SIM_INTERVAL_MS: '3000' }).SIM_INTERVAL_MS).toBe(2750);
  for (const value of ['0', '-1', 'NaN', '1.5', '3001']) {
    expect(() => readConfig({ SIM_INTERVAL_MS: value })).toThrow('SIM_INTERVAL_MS');
  }
});
