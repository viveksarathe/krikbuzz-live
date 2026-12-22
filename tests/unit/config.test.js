import { describe, expect, it } from 'vitest';
import { readConfig } from '../../apps/api/src/config.js';

describe('configuration', () => {
  it('has local defaults', () => expect(readConfig({}).PORT).toBe(3000));
  it('accepts a valid port string', () => expect(readConfig({ PORT: '4000' }).PORT).toBe(4000));
  it('rejects invalid ports', () => expect(() => readConfig({ PORT: 'broken' })).toThrow('PORT'));
  it('rejects invalid pool size', () => expect(() => readConfig({ DB_POOL_MAX: '0' })).toThrow('DB_POOL_MAX'));
});
