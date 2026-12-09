import { sessionRequest } from './auth-client';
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
    /** Borrar el grupo (A5): solo el administrador de la organización. */
    delete: boolean;
    editRoster: boolean; viewCollectiveRoster: boolean;
  };
}
export interface GroupSettings {
  membersVisibleToWorkers: boolean;   // I9
  collectiveRosterVisible: boolean;   // C5
  absenceReasonVisible: boolean;      // F1
  shiftAndAbsenceSameDay: boolean;    // C4
  /** O2: 'shared' = mismo turno para todos; 'individual' = turnos distintos. */
  rosterMode: 'individual' | 'shared';
  holidaysVisible: boolean;           // H1
  /** Comunidad autónoma de los festivos; null = solo los de toda España. */
  holidayRegion: string | null;
  /** Descansos y horas (B2): avisar, descanso mínimo entre turnos y máximo por semana, en horas. */
  restCheck: boolean;
  minRestHours: number;
  maxWeekHours: number;
}
export interface Invitation { token: string; createdAt: string }
export interface InvitationPreview {
  groupId: string; groupName: string; organizationName: string; alreadyMember: boolean; requestPending: boolean;
}
export interface JoinRequest { id: string; userId: string; name: string; email: string; createdAt: string }
/** Correo, modalidad y permiso de invitar solo llegan a los administradores. */
export interface Member { id: string; name: string; role: GroupRole; email?: string; accessMode?: string; canInvite?: boolean }

/** Tipo de turno o de ausencia de un grupo (B1, T1, T2). */
export interface ShiftType {
  id: string;
  kind: 'shift' | 'absence';
  name: string;
  color: string;
  startsAt: string | null;
  endsAt: string | null;
  /** Segundo tramo del horario partido (C1). */
  startsAt2: string | null;
  endsAt2: string | null;
  isHealth: boolean;
  /** Ausencia de la lista fija: se modifica, pero no se retira. */
  fixed: boolean;
  archived: boolean;
  /** Abreviatura para las casillas, distinta de las demás del grupo (V3): «Ma», o «Mañ» y «Mar» si chocan. */
  abbr: string;
}
export type ShiftTypeInput = {
  kind: 'shift' | 'absence'; name: string; color: string;
  startsAt: string | null; endsAt: string | null;
  startsAt2: string | null; endsAt2: string | null; isHealth: boolean;
};

/** Lo que tiene una persona un día. Un día sin nada es Libre (C2). */
/**
 * De quién es: una persona (userId), un empleado ficticio (placeholderId, O4) o
 * el grupo entero (los dos nulos: el «turno del grupo», O2).
 */
export interface RosterAssignment {
  userId: string | null;
  placeholderId: string | null;
  day: string;
  shiftTypeId: string;
  source: 'personal' | 'group' | 'placeholder' | 'plan';
}
export interface Placeholder { id: string; name: string; archived: boolean }
/** Ciclo guardado del grupo (P4): secuencia de tipos que se repite en bucle. */
export interface Pattern { id: string; name: string; steps: string[] }
/** A quién se aplica un ciclo (P3). */
export type PatternTarget = { kind: 'group' } | { kind: 'user'; id: string } | { kind: 'placeholder'; id: string };
/**
 * Aviso de descansos y horas (B2) de una fila («u:<id>», «p:<id>» o «plan»):
 * 'rest' en el día que empieza sin el descanso mínimo (hours = descanso que
 * queda), o 'week' en el lunes de una semana que pasa del máximo (hours = horas de la semana).
 */
export interface RestWarning { owner: string; day: string; kind: 'rest' | 'week'; hours: number }

/** Un festivo: de toda España, de la comunidad o local del grupo. */
export interface Holiday { day: string; name: string; scope: 'national' | 'regional' | 'local' }
export interface HolidayYear {
  year: number;
  official: Holiday[];
  local: (Holiday & { id: string })[];
  /** Si la app tiene ya los festivos del BOE de ese año. */
  hasOfficialData: boolean;
}

