// Privileged account operations. Runs only on the server; the caller's identity
// comes from the verified token, never from the request body.

export interface AdminBackend {
  isActiveAdmin(userId: string): Promise<boolean>;
  createAuthUser(email: string, password: string): Promise<string>;
  deleteAuthUser(id: string): Promise<void>;
  setPassword(id: string, password: string): Promise<void>;
  setBanned(id: string, banned: boolean): Promise<void>;
  rpc(fn: string, args: Record<string, unknown>): Promise<void>;
  updateProfile(id: string, patch: { is_active?: boolean; must_change_password?: boolean }): Promise<void>;
}

export interface NewUser {
  role: 'student' | 'teacher' | 'admin';
  full_name: string;
  email: string;
  identifier: string;
  department_id: string | null;
  section_id?: string | null;
}

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const MAX_BATCH = 100;

export function temporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function validate(u: NewUser) {
  if (!u || !['student', 'teacher', 'admin'].includes(u.role)) throw new RequestError('Unknown role');
  if (!u.full_name?.trim()) throw new RequestError('Full name is required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email ?? '')) throw new RequestError('A valid email is required');
  if (u.role !== 'admin' && (!u.identifier?.trim() || !u.department_id)) throw new RequestError('ID number and department are required');
}

async function create(backend: AdminBackend, actor: string, user: NewUser) {
  validate(user);
  const password = temporaryPassword();
  const id = await backend.createAuthUser(user.email.trim().toLowerCase(), password);
  try {
    await backend.rpc('admin_provision_user', {
      p_actor: actor, p_user: id, p_role: user.role, p_full_name: user.full_name, p_email: user.email,
      p_identifier: user.identifier ?? '', p_department: user.department_id, p_section: user.section_id ?? null, p_must_change: true,
    });
  } catch (error) {
    await backend.deleteAuthUser(id); // never leave a login without a profile
    throw error;
  }
  return { id, email: user.email, password };
}

const friendly = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (/already|duplicate|unique/i.test(message)) return 'That email or ID number is already in use';
  return message;
};

export async function handleAdminRequest(backend: AdminBackend, callerId: string | null, body: any) {
  if (!callerId || !(await backend.isActiveAdmin(callerId))) throw new RequestError('Administrator access required', 403);

  switch (body?.action) {
    case 'create':
      try { return await create(backend, callerId, body.user); }
      catch (error) { throw new RequestError(friendly(error)); }

    case 'import': {
      const users: NewUser[] = body.users;
      if (!Array.isArray(users) || !users.length || users.length > MAX_BATCH) throw new RequestError(`Send between 1 and ${MAX_BATCH} users`);
      const created = [], failed = [];
      for (const user of users) {
        if (user.role !== 'student') { failed.push({ email: user.email, error: 'Only students can be imported' }); continue; }
        try { created.push(await create(backend, callerId, user)); }
        catch (error) { failed.push({ email: user.email, error: friendly(error) }); }
      }
      await backend.rpc('admin_record_import', { p_actor: callerId, p_created: created.length, p_failed: failed.length });
      return { created, failed };
    }

    case 'set_active': {
      const { user_id, active } = body;
      if (user_id === callerId) throw new RequestError('You cannot deactivate your own account');
      await backend.updateProfile(user_id, { is_active: !!active });
      await backend.setBanned(user_id, !active);
      return { ok: true };
    }

    case 'reset_password': {
      const password = temporaryPassword();
      await backend.setPassword(body.user_id, password);
      await backend.updateProfile(body.user_id, { must_change_password: true });
      return { password };
    }

    default:
      throw new RequestError('Unknown action');
  }
}
