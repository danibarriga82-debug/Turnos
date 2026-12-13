import { createContext, useContext } from 'react';
import { Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';
import { colors } from './theme';

/** Dentro de otro texto, el color se hereda del de fuera. */
const InsideText = createContext(false);

/**
 * Texto de la app: como el de React Native, pero con el color de texto del
 * modo puesto (en el modo noche, claro). Un texto dentro de otro hereda el
 * color del de fuera, como siempre.
 */
export function Text(props: TextProps) {
  const inside = useContext(InsideText);
  const text = <RNText {...props} style={inside ? props.style : [{ color: colors.text }, props.style]} />;
  return inside ? text : <InsideText.Provider value>{text}</InsideText.Provider>;
}

/** Campo de texto con los colores del modo puesto. */
export function TextInput(props: TextInputProps) {
  return <RNTextInput placeholderTextColor={colors.muted} keyboardAppearance={colors.bg === '#fff' ? 'light' : 'dark'}
    {...props} style={[{ color: colors.text }, props.style]} />;
}
