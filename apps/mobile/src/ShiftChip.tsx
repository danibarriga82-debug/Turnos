import { StyleSheet, View } from 'react-native';
import { Text } from './ui';
import type { ShiftType } from './api';
import { abbrOf, textColorOn } from './shift-types';
import { themed } from './theme';

/** Casilla de color con la abreviatura de un turno o una ausencia («Ma», «AP»...). */
export function ShiftChip({ type, size = 30 }: { type: ShiftType; size?: number }) {
  return (
    <View style={[chip.box, { width: size, height: size, backgroundColor: type.color }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
        style={[chip.text, { color: textColorOn(type.color), fontSize: size < 26 ? 11 : 13 }]}>{abbrOf(type)}</Text>
    </View>
  );
}

const chip = themed(() => StyleSheet.create({
  box: { borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '700' },
}));
