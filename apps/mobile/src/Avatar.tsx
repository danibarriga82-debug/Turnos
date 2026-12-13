import { Image, StyleSheet, View } from 'react-native';
import { Text } from './ui';
import { themed, tone } from './theme';

/** Colores para el círculo con iniciales, según el nombre. */
const COLORS = ['#1a5cf6', '#8250df', '#1b7f3b', '#bf3989', '#9a6700', '#0a7ea4', '#cf222e'];

/** Foto redonda; sin foto, las iniciales del nombre sobre un color. */
export function Avatar({ photo, name, size = 48 }: { photo: string | null | undefined; name: string; size?: number }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photo) return <Image source={{ uri: photo }} style={[box, avatar.image]} accessibilityLabel={`Foto de ${name}`} />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  const color = COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
  return (
    <View style={[box, avatar.initials, { backgroundColor: color }]}>
      <Text style={[avatar.text, { fontSize: size * 0.38 }]}>{initials}</Text>
    </View>
  );
}

const avatar = themed(() => StyleSheet.create({
  image: { backgroundColor: tone('#eee') },
  initials: { alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontWeight: '700' },
}));