export interface RosterPeriod {
  from: string;
  to: string;
  /** Quienes salen: todo el grupo, o solo tú si el cuadrante colectivo está oculto (C5). */
  members: { id: string; name: string }[];
  /** Solo para administradores (O5). */
  placeholders: Placeholder[];
  assignments: RosterAssignment[];
  types: ShiftType[];
  /** Festivos del periodo, si el grupo los marca (H1). */
  holidays: Holiday[];
  /** Avisos de descansos y horas (B2); solo llegan al administrador. Puede faltar con una API anterior. */
  warnings?: RestWarning[];
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Llama a la API con la sesión (la del teléfono o la del navegador). */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const session = await sessionRequest();
  const headers: Record<string, string> = { ...session.headers };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
    credentials: session.credentials,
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
  deleteOrganization: (orgId: string) => request<{ deleted: boolean }>('DELETE', `/organizations/${orgId}`),
  group: (groupId: string) => request<Group>('GET', `/groups/${groupId}`),
  deleteGroup: (groupId: string) => request<{ deleted: boolean }>('DELETE', `/groups/${groupId}`),
  invitation: (groupId: string) => request<Invitation>('GET', `/groups/${groupId}/invitation`),
  revokeInvitation: (groupId: string) => request<{ revoked: boolean }>('POST', `/groups/${groupId}/invitation/revoke`),
  joinRequests: (groupId: string) => request<JoinRequest[]>('GET', `/groups/${groupId}/join-requests`),
  resolveJoinRequest: (groupId: string, requestId: string, approve: boolean) =>
    request<{ status: string }>('POST', `/groups/${groupId}/join-requests/${requestId}/${approve ? 'approve' : 'reject'}`),
  updateGroupSettings: (groupId: string, settings: Partial<GroupSettings>) =>
    request<GroupSettings>('PATCH', `/groups/${groupId}/settings`, settings),
  members: (groupId: string) => request<Member[]>('GET', `/groups/${groupId}/members`),
  setCanInvite: (groupId: string, userId: string, canInvite: boolean) =>
    request<{ canInvite: boolean }>('PATCH', `/groups/${groupId}/members/${userId}`, { canInvite }),
  previewInvitation: (token: string) => request<InvitationPreview>('GET', `/invitations/${enc(token)}`),
  holidays: (groupId: string, year: number) => request<HolidayYear>('GET', `/groups/${groupId}/holidays?year=${year}`),
  addHoliday: (groupId: string, day: string, name: string) =>
    request<Holiday & { id: string }>('POST', `/groups/${groupId}/holidays`, { day, name }),
  removeHoliday: (groupId: string, holidayId: string) => request<{ deleted: boolean }>('DELETE', `/groups/${groupId}/holidays/${holidayId}`),
  roster: (groupId: string, from: string, to: string) =>
    request<RosterPeriod>('GET', `/groups/${groupId}/roster?from=${from}&to=${to}`),
  setRosterDay: (groupId: string, userId: string, day: string, shiftTypeIds: string[]) =>
    request<RosterAssignment[]>('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { shiftTypeIds }),
  setPlanDay: (groupId: string, day: string, shiftTypeIds: string[]) =>
    request<RosterAssignment[]>('PUT', `/groups/${groupId}/roster/plan/${day}`, { shiftTypeIds }),
  setPlaceholderDay: (groupId: string, placeholderId: string, day: string, shiftTypeIds: string[]) =>
    request<RosterAssignment[]>('PUT', `/groups/${groupId}/roster/placeholders/${placeholderId}/${day}`, { shiftTypeIds }),
  patterns: (groupId: string) => request<Pattern[]>('GET', `/groups/${groupId}/patterns`),
  createPattern: (groupId: string, name: string, steps: string[]) =>
    request<Pattern>('POST', `/groups/${groupId}/patterns`, { name, steps }),
  updatePattern: (groupId: string, patternId: string, input: { name?: string; steps?: string[]; archived?: true }) =>
    request<Pattern>('PATCH', `/groups/${groupId}/patterns/${patternId}`, input),
  previewPattern: (groupId: string, patternId: string, target: PatternTarget, from: string, to: string) =>
    request<{ conflicts: number }>('POST', `/groups/${groupId}/patterns/${patternId}/preview`, { target, from, to }),
  applyPattern: (groupId: string, patternId: string, target: PatternTarget, from: string, to: string, keepManual: boolean) =>
    request<{ filled: number }>('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { target, from, to, keepManual }),
  createPlaceholder: (groupId: string, name: string) =>
    request<Placeholder>('POST', `/groups/${groupId}/roster/placeholders`, { name }),
  updatePlaceholder: (groupId: string, placeholderId: string, input: { name?: string; archived?: true }) =>
    request<Placeholder>('PATCH', `/groups/${groupId}/roster/placeholders/${placeholderId}`, input),
  replacePlaceholder: (groupId: string, placeholderId: string, userId: string, from: string) =>
    request<{ moved: number }>('POST', `/groups/${groupId}/roster/placeholders/${placeholderId}/replace`, { userId, from }),
  shiftTypes: (groupId: string) => request<ShiftType[]>('GET', `/groups/${groupId}/shift-types`),
  createShiftType: (groupId: string, input: ShiftTypeInput) =>
    request<ShiftType>('POST', `/groups/${groupId}/shift-types`, input),
  updateShiftType: (groupId: string, typeId: string, input: Partial<Omit<ShiftTypeInput, 'kind'>> & { archived?: boolean }) =>
    request<ShiftType>('PATCH', `/groups/${groupId}/shift-types/${typeId}`, input),
  joinWithInvitation: (token: string) => request<{ requestId: string; status: 'pending' }>('POST', `/invitations/${enc(token)}/join`),
};

/** Mensaje legible de cualquier error. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
