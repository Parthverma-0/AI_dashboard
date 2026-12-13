import { describe, expect, it, vi } from 'vitest';
import { handleAdminRequest, temporaryPassword, type AdminBackend } from '../../supabase/functions/_shared/adminUsers.ts';
import { parseCsv } from '../../src/lib/csv.ts';

describe('parseCsv', () => {
  it('handles quotes, commas, CRLF, a byte-order mark and blank lines', () => {
    expect(parseCsv('\uFEFFFull_Name,email\r\n"Rao, A ""Ani""",a@x.edu\r\n\r\n')).toEqual([{ full_name: 'Rao, A "Ani"', email: 'a@x.edu' }]);
  });
  it('returns nothing for an empty file', () => expect(parseCsv('')).toEqual([]));
});

const backend = (over: Partial<AdminBackend> = {}): AdminBackend => ({
  isActiveAdmin: async (id) => id === 'admin',
  createAuthUser: vi.fn(async () => 'new-id'), deleteAuthUser: vi.fn(async () => {}),
  setPassword: vi.fn(async () => {}), setBanned: vi.fn(async () => {}), rpc: vi.fn(async () => {}),
  updateProfile: vi.fn(async () => {}), ...over,
});
const student = { role: 'student', full_name: 'A', email: 'a@x.edu', identifier: '1', department_id: 'd' };

describe('admin account service', () => {
  it('refuses anyone who is not an active administrator', async () => {
    for (const caller of [null, 'teacher']) {
      await expect(handleAdminRequest(backend(), caller, { action: 'create', user: student })).rejects.toMatchObject({ status: 403 });
    }
  });
  it('removes the login if the profile cannot be created', async () => {
    const b = backend({ rpc: async () => { throw new Error('duplicate key value violates unique constraint'); } });
    await expect(handleAdminRequest(b, 'admin', { action: 'create', user: student })).rejects.toThrow(/already in use/);
    expect(b.deleteAuthUser).toHaveBeenCalledWith('new-id');
  });
  it('imports students only and reports each failure', async () => {
    const result: any = await handleAdminRequest(backend(), 'admin', { action: 'import', users: [student, { ...student, role: 'admin' }, { ...student, email: 'bad' }] });
    expect(result.created).toHaveLength(1);
    expect(result.failed).toHaveLength(2);
  });
  it('will not deactivate the caller', async () => {
    await expect(handleAdminRequest(backend(), 'admin', { action: 'set_active', user_id: 'admin', active: false })).rejects.toThrow(/own account/);
  });
  it('generates distinct temporary passwords', () => {
    expect(temporaryPassword()).not.toBe(temporaryPassword());
    expect(temporaryPassword()).toHaveLength(14);
  });
});
