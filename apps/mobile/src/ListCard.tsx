import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

/**
 * Elemento de una lista que se abre al pulsarlo (organizaciones, grupos):
 * una tarjeta con relieve y una flecha, para que se vea que es pulsable.
 */
export function ListCard({ title, detail, onPress }: { title: string; detail?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      onPress={onPress}
      style={({ pressed }) => [card.box, pressed && card.pressed]}
    >
      <View style={card.texts}>
        <Text style={card.title} numberOfLines={2}>{title}</Text>
        {detail ? <Text style={card.detail}>{detail}</Text> : null}
      </View>
      <Text style={card.chevron}>›</Text>
    </Pressable>
  );
}

const card = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d8dee6',
    ...Platform.select({
      web: { boxShadow: '0 1px 3px rgba(0,0,0,0.12)', cursor: 'pointer' },
      default: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
    }),
  },
  pressed: { backgroundColor: '#eaf2ff', borderColor: '#1f6feb' },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 17, fontWeight: '600', color: '#111' },
  detail: { fontSize: 13, color: '#666' },
  chevron: { fontSize: 28, lineHeight: 28, color: '#1f6feb' },
});
