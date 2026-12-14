import { sessionRequest } from './auth-client';
import { API_URL } from './config';

export type OrganizationRole = 'org_admin' | 'member';
export type GroupRole = 'admin' | 'worker';

/** `photo`: foto de la organización (U2), data URL o null. */
/** Histórico de una persona un año: días librados de cada tipo y días de cada permiso. */
export interface MemberSummary {
  year: number;
  name: string;
  /** Como en el reparto: no cuentan «Libre», el saliente de noche ni las ausencias de salud. */
  daysOff: { night: number; weekendNight: number; weekend: number; other: number };
  permissions: { shiftTypeId: string; days: number }[];
}

export interface Organization { id: string; name: string; role: OrganizationRole; photo?: string | null }
export interface Me { id: string; email: string; name: string; photo?: string | null; organizations: Organization[] }
/** Perfil de una persona (U1). `photo`: data URL o null. */
export interface Profile {
  id: string; name: string; email: string;
  position: string | null; badgeNumber: string | null; startDate: string | null;
  photo: string | null;
}
export interface MemberProfile extends Profile {
  joinedAt: string;
  role: GroupRole;
  /** Para nombrar administradores de la organización (A8). Pueden faltar con una API anterior. */
  organizationId?: string;
  orgAdmin?: boolean;
  canManageOrganization?: boolean;
  /** Quien mira puede quitarla del grupo (A9). */
  canRemove?: boolean;
}
export interface GroupSummary { id: string; name: string }
export interface Group {
  id: string;
  name: string;
  organizationId: string;
  /** Foto de la organización (U2). Puede faltar con una API anterior. */
  organizationPhoto?: string | null;
  myRole: GroupRole | null;
  /** Administra la organización del grupo. Puede faltar con una API anterior. */
  myOrganizationAdmin?: boolean;
  /** Además de organizar, trabaja en el grupo (A10). Puede faltar con una API anterior. */
  iWork?: boolean;
  settings: GroupSettings;
  /** Intercambio de turnos activado (R10). Puede faltar con una API anterior. */
  swapsEnabled?: boolean;
  /** Funciones del grupo (A11): pedir días libres y saldos. Pueden faltar con una API anterior. */
  requestsEnabled?: boolean;
  balancesEnabled?: boolean;
  permissions: {
    invite: boolean; revokeInvitation: boolean; resolveJoinRequests: boolean; grantInvite: boolean;
    viewMembers: boolean; configure: boolean;
    /** Borrar el grupo (A5): solo el administrador de la organización. */
    delete: boolean;
    editRoster: boolean; viewCollectiveRoster: boolean;
    /** Hacer solicitudes (R1): miembros con la modalidad «con solicitudes». */
    createRequest: boolean;
    /** Aprobar solicitudes (R2): administradores y el responsable delegado. */
    resolveRequests: boolean;
  };
}
/** Intercambio de turnos (R10): quien propone da su turno del día A por el del compañero del día B. */
export interface ShiftSwap {
  id: string;
  requesterId: string; requesterName: string;
  partnerId: string; partnerName: string;
  dayA: string; dayB: string;
  /** Turno que tenía cada uno cada día al proponerlo; null, ninguno. */
  requesterA: string | null; partnerA: string | null; requesterB: string | null; partnerB: string | null;
  note: string | null;
  status: 'proposed' | 'accepted' | 'done' | 'declined' | 'rejected' | 'cancelled';
  resolvedByName: string | null; resolutionNote: string | null;
}
export interface SwapSettings { enabled: boolean; needsApproval: boolean }
export interface SwapsOverview extends SwapSettings {
  rosterVisible: boolean; canPropose: boolean; canApprove: boolean; canConfigure: boolean;
  partners: { id: string; name: string }[];
  mine: ShiftSwap[];
  /** Para quien aprueba: los que esperan visto bueno y los últimos resueltos. */
  pending: ShiftSwap[]; recent: ShiftSwap[];
}
/** Histórico de solicitudes e intercambios (R11). */
/**
 * Comparativa entre empleados (R11b, R11c): en un año, de cada uno (también los
 * ficticios), los días de cada permiso en el cuadrante y los pedidos aún
 * pendientes, y los días librados de cada tipo.
 */
