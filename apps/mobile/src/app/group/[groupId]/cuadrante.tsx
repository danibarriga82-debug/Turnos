import { useLocalSearchParams, useRouter } from 'expo-router';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Switch, Text, TextInput } from '../../../ui';
import { showAlert } from '../../../alert';
import { api, errorMessage, type GroupSettings, type Holiday, type RestWarning, type Placeholder, type RosterAssignment, type ShiftType } from '../../../api';
import { authClient } from '../../../auth-client';
import {
  MONTHS, WEEKDAYS, addDays, capitalize, dayTitle, daysBetween, fromSpanishDate, movePeriod, periodOf, toSpanishDate, todayKey,
  type CalendarDay, type PeriodMode,
} from '../../../calendar';
import { HOLIDAY_RED, holidayDate, regionName } from '../../../holidays';
import { Screen, SheetScroll } from '../../../Screen';
import { Swipe } from '../../../Swipe';
import { abbrOf, hoursLabel, textColorOn } from '../../../shift-types';
import { colors, themed, tone } from '../../../theme';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { shareRoster } from '../../../share-roster';

type Who = 'mine' | 'group';
/**
 * Cada fila del cuadrante tiene una clave: «u:<id>» (una persona), «p:<id>» (un
 * empleado ficticio, O4) o «plan» (el turno del grupo, O2).
 */
interface Row { id: string; name: string }
interface Editing { key: string; name: string; day: string }

function ownerKey(a: RosterAssignment): string {
  return a.userId ? `u:${a.userId}` : a.placeholderId ? `p:${a.placeholderId}` : 'plan';
}

/** Festivos del periodo por día (H1), para marcar el número en rojo en cualquier vista. */
const Holidays = createContext<Map<string, Holiday[]>>(new Map());
const useHoliday = (day: string) => useContext(Holidays).get(day);

const MODES: { mode: PeriodMode; label: string }[] = [
  { mode: 'week', label: 'Semana' }, { mode: 'month', label: 'Mes' }, { mode: 'year', label: 'Año' },
];

/**
 * Cuadrante del grupo (C1 a C5, F1, V1): «Mi cuadrante» y el del grupo, por
 * semana, mes o año. El administrador toca una casilla para cambiarla.
 */
