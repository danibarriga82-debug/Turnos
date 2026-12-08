import type { ReactNode } from 'react';
import { Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { styles } from './styles';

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
export function Screen({ children, withHeader = true }: { children: ReactNode; withHeader?: boolean }) {
  const insets = useSafeAreaInsets();
  const androidTop = Platform.OS === 'android' && !withHeader ? { paddingTop: insets.top + 24 } : null;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, androidTop]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}