export interface Comparison {
  year: number;
  years: number[];
  types: { id: string; name: string; color: string }[];
  people: {
    /** `u:` persona, `p:` ficticio. */
    key: string;
    name: string;
    placeholder: boolean;
    daysOff: { night: number; weekendNight: number; weekend: number; other: number };
    items: { shiftTypeId: string; approved: number; pending: number }[];
  }[];
}
export interface HistoryFilter { userId?: string; year?: number; status?: ShiftRequest['status'] }
export interface HistoryPage {
  canSeeAll: boolean;
  /** La comparativa entre empleados: solo quien administra el grupo. */
  canCompare: boolean;
  entries: ({ kind: 'request'; request: ShiftRequest } | { kind: 'swap'; swap: ShiftSwap })[];
  hasMore: boolean;
  years: number[];
  people: { id: string; name: string }[];
  /** Nombre de cada turno o ausencia, también de los retirados. */
  typeNames: Record<string, string>;
}
/** Un aviso (N1): de una solicitud, un intercambio, un cambio de cuadrante o alguien que pide entrar en el grupo. */
export interface AppNotification {
  id: string;
  groupId: string;
  kind: 'request' | 'swap' | 'roster' | 'join';
  /** Nombre del grupo. */
  title: string;
  body: string;
  link: 'solicitudes' | 'intercambios' | 'cuadrante' | 'requests';
  /** En los de cuadrante, el primer día cambiado. */
  day: string | null;
  read: boolean;
  createdAt: string;
}
export interface Notifications { unread: number; items: AppNotification[] }
export interface GroupFeatures { requestsEnabled: boolean; swapsEnabled: boolean; balancesEnabled: boolean }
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
export interface Member { id: string; name: string; role: GroupRole; organizationAdmin?: boolean; email?: string; accessMode?: string; canInvite?: boolean }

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
  /** Los trabajadores lo pueden pedir (R1). */
  requestable: boolean;
  /** Días al año de esta ausencia en el grupo (R3); null, sin saldo. */
  annualDays: number | null;
  /** Turno de noche, para las normas de reparto (R9). */
  isNight: boolean;
  /** Orden del permiso en las normas de reparto (R9). */
  allocationOrder: number | null;
  /** Ausencia de la lista fija: se modifica, pero no se retira. */
  fixed: boolean;
  /** Cuál de la lista fija es: 'free' (Libre), 'post_night' (Saliente), 'vacation'… Puede faltar con una API anterior. */
  systemKey?: string | null;
  archived: boolean;
  /** Abreviatura para las casillas, distinta de las demás del grupo (V3): «Ma», o «Mañ» y «Mar» si chocan. */
  abbr: string;
}
export type ShiftTypeInput = {
  kind: 'shift' | 'absence'; name: string; color: string;
  startsAt: string | null; endsAt: string | null;
  startsAt2: string | null; endsAt2: string | null; isHealth: boolean;
  requestable?: boolean;
  annualDays?: number | null;
  isNight?: boolean;
};

/** Saldo de una ausencia un año (R3): lo que tiene, lo gastado, lo pedido pendiente y lo que queda. */
export interface BalanceItem {
  shiftTypeId: string;
  allowed: number;
  /** Cantidad ajustada solo a esta persona. */
  adjusted: boolean;
  used: number;
  pending: number;
  /** Puede ser negativo si se ha pasado. */
  remaining: number;
}
export type BalanceCounts = 'work_days' | 'calendar_days';
export interface BalancesOverview {
  year: number;
  counts: BalanceCounts;
  canConfigure: boolean;
  people: { userId: string; name: string; items: BalanceItem[] }[];
}

