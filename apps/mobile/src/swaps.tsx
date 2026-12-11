import { StyleSheet, Text, View } from 'react-native';
import type { ShiftSwap } from './api';
import { capitalize, dayTitle } from './calendar';

/** Cómo se llama cada estado de un intercambio (R10) y su color. */
export const SWAP_STATUS: Record<ShiftSwap['status'], { label: string; color: string; background: string }> = {
  proposed: { label: 'Espera al compañero', color: '#8a5a00', background: '#fff4d6' },
  accepted: { label: 'Espera al administrador', color: '#8a5a00', background: '#fff4d6' },
  done: { label: 'Hecho', color: '#1b6b2f', background: '#e3f5e8' },
  declined: { label: 'No aceptado', color: '#a32020', background: '#fde6e6' },
  rejected: { label: 'Rechazado', color: '#a32020', background: '#fde6e6' },
  cancelled: { label: 'Retirado', color: '#555', background: '#eceff3' },
};

/** Cómo queda (o quedaría) cada día: cada persona, con su turno de antes y el nuevo. */
export function SwapPreview(p: {
  requester: string; partner: string; dayA: string; dayB: string;
  requesterA: string | null; partnerA: string | null; requesterB: string | null; partnerB: string | null;
}) {
  const days = p.dayA === p.dayB
    ? [{ day: p.dayA, requester: p.requesterA, partner: p.partnerA }]
    : [{ day: p.dayA, requester: p.requesterA, partner: p.partnerA }, { day: p.dayB, requester: p.requesterB, partner: p.partnerB }]
      .sort((a, b) => a.day.localeCompare(b.day));
  const line = (name: string, before: string | null, after: string | null) => (
    <Text style={card.line}>{name}: {before ?? 'Libre'} → <Text style={card.after}>{after ?? 'Libre'}</Text></Text>
  );
  return (
    <>
      {days.map((d) => (
        <View key={d.day} style={card.day}>
          <Text style={card.dayTitle}>{capitalize(dayTitle(d.day))} de {d.day.slice(0, 4)}</Text>
          {line(p.requester, d.requester, d.partner)}
          {line(p.partner, d.partner, d.requester)}
        </View>
      ))}
    </>
  );
}

/** Tarjeta de un intercambio. */
export function SwapCard({ swap, meId, typeName, children }: {
  swap: ShiftSwap; meId: string; typeName: (id: string | null) => string | null; children?: React.ReactNode;
}) {
  const status = SWAP_STATUS[swap.status];
  const requester = swap.requesterId === meId ? 'Tú' : swap.requesterName;
  const partner = swap.partnerId === meId ? 'Tú' : swap.partnerName;
  const title = requester === 'Tú' ? `Se lo propusiste a ${swap.partnerName}`
    : partner === 'Tú' ? `${swap.requesterName} te lo propone` : `${swap.requesterName} y ${swap.partnerName}`;
  return (
    <View style={card.box}>
      <View style={card.top}>
        <Text style={card.title}>{title}</Text>
        <Text style={[card.status, { color: status.color, backgroundColor: status.background }]}>{status.label}</Text>
      </View>
      <SwapPreview requester={requester} partner={partner} dayA={swap.dayA} dayB={swap.dayB}
        requesterA={typeName(swap.requesterA)} partnerA={typeName(swap.partnerA)}
        requesterB={typeName(swap.requesterB)} partnerB={typeName(swap.partnerB)} />
      {swap.note && <Text style={card.note}>«{swap.note}»</Text>}
      {swap.resolutionNote && <Text style={card.resolution}>{swap.resolvedByName ?? 'El administrador'}: «{swap.resolutionNote}»</Text>}
      {children}
    </View>
  );
}

const card = StyleSheet.create({
  box: { borderWidth: 1, borderColor: '#d8dee6', borderRadius: 12, padding: 12, gap: 8 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontSize: 16, fontWeight: '600' },
  status: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  day: { backgroundColor: '#f4f7fb', borderRadius: 8, padding: 8, gap: 2 },
  dayTitle: { fontSize: 14, fontWeight: '600', color: '#333' },
  line: { fontSize: 14, color: '#444' },
  after: { fontWeight: '700', color: '#111' },
  note: { fontSize: 14, color: '#444', fontStyle: 'italic' },
  resolution: { fontSize: 13, color: '#666' },
});
