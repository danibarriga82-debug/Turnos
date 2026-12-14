import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Switch, Text, TextInput } from '../../../../ui';
import { api, errorMessage, type Member, type AllocationSettings, type Criterion, type DayKind, type Tiebreak } from '../../../../api';
import { fromSpanishDate, toSpanishDate } from '../../../../calendar';
import { COUNTING, rulesSentences } from '../../../../RulesInfo';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

const DAYS: { value: DayKind; label: string; hint: string }[] = [
  { value: 'weekend', label: 'Fines de semana y festivos', hint: 'Si piden un sábado, domingo o festivo, va antes quien menos ha librado.' },
  { value: 'night', label: 'Noches', hint: 'Si el día pedido tienen turno de noche, va antes quien menos noches ha librado.' },
  { value: 'weekend_night', label: 'Noches de fin de semana', hint: 'Se cuentan aparte. Si no lo activas, cuentan como un fin de semana más.' },
  { value: 'other', label: 'Resto de días', hint: 'Los demás días: va antes quien menos ha librado.' },
];

const TIEBREAKS: { value: Tiebreak; label: string }[] = [
  { value: 'total', label: 'Quien menos días ha librado en total este año' },
  { value: 'reason', label: 'Quien menos días ha librado por el mismo motivo que pide' },
  { value: 'none', label: 'Nadie: decido yo' },
];

/** Los permisos por niveles de preferencia, sin las vacaciones, que no se mueven. */
function levelsOf(s: AllocationSettings): string[][] {
  const levels = new Map<number, string[]>();
  for (const t of s.order) {
    if (!t.vacation) levels.set(t.level, [...(levels.get(t.level) ?? []), t.id]);
  }
  return [...levels.entries()].sort(([a], [b]) => a - b).map(([, ids]) => ids);
}

/**
 * Normas para librar (U8), todo junto: cuántos pueden librar a la vez (R6),
 * a quién le toca si se supera (R8, R9), qué ven los compañeros y quién
 * aprueba si el administrador no está (R2).
 */