/** Una solicitud de un trabajador (R1): un turno o una ausencia de un día a otro. */
export interface ShiftRequest {
  id: string;
  userId: string;
  userName: string;
  shiftTypeId: string;
  from: string;
  to: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string | null;
  resolutionNote: string | null;
  /** Solo en las pendientes: días que descontaría (R4) y el saldo de esa ausencia (R3), si lo lleva. */
  days?: number;
  balance?: Omit<BalanceItem, 'shiftTypeId'> | null;
  /** Para quien aprueba: días que, con lo pedido, superan el límite del grupo (R6). */
  fullDays?: DayLoad[];
}
/** Ocupación de un día (R6): personas que ya libran y las que lo han pedido. */
export interface DayLoad {
  day: string; approved: number; pending: number;
  limit?: number;
  /** Con las normas de reparto activadas (R8): quienes lo piden, en orden, y a quién le tocaría. */
  ranking?: Ranked[];
}
/** Tipo de día para el reparto (R9). Los festivos cuentan como fin de semana. */
export type DayKind = 'weekend' | 'night' | 'weekend_night' | 'other';
export interface Ranked {
  requestId: string; userId: string; userName: string; shiftTypeId: string;
  kind: DayKind;
  /** null si no se tienen en cuenta. */
  daysOff: number | null; seniority: string | null;
  /** Para desempatar (R9b): días librados en total o por ese motivo, sin vacaciones ni bajas. */
  taken: { by: 'total' | 'reason'; count: number } | null;
  wins: boolean;
  /** Empata por la última plaza: decide el administrador. */
  tied: boolean;
}
/** Parámetros de reparto (R9): solo cuentan los que activa el administrador. */
export type Criterion = 'reason' | DayKind | 'seniority';
/** Si siguen empatados (R9b): quien menos ha librado en total, quien menos por ese motivo, o decide el administrador. */
export type Tiebreak = 'total' | 'reason' | 'none';
export interface AllocationSettings {
  enabled: boolean;
  criteria: Criterion[];
  /** Con días librados y antigüedad activos, cuál va antes. */
  seniorityFirst: boolean;
  tiebreak: Tiebreak;
  /** Permisos que se pueden pedir, por nivel de preferencia; los del mismo nivel valen igual. Las vacaciones, siempre primero. */
  order: { id: string; name: string; vacation: boolean; level: number }[];
  /** `profileDate`: fecha de ingreso que la persona puso en su perfil (U1). */
  people: { userId: string; name: string; seniority: string | null; joinedAt: string; profileDate?: string | null }[];
}
/** Quién ha pedido días (R7). Sin motivo si es de salud y lo ve un compañero. */
export interface BoardEntry {
  id: string; userId: string; userName: string; shiftTypeId: string | null; from: string; to: string; status: 'pending' | 'approved';
}
/** Ajustes de las solicitudes del grupo: límite diario (R6) y visibilidad (R7). */
export interface GroupRules {
  dailyLimit: number | null; enabled: boolean; criteria: Criterion[]; seniorityFirst: boolean; tiebreak: Tiebreak;
  /** Permisos que se pueden pedir, por niveles (sin las vacaciones, que van siempre primero). */
  order: string[][];
}
export interface RequestSettings { dailyLimit: number | null; visibleToMembers: boolean }
/** Delegación de la aprobación (R2): solo llega a los administradores. */
export interface Delegation { enabled: boolean; delegateId: string | null; delegateName: string | null }
export interface RequestsOverview {
  canRequest: boolean;
  canApprove: boolean;
  mine: ShiftRequest[];
  pending: ShiftRequest[];
  recent: ShiftRequest[];
  board: BoardEntry[];
  /** Solo para administradores. */
  settings: RequestSettings | null;
  /** Cómo se decide quién libra si lo piden más de los que caben (R9c): lo ve todo el grupo. */
  rules?: GroupRules;
  delegation: Delegation | null;
}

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
  /** Ficticios retirados que aún guardan días, en cualquier fecha (solo administradores). */
  retired?: Placeholder[];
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
  profile: () => request<Profile>('GET', '/me/profile'),
  updateProfile: (input: { name: string; position: string | null; badgeNumber: string | null; startDate: string | null }) =>
    request<Profile>('PUT', '/me/profile', input),
  setProfilePhoto: (image: string) => request<Profile>('PUT', '/me/photo', { image }),
  removeProfilePhoto: () => request<Profile>('DELETE', '/me/photo'),
  /** Borrar mi cuenta (A7). No se puede deshacer. */
  deleteAccount: () => request<null>('DELETE', '/me'),
  /** Quitar a una persona del grupo (A9). */
  removeMember: (groupId: string, userId: string) => request<{ removed: boolean }>('DELETE', `/groups/${groupId}/members/${userId}`),
  setOrganizationAdmin: (orgId: string, userId: string, admin: boolean) =>
    request<{ userId: string; orgAdmin: boolean }>('PUT', `/organizations/${orgId}/admins/${userId}`, { admin }),
  memberProfile: (groupId: string, userId: string) => request<MemberProfile>('GET', `/groups/${groupId}/members/${userId}/profile`),
  setOrganizationPhoto: (orgId: string, image: string) => request<{ photo: string | null }>('PUT', `/organizations/${orgId}/photo`, { image }),
  removeOrganizationPhoto: (orgId: string) => request<{ photo: string | null }>('DELETE', `/organizations/${orgId}/photo`),
  notifications: () => request<Notifications>('GET', '/notifications'),
  /** Sin ids, todos. */
  readNotifications: (ids?: string[]) => request<Notifications>('POST', '/notifications/read', { ids }),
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
  /** Quien administra: también trabaja en el grupo o solo lo organiza (A10). */
  setIWork: (groupId: string, works: boolean) => request<Group>('PUT', `/groups/${groupId}/me/works`, { works }),
  /** Funciones del grupo (A11): apagadas, desaparecen del menú. */
  setGroupFeatures: (groupId: string, features: Partial<GroupFeatures>) =>
    request<GroupFeatures>('PATCH', `/groups/${groupId}/settings`, features),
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
  /** Borrar del todo un empleado ficticio, con todos sus días. */
  deletePlaceholder: (groupId: string, placeholderId: string) =>
    request<void>('DELETE', `/groups/${groupId}/roster/placeholders/${placeholderId}`),
  updatePlaceholder: (groupId: string, placeholderId: string, input: { name?: string; archived?: true }) =>
    request<Placeholder>('PATCH', `/groups/${groupId}/roster/placeholders/${placeholderId}`, input),
  replacePlaceholder: (groupId: string, placeholderId: string, userId: string, from: string) =>
    request<{ moved: number }>('POST', `/groups/${groupId}/roster/placeholders/${placeholderId}/replace`, { userId, from }),
  shiftTypes: (groupId: string) => request<ShiftType[]>('GET', `/groups/${groupId}/shift-types`),
  createShiftType: (groupId: string, input: ShiftTypeInput) =>
    request<ShiftType>('POST', `/groups/${groupId}/shift-types`, input),
  /** Histórico de una persona un año: lo ve ella y quien administra el grupo. */
  memberSummary: (groupId: string, userId: string, year: number) =>
    request<MemberSummary>('GET', `/groups/${groupId}/members/${userId}/summary?year=${year}`),
  /** Histórico de un empleado ficticio: solo para quien administra. */
  placeholderSummary: (groupId: string, placeholderId: string, year: number) =>
    request<MemberSummary>('GET', `/groups/${groupId}/placeholders/${placeholderId}/summary?year=${year}`),
  balances: (groupId: string, year: number) => request<BalancesOverview>('GET', `/groups/${groupId}/balances?year=${year}`),
  setBalanceCounts: (groupId: string, counts: BalanceCounts) =>
    request<{ counts: BalanceCounts }>('PUT', `/groups/${groupId}/balances/settings`, { counts }),
  setAllowance: (groupId: string, userId: string, shiftTypeId: string, year: number, days: number | null) =>
    request<BalanceItem>('PUT', `/groups/${groupId}/balances/${userId}`, { shiftTypeId, year, days }),
  history: (groupId: string, filter: HistoryFilter, offset: number) => {
    const query = [`offset=${offset}`];
    if (filter.userId) query.push(`userId=${filter.userId}`);
    if (filter.year) query.push(`year=${filter.year}`);
    if (filter.status) query.push(`status=${filter.status}`);
    return request<HistoryPage>('GET', `/groups/${groupId}/history?${query.join('&')}`);
  },
  /** Turnos en el calendario del móvil (U6): el enlace secreto, o uno nuevo. */
  calendarFeed: () => request<{ token: string }>('GET', '/me/calendar-feed'),
  resetCalendarFeed: () => request<{ token: string }>('POST', '/me/calendar-feed/reset'),
  /** Avisos en el móvil (N2): la dirección de este móvil. */
  registerPushToken: (token: string) => request<void>('PUT', '/me/push-token', { token }),
  unregisterPushToken: (token: string) => request<void>('DELETE', '/me/push-token', { token }),
  compare: (groupId: string, year: number) => request<Comparison>('GET', `/groups/${groupId}/history/compare?year=${year}`),
  swaps: (groupId: string) => request<SwapsOverview>('GET', `/groups/${groupId}/swaps`),
  proposeSwap: (groupId: string, input: { partnerId: string; dayA: string; dayB: string; note?: string }) =>
    request<ShiftSwap>('POST', `/groups/${groupId}/swaps`, input),
  swapAction: (groupId: string, swapId: string, action: 'accept' | 'decline' | 'cancel' | 'approve' | 'reject', note?: string) =>
    request<ShiftSwap>('POST', `/groups/${groupId}/swaps/${swapId}/${action}`, { note: note || undefined }),
  setSwapSettings: (groupId: string, settings: SwapSettings) =>
    request<SwapSettings>('PUT', `/groups/${groupId}/swaps/settings`, settings),
  allocation: (groupId: string) => request<AllocationSettings>('GET', `/groups/${groupId}/allocation`),
  setAllocation: (groupId: string, settings: { enabled: boolean; criteria: Criterion[]; seniorityFirst: boolean; tiebreak: Tiebreak; order: string[][] }) =>
    request<AllocationSettings>('PUT', `/groups/${groupId}/allocation`, settings),
  setSeniority: (groupId: string, userId: string, seniority: string | null) =>
    request<{ userId: string; seniority: string | null }>('PUT', `/groups/${groupId}/allocation/people/${userId}`, { seniority }),
  setRequestSettings: (groupId: string, settings: RequestSettings) =>
    request<RequestSettings>('PUT', `/groups/${groupId}/requests/settings`, settings),
  requests: (groupId: string) => request<RequestsOverview>('GET', `/groups/${groupId}/requests`),
  createRequest: (groupId: string, input: { shiftTypeId: string; from: string; to: string; note?: string }) =>
    request<ShiftRequest>('POST', `/groups/${groupId}/requests`, input),
  cancelRequest: (groupId: string, requestId: string) => request<ShiftRequest>('POST', `/groups/${groupId}/requests/${requestId}/cancel`),
  resolveRequest: (groupId: string, requestId: string, approve: boolean, note?: string) =>
    request<ShiftRequest>('POST', `/groups/${groupId}/requests/${requestId}/${approve ? 'approve' : 'reject'}`, { note: note || undefined }),
  setDelegation: (groupId: string, enabled: boolean, delegateId: string | null) =>
    request<Delegation>('PUT', `/groups/${groupId}/requests/delegation`, { enabled, delegateId }),
  updateShiftType: (groupId: string, typeId: string, input: Partial<Omit<ShiftTypeInput, 'kind'>> & { archived?: boolean }) =>
    request<ShiftType>('PATCH', `/groups/${groupId}/shift-types/${typeId}`, input),
  joinWithInvitation: (token: string) => request<{ requestId: string; status: 'pending' }>('POST', `/invitations/${enc(token)}/join`),
};

/** Mensaje legible de cualquier error. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
