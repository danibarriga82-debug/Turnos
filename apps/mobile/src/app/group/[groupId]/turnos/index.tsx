import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from '../../../../ui';
import { api, type ShiftType } from '../../../../api';
import { Screen } from '../../../../Screen';
import { hoursLabel } from '../../../../shift-types';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';

/** Turnos y ausencias del grupo (B1, T1, T2). Solo para administradores. */
export default function ShiftTypesScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error } = useLoad(() => api.shiftTypes(groupId), [groupId]);

  const open = (typeId: string, kind?: ShiftType['kind']) =>
    router.push({ pathname: '/group/[groupId]/turnos/[typeId]', params: { groupId, typeId, ...(kind ? { kind } : {}) } });

  const section = (kind: ShiftType['kind'], title: string, addLabel: string) => {
    const items = (data ?? []).filter((t) => t.kind === kind);
    return (
      <>
        <Text style={styles.section}>{title}</Text>
        {items.map((t) => (
          <Pressable key={t.id} style={[styles.row, styles.actions, t.archived && { opacity: 0.5 }]} onPress={() => open(t.id)}>
            <View style={[styles.swatch, { backgroundColor: t.color }]} />
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{t.name}{t.archived ? ' (retirado)' : ''}</Text>
              <Text style={styles.hint}>
                {kind === 'shift' ? hoursLabel(t) : t.isHealth ? 'De salud: los compañeros la ven como «Libre»' : 'Ausencia'}
                {t.requestable ? ' · Se puede pedir' : ''}
              </Text>
            </View>
          </Pressable>
        ))}
        <Pressable style={styles.buttonSecondary} onPress={() => open('nuevo', kind)}>
          <Text style={styles.buttonSecondaryText}>{addLabel}</Text>
        </Pressable>
      </>
    );
  };

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      {data && (
        <>
          {section('shift', 'Turnos', 'Añadir turno')}
          {section('absence', 'Ausencias', 'Añadir ausencia')}
          <Text style={styles.hint}>
            Libre, Vacaciones, Asuntos propios y Baja médica vienen con la app: puedes cambiarles el nombre o el color, pero no retirarlas.
          </Text>
        </>
      )}
    </Screen>
  );
}
