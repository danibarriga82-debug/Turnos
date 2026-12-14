import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './ui';
import { showAlert } from './alert';
import { api, type Me } from './api';
import { authClient } from './auth-client';
import { Avatar } from './Avatar';
import { NotificationBell } from './NotificationBell';
import { forgetPushToken } from './push';
import { colors, themed, tone } from './theme';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Vuelve a una pantalla que ya está detrás, sin ir atrás una a una; si no está, la abre. */
function backTo(path: string) {
  if (router.canDismiss()) router.dismissTo(path as never);
  else router.replace(path as never);
}

/**
 * Lo de la derecha de la cabecera (U7, U8): dentro de un grupo, un atajo a su
 * menú; fuera del inicio, otro al inicio; la campana de avisos y el menú.
 */
export function HeaderActions({ groupId }: { groupId?: string }) {
  const pathname = usePathname();
  const groupPath = groupId ? `/group/${groupId}` : null;
  return (
    <View style={menu.actions}>
      {groupPath && pathname !== groupPath && (
        <Shortcut icon="people-outline" label="Menú del grupo" onPress={() => backTo(groupPath)} />
      )}
      {pathname !== '/' && <Shortcut icon="home-outline" label="Inicio" onPress={() => backTo('/')} />}
      <NotificationBell />
      <HeaderMenu groupId={groupId} />
    </View>
  );
}

function Shortcut({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress}
      style={({ pressed }) => [menu.shortcut, pressed && menu.pressed]}>
      <Ionicons name={icon} size={24} color={colors.navy} />
    </Pressable>
  );
}

/**
 * Menú de tres rayas (U7): desde cualquier pantalla, ir al inicio, al perfil,
 * a los ajustes… sin tener que volver atrás. Dentro de un grupo, también a su
 * cuadrante y a su menú.
 */
export function HeaderMenu({ groupId }: { groupId?: string }) {
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const insets = useSafeAreaInsets();
  const pathname = usePathname();

  const show = () => {
    setOpen(true);
    api.me().then(setMe).catch(() => undefined);
  };
  const go = (action: () => void) => {
    setOpen(false);
    // Se cierra el menú y luego se navega, para que no quede encima.
    setTimeout(action, Platform.OS === 'web' ? 0 : 120);
  };
  const home = () => go(() => backTo('/'));
  const push = (path: string) => go(() => router.push(path as never));
  const signOut = () => {
    setOpen(false);
    showAlert('¿Cerrar sesión?', 'Tendrás que volver a entrar con tu correo y tu contraseña.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: async () => { await forgetPushToken(); await authClient.signOut(); } },
    ]);
  };

  const item = (icon: Icon, label: string, onPress: () => void, path?: string) => {
    const current = path !== undefined && pathname === path;
    return (
      <Pressable key={label} accessibilityRole="button" onPress={onPress}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [menu.item, (pressed || hovered) && menu.itemPressed, current && menu.itemCurrent]}>
        <Ionicons name={icon} size={22} color={current ? colors.blue : colors.navy} />
        <Text style={[menu.itemText, current && menu.itemTextCurrent]}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Menú" hitSlop={10} onPress={show}
        style={({ pressed }) => [menu.button, pressed && menu.pressed]}>
        <Ionicons name="menu" size={28} color={colors.navy} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={menu.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Cerrar el menú" />
        <View style={[menu.panel, { top: insets.top + (Platform.OS === 'web' ? 56 : 52) }]}>
          <ScrollView bounces={false}>
            <Pressable style={menu.me} onPress={() => push('/perfil')} accessibilityRole="button" accessibilityLabel="Mi perfil">
              {me ? <Avatar photo={me.photo} name={me.name} size={44} /> : <View style={menu.avatarSpace} />}
              <View style={menu.meTexts}>
                <Text style={menu.meName} numberOfLines={1}>{me?.name ?? ' '}</Text>
                <Text style={menu.meEmail} numberOfLines={1}>{me?.email ?? ' '}</Text>
              </View>
            </Pressable>
            <View style={menu.divider} />
            {item('home-outline', 'Inicio', home, '/')}
            {groupId && (
              <>
                {item('calendar-outline', 'Cuadrante del grupo', () => push(`/group/${groupId}/cuadrante`), `/group/${groupId}/cuadrante`)}
                {item('people-outline', 'Menú del grupo', () => go(() => backTo(`/group/${groupId}`)), `/group/${groupId}`)}
              </>
            )}
            {item('notifications-outline', 'Avisos', () => push('/avisos'), '/avisos')}
            {item('person-circle-outline', 'Mi perfil', () => push('/perfil'), '/perfil')}
            {item('settings-outline', 'Ajustes', () => push('/ajustes'), '/ajustes')}
            {item('key-outline', 'Tengo un código de invitación', () => push('/unirse'), '/unirse')}
            <View style={menu.divider} />
            <Pressable accessibilityRole="button" onPress={signOut} style={({ pressed }) => [menu.item, pressed && menu.itemPressed]}>
              <Ionicons name="log-out-outline" size={22} color={tone('#c62828')} />
              <Text style={[menu.itemText, menu.danger]}>Cerrar sesión</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const menu = themed(() => StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  button: { paddingHorizontal: 6, paddingVertical: 4 },
  shortcut: { paddingHorizontal: 5, paddingVertical: 4 },
  pressed: { opacity: 0.6 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(4,10,30,0.35)' },
  panel: {
    position: 'absolute', right: 10, width: 300, maxWidth: '92%', maxHeight: '80%', borderRadius: 18, paddingVertical: 8,
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
    ...Platform.select({
      web: { boxShadow: '0 18px 50px rgba(4,12,40,0.3)' },
      default: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
    }),
  },
  me: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  avatarSpace: { width: 44, height: 44 },
  meTexts: { flex: 1 },
  meName: { fontSize: 16, fontWeight: '700', color: colors.navy },
  meEmail: { fontSize: 13, color: colors.muted },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6, marginHorizontal: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 6, borderRadius: 10,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : null) },
  itemPressed: { backgroundColor: colors.soft },
  itemCurrent: { backgroundColor: colors.blueSoft },
  itemText: { fontSize: 16, color: colors.navy, flexShrink: 1 },
  itemTextCurrent: { color: colors.blue, fontWeight: '600' },
  danger: { color: tone('#c62828') },
}));
