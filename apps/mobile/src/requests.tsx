import { StyleSheet, View } from 'react-native';
import { Text } from './ui';
import type { BalanceItem, ShiftRequest, ShiftType } from './api';
import { toSpanishDate } from './calendar';
import { ShiftChip } from './ShiftChip';
import { themed, tone } from './theme';

/** Cómo se llama cada estado de una solicitud y su color. */
export const STATUS: Record<ShiftRequest['status'], { label: string; color: string; background: string }> = {
  pending: { label: 'Pendiente', color: '#8a5a00', background: '#fff4d6' },
  approved: { label: 'Aprobada', color: '#1b6b2f', background: '#e3f5e8' },
  rejected: { label: 'Rechazada', color: '#a32020', background: '#fde6e6' },
  cancelled: { label: 'Anulada', color: '#555', background: '#eee' },
};

/** «Del 02/08/2030 al 04/08/2030 (3 días)» o «El 02/08/2030». */
export function requestDays(r: Pick<ShiftRequest, 'from' | 'to'>): string {
  if (r.from === r.to) return `El ${toSpanishDate(r.from)}`;
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
  return `Del ${toSpanishDate(r.from)} al ${toSpanishDate(r.to)} (${days} días)`;
}

/** «Le quedan 17 de 22» y el detalle de lo gastado y lo pendiente. */
export function balanceText(b: Omit<BalanceItem, 'shiftTypeId'>, own: boolean): string {
  const left = b.remaining >= 0
    ? `${own ? 'Te quedan' : 'Le quedan'} ${b.remaining} de ${b.allowed}`
    : `Se ha pasado ${-b.remaining} ${-b.remaining === 1 ? 'día' : 'días'} de ${b.allowed}`;
  const parts = [`${b.used} disfrutados`];
  if (b.pending > 0) parts.push(`${b.pending} pedidos pendientes`);
  return `${left} (${parts.join(', ')})`;
}

/** Tarjeta con lo esencial de una solicitud: qué, cuándo, de quién y en qué estado. */
export function RequestSummary({ request, type, typeName, showName, children }: {
  request: ShiftRequest; type: ShiftType | undefined; /** Nombre, si el tipo ya está retirado. */ typeName?: string; showName: boolean; children?: React.ReactNode;
}) {
  const status = STATUS[request.status];
  const statusColor = tone(status.color);
  const statusBackground = tone(status.background);
  return (
    <View style={card.box}>
      <View style={card.top}>
        {type && <ShiftChip type={type} size={34} />}
        <View style={card.texts}>
          {showName && <Text style={card.name}>{request.userName}</Text>}
          <Text style={showName ? card.what : card.name}>{type?.name ?? typeName ?? 'Turno o ausencia retirado'}</Text>
          <Text style={card.days}>{requestDays(request)}</Text>
        </View>
        <Text style={[card.status, { color: statusColor, backgroundColor: statusBackground }]}>{status.label}</Text>
      </View>
      {request.note && <Text style={card.note}>«{request.note}»</Text>}
      {request.status === 'pending' && request.balance && (
        <Text style={[card.balance, request.balance.remaining < 0 && card.over]}>
          {request.balance.remaining < 0 ? '⚠ Supera el saldo. ' : ''}
          Descuenta {request.days} {request.days === 1 ? 'día' : 'días'}. {balanceText(request.balance, !showName)}
        </Text>
      )}
      {request.status !== 'pending' && request.status !== 'cancelled' && request.resolvedByName && (
        <Text style={card.resolution}>
          {status.label} por {request.resolvedByName}{request.resolutionNote ? `: «${request.resolutionNote}»` : ''}
        </Text>
      )}
      {children}
    </View>
  );
}

const card = themed(() => StyleSheet.create({
  box: { borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 12, padding: 14, gap: 8, backgroundColor: tone('#fff') },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: tone('#111') },
  what: { fontSize: 15, color: tone('#333') },
  days: { fontSize: 14, color: tone('#555') },
  status: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  note: { fontSize: 14, color: tone('#444'), fontStyle: 'italic' },
  resolution: { fontSize: 13, color: tone('#666') },
  balance: { fontSize: 13, color: tone('#1b4f9c') },
  over: { color: tone('#c62828'), fontWeight: '600' },
}));
