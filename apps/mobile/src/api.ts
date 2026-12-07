import { authClient } from './auth-client';
import { API_URL } from './config';

export type OrganizationRole = 'org_admin' | 'member';

export interface Organization {
  id: string;
  name: string;
  role: OrganizationRole;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  organizations: Organization[];
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Llama a la API con la sesión guardada en el teléfono. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const cookie = await authClient.getCookie();
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
    credentials: 'omit', // la cookie va a mano en la cabecera
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (data as { message?: string | string[] } | null)?.message;
    throw new ApiError(res.status, Array.isArray(message) ? message.join('\n') : message ?? `Error ${res.status}`);
  }
  return data as T;
}

export const api = {
  me: () => request<Me>('GET', '/me'),
  createOrganization: (name: string) => request<Organization>('POST', '/organizations', { name }),
};