export default function RosterScreen() {
  // `day`: abrir en esa fecha (desde un aviso, N1).
  const { groupId, day } = useLocalSearchParams<{ groupId: string; day?: string }>();
  const { data: session } = authClient.useSession();
  const myId = session?.user.id;
  const router = useRouter();
  const [mode, setMode] = useState<PeriodMode>('month');
  const [anchor, setAnchor] = useState(() => (day && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) ? day : todayKey()));
  const [who, setWho] = useState<Who | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Día abierto en el calendario del grupo: lista de quién tiene qué.
  const [dayList, setDayList] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  const period = periodOf(mode, anchor);
  const groupLoad = useLoad(() => api.group(groupId), [groupId]);
  const rosterLoad = useLoad(() => api.roster(groupId, period.from, period.to), [groupId, period.from, period.to]);
  const group = groupLoad.data;
  // Mientras llega el periodo nuevo se sigue mostrando el anterior; solo se usan sus datos si coinciden.
  const roster = rosterLoad.data?.from === period.from ? rosterLoad.data : null;
  const error = groupLoad.error ?? rosterLoad.error;

  const header = (
    <>
      <View style={local.tabs}>
        {MODES.map((m) => (
          <Pressable key={m.mode} style={[local.tab, mode === m.mode && local.tabActive]} onPress={() => setMode(m.mode)}>
            <Text style={[local.tabText, mode === m.mode && local.tabTextActive]}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.actions}>
        <Pressable onPress={() => setAnchor(movePeriod(mode, anchor, -1))} style={local.arrow} accessibilityLabel="Anterior">
          <Text style={local.arrowText}>‹</Text>
        </Pressable>
        <Pressable style={styles.flex} onPress={() => setAnchor(todayKey())} accessibilityLabel="Volver a hoy">
          <Text style={[styles.section, local.periodTitle]}>{capitalize(period.title)}</Text>
        </Pressable>
        <Pressable onPress={() => setAnchor(movePeriod(mode, anchor, 1))} style={local.arrow} accessibilityLabel="Siguiente">
          <Text style={local.arrowText}>›</Text>
        </Pressable>
      </View>
    </>
  );

  if (!group || !roster) {
    return <Screen>{header}{error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator />}</Screen>;
  }

  // Quien solo organiza (A10) no tiene cuadrante propio: ve el del grupo.
  const isMember = group.myRole !== null && group.iWork !== false;
  const canSeeGroup = group.permissions.viewCollectiveRoster;
  const current: Who = who ?? (isMember ? 'mine' : 'group');
  const typeById = new Map(roster.types.map((t) => [t.id, t]));
  const byCell = new Map<string, ShiftType[]>();
  for (const a of roster.assignments) {
    const type = typeById.get(a.shiftTypeId);
    if (!type) continue;
    const key = `${ownerKey(a)}|${a.day}`;
    byCell.set(key, [...(byCell.get(key) ?? []), type]);
  }
  const cell = (key: string, day: string) => byCell.get(`${key}|${day}`) ?? [];
  const myKey = myId ? `u:${myId}` : undefined;
  const shared = group.settings.rosterMode === 'shared';
  // Filas del grupo: el turno del grupo (en «mismo turno para todos»), las personas y los ficticios.
  const rows: Row[] = [
    ...(shared && group.permissions.editRoster ? [{ id: 'plan', name: 'Turno del grupo' }] : []),
    ...roster.members.map((m) => ({ id: `u:${m.id}`, name: m.name })),
    ...roster.placeholders.map((p) => ({ id: `p:${p.id}`, name: `${p.name}${p.archived ? ' (retirado)' : ''}` })),
  ];
  const days = daysBetween(period.from, period.to);
  const today = todayKey();

  const openDay = (key: string, name: string, day: string) => {
    // Los días de un ficticio ya sustituido son historial: no se cambian.
    const archived = roster.placeholders.some((p) => p.archived && key === `p:${p.id}`);
    if (group.permissions.editRoster && !archived) setEditing({ key, name, day });
  };
  // En el año las casillas son muy pequeñas para tocarlas: tocar un mes lo abre.
  const openMonth = (month: string) => { setAnchor(`${month}-01`); setMode('month'); };

  const holidays = new Map<string, Holiday[]>();
  // Una API anterior a los festivos no los manda: se toma como que no hay ninguno.
  const holidayList = roster.holidays ?? [];
  for (const h of holidayList) holidays.set(h.day, [...(holidays.get(h.day) ?? []), h]);
  const usedTypes = roster.types.filter((t) => roster.assignments.some((a) => a.shiftTypeId === t.id));
  // Avisos de descansos (B2): «fila|día» del turno que empieza sin el descanso mínimo.
  const warningList = roster.warnings ?? [];
  const restDays = new Set(warningList.filter((w) => w.kind === 'rest').map((w) => `${w.owner}|${w.day}`));
  const restWarn = (key: string, day: string) => restDays.has(`${key}|${day}`);
  const anyRestWarn = (day: string) => rows.some((r) => restWarn(r.id, day));
  // En «Mi cuadrante», tocar un día enseña quién trabaja ese día (si se puede ver el del grupo);
  // desde ahí, quien administra cambia el día de cualquiera, también el suyo.
  // y quién lo tiene pedido, con un botón para pedirlo.
  const tapMyDay = (day: string) => setDayList(day);
  // Histórico de una persona: quien administra, el de cualquiera; cada trabajador, solo el suyo.
  const openSummary = (key: string) => {
    // Los empleados ficticios («p:») también tienen el suyo, solo para quien administra.
    const person = key.startsWith('u:') && (group.permissions.configure || key === myKey);
    const placeholder = key.startsWith('p:') && group.permissions.configure;
    if (!person && !placeholder) return null;
    return () => router.push({ pathname: '/group/[groupId]/resumen/[userId]',
      params: { groupId, userId: key.slice(2), ...(placeholder ? { ficticio: '1' } : {}) } });
  };
  const rowName = (key: string) => (key === myKey ? 'Tú' : rows.find((r) => r.id === key)?.name ?? '—');

  // Compartir o imprimir lo que se ve (U5): el grupo o, en «Mi cuadrante», solo tu fila.
  const share = async () => {
    setSharing(true);
    try {
      const myName = roster.members.find((m) => `u:${m.id}` === myKey)?.name ?? 'Tú';
      const printed = current === 'mine' && myKey ? [{ id: myKey, name: myName }] : rows;
      await shareRoster({ group: group.name, title: capitalize(period.title), days, rows: printed, cell, holidays: holidayList });
    } catch (e) {
      showAlert('No se ha podido compartir', errorMessage(e));
    } finally {
      setSharing(false);
    }
  };

  return (
    <Holidays.Provider value={holidays}>
    <Screen>
      {header}

      {/* Mío / Grupo */}
      {isMember && canSeeGroup && (
        <View style={local.tabs}>
          {(['mine', 'group'] as const).map((v) => (
            <Pressable key={v} style={[local.tab, current === v && local.tabActive]} onPress={() => setWho(v)}>
              <Text style={[local.tabText, current === v && local.tabTextActive]}>{v === 'mine' ? 'Mi cuadrante' : 'Grupo'}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <Swipe onNext={() => setAnchor(movePeriod(mode, anchor, 1))} onPrevious={() => setAnchor(movePeriod(mode, anchor, -1))}>
      {current === 'mine' && myId && mode === 'week' && (
        <MyWeek days={days} today={today} cell={(day) => cell(myKey!, day)} onPress={tapMyDay} />
      )}
      {current === 'mine' && myId && mode === 'month' && (
        <MyCalendar days={days} today={today} cell={(day) => cell(myKey!, day)} onPress={tapMyDay}
          warn={(day) => restWarn(myKey!, day)} />
      )}
      {current === 'mine' && myId && mode === 'year' && (
        <MyYear days={days} today={today} cell={(day) => cell(myKey!, day)} onPressMonth={openMonth} />
      )}
      {current === 'group' && mode === 'month' && (
        <GroupCalendar days={days} today={today} members={rows} cell={cell} onPress={setDayList} warn={anyRestWarn} />
      )}
      </Swipe>
      {current === 'mine' && myKey && (
        <Pressable onPress={openSummary(myKey)!}><Text style={styles.link}>Ver mi histórico de días librados</Text></Pressable>
      )}
      {current === 'group' && mode === 'month' && rows.length > 0 && <Text style={styles.section}>Por persona</Text>}
      {current === 'group' && (() => {
        const table = (
          <GroupTable days={days} today={today} members={rows} myId={myKey} cell={cell} compact={mode === 'year'} fit={mode === 'week'} warn={restWarn}
            onPress={(key, name, day) => openDay(key, name, day)} onPressMonth={openMonth} onPressName={openSummary} />
        );
        // La semana cabe entera: se puede deslizar. El mes y el año se mueven de lado, así que solo con las flechas.
        return mode === 'week'
          ? <Swipe onNext={() => setAnchor(movePeriod(mode, anchor, 1))} onPrevious={() => setAnchor(movePeriod(mode, anchor, -1))}>{table}</Swipe>
          : table;
      })()}

      {mode !== 'year' && (
        <Pressable style={styles.buttonSecondary} disabled={sharing} accessibilityRole="button" onPress={() => void share()}>
          {sharing ? <ActivityIndicator /> : <Text style={styles.buttonSecondaryText}>Compartir o imprimir {mode === 'month' ? 'el mes' : 'la semana'}</Text>}
        </Pressable>
      )}

      <Text style={styles.hint}>
        Los días vacíos son libres.
        {mode === 'year' ? ' Toca un mes para verlo en grande.'
          : current === 'mine' ? ' Toca un día para ver quién trabaja, quién lo tiene pedido o pedirlo.'
          : group.permissions.editRoster ? ' Toca una casilla para cambiarla.' : ''}
        {current === 'group' && (group.permissions.configure ? ' Toca un nombre para ver su histórico.' : isMember ? ' Toca «Tú» para ver tu histórico.' : '')}
      </Text>

      {usedTypes.length > 0 && (
        <View style={styles.wrap}>
          {usedTypes.map((t) => (
            <View key={t.id} style={local.legendItem}>
              <Chip type={t} />
              <Text style={styles.hint}>{t.name}</Text>
            </View>
          ))}
        </View>
      )}

      {mode !== 'year' && holidayList.length > 0 && (
        <View>
          <Text style={[styles.rowTitle, { fontWeight: '600', marginTop: 8 }]}>Festivos</Text>
          {holidayList.map((h) => (
            <Text key={`${h.day}${h.name}`} style={styles.hint}>
              <Text style={{ color: HOLIDAY_RED, fontWeight: '600' }}>{holidayDate(h)}</Text>{`  ${h.name}`}
            </Text>
          ))}
        </View>
      )}

      {warningList.length > 0 && <RestWarnings warnings={warningList} rowName={rowName} settings={group.settings} />}

      {group.permissions.editRoster && (
        <Planning groupId={groupId} shared={shared} members={roster.members} placeholders={roster.placeholders} retired={roster.retired ?? []}
          onChanged={() => { void groupLoad.reload(); void rosterLoad.reload(); }} />
      )}

      {group.permissions.configure && (
        <RosterSettings groupId={groupId} settings={group.settings} onChanged={() => { void groupLoad.reload(); void rosterLoad.reload(); }} />
      )}

      {dayList && (
        <DayList
          day={dayList} members={rows} myId={myKey} cell={cell} types={roster.types} canEdit={group.permissions.editRoster}
          groupId={groupId} canRequest={group.permissions.createRequest} today={today}
          onClose={() => setDayList(null)}
          onRequest={() => {
            // Pedir ese día (R1), con la fecha ya puesta. Se espera a que se cierre la hoja (iOS).
            const day = dayList;
            setDayList(null);
            setTimeout(() => router.push({ pathname: '/group/[groupId]/solicitudes/nueva', params: { groupId, day } }), 450);
          }}
          onPick={(key, name) => {
            // iOS no abre una hoja mientras otra se está cerrando: se espera a que termine.
            const day = dayList;
            setDayList(null);
            setTimeout(() => openDay(key, name, day), 450);
          }}
        />
      )}

      {editing && (
        <DayEditor
          groupId={groupId}
          editing={editing}
          types={roster.types.filter((t) => !t.archived)}
          current={cell(editing.key, editing.day)}
          allowMix={group.settings.shiftAndAbsenceSameDay}
          settings={group.settings}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void rosterLoad.reload(); }}
        />
      )}
    </Screen>
    </Holidays.Provider>
  );
}

/** Semana: un día por fila, con el nombre y el horario de lo que toca. */
function MyWeek({ days, today, cell, onPress }: {
  days: CalendarDay[]; today: string; cell: (day: string) => ShiftType[]; onPress: (day: string) => void;
}) {
  return (
    <View>
      {days.map((d) => {
        const types = cell(d.key);
        return (
          <Pressable key={d.key} style={[styles.row, styles.actions, d.weekday >= 5 && local.weekend]} onPress={() => onPress(d.key)}>
            <View style={local.weekDayLabel}>
              <Text style={[local.weekday, d.key === today && local.todayText]}>{WEEKDAYS[d.weekday]}</Text>
              <HolidayNumber day={d.key}>
                {(red) => <Text style={[local.weekDayNumber, red && local.holidayText, d.key === today && local.todayText]}>{d.number}</Text>}
              </HolidayNumber>
            </View>
            <Cell types={types} size={34} />
            <View style={styles.flex}>
              <HolidayName day={d.key} />
              {types.length === 0 && <Text style={styles.hint}>Libre</Text>}
              {types.map((t) => (
                <Text key={t.id} style={styles.rowTitle}>
                  {t.name}{t.kind === 'shift' && t.startsAt ? <Text style={styles.hint}>{`  ${hoursLabel(t)}`}</Text> : null}
                </Text>
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Año: doce meses pequeños, dos por fila. */
function MyYear({ days, today, cell, onPressMonth }: {
  days: CalendarDay[]; today: string; cell: (day: string) => ShiftType[]; onPressMonth: (month: string) => void;
}) {
  const months = [...new Set(days.map((d) => d.month))];
  return (
    <View style={local.yearGrid}>
      {months.map((month) => {
        const monthDays = days.filter((d) => d.month === month);
        const blanks = monthDays[0]?.weekday ?? 0;
        return (
          <Pressable key={month} style={local.miniMonth} onPress={() => onPressMonth(month)}>
            <Text style={local.miniTitle}>{MONTHS[Number(month.slice(5)) - 1]}</Text>
            <View style={local.week}>
              {Array.from({ length: blanks }, (_, i) => <View key={`b${i}`} style={local.miniCell} />)}
              {monthDays.map((d) => {
                const types = cell(d.key);
                return (
                  <View key={d.key} style={local.miniCell}>
                    <View style={[local.miniDot, { backgroundColor: types[0]?.color ?? (d.weekday >= 5 ? tone('#eceef1') : tone('#f6f7f9')) },
                      d.key === today && local.miniToday]} />
                  </View>
                );
              })}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Casilla de color con la abreviatura del turno o la ausencia. */
function Chip({ type, size = 30 }: { type: ShiftType; size?: number }) {
  return (
    <View style={[local.chip, { width: size, height: size, backgroundColor: type.color }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[local.chipText, { color: textColorOn(type.color) }]}>{abbrOf(type)}</Text>
    </View>
  );
}

/** Una casilla del cuadrante: vacía (Libre), un tipo, o dos (turno y ausencia, C4). */
function Cell({ types, size }: { types: ShiftType[]; size: number }) {
  if (types.length === 0) return <View style={{ width: size, height: size }} />;
  if (types.length === 1) return <Chip type={types[0]!} size={size} />;
  return (
    <View style={[local.chip, { width: size, height: size, overflow: 'hidden', flexDirection: 'row' }]}>
      {types.map((t) => (
        <View key={t.id} style={{ flex: 1, backgroundColor: t.color, alignItems: 'center', justifyContent: 'center' }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[local.chipTextSmall, { color: textColorOn(t.color) }]}>{abbrOf(t)}</Text>
        </View>
      ))}
    </View>
  );
}

/** Marca naranja «!» en la esquina de un día con aviso de descanso (B2). */
function WarnBadge({ small = false }: { small?: boolean }) {
  return (
    <View style={[local.warnBadge, small && local.warnBadgeSmall]} accessibilityLabel="Aviso de descanso">
      <Text style={[local.warnBadgeText, small && { fontSize: 9 }]}>!</Text>
    </View>
  );
}

/** «3 de marzo» */
function shortDate(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${d} de ${MONTHS[m! - 1]}`;
}

/** Lista de avisos de descansos y horas del periodo (B2); solo la ve el administrador. */
function RestWarnings({ warnings, rowName, settings }: {
  warnings: RestWarning[]; rowName: (key: string) => string; settings: GroupSettings;
}) {
  const MAX = 15;
  return (
    <View style={local.warnBox}>
      <Text style={[styles.rowTitle, { fontWeight: '600' }]}>Avisos de descanso y horas</Text>
      {warnings.slice(0, MAX).map((w) => (
        <Text key={`${w.owner}${w.day}${w.kind}`} style={styles.hint}>
          <Text style={{ fontWeight: '600', color: tone('#333') }}>{rowName(w.owner)}</Text>
          {w.kind === 'rest'
            ? `, ${shortDate(w.day)}: ${w.hours <= 0 ? 'el turno se solapa con el anterior' : `solo ${w.hours} h de descanso`} (mínimo ${settings.minRestHours} h)`
            : `, semana del ${shortDate(w.day)}: ${w.hours} h (máximo ${settings.maxWeekHours} h)`}
        </Text>
      ))}
      {warnings.length > MAX && <Text style={styles.hint}>Y {warnings.length - MAX} más.</Text>}
      <Text style={styles.hint}>Es solo un aviso: el cuadrante se guarda igual.</Text>
    </View>
  );
}

/** Da a `children` si el día es festivo, para pintar su número en rojo. */
function HolidayNumber({ day, children }: { day: string; children: (red: boolean) => ReactNode }) {
  return <>{children(!!useHoliday(day))}</>;
}

/** «Festivo: Fiesta Nacional de España», si el día lo es. */
function HolidayName({ day }: { day: string }) {
  const holiday = useHoliday(day);
  if (!holiday) return null;
  return <Text style={[styles.hint, local.holidayText]}>Festivo: {holiday.map((h) => h.name).join(' · ')}</Text>;
}

/**
 * Un día del calendario del mes: la casilla entera del color de lo que toca y
 * su abreviatura. Si ese día hay dos cosas (por ejemplo, turno y ausencia),
 * mitad y mitad, cada una con su color y su abreviatura.
 */
function DayBox({ day, today, types, warn = false, onPress }: {
  day: CalendarDay; today: string; types: ShiftType[]; warn?: boolean; onPress: () => void;
}) {
  const shown = types.slice(0, 2);
  const single = shown.length === 1 ? shown[0]! : null;
  const ink = single ? textColorOn(single.color) : tone('#333');
  const holiday = useHoliday(day.key);
  return (
    <Pressable onPress={onPress} accessibilityLabel={holiday ? `${day.number}, festivo: ${holiday.map((h) => h.name).join(', ')}` : undefined}
        style={[local.dayBox, shown.length === 0 && (day.weekday >= 5 ? local.weekend : local.emptyDay), day.key === today && local.todayBox]}>
        {shown.length === 2 && (
          <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
            {shown.map((t) => (
              <View key={t.id} style={[local.half, { backgroundColor: t.color }]}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}
                  style={[local.halfLabel, { color: textColorOn(t.color) }]}>{abbrOf(t)}</Text>
              </View>
            ))}
          </View>
        )}
        {single && <View style={[StyleSheet.absoluteFill, { backgroundColor: single.color }]} />}
        <Text style={[local.boxNumber, { color: ink }, shown.length === 2 && local.boxNumberOnHalves, holiday && local.boxNumberHoliday]}>{day.number}</Text>
        {single && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[local.boxLabel, { color: ink }]}>{abbrOf(single)}</Text>}
        {warn && <WarnBadge />}
      </Pressable>
  );
}

/**
 * Lo que se pinta un día en el calendario del grupo. Con el «Turno del grupo»
 * (O2), su turno. Si no, lo que más gente tiene ese día (hasta dos cosas).
 * Para ver a cada persona se toca el día.
 */
function groupDayTypes(members: { id: string }[], cell: (key: string, day: string) => ShiftType[], day: string): ShiftType[] {
  if (members.some((m) => m.id === 'plan')) return cell('plan', day);
  const count = new Map<string, { type: ShiftType; n: number }>();
  for (const m of members) {
    for (const t of cell(m.id, day)) {
      const c = count.get(t.id);
      if (c) c.n += 1;
      else count.set(t.id, { type: t, n: 1 });
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 2).map((c) => c.type);
}

/**
 * Mes en filas de 7 (de lunes a domingo). Todas las casillas miden lo mismo,
 * también los huecos antes del día 1 y después del último.
 */
function MonthGrid({ days, renderDay }: { days: CalendarDay[]; renderDay: (day: CalendarDay) => ReactNode }) {
  const blanks = days[0]?.weekday ?? 0;
  const slots: (CalendarDay | null)[] = [...Array<null>(blanks).fill(null), ...days];
  while (slots.length % 7) slots.push(null);
  const weeks = Array.from({ length: slots.length / 7 }, (_, i) => slots.slice(i * 7, i * 7 + 7));
  return (
    <View style={local.monthGrid}>
      <View style={local.monthRow}>
        {WEEKDAYS.map((w) => <Text key={w} style={[local.weekday, local.monthSlot]}>{w}</Text>)}
      </View>
      {weeks.map((week, i) => (
        <View key={i} style={local.monthRow}>
          {week.map((d, j) => <View key={d?.key ?? `b${j}`} style={local.monthSlot}>{d ? renderDay(d) : null}</View>)}
        </View>
      ))}
    </View>
  );
}

/** Casilla de la tabla de la semana que ocupa todo su hueco, del color de lo que toca. */
function FillCell({ types, weekend, warn = false }: { types: ShiftType[]; weekend: boolean; warn?: boolean }) {
  const single = types.length === 1 ? types[0]! : null;
  return (
    <View style={[local.fill, types.length === 0 && (weekend ? local.weekend : local.emptyDay)]}>
      {types.length > 1 && (
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          {types.map((t) => (
            <View key={t.id} style={{ flex: 1, backgroundColor: t.color, alignItems: 'center', justifyContent: 'center' }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}
                style={[local.chipTextSmall, { color: textColorOn(t.color) }]}>{abbrOf(t)}</Text>
            </View>
          ))}
        </View>
      )}
      {single && <View style={[StyleSheet.absoluteFill, { backgroundColor: single.color }]} />}
      {single && (
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
          style={[local.chipText, { color: textColorOn(single.color) }]}>{abbrOf(single)}</Text>
      )}
      {warn && <WarnBadge small />}
    </View>
  );
}

function MyCalendar({ days, today, cell, onPress, warn }: {
  days: CalendarDay[]; today: string; cell: (day: string) => ShiftType[]; onPress: (day: string) => void; warn: (day: string) => boolean;
}) {
  return (
    <MonthGrid days={days} renderDay={(d) => <DayBox day={d} today={today} types={cell(d.key)} warn={warn(d.key)} onPress={() => onPress(d.key)} />} />
  );
}

const EMPTY_GROUP = 'Aún no hay nadie en el grupo. Puedes preparar el cuadrante con empleados ficticios (abajo) o invitar a alguien.';
const CELL = 34;
const FIT_ROW = 44;
const FIT_NAME = 78;
const COMPACT = 8;
const COMPACT_ROW = 26;
const NAME_WIDTH = 92;

/**
 * Tabla del grupo: una fila por persona y una columna por día. En el año
 * (compact) las casillas son finas, sin letras, y se toca el mes para abrirlo.
 */
function GroupTable({ days, today, members, myId, cell, compact, fit = false, warn, onPress, onPressMonth, onPressName }: {
  days: CalendarDay[]; today: string; members: { id: string; name: string }[]; myId?: string;
  /** Tocar el nombre abre el histórico de esa persona, si se puede ver (null: no se puede). */
  onPressName: (key: string) => (() => void) | null;
  cell: (userId: string, day: string) => ShiftType[]; compact: boolean;
  /** Semana (V2): las 7 columnas ocupan el ancho de la pantalla, sin desplazarse. */
  fit?: boolean;
  /** Si una casilla tiene aviso de descanso (B2). */
  warn: (key: string, day: string) => boolean;
  onPress: (userId: string, name: string, day: string) => void; onPressMonth: (month: string) => void;
}) {
  const width = compact ? COMPACT : CELL;
  if (fit) {
    return (
      <View>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: FIT_NAME }} />
          {days.map((d) => (
            <View key={d.key} style={[local.headerCell, local.fitColumn, d.weekday >= 5 && local.weekend]}>
              <Text style={local.weekday}>{WEEKDAYS[d.weekday]}</Text>
              <HolidayNumber day={d.key}>{(red) => <Text style={[local.dayNumber, red && local.holidayText, d.key === today && local.today]}>{d.number}</Text>}</HolidayNumber>
            </View>
          ))}
        </View>
        {members.length === 0 && <Text style={[styles.hint, { marginTop: 8 }]}>{EMPTY_GROUP}</Text>}
        {members.map((m) => (
          <View key={m.id} style={[{ flexDirection: 'row', alignItems: 'center' }, m.id === myId && local.mineRow]}>
            <Pressable disabled={!onPressName(m.id)} onPress={onPressName(m.id) ?? undefined} style={[local.nameCell, { width: FIT_NAME, height: FIT_ROW }]}>
              <Text numberOfLines={2} style={[styles.rowTitle, { fontSize: 14 }, m.id === myId && local.mineName, !!onPressName(m.id) && local.nameLink]}>{m.id === myId ? 'Tú' : m.name}</Text>
            </Pressable>
            {days.map((d) => (
              <Pressable key={d.key} style={[local.fitColumn, local.fitCell, { height: FIT_ROW }]}
                onPress={() => onPress(m.id, m.name, d.key)}>
                <FillCell types={cell(m.id, d.key)} weekend={d.weekday >= 5} warn={warn(m.id, d.key)} />
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    );
  }
  if (members.length === 0) return <Text style={styles.hint}>{EMPTY_GROUP}</Text>;
  const months = [...new Set(days.map((d) => d.month))];
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: NAME_WIDTH }}>
        <View style={local.headerCell} />
        {members.map((m) => (
          <Pressable key={m.id} disabled={!onPressName(m.id)} onPress={onPressName(m.id) ?? undefined}
            style={[local.nameCell, compact && { height: COMPACT_ROW }, m.id === myId && local.mineRow]}>
            <Text numberOfLines={1} style={[styles.rowTitle, m.id === myId && local.mineName, !!onPressName(m.id) && local.nameLink]}>{m.id === myId ? 'Tú' : m.name}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          {compact ? (
            <View style={{ flexDirection: 'row' }}>
              {months.map((month) => (
                <Pressable key={month} onPress={() => onPressMonth(month)}
                  style={[local.headerCell, local.monthHeader, { width: days.filter((d) => d.month === month).length * width }]}>
                  <Text style={local.monthHeaderText}>{MONTHS[Number(month.slice(5)) - 1]}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={{ flexDirection: 'row' }}>
              {days.map((d) => (
                <View key={d.key} style={[local.headerCell, { width }, d.weekday >= 5 && local.weekend]}>
                  <Text style={local.weekday}>{WEEKDAYS[d.weekday]}</Text>
                  <HolidayNumber day={d.key}>{(red) => <Text style={[local.dayNumber, red && local.holidayText, d.key === today && local.today]}>{d.number}</Text>}</HolidayNumber>
                </View>
              ))}
            </View>
          )}
          {members.map((m) => (
            <View key={m.id} style={[{ flexDirection: 'row' }, m.id === myId && local.mineRow]}>
              {days.map((d) => compact ? (
                <View key={d.key} style={[local.compactCell, d.number === 1 && local.monthStart]}>
                  <View style={[local.compactBar, { backgroundColor: cell(m.id, d.key)[0]?.color ?? (d.weekday >= 5 ? tone('#eceef1') : tone('#f6f7f9')) },
                    d.key === today && local.miniToday]} />
                </View>
              ) : (
                <Pressable key={d.key} style={[local.tableCell, { width }, d.weekday >= 5 && (m.id === myId ? local.mineWeekend : local.weekend)]}
                  onPress={() => onPress(m.id, m.name, d.key)}>
                  <Cell types={cell(m.id, d.key)} size={CELL - 4} />
                  {warn(m.id, d.key) && <WarnBadge small />}
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

/** Calendario del grupo, del 1 al último día del mes: cada día, del color de lo que toca (groupDayTypes). */
function GroupCalendar({ days, today, members, cell, onPress, warn }: {
  days: CalendarDay[]; today: string; members: { id: string; name: string }[];
  cell: (userId: string, day: string) => ShiftType[]; onPress: (day: string) => void; warn: (day: string) => boolean;
}) {
  return (
    <MonthGrid days={days}
      renderDay={(d) => <DayBox day={d} today={today} types={groupDayTypes(members, cell, d.key)} warn={warn(d.key)} onPress={() => onPress(d.key)} />} />
  );
}

/** Un día del grupo: quién tiene qué. El administrador toca a una persona para cambiar su día. */
function DayList({ day, members, myId, cell, types, canEdit, groupId, canRequest, today, onClose, onPick, onRequest }: {
  day: string; members: { id: string; name: string }[]; myId?: string; cell: (userId: string, day: string) => ShiftType[];
  /** Los turnos del grupo, en su orden: así salen los bloques. */
  types: ShiftType[];
  canEdit: boolean; onClose: () => void; onPick: (userId: string, name: string) => void;
  /** Pedir ese día (R1): si se puede pedir y no ha pasado. */
  groupId: string; canRequest: boolean; today: string; onRequest: () => void;
}) {
  // Quién tiene pedido ese día: lo tuyo y, si se puede ver, lo de los demás (R7). La API ya filtra lo que no se ve.
  const { data: requests } = useLoad(() => api.requests(groupId), [groupId]);
  const asked = requests ? [
    ...requests.mine.filter((r) => r.status === 'pending' || r.status === 'approved')
      .map((r) => ({ id: r.id, userId: r.userId, name: 'Tú', shiftTypeId: r.shiftTypeId as string | null, from: r.from, to: r.to, status: r.status })),
    ...requests.board.map((r) => ({ ...r, name: r.userName })),
  ].filter((r) => r.from <= day && day <= r.to) : [];
  const typeById = new Map(types.map((t) => [t.id, t]));
  // Quién trabaja ese día, agrupado por turno (en el orden de los turnos), y quién no.
  const shiftOf = (id: string) => cell(id, day).filter((t) => t.kind === 'shift');
  const people = members.filter((m) => m.id !== 'plan');
  const shifts = [...new Map(people.flatMap((m) => shiftOf(m.id)).map((t) => [t.id, t])).values()]
    .sort((a, b) => types.findIndex((t) => t.id === a.id) - types.findIndex((t) => t.id === b.id));
  const off = people.filter((m) => shiftOf(m.id).length === 0);
  const plan = members.find((m) => m.id === 'plan');

  const person = (m: { id: string; name: string }, detail: boolean) => {
    const types = cell(m.id, day);
    return (
      <Pressable key={m.id} style={[styles.row, styles.actions, m.id === myId && local.mineRow]} disabled={!canEdit} onPress={() => onPick(m.id, m.name)}>
        <Cell types={types} size={34} />
        <View style={styles.flex}>
          <Text style={[styles.rowTitle, m.id === myId && local.mineName]}>{m.id === myId ? 'Tú' : m.name}</Text>
          {detail && <Text style={styles.hint}>{types.length ? types.map((t) => t.name).join(' + ') : 'Libre'}</Text>}
        </View>
        {canEdit && <Text style={local.arrowText}>›</Text>}
      </Pressable>
    );
  };

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} visible>
      <SheetScroll>
        <Text style={styles.title}>{capitalize(dayTitle(day))}</Text>
        <HolidayName day={day} />
        {members.length === 0 && <Text style={styles.hint}>{EMPTY_GROUP}</Text>}
        {plan && person(plan, true)}
        {people.length > 0 && (
          <Text style={styles.section}>{shifts.length ? `Trabajan (${people.length - off.length})` : 'Nadie trabaja este día'}</Text>
        )}
        {shifts.map((t) => {
          const who = people.filter((m) => shiftOf(m.id).some((s) => s.id === t.id));
          return (
            <View key={t.id} style={local.shiftGroup}>
              <Text style={local.shiftGroupTitle}>{t.name}{t.startsAt && t.endsAt ? ` · ${t.startsAt.slice(0, 5)}–${t.endsAt.slice(0, 5)}` : ''} ({who.length})</Text>
              {who.map((m) => person(m, cell(m.id, day).length > 1))}
            </View>
          );
        })}
        {off.length > 0 && <Text style={styles.section}>No trabajan ({off.length})</Text>}
        {off.map((m) => person(m, true))}

        <Text style={styles.section}>Lo tienen pedido{requests ? ` (${asked.length})` : ''}</Text>
        {!requests && <ActivityIndicator />}
        {requests && asked.length === 0 && <Text style={styles.hint}>Nadie tiene pedido este día.</Text>}
        {asked.map((r) => {
          const type = r.shiftTypeId ? typeById.get(r.shiftTypeId) : undefined;
          return (
            <View key={r.id} style={[styles.row, styles.actions, r.name === 'Tú' && local.mineRow]}>
              <Cell types={type ? [type] : []} size={34} />
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, r.name === 'Tú' && local.mineName]}>{r.name}</Text>
                <Text style={styles.hint}>{type?.name ?? 'Libre'} · {r.status === 'approved' ? 'Aprobado' : 'Pendiente de aprobar'}</Text>
              </View>
            </View>
          );
        })}
        {canRequest && day >= today && (
          <Pressable style={[styles.button, { marginTop: 12 }]} onPress={onRequest}>
            <Text style={styles.buttonText}>Pedir este día</Text>
          </Pressable>
        )}
        <Pressable onPress={onClose}><Text style={styles.link}>Cerrar</Text></Pressable>
      </SheetScroll>
    </Modal>
  );
}

/**
 * Organizar el cuadrante (O1 a O5): cómo funciona el grupo y empleados ficticios
 * para prepararlo antes de que entre la gente. Solo para administradores.
 */
function Planning({ groupId, shared, members, placeholders, retired, onChanged }: {
  groupId: string; shared: boolean; members: { id: string; name: string }[]; placeholders: Placeholder[];
  /** Los retirados que aún guardan días, en cualquier fecha. */
  retired: Placeholder[]; onChanged: () => void;
}) {
  const router = useRouter();
  const [newName, setNewName] = useState('');
  const [open, setOpen] = useState<Placeholder | null>(null);
  const active = placeholders.filter((p) => !p.archived);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <Text style={styles.section}>Organizar el cuadrante</Text>
      <View style={local.tabs}>
        {([['shared', 'Mismo turno para todos'], ['individual', 'Turnos distintos']] as const).map(([mode, label]) => (
          <Pressable key={mode} style={[local.tab, (mode === 'shared') === shared && local.tabActive]}
            onPress={() => run(() => api.updateGroupSettings(groupId, { rosterMode: mode }))}>
            <Text style={[local.tabText, (mode === 'shared') === shared && local.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>
        {shared
          ? 'Pon el «Turno del grupo» de cada día: vale para todos los miembros, también para los que entren después. Si a alguien le cambias un día, ese día manda lo suyo.'
          : 'Asigna los turnos a cada persona. Para preparar el cuadrante antes de que entre la gente, usa empleados ficticios.'}
      </Text>

      <Pressable style={styles.buttonSecondary} onPress={() => router.push({ pathname: '/group/[groupId]/ciclos', params: { groupId } })}>
        <Text style={styles.buttonSecondaryText}>Ciclos: repetir turnos en bucle</Text>
      </Pressable>

      <Text style={[styles.rowTitle, { marginTop: 8, fontWeight: '600' }]}>Empleados ficticios</Text>
      <Text style={styles.hint}>Solo los ves tú. Cuando entre alguien de verdad, lo sustituyes y se queda con sus turnos.</Text>
      {active.map((p) => (
        <Pressable key={p.id} style={[styles.row, styles.actions]} onPress={() => setOpen(p)}>
          <Text style={[styles.rowTitle, styles.flex]}>{p.name}</Text>
          <Text style={local.arrowText}>›</Text>
        </Pressable>
      ))}
      {/* Los retirados que aún guardan días, en cualquier fecha: se pueden borrar del todo. */}
      {retired.length > 0 && <Text style={[styles.hint, { marginTop: 8 }]}>Retirados (aún guardan días)</Text>}
      {retired.map((p) => (
        <Pressable key={p.id} style={[styles.row, styles.actions]} onPress={() => setOpen(p)}>
          <Text style={[styles.rowTitle, styles.flex, { color: colors.muted }]}>{p.name} (retirado)</Text>
          <Text style={local.arrowText}>›</Text>
        </Pressable>
      ))}
      <View style={styles.actions}>
        <TextInput style={[styles.input, styles.flex]} value={newName} onChangeText={setNewName} maxLength={40}
          placeholder={`Empleado ${active.length + 1}`} />
        <Pressable style={[styles.button, { paddingHorizontal: 16 }]}
          onPress={() => run(async () => { await api.createPlaceholder(groupId, newName.trim() || `Empleado ${active.length + 1}`); setNewName(''); })}>
          <Text style={styles.buttonText}>Añadir</Text>
        </Pressable>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}

      {open && (
        <PlaceholderSheet groupId={groupId} placeholder={open} members={members}
          onClose={() => setOpen(null)} onDone={() => { setOpen(null); onChanged(); }} />
      )}
    </>
  );
}

/** Un empleado ficticio: renombrarlo, sustituirlo por alguien real desde una fecha (O4), retirarlo o borrarlo del todo. */
function PlaceholderSheet({ groupId, placeholder, members, onClose, onDone }: {
  groupId: string; placeholder: Placeholder; members: { id: string; name: string }[]; onClose: () => void; onDone: () => void;
}) {
  const [name, setName] = useState(placeholder.name);
  const [who, setWho] = useState<string | null>(null);
  const [from, setFrom] = useState(toSpanishDate(todayKey()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const replace = () => {
    const day = fromSpanishDate(from);
    if (!who) return setError('Elige quién lo sustituye');
    if (!day) return setError('Escribe la fecha así: 15/03/2027');
    const person = members.find((m) => m.id === who)?.name ?? '';
    showAlert(`¿Sustituir a «${placeholder.name}» por ${person}?`,
      `${person} se queda con sus turnos desde el ${from}. Lo que tuviera esos días se cambia por lo del ficticio.`,
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Sustituir', onPress: () => run(() => api.replacePlaceholder(groupId, placeholder.id, who, day)) }]);
  };

  const deleteAll = () => showAlert(`¿Borrar del todo a «${placeholder.name}»?`,
    'Se borra con todos sus días, también los pasados, como si no hubiera existido. No se puede deshacer.',
    [{ text: 'Cancelar', style: 'cancel' }, { text: 'Borrar del todo', style: 'destructive', onPress: () => run(() => api.deletePlaceholder(groupId, placeholder.id)) }]);
  const deleteLink = (
    <Pressable disabled={busy} onPress={deleteAll} style={{ marginTop: 16 }}>
      <Text style={[styles.link, styles.danger]}>Borrar del todo</Text>
    </Pressable>
  );

  // Un ficticio retirado ya no se cambia: solo se puede borrar del todo.
  if (placeholder.archived) {
    return (
      <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} visible>
        <SheetScroll>
          <Text style={styles.title}>{placeholder.name}</Text>
          <Text style={styles.hint}>Está retirado: sus días pasados se conservan como historial. Si lo borras del todo, desaparecen también.</Text>
          {error && <Text style={styles.error}>{error}</Text>}
          {deleteLink}
          <Pressable onPress={onClose}><Text style={styles.link}>Cerrar</Text></Pressable>
        </SheetScroll>
      </Modal>
    );
  }

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} visible>
      <SheetScroll>
        <Text style={styles.title}>{placeholder.name}</Text>

        <Text style={styles.section}>Nombre</Text>
        <View style={styles.actions}>
          <TextInput style={[styles.input, styles.flex]} value={name} onChangeText={setName} maxLength={40} />
          <Pressable style={[styles.button, { paddingHorizontal: 16 }]} disabled={busy || !name.trim()}
            onPress={() => run(() => api.updatePlaceholder(groupId, placeholder.id, { name: name.trim() }))}>
            <Text style={styles.buttonText}>Guardar</Text>
          </Pressable>
        </View>

        <Text style={styles.section}>Sustituir por un empleado</Text>
        {members.length === 0 && <Text style={styles.hint}>Todavía no hay nadie en el grupo. Cuando alguien entre, podrás sustituirlo aquí.</Text>}
        {members.map((m) => (
          <Pressable key={m.id} style={[styles.row, styles.actions, who === m.id && local.optionOn]} onPress={() => setWho(m.id)}>
            <Text style={[styles.rowTitle, styles.flex]}>{m.name}</Text>
            {who === m.id && <Text style={local.check}>✓</Text>}
          </Pressable>
        ))}
        {members.length > 0 && (
          <>
            <Text style={styles.hint}>Desde el día (DD/MM/AAAA)</Text>
            <TextInput style={styles.input} value={from} onChangeText={setFrom} keyboardType="numbers-and-punctuation" maxLength={10} />
            <Pressable style={styles.button} disabled={busy} onPress={replace}>
              <Text style={styles.buttonText}>Sustituir</Text>
            </Pressable>
          </>
        )}

        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable disabled={busy} onPress={() => showAlert(`¿Retirar a «${placeholder.name}»?`, 'Deja de usarse. Sus días de hoy en adelante se borran; los pasados se conservan como historial.',
          [{ text: 'Cancelar', style: 'cancel' }, { text: 'Retirar', style: 'destructive', onPress: () => run(() => api.updatePlaceholder(groupId, placeholder.id, { archived: true })) }])}>
          <Text style={[styles.link, styles.danger]}>Retirar</Text>
        </Pressable>
        {deleteLink}
        <Pressable onPress={onClose}><Text style={styles.link}>Cerrar</Text></Pressable>
      </SheetScroll>
    </Modal>
  );
}

/**
 * Tras cambiar un día, los avisos de descansos y horas (B2) que le afectan:
 * el descanso de ese día y del siguiente, y las horas de su semana. null si no hay.
 */
async function restWarningFor(groupId: string, editing: Editing, settings: GroupSettings): Promise<string | null> {
  try {
    const next = addDays(editing.day, 1);
    const res = await api.roster(groupId, editing.day, next);
    const mine = (res.warnings ?? []).filter((w) => w.owner === editing.key
      && (w.kind === 'week' ? w.day <= editing.day && addDays(w.day, 6) >= editing.day : true));
    if (mine.length === 0) return null;
    return mine.map((w) => w.kind === 'rest'
      ? `${dayTitle(w.day)}: ${w.hours <= 0 ? 'el turno se solapa con el anterior' : `solo ${w.hours} h de descanso entre turnos`} (mínimo ${settings.minRestHours} h).`
      : `Esa semana suma ${w.hours} h (máximo ${settings.maxWeekHours} h).`).join('\n');
  } catch {
    // El aviso es una ayuda: si no se puede comprobar, no molesta.
    return null;
  }
}

/** Elegir qué tiene una persona un día: un turno, una ausencia, los dos si el grupo lo permite (C4), o nada (Libre). */
function DayEditor({ groupId, editing, types, current, allowMix, settings, onClose, onSaved }: {
  groupId: string; editing: Editing; types: ShiftType[]; current: ShiftType[]; allowMix: boolean; settings: GroupSettings;
  onClose: () => void; onSaved: () => void;
}) {
  const [selected, setSelected] = useState<ShiftType[]>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (type: ShiftType) => {
    if (selected.some((t) => t.id === type.id)) return setSelected(selected.filter((t) => t.id !== type.id));
    // Uno de cada clase; y si el grupo no lo permite, turno o ausencia, no las dos cosas.
    const others = selected.filter((t) => allowMix && t.kind !== type.kind);
    setSelected([...others, type]);
  };

  async function save(ids: string[]) {
    setBusy(true);
    setError(null);
    try {
      const [kind, id] = editing.key.split(':');
      if (kind === 'u') await api.setRosterDay(groupId, id!, editing.day, ids);
      else if (kind === 'p') await api.setPlaceholderDay(groupId, id!, editing.day, ids);
      else await api.setPlanDay(groupId, editing.day, ids);
      const warning = settings.restCheck ? await restWarningFor(groupId, editing, settings) : null;
      onSaved();
      // B2: avisa, pero lo guardado se queda. iOS no abre la alerta mientras la hoja se cierra.
      if (warning) setTimeout(() => showAlert('Aviso de descanso', `${warning}\n\nSe ha guardado igualmente.`), 450);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const section = (kind: ShiftType['kind'], title: string) => (
    <>
      <Text style={styles.section}>{title}</Text>
      {types.filter((t) => t.kind === kind).map((t) => {
        const on = selected.some((s) => s.id === t.id);
        return (
          <Pressable key={t.id} style={[styles.row, styles.actions, on && local.optionOn]} onPress={() => toggle(t)}>
            <Chip type={t} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t.name}</Text>
              {kind === 'shift' && <Text style={styles.hint}>{hoursLabel(t)}</Text>}
            </View>
            {on && <Text style={local.check}>✓</Text>}
          </Pressable>
        );
      })}
    </>
  );

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} visible>
      <SheetScroll>
        <Text style={styles.title}>{capitalize(dayTitle(editing.day))}</Text>
        <HolidayName day={editing.day} />
        <Text style={styles.subtitle}>{editing.name}</Text>
        {allowMix && <Text style={styles.hint}>Puedes elegir un turno y una ausencia a la vez.</Text>}
        {section('shift', 'Turnos')}
        {section('absence', 'Ausencias')}
        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable style={styles.button} disabled={busy} onPress={() => save(selected.map((t) => t.id))}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Guardar</Text>}
        </Pressable>
        <Pressable style={styles.buttonSecondary} disabled={busy} onPress={() => save([])}>
          <Text style={styles.buttonSecondaryText}>Dejar el día libre (vacío)</Text>
        </Pressable>
        <Pressable onPress={onClose}><Text style={styles.link}>Cancelar</Text></Pressable>
      </SheetScroll>
    </Modal>
  );
}

/** Ajustes del cuadrante que decide el administrador (C5, F1, C4). */
function RosterSettings({ groupId, settings, onChanged }: { groupId: string; settings: GroupSettings; onChanged: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // Límites de B2 mientras se escriben («12», «7,5»).
  const [minRest, setMinRest] = useState(String(settings.minRestHours).replace('.', ','));
  const [maxWeek, setMaxWeek] = useState(String(settings.maxWeekHours).replace('.', ','));
  const saveLimits = () => {
    const parse = (text: string) => Number(text.replace(',', '.').trim());
    const [rest, week] = [parse(minRest), parse(maxWeek)];
    if (!Number.isFinite(rest) || rest < 0 || rest > 48 || (rest * 2) % 1) return setError('El descanso va de 0 a 48 horas (puede ser media hora, como 7,5)');
    if (!Number.isFinite(week) || week < 1 || week > 168 || (week * 2) % 1) return setError('Las horas por semana van de 1 a 168 (puede ser media hora)');
    void change({ minRestHours: rest, maxWeekHours: week });
  };
  const change = async (patch: Partial<GroupSettings>) => {
    try {
      await api.updateGroupSettings(groupId, patch);
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const row = (label: string, hint: string, value: boolean, key: keyof GroupSettings) => (
    <View style={styles.row}>
      <View style={styles.actions}>
        <Text style={[styles.rowTitle, styles.flex]}>{label}</Text>
        <Switch value={value} onValueChange={(v) => change({ [key]: v })} />
      </View>
      <Text style={styles.hint}>{hint}</Text>
    </View>
  );
  return (
    <>
      <Text style={styles.section}>Ajustes del cuadrante</Text>
      {row('Los trabajadores ven el de todos', 'Si lo apagas, cada trabajador solo ve su propio cuadrante.',
        settings.collectiveRosterVisible, 'collectiveRosterVisible')}
      {row('Mostrar el motivo de las ausencias', 'Los compañeros ven «Vacaciones», «Asuntos propios»… en vez de «Libre». Las ausencias de salud siempre salen como «Libre».',
        settings.absenceReasonVisible, 'absenceReasonVisible')}
      {row('Turno y ausencia el mismo día', 'Permite, por ejemplo, asuntos propios por la mañana y trabajar de tarde.',
        settings.shiftAndAbsenceSameDay, 'shiftAndAbsenceSameDay')}
      <View style={styles.row}>
        <View style={styles.actions}>
          <Text style={[styles.rowTitle, styles.flex]}>Avisar de descansos y horas</Text>
          <Switch value={settings.restCheck} onValueChange={(v) => { void change({ restCheck: v }); }} />
        </View>
        <Text style={styles.hint}>
          Solo para turnos con horas. Si el cuadrante no deja el descanso mínimo entre dos turnos o pasa de las horas de una semana (de lunes a domingo), te avisa, pero se guarda igual.
        </Text>
        {settings.restCheck && (
          <>
            <View style={styles.actions}>
              <Text style={[styles.hint, styles.flex]}>Descanso mínimo entre turnos (horas)</Text>
              <TextInput style={[styles.input, local.hoursInput]} value={minRest} onChangeText={setMinRest} keyboardType="decimal-pad" maxLength={4} />
            </View>
            <View style={styles.actions}>
              <Text style={[styles.hint, styles.flex]}>Máximo de horas por semana</Text>
              <TextInput style={[styles.input, local.hoursInput]} value={maxWeek} onChangeText={setMaxWeek} keyboardType="decimal-pad" maxLength={5} />
            </View>
            <Text style={styles.hint}>Propuesto: 12 h de descanso y 40 h por semana (Estatuto de los Trabajadores, art. 34).</Text>
            <Pressable style={[styles.buttonSecondary, { marginTop: 8 }]} onPress={saveLimits}>
              <Text style={styles.buttonSecondaryText}>Guardar los límites</Text>
            </Pressable>
          </>
        )}
      </View>
      <Pressable style={[styles.row, styles.actions]} onPress={() => router.push({ pathname: '/group/[groupId]/festivos', params: { groupId } })}>
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>Festivos</Text>
          <Text style={styles.hint}>
            {settings.holidaysVisible
              ? `Se marcan en rojo: toda España${settings.holidayRegion ? `, ${regionName(settings.holidayRegion)}` : ''} y los locales.`
              : 'No se marcan. Toca para activarlos y elegir la comunidad.'}
          </Text>
        </View>
        <Text style={local.arrowText}>›</Text>
      </Pressable>
      {error && <Text style={styles.error}>{error}</Text>}
    </>
  );
}

const local = themed(() => StyleSheet.create({
  arrow: { paddingHorizontal: 14, paddingVertical: 4 },
  arrowText: { fontSize: 28, color: tone('#1a5cf6') },
  // Calendario del mes: ocupa casi todo el ancho (se come parte del margen de la pantalla).
  monthGrid: { marginHorizontal: -16 },
  monthRow: { flexDirection: 'row' },
  // Las 7 casillas de una fila reparten el ancho a partes iguales.
  monthSlot: { flex: 1, flexBasis: 0, minWidth: 0 },
  fitCell: { padding: 2, alignItems: 'stretch' },
  fill: { flex: 1, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dayBox: { height: 62, margin: 2, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  emptyDay: { backgroundColor: tone('#f6f7f9') },
  // Azul marino: el naranja no se distingue sobre turnos naranjas (Mañana).
  todayBox: { borderWidth: 3, borderColor: colors.navy },
  boxNumber: { position: 'absolute', top: 3, left: 5, fontSize: 12, fontWeight: '600' },
  warnBadge: { position: 'absolute', top: 3, right: 3, width: 16, height: 16, borderRadius: 8, backgroundColor: tone('#f57c00'),
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: tone('#fff') },
  warnBadgeSmall: { top: 1, right: 1, width: 12, height: 12, borderRadius: 6 },
  warnBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  hoursInput: { width: 70, textAlign: 'center', paddingVertical: 8 },
  warnBox: { backgroundColor: tone('#fff4e5'), borderRadius: 8, padding: 10, gap: 4, marginTop: 8 },
  // Festivo (H1): el número en blanco sobre rojo, para que se lea sobre cualquier color.
  boxNumberHoliday: { color: '#fff', backgroundColor: HOLIDAY_RED, borderRadius: 4, paddingHorizontal: 3, overflow: 'hidden' },
  holidayText: { color: HOLIDAY_RED, fontWeight: '700' },
  boxNumberOnHalves: { color: '#111', backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 4, paddingHorizontal: 3, overflow: 'hidden' },
  boxLabel: { fontSize: 17, fontWeight: '700', marginTop: 10 },
  // Mitad del día: la abreviatura va un poco abajo para no tapar el número, que está arriba.
  half: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 14, paddingHorizontal: 1, overflow: 'hidden' },
  halfLabel: { fontSize: 14, fontWeight: '700' },
  fitColumn: { flex: 1, alignItems: 'center' },
  periodTitle: { textAlign: 'center', marginTop: 0 },
  todayText: { color: colors.orange, fontWeight: '700' },
  weekDayLabel: { width: 32, alignItems: 'center' },
  weekDayNumber: { fontSize: 18, fontWeight: '600', color: tone('#333') },
  yearGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14 },
  miniMonth: { width: '47%' },
  miniTitle: { fontSize: 14, fontWeight: '600', textTransform: 'capitalize', marginBottom: 4 },
  miniCell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 1.5 },
  miniDot: { flex: 1, borderRadius: 3 },
  miniToday: { borderWidth: 2, borderColor: colors.navy },
  monthHeader: { alignItems: 'flex-start', paddingLeft: 2, borderLeftWidth: 1, borderLeftColor: tone('#ddd') },
  monthHeaderText: { fontSize: 12, color: tone('#1a5cf6'), textTransform: 'capitalize' },
  compactCell: { width: COMPACT, height: COMPACT_ROW, paddingVertical: 3, paddingHorizontal: 0.5 },
  compactBar: { flex: 1, borderRadius: 1 },
  monthStart: { borderLeftWidth: 1, borderLeftColor: tone('#ddd') },
  tabs: { flexDirection: 'row', backgroundColor: tone('#eef1f5'), borderRadius: 8, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 6, alignItems: 'center' },
  tabActive: { backgroundColor: tone('#fff') },
  tabText: { fontSize: 15, color: tone('#555') },
  tabTextActive: { color: tone('#111'), fontWeight: '600' },
  chip: { borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '700' },
  chipTextSmall: { fontSize: 11, fontWeight: '700' },
  week: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { fontSize: 12, color: tone('#777'), textAlign: 'center' },
  dayNumber: { fontSize: 13, color: tone('#333') },
  today: { color: '#fff', backgroundColor: colors.orange, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 5 },
  weekend: { backgroundColor: tone('#f5f6f8') },
  headerCell: { height: 40, justifyContent: 'center', alignItems: 'center' },
  nameCell: { height: CELL, justifyContent: 'center', paddingRight: 6 },
  // Tu propia fila en el cuadrante del grupo, para encontrarla de un vistazo.
  mineRow: { backgroundColor: colors.blueSoft },
  mineName: { color: colors.blue, fontWeight: '700', paddingLeft: 4 },
  mineWeekend: { backgroundColor: tone('#d9e4fd') },
  // Un nombre que se puede tocar para ver su histórico.
  nameLink: { textDecorationLine: 'underline' },
  // La lista de un día: un bloque por turno.
  shiftGroup: { marginTop: 4 },
  shiftGroupTitle: { fontSize: 14, fontWeight: '600', color: colors.muted, marginTop: 8 },
  tableCell: { height: CELL, alignItems: 'center', justifyContent: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  optionOn: { backgroundColor: tone('#e8effe') },
  check: { fontSize: 18, color: tone('#1a5cf6'), fontWeight: '700' },
}));
