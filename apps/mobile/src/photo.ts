import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { showAlert } from './alert';

/** Lado de las fotos que se guardan, en píxeles: de sobra para verlas en el móvil. */
const SIZE = 480;

/**
 * Elige una foto de la galería, la recorta cuadrada y la reduce. Devuelve la
 * foto en JPEG y base64, o null si la persona no elige ninguna.
 */
export async function pickPhoto(): Promise<string | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    showAlert('Sin permiso para ver tus fotos', 'Puedes darlo en los Ajustes del teléfono, en Expo Go o en Turnia.');
    return null;
  }
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  const context = ImageManipulator.manipulate(asset.uri);
  // Recortada al centro si la galería no deja recortar (en el navegador).
  const side = Math.min(asset.width, asset.height);
  if (asset.width !== asset.height && side > 0) {
    context.crop({ originX: (asset.width - side) / 2, originY: (asset.height - side) / 2, width: side, height: side });
  }
  if (side > SIZE || side === 0) context.resize({ width: SIZE, height: SIZE });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG });
  return saved.base64 ?? null;
}
