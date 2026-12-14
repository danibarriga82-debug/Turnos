import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { themeMode } from './theme';

/** Proporción del logo de Turnia (ancho / alto). */
const RATIO = 1200 / 246;

/**
 * Logo de Turnia con su nombre. `light`: la versión de letras claras, para
 * fondos oscuros (el degradado de la pantalla de entrar o el modo noche).
 */
export function BrandLogo({ height, light, style }: { height: number; light?: boolean; style?: StyleProp<ImageStyle> }) {
  const source = (light ?? themeMode() === 'dark') ? require('../assets/turnia-logo-light.png') : require('../assets/turnia-logo.png');
  return <Image source={source} style={[{ height, width: height * RATIO }, style]} resizeMode="contain" accessibilityLabel="Turnia" />;
}

/** Título de la cabecera de la pantalla de inicio: el logo en pequeño. */
export function BrandTitle() {
  return <BrandLogo height={30} />;
}
