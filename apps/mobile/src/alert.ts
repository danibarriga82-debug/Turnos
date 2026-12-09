import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Igual que Alert.alert, pero también en el panel web (H2): en el navegador
 * Alert.alert no muestra nada, así que se usan sus ventanas (alert y confirm).
 *
 * En web, con varias opciones además de «Cancelar», se pregunta por cada una
 * por orden («¿Respetarlos?», luego «¿Sustituirlos?»); si se rechazan todas,
 * es como Cancelar.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const cancel = buttons?.find((b) => b.style === 'cancel');
  const options = (buttons ?? []).filter((b) => b.style !== 'cancel');
  if (options.length === 0 || (options.length === 1 && !cancel)) {
    window.alert(text);
    options[0]?.onPress?.();
    return;
  }
  for (const option of options) {
    const question = options.length === 1 ? text : `${text}\n\n¿${option.text}?`;
    if (window.confirm(question)) {
      option.onPress?.();
      return;
    }
  }
  cancel?.onPress?.();
}
