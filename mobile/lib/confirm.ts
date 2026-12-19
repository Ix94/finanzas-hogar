import { Alert, Platform } from 'react-native';

/** Confirmación que funciona igual en Android, iPhone y web. */
export function confirmAction(title: string, message: string, okText = 'Aceptar', destructive = false, cancelText = 'Cancelar'): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n\n' + message));
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: cancelText, style: 'cancel', onPress: () => resolve(false) },
      { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
