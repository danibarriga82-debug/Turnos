import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './ui';
import { colors, themed, tone } from './theme';

export interface DropdownOption<T> { value: T; text: string }

/**
 * Un botón con lo elegido que, al tocarlo, abre una lista para escoger
 * una opción (por ejemplo, un empleado).
 */
export function Dropdown<T>({ label, value, options, onChange }: {
  label: string; value: T; options: DropdownOption<T>[]; onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.text ?? options[0]?.text ?? '';
  return (
    <View style={local.wrap}>
      <Text style={local.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${current}`} style={local.button} onPress={() => setOpen(true)}>
        <Text style={local.value} numberOfLines={1}>{current}</Text>
        <Text style={local.arrow}>▾</Text>
      </Pressable>
      {open && (
        <Modal transparent animationType="fade" visible onRequestClose={() => setOpen(false)}>
          <Pressable style={local.backdrop} onPress={() => setOpen(false)}>
            <Pressable style={local.sheet} onPress={() => undefined}>
              <Text style={local.title}>{label}</Text>
              <ScrollView style={{ maxHeight: 420 }}>
                {options.map((o) => {
                  const on = o.value === value;
                  return (
                    <Pressable key={o.text + String(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={[local.option, on && local.optionOn]} onPress={() => { setOpen(false); onChange(o.value); }}>
                      <Text style={[local.optionText, on && local.optionTextOn]}>{o.text}</Text>
                      {on && <Text style={local.optionTextOn}>✓</Text>}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}

const local = themed(() => StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, color: colors.muted },
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: tone('#ccd3db'), borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.bg,
  },
  value: { flex: 1, fontSize: 16 },
  arrow: { fontSize: 16, color: colors.muted },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: colors.bg, borderRadius: 14, padding: 16, gap: 8, maxWidth: 480, width: '100%', alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.navy, marginBottom: 4 },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 10, borderRadius: 8 },
  optionOn: { backgroundColor: colors.blueSoft },
  optionText: { fontSize: 16 },
  optionTextOn: { fontSize: 16, color: colors.blue, fontWeight: '600' },
}));
