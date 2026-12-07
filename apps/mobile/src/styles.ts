import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, paddingTop: 72, backgroundColor: '#fff', gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 16, color: '#555', marginBottom: 8 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 16 },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, fontSize: 16 },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  link: { color: '#1f6feb', fontSize: 15, textAlign: 'center', marginTop: 8 },
  error: { color: '#c62828' },
  hint: { color: '#777', fontSize: 13 },
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ddd' },
  rowTitle: { fontSize: 16 },
  buttonSecondary: { borderWidth: 1, borderColor: '#1f6feb', borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonSecondaryText: { color: '#1f6feb', fontSize: 16, fontWeight: '600' },
  danger: { color: '#c62828' },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 },
  flex: { flex: 1 },
  qr: { alignItems: 'center', padding: 16, backgroundColor: '#fff' },
});