export default function AllocationScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data: all, error, setError, reload } = useLoad(async () => {
    const [alloc, overview] = await Promise.all([api.allocation(groupId), api.requests(groupId)]);
    const members: Member[] = overview.delegation ? await api.members(groupId) : [];
    return { alloc, overview, members };
  }, [groupId]);
  const data = all?.alloc;
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [limit, setLimit] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const save = (s: AllocationSettings, change: Partial<{ enabled: boolean; criteria: Criterion[]; seniorityFirst: boolean; tiebreak: Tiebreak; order: string[][] }>) =>
    run(() => api.setAllocation(groupId, {
      enabled: s.enabled, criteria: s.criteria, seniorityFirst: s.seniorityFirst, tiebreak: s.tiebreak, order: levelsOf(s), ...change,
    }));

  /** Sube o baja un nivel entero. */
  function move(s: AllocationSettings, index: number, delta: number) {
    const order = levelsOf(s);
    [order[index], order[index + delta]] = [order[index + delta]!, order[index]!];
    void save(s, { order });
  }

  /** Un nivel pasa a valer lo mismo que el de encima. */
  function merge(s: AllocationSettings, index: number) {
    const order = levelsOf(s);
    order.splice(index - 1, 2, [...order[index - 1]!, ...order[index]!]);
    void save(s, { order });
  }

  /** Un permiso deja de estar igualado: queda justo debajo de los demás. */
  function split(s: AllocationSettings, index: number, id: string) {
    const order = levelsOf(s);
    order.splice(index, 1, order[index]!.filter((x) => x !== id), [id]);
    void save(s, { order });
  }

  function saveSeniority(userId: string) {
    const text = dates[userId]?.trim() ?? '';
    const day = text === '' ? null : fromSpanishDate(text);
    if (text !== '' && !day) return setError('Escribe la fecha como DD/MM/AAAA, o déjala vacía');
    void run(async () => {
      await api.setSeniority(groupId, userId, day);
      setDates((d) => { const { [userId]: _, ...rest } = d; return rest; });
    });
  }

  if (!all && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const settings = all?.overview.settings;
  const delegation = all?.overview.delegation;
  const limitText = limit ?? (settings?.dailyLimit ? String(settings.dailyLimit) : '');
  function saveLimit() {
    if (!settings) return;
    const n = limitText.trim() === '' ? null : Number(limitText.trim());
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 999)) return setError('El límite es un número de personas (1 o más), o vacío para no tener límite');
    void run(async () => {
      await api.setRequestSettings(groupId, { ...settings, dailyLimit: n });
      setLimit(null);
    });
  }

  const vacation = data?.order.find((t) => t.vacation);
  const levels = data ? levelsOf(data) : [];
  const nameOf = (id: string) => data?.order.find((t) => t.id === id)?.name ?? '';

  const on = (c: Criterion) => data?.criteria.includes(c) ?? false;
  /** Interruptor de un parámetro de reparto. */
  const toggle = (s: AllocationSettings, c: Criterion, label: string, hint: string) => (
    <View key={c} style={local.toggle}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Switch accessibilityLabel={label} value={on(c)} disabled={busy}
        onValueChange={(value) => void save(s, { criteria: value ? [...s.criteria, c] : s.criteria.filter((x) => x !== c) })} />
    </View>
  );

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {settings && (
        <>
          <Text style={[styles.section, local.first]}>Cuántos pueden librar a la vez</Text>
          <View style={styles.actions}>
            <TextInput style={[styles.input, local.limit]} value={limitText} onChangeText={setLimit}
              placeholder="Sin límite" keyboardType="number-pad" maxLength={3} accessibilityLabel="Personas que pueden librar el mismo día" />
            <Pressable style={[styles.button, styles.flex]} disabled={busy} onPress={saveLimit}>
              <Text style={styles.buttonText}>Guardar</Text>
            </Pressable>
          </View>
          <Text style={styles.hint}>
            Personas que pueden librar el mismo día. Si las solicitudes de un día lo superan, te avisamos en cada una, pero
            puedes aprobarlas igualmente. Las bajas médicas, los días libres y los salientes no cuentan. Vacío: sin límite.
          </Text>
        </>
      )}
      {data && (
        <>
          <Text style={styles.section}>Si se supera: a quién le toca</Text>
          <View style={styles.actions}>
            <Text style={[styles.rowTitle, styles.flex]}>Usar las normas de reparto</Text>
            <Switch value={data.enabled} disabled={busy} onValueChange={(enabled) => void save(data, { enabled })} />
          </View>
          <Text style={styles.hint}>
            Cuando un día hay más solicitudes que plazas, la app ordena a quienes lo han pedido y marca en verde a quién le
            tocaría librar. La decisión es siempre tuya: puedes aprobar a otras personas.
          </Text>
        </>
      )}
      {data?.enabled && (
        <>

          <Text style={styles.section}>Qué se tiene en cuenta</Text>
          <Text style={styles.hint}>Activa solo lo que quieras que cuente. Lo que dejes apagado no se tiene en cuenta.</Text>

          {toggle(data, 'reason', 'Orden de los permisos', 'Unos permisos van antes que otros. Si no lo activas, solo las vacaciones van por delante.')}
          {on('reason') && (
            <>
              <Text style={styles.hint}>
                Las vacaciones van siempre primero. Ordena los demás de más a menos preferencia. Si quieres que varios valgan lo
                mismo, pulsa «Igualar con el de arriba».
              </Text>
              {vacation && (
                <View style={local.level}>
                  <Text style={local.position}>1.</Text>
                  <Text style={[styles.rowTitle, styles.flex]}>{vacation.name}</Text>
                </View>
              )}
              {levels.map((ids, i) => {
                const names = ids.map(nameOf).join(' y ');
                const first = i === 0;
                const last = i === levels.length - 1;
                return (
                  <View key={ids.join()} style={local.level}>
                    <Text style={local.position}>{i + (vacation ? 2 : 1)}.</Text>
                    <View style={[styles.flex, local.permits]}>
                      {ids.map((id) => (
                        <View key={id} style={local.permit}>
                          <Text style={[styles.rowTitle, styles.flex]}>{nameOf(id)}</Text>
                          {ids.length > 1 && (
                            <Pressable accessibilityLabel={`Separar ${nameOf(id)}`} disabled={busy} onPress={() => split(data, i, id)}>
                              <Text style={local.save}>Separar</Text>
                            </Pressable>
                          )}
                        </View>
                      ))}
                      {ids.length > 1 && <Text style={styles.hint}>Valen lo mismo.</Text>}
                      {!first && (
                        <Pressable accessibilityLabel={`Igualar ${names} con el de arriba`} disabled={busy} onPress={() => merge(data, i)}>
                          <Text style={local.save}>Igualar con el de arriba</Text>
                        </Pressable>
                      )}
                    </View>
                    <Pressable accessibilityLabel={`Subir ${names}`} disabled={busy || first} onPress={() => move(data, i, -1)}>
                      <Text style={[local.arrow, (busy || first) && local.off]}>▲</Text>
                    </Pressable>
                    <Pressable accessibilityLabel={`Bajar ${names}`} disabled={busy || last} onPress={() => move(data, i, 1)}>
                      <Text style={[local.arrow, (busy || last) && local.off]}>▼</Text>
                    </Pressable>
                  </View>
                );
              })}
              {data.order.length === 0 && <Text style={styles.hint}>Todavía no se puede pedir ningún motivo.</Text>}
            </>
          )}

          <Text style={styles.section}>Días librados</Text>
          <Text style={styles.hint}>{COUNTING}</Text>
          {DAYS.map((d) => toggle(data, d.value, d.label, d.hint))}
          <Text style={styles.hint}>Marca qué turnos son de noche en «Turnos y ausencias».</Text>

          <Text style={styles.section}>Antigüedad</Text>
          {toggle(data, 'seniority', 'Tener en cuenta la antigüedad', 'Va antes quien lleva más tiempo.')}
          {on('seniority') && (
            <>
              {DAYS.some((d) => on(d.value)) && (
                <>
                  <Text style={local.question}>¿Qué se mira antes?</Text>
                  {[false, true].map((first) => (
                    <Pressable key={String(first)} style={[local.option, data.seniorityFirst === first && local.optionOn]} disabled={busy}
                      onPress={() => data.seniorityFirst !== first && void save(data, { seniorityFirst: first })}>
                      <Text style={[styles.rowTitle, styles.flex]}>
                        {first ? 'La antigüedad y, si empatan, los días librados' : 'Los días librados y, si empatan, la antigüedad'}
                      </Text>
                      {data.seniorityFirst === first && <Text style={local.check}>✓</Text>}
                    </Pressable>
                  ))}
                </>
              )}
              <Text style={styles.hint}>Si a alguien no le pones fecha, cuenta la de entrada en el grupo.</Text>
              {data.people.map((p) => {
                const value = dates[p.userId] ?? (p.seniority ? toSpanishDate(p.seniority) : '');
                const changed = dates[p.userId] !== undefined;
                return (
                  <View key={p.userId} style={local.person}>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{p.name}</Text>
                      {!p.seniority && (
                        <Text style={styles.hint}>
                          {p.profileDate ? `Según su perfil, ingresó el ${toSpanishDate(p.profileDate)}` : `Entró en el grupo el ${toSpanishDate(p.joinedAt)}`}
                        </Text>
                      )}
                    </View>
                    <TextInput style={[styles.input, local.date]} value={value} placeholder="DD/MM/AAAA" maxLength={10}
                      keyboardType="numbers-and-punctuation" onChangeText={(text) => setDates({ ...dates, [p.userId]: text })} />
                    {changed && (
                      <Pressable disabled={busy} onPress={() => saveSeniority(p.userId)}>
                        <Text style={local.save}>Guardar</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </>
          )}

          <Text style={styles.section}>Si siguen empatados</Text>
          <Text style={styles.hint}>Cuando con todo lo anterior varias personas quedan igual, ¿a quién le toca antes?</Text>
          {TIEBREAKS.map((t) => (
            <Pressable key={t.value} style={[local.option, data.tiebreak === t.value && local.optionOn]} disabled={busy}
              onPress={() => data.tiebreak !== t.value && void save(data, { tiebreak: t.value })}>
              <Text style={[styles.rowTitle, styles.flex]}>{t.label}</Text>
              {data.tiebreak === t.value && <Text style={local.check}>✓</Text>}
            </Pressable>
          ))}
          {data.tiebreak === 'reason' && (
            <Text style={styles.hint}>
              Los permisos que están al mismo nivel en el orden cuentan como el mismo. Si aun así empatan, se miran los días
              librados por los permisos de los niveles de debajo, de uno en uno.
            </Text>
          )}
          {data.tiebreak !== 'none' && (
            <Text style={styles.hint}>
              Las vacaciones y las bajas no cuentan para desempatar. Los asuntos propios, por año natural; el resto de permisos, los 12 meses anteriores.
            </Text>
          )}
          <Text style={styles.hint}>Si después de todo sigue habiendo empate, la app te lo dice y decides tú.</Text>
        </>
      )}
      {all?.overview.rules && (
        <>
          <Text style={styles.section}>Así lo ven los trabajadores</Text>
          <Text style={styles.hint}>En «Solicitudes», todo el grupo puede leer cómo se decide quién libra:</Text>
          <View style={local.preview}>
            {rulesSentences(all.overview.rules).map((line) => <Text key={line} style={local.previewLine}>{line}</Text>)}
            {all.overview.rules.dailyLimit && all.overview.rules.enabled ? <Text style={styles.hint}>{COUNTING}</Text> : null}
          </View>
        </>
      )}
      {settings && (
        <>
          <Text style={styles.section}>Qué ven los compañeros</Text>
          <View style={styles.actions}>
            <Text style={[styles.rowTitle, styles.flex]}>Ven quién ha pedido días</Text>
            <Switch value={settings.visibleToMembers} disabled={busy}
              onValueChange={(on) => void run(() => api.setRequestSettings(groupId, { ...settings, visibleToMembers: on }))} />
          </View>
          <Text style={styles.hint}>
            Si está activado, todos los miembros ven qué días han pedido o tienen aprobados los demás. El motivo de una baja médica no se muestra.
          </Text>
        </>
      )}
      {delegation && all && (
        <>
          <Text style={styles.section}>Quién aprueba si no estás</Text>
          <View style={styles.actions}>
            <Text style={[styles.rowTitle, styles.flex]}>Otra persona aprueba las solicitudes</Text>
            <Switch value={delegation.enabled} disabled={busy}
              onValueChange={(on) => {
                if (on && !delegation.delegateId) return setError('Primero elige abajo quién aprobará las solicitudes');
                void run(() => api.setDelegation(groupId, on, delegation.delegateId));
              }} />
          </View>
          <Text style={styles.hint}>
            Para cuando no estés (vacaciones, baja...). Mientras esté activado, esa persona aprueba o rechaza las
            solicitudes del grupo, salvo las suyas. Los administradores pueden seguir haciéndolo.
          </Text>
          <Text style={local.question}>¿Quién?</Text>
          {all.members.filter((m) => m.role !== 'admin').length === 0 && (
            <Text style={styles.hint}>Aún no hay trabajadores en el grupo.</Text>
          )}
          {all.members.filter((m) => m.role !== 'admin').map((m) => {
            const chosen = delegation.delegateId === m.id;
            return (
              <Pressable key={m.id} style={[local.option, chosen && local.optionOn]} disabled={busy}
                onPress={() => void run(() => api.setDelegation(groupId, delegation.enabled, m.id))}>
                <Text style={[styles.rowTitle, styles.flex]}>{m.name}</Text>
                {chosen && <Text style={local.check}>✓</Text>}
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  level: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  question: { fontWeight: '600', marginTop: 4 },
  permits: { gap: 8 },
  permit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  position: { width: 24, fontSize: 16, fontWeight: '600', color: tone('#555') },
  arrow: { fontSize: 18, color: tone('#1a5cf6'), paddingHorizontal: 8 },
  off: { color: tone('#c5ccd6') },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  check: { color: tone('#1a5cf6'), fontSize: 18, fontWeight: '700' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  date: { width: 130, textAlign: 'center' },
  save: { color: tone('#1a5cf6'), fontSize: 15 },
  first: { marginTop: 0 },
  preview: { borderRadius: 12, borderWidth: 1, borderColor: tone('#dde5f3'), backgroundColor: tone('#f4f7fb'), padding: 12, gap: 6 },
  previewLine: { fontSize: 14, color: tone('#333'), lineHeight: 20 },
  limit: { width: 110, textAlign: 'center' },
}));
