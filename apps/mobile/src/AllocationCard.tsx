import { StyleSheet, View } from 'react-native';
import { Text } from './ui';
import type { DayKind, DayLoad, Ranked } from './api';
import { capitalize, dayTitle } from './calendar';
import { themed, tone } from './theme';

/** Cómo se explica cuántos días de ese tipo ha librado cada persona (R9). */
const KIND: Record<DayKind, (n: number) => string> = {
  weekend: (n) => `${n} ${n === 1 ? 'fin de semana o festivo librado' : 'fines de semana o festivos librados'}`,
  night: (n) => `${n} ${n === 1 ? 'noche librada' : 'noches libradas'}`,
  weekend_night: (n) => `${n} ${n === 1 ? 'noche de fin de semana librada' : 'noches de fin de semana libradas'}`,
  other: (n) => `${n} ${n === 1 ? 'día laborable librado' : 'días laborables librados'}`,
};

type Verdict = 'yes' | 'no' | 'tie';
const verdictOf = (c: Ranked): Verdict => (c.wins ? 'yes' : c.tied ? 'tie' : 'no');
const LABEL: Record<Verdict, string> = { yes: 'Libra', no: 'No libra', tie: 'Empate' };

/** Lista de nombres: «Ana», «Ana y Luis», «Ana, Luis y Eva». */
function names(list: string[]): string {
  return list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
}

/**
 * Un día que supera el límite de personas libres (R6, R8): cuántos pueden
 * librar y, con las normas de reparto, quién libra (verde), quién no (rojo) y
 * quién empata por la última plaza (naranja: decide el administrador).
 */
export function AllocationCard({ load, requestId, userName, typeName }: {
  load: DayLoad; requestId: string; userName: string; typeName: (shiftTypeId: string) => string;
}) {
  const limit = load.limit ?? 0;
  const places = Math.max(0, limit - load.approved);
  const ranking = load.ranking;
  const me = ranking?.find((c) => c.requestId === requestId);
  const tied = ranking?.filter((c) => c.tied) ?? [];
  const winners = ranking?.filter((c) => c.wins) ?? [];
  const losers = ranking?.filter((c) => !c.wins && !c.tied) ?? [];
  const tiedPlaces = places - winners.length;

  return (
    <View style={card.box}>
      <Text style={card.title}>⚠ {capitalize(dayTitle(load.day))}: se supera el límite</Text>
      <Text style={card.facts}>
        Pueden librar {limit} {limit === 1 ? 'persona' : 'personas'}
        {load.approved > 0 ? ` · ya ${load.approved === 1 ? 'libra 1' : `libran ${load.approved}`}` : ''}
        {' · '}lo {load.pending === 1 ? 'pide 1' : `piden ${load.pending}`}
        {' · '}{places === 0 ? 'no queda ninguna plaza' : `${places === 1 ? 'queda 1 plaza' : `quedan ${places} plazas`}`}
      </Text>

      {!ranking && (
        <Text style={card.hint}>
          Puedes aprobarla igualmente. Si activas las normas de reparto (en «Normas para librar»), la app te dirá a quién le toca librar.
        </Text>
      )}

      {me && (
        <View style={[card.verdict, card[verdictOf(me)]]}>
          <Text style={[card.verdictText, card[`${verdictOf(me)}Text`]]}>
            {me.wins ? `Según las normas, a ${userName} le toca librar.`
              : me.tied ? `${userName} está empatado con otros por la última plaza: decides tú.`
                : `Según las normas, a ${userName} no le toca librar.`}
          </Text>
        </View>
      )}

      {ranking && (
        <>
          <Text style={card.subtitle}>Orden según las normas de reparto</Text>
          {ranking.map((c, i) => {
            const v = verdictOf(c);
            const details = [
              typeName(c.shiftTypeId),
              c.daysOff === null ? null : KIND[c.kind](c.daysOff),
              c.seniority === null ? null : `antigüedad: ${c.seniority.split('-').reverse().join('/')}`,
              c.taken === null ? null : `${c.taken.count} ${c.taken.count === 1 ? 'día librado' : 'días librados'} ${c.taken.by === 'total' ? 'en total' : 'por este motivo'}`,
            ].filter(Boolean).join(' · ');
            return (
              <View key={c.requestId} style={[card.row, card[v], c.requestId === requestId && card.rowMe]}>
                <Text style={[card.position, card[`${v}Text`]]}>{i + 1}</Text>
                <View style={card.who}>
                  <Text style={[card.name, c.requestId === requestId && card.nameMe]}>{c.userName}</Text>
                  {details ? <Text style={card.details}>{details}</Text> : null}
                </View>
                <Text style={[card.pill, card[`${v}Pill`]]}>{LABEL[v]}</Text>
              </View>
            );
          })}
          <Text style={card.summary}>
            {winners.length > 0 && `Le toca librar a ${names(winners.map((c) => c.userName))}. `}
            {tied.length > 0 && `${names(tied.map((c) => c.userName))} han pedido lo mismo y están igual según las normas: `
              + `${tiedPlaces === 1 ? 'queda 1 plaza' : `quedan ${tiedPlaces} plazas`} para ${tied.length}. Decides tú a quién darla. `}
            {losers.length > 0 && `No le toca a ${names(losers.map((c) => c.userName))}.`}
            {places === 0 && ' El día ya está completo con quienes libran.'}
          </Text>
          {ranking.some((c) => c.taken) && (
            <Text style={card.hint}>
              Los días librados para desempatar no cuentan vacaciones ni bajas. Los asuntos propios, por año natural; el resto de permisos, los 12 meses anteriores.
            </Text>
          )}
          <Text style={card.hint}>Es una propuesta: puedes aprobar o rechazar cualquiera.</Text>
        </>
      )}
    </View>
  );
}

const card = themed(() => StyleSheet.create({
  box: { borderRadius: 12, borderWidth: 1, borderColor: tone('#dde5f3'), backgroundColor: tone('#f4f7fb'), padding: 12, gap: 8 },
  title: { fontSize: 15, fontWeight: '700', color: tone('#a32020') },
  facts: { fontSize: 13, color: tone('#333') },
  subtitle: { fontSize: 13, fontWeight: '700', color: tone('#333'), marginTop: 2 },
  hint: { fontSize: 12, color: tone('#5b6b8c') },
  verdict: { borderRadius: 10, padding: 10, borderWidth: 1 },
  verdictText: { fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1 },
  rowMe: { borderWidth: 2 },
  position: { fontSize: 16, fontWeight: '800', width: 20, textAlign: 'center' },
  who: { flex: 1, gap: 2 },
  name: { fontSize: 15, color: tone('#111') },
  nameMe: { fontWeight: '700' },
  details: { fontSize: 12, color: tone('#555') },
  pill: { fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', color: '#fff' },
  // Verde: libra. Rojo: no libra. Naranja: empate, decide el administrador.
  yes: { backgroundColor: tone('#e3f5e8'), borderColor: '#34a853' },
  no: { backgroundColor: tone('#fde6e6'), borderColor: '#e05252' },
  tie: { backgroundColor: tone('#fff4d6'), borderColor: '#f29900' },
  yesText: { color: tone('#1b6b2f') },
  noText: { color: tone('#a32020') },
  tieText: { color: tone('#8a5a00') },
  yesPill: { backgroundColor: '#2e9e4f' },
  noPill: { backgroundColor: '#d93838' },
  tiePill: { backgroundColor: '#ef8a00' },
  summary: { fontSize: 13, color: tone('#333'), lineHeight: 19 },
}));
