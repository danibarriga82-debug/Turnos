import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from './Avatar';

/**
 * Elemento de una lista que se abre al pulsarlo (organizaciones, grupos):
 * una tarjeta con relieve y una flecha, para que se vea que es pulsable.
 */
/** `photo`: foto redonda delante (la de una organización, U2); null pone las iniciales. */
export function ListCard({ title, detail, photo, onPress }: { title: string; detail?: string; photo?: string | null; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      onPress={onPress}
      style={({ pressed }) => [card.box, pressed && card.pressed]}
    >
      {photo !== undefined && <Avatar photo={photo} name={title} size={40} />}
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
    borderColor: '#dde5f3',
    ...Platform.select({
      web: { boxShadow: '0 1px 3px rgba(0,0,0,0.12)', cursor: 'pointer' },
      default: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
    }),
  },
  pressed: { backgroundColor: '#e8effe', borderColor: '#1a5cf6' },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 17, fontWeight: '600', color: '#0a1a4f' },
  detail: { fontSize: 13, color: '#5b6b8c' },
  chevron: { fontSize: 28, lineHeight: 28, color: '#1a5cf6' },
});
