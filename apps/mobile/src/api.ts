import { authClient } from './auth-client';
import { API_URL } from './config';

export type OrganizationRole = 'org_admin' | 'member';
export type GroupRole = 'admin' | 'worker';

export interface Organization { id: string; name: string; role: OrganizationRole }
export interface Me { id: string; email: string; name: string; organizations: Organization[] }
export interface GroupSummary { id: string; name: string }
export interface Group {
  id: string;
  name: string;
  organizationId: string;
  myRole: GroupRole | null;
  settings: GroupSettings;
  permissions: {
    invite: boolean; revokeInvitation: boolean; resolveJoinRequests: boolean; grantInvite: boolean;
    viewMembers: boolean; configure: boolean;
  };
}
export interface GroupSettings { membersVisibleToWorkers: boolean }
export interface Invitation { token: string; createdAt: string }
export interface InvitationPreview {
  groupId: string; groupName: string; organizationName: string; alreadyMember: boolean; requestPending: boolean;
}
export interface JoinRequest { id: string; userId: string; name: string; email: string; createdAt: string }
/** Correo, modalidad y permiso de invitar solo llegan a los administradores. */
export interface Member { id: string; name: string; role: GroupRole; email?: string; accessMode?: string; canInvite?: boolean }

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

const enc = encodeURIComponent;

export const api = {
  me: () => request<Me>('GET', '/me'),
  createOrganization: (name: string) => request<Organization>('POST', '/organizations', { name }),
  groups: (orgId: string) => request<GroupSummary[]>('GET', `/organizations/${orgId}/groups`),
  createGroup: (orgId: string, name: string) => request<GroupSummary>('POST', `/organizations/${orgId}/groups`, { name }),
  group: (groupId: string) => request<Group>('GET', `/groups/${groupId}`),
  invitation: (groupId: string) => request<Invitation>('GET', `/groups/${groupId}/invitation`),
  revokeInvitation: (groupId: string) => request<{ revoked: boolean }>('POST', `/groups/${groupId}/invitation/revoke`),
  joinRequests: (groupId: string) => request<JoinRequest[]>('GET', `/groups/${groupId}/join-requests`),
  resolveJoinRequest: (groupId: string, requestId: string, approve: boolean) =>
    request<{ status: string }>('POST', `/groups/${groupId}/join-requests/${requestId}/${approve ? 'approve' : 'reject'}`),
  updateGroupSettings: (groupId: string, settings: GroupSettings) =>
    request<GroupSettings>('PATCH', `/groups/${groupId}/settings`, settings),
  members: (groupId: string) => request<Member[]>('GET', `/groups/${groupId}/members`),
  setCanInvite: (groupId: string, userId: string, canInvite: boolean) =>
    request<{ canInvite: boolean }>('PATCH', `/groups/${groupId}/members/${userId}`, { canInvite }),
  previewInvitation: (token: string) => request<InvitationPreview>('GET', `/invitations/${enc(token)}`),
  joinWithInvitation: (token: string) => request<{ requestId: string; status: 'pending' }>('POST', `/invitations/${enc(token)}/join`),
};

/** Mensaje legible de cualquier error. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
