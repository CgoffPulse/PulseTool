import { describe, expect, it } from 'vitest';
import { emailInitials } from './utils';

describe('emailInitials', () => {
  it('takes the first letter of up to two parts of the local part', () => {
    expect(emailInitials('christian.flores@pulsecommunityagency.com')).toBe('CF');
    expect(emailInitials('christian@pulsecommunityagency.com')).toBe('C');
    expect(emailInitials('ana_maria-lopez@x.com')).toBe('AM');
  });
  it('never returns an empty string', () => {
    expect(emailInitials('@x.com')).toBe('?');
    expect(emailInitials('')).toBe('?');
  });
});
