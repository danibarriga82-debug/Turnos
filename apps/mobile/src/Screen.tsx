import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { PageBackground } from './Decor';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { styles } from './styles';
import { colors, themeMode, themed, tone } from './theme';

/**
 * Contenedor de cada pantalla.
 *
 * Desde iOS 26 la barra de navegación es de «cristal» y el contenido puede
 * quedar debajo de ella. Con contentInsetAdjustmentBehavior="automatic" iOS
 * deja solo el hueco de la barra y de la hora, sea cual sea su altura.
 * En Android la barra es opaca; solo las pantallas sin barra (inicio de
 * sesión) necesitan apartarse de la hora.
 *
 * Además se puede desplazar, para que el teclado no tape los campos.
 */
export function Screen({ children, withHeader = true, style, contentStyle }: {
  children: ReactNode; withHeader?: boolean; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  const androidTop = Platform.OS === 'android' && !withHeader ? { paddingTop: insets.top + 24 } : null;
  // Con fondo propio (la pantalla de entrar, con su degradado) no se pone el logo.
  const plain = !style;
  // La hoja blanca solo en pantallas anchas; en un móvil, como en la app.
  const sheet = useWindowDimensions().width >= 700;
  return (
    <View style={[styles.screen, sheet && web.page, style]}>
    {plain && <PageBackground />}
    <ScrollView
      style={web.transparent}
      contentContainerStyle={[styles.content, sheet && web.sheet, androidTop, contentStyle]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
    </View>
  );
}

/**
 * Contenido de una ventana que sube desde abajo (Modal): con el mismo fondo
 * del logo que las pantallas.
 */
export function SheetScroll({ children }: { children: ReactNode }) {
  return (
    <View style={styles.screen}>
      <PageBackground />
      <ScrollView style={web.transparentAll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

/**
 * En el panel web (H2), con pantalla ancha, la pantalla va en una hoja blanca con sombra sobre un
 * fondo azul muy claro, para que no se vea un gran espacio en blanco.
 */
const web = themed(() => StyleSheet.create(Platform.OS === 'web' ? {
  page: { backgroundColor: tone('#f4f7fb') },
  transparent: { flex: 1, backgroundColor: 'transparent' },
  transparentAll: { flex: 1, backgroundColor: 'transparent' },
  // Hoja un poco transparente y difuminada: se intuye el logo del fondo.
  sheet: {
    backgroundColor: themeMode() === 'dark' ? 'rgba(14,20,38,0.86)' : 'rgba(255,255,255,0.86)', backdropFilter: 'blur(10px)', borderRadius: 20, marginVertical: 24, padding: 32,
    borderWidth: 1, borderColor: colors.border, boxShadow: '0 8px 30px rgba(10,26,79,0.08)',
  } as object,
} : { page: {}, transparent: { flex: 1, backgroundColor: 'transparent' }, transparentAll: { flex: 1, backgroundColor: 'transparent' }, sheet: {} }));
