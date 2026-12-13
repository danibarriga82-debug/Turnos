import { Platform, StyleSheet } from 'react-native';
import { colors, themed, tone } from './theme';

export const styles = themed(() => StyleSheet.create({
  // Ver Screen.tsx: el hueco de arriba lo calcula el sistema.
  screen: { flex: 1, backgroundColor: tone('#fff') },
  // En el panel web (H2) el contenido no pasa de 960 px de ancho y va centrado.
  content: { padding: 24, gap: 12, ...(Platform.OS === 'web' ? { width: '100%', maxWidth: 960, alignSelf: 'center' } : null) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', color: colors.navy },
  subtitle: { fontSize: 16, color: colors.muted, marginBottom: 8 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 16, color: colors.navy },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, fontSize: 16 },
  button: { backgroundColor: colors.buttonBg, borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  link: { color: colors.blue, fontSize: 15, textAlign: 'center', marginTop: 8 },
  error: { color: tone('#c62828') },
  hint: { color: colors.muted, fontSize: 13 },
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowTitle: { fontSize: 16, color: colors.navy },
  buttonSecondary: { borderWidth: 1.5, borderColor: colors.navy, borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonSecondaryText: { color: colors.navy, fontSize: 16, fontWeight: '600' },
  danger: { color: tone('#c62828') },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 },
  flex: { flex: 1 },
  // El QR va siempre sobre blanco, para que se pueda leer.
  qr: { alignItems: 'center', padding: 16, backgroundColor: '#fff' },
  // Muestra de color de un turno o ausencia.
  swatch: { width: 24, height: 24, borderRadius: 6 },
  swatchSelected: { borderWidth: 3, borderColor: tone('#111') },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
