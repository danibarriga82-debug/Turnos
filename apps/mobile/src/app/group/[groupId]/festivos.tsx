import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Switch, Text, TextInput } from '../../../ui';
import { showAlert } from '../../../alert';
import { api, errorMessage } from '../../../api';
import { fromSpanishDate } from '../../../calendar';
import { HOLIDAY_RED, REGIONS, SCOPE_LABEL, holidayDate, regionName } from '../../../holidays';
import { Screen } from '../../../Screen';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { themed, tone } from '../../../theme';

/**
 * Festivos del grupo (F3, H1): marcarlos o no, de qué comunidad, y los
 * locales del municipio. Solo para administradores.
 */
export default function HolidaysScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const groupLoad = useLoad(() => api.group(groupId), [groupId]);
  const yearLoad = useLoad(() => api.holidays(groupId, year), [groupId, year]);
  const settings = groupLoad.data?.settings;
  const data = yearLoad.data?.year === year ? yearLoad.data : null;

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setError(null);
      await Promise.all([groupLoad.reload(), yearLoad.reload()]);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  };

  const addLocal = async () => {
    const parsed = fromSpanishDate(day);
    if (!parsed) return setError('Escribe la fecha así: 15/05/2027');
    if (!name.trim()) return setError('Escribe el nombre del festivo');
    if (await run(() => api.addHoliday(groupId, parsed, name.trim()))) {
      setDay('');
      setName('');
      const y = Number(parsed.slice(0, 4));
      if (y !== year) setYear(y);
    }
  };

  if (!settings) {
    return <Screen>{groupLoad.error ? <Text style={styles.error}>{groupLoad.error}</Text> : <ActivityIndicator />}</Screen>;
  }

  return (
    <Screen>
      <View style={styles.row}>
        <View style={styles.actions}>
          <Text style={[styles.rowTitle, styles.flex]}>Marcar los festivos</Text>
          <Switch value={settings.holidaysVisible} onValueChange={(v) => { void run(() => api.updateGroupSettings(groupId, { holidaysVisible: v })); }} />
        </View>
        <Text style={styles.hint}>
          En el cuadrante, el número de los días festivos sale en rojo. No cambia los turnos: si alguien libra un festivo, ponlo en su día como siempre.
        </Text>
      </View>

      <Text style={styles.section}>Comunidad autónoma</Text>
      <Pressable style={[styles.row, styles.actions]} onPress={() => setPicking(true)}>
        <View style={styles.flex}>
          <Text style={styles.rowTitle}>{regionName(settings.holidayRegion) ?? 'Ninguna'}</Text>
          <Text style={styles.hint}>
            {settings.holidayRegion ? 'Festivos de toda España y los de esta comunidad.' : 'Sin comunidad, solo se marcan los festivos de toda España.'}
          </Text>
        </View>
        <Text style={local.arrow}>›</Text>
      </Pressable>

      <View style={[styles.actions, { marginTop: 16 }]}>
        <Pressable onPress={() => setYear(year - 1)} style={local.yearArrow} accessibilityLabel="Año anterior"><Text style={local.arrow}>‹</Text></Pressable>
        <Text style={[styles.section, styles.flex, { textAlign: 'center', marginTop: 0 }]}>Festivos de {year}</Text>
        <Pressable onPress={() => setYear(year + 1)} style={local.yearArrow} accessibilityLabel="Año siguiente"><Text style={local.arrow}>›</Text></Pressable>
      </View>
      {yearLoad.error && <Text style={styles.error}>{yearLoad.error}</Text>}
      {!data && !yearLoad.error && <ActivityIndicator />}
      {data && !data.hasOfficialData && (
        <Text style={styles.hint}>Todavía no están en la app los festivos oficiales de {year} (el BOE los publica en octubre del año anterior). Los locales sí puedes añadirlos.</Text>
      )}
      {data && [...data.official.map((h) => ({ ...h, id: undefined as string | undefined })), ...data.local].sort((a, b) => a.day.localeCompare(b.day)).map((h) => (
        <View key={`${h.day}${h.name}`} style={[styles.row, styles.actions, { marginTop: 0 }]}>
          <Text style={local.date}>{holidayDate(h)}</Text>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{h.name}</Text>
            <Text style={styles.hint}>{SCOPE_LABEL[h.scope]}</Text>
          </View>
          {h.id && (
            <Pressable accessibilityLabel={`Quitar ${h.name}`} onPress={() => showAlert(`¿Quitar «${h.name}»?`, undefined, [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Quitar', style: 'destructive', onPress: () => void run(() => api.removeHoliday(groupId, h.id!)) },
            ])}>
              <Text style={[styles.link, styles.danger, { marginTop: 0 }]}>Quitar</Text>
            </Pressable>
          )}
        </View>
      ))}

      <Text style={styles.section}>Añadir un festivo local</Text>
      <Text style={styles.hint}>Cada municipio tiene dos festivos locales al año. En Canarias, el de la isla también va aquí.</Text>
      <TextInput style={styles.input} value={day} onChangeText={setDay} placeholder="Fecha (DD/MM/AAAA)" keyboardType="numbers-and-punctuation" maxLength={10} />
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Nombre (por ejemplo, Fiestas patronales)" maxLength={60} />
      <Pressable style={styles.button} onPress={addLocal}><Text style={styles.buttonText}>Añadir</Text></Pressable>
      {error && <Text style={styles.error}>{error}</Text>}

      {picking && (
        <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPicking(false)} visible>
          <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Text style={styles.title}>Comunidad autónoma</Text>
            {[{ code: null, name: 'Ninguna (solo los de toda España)' }, ...REGIONS].map((r) => (
              <Pressable key={r.code ?? 'none'} style={[styles.row, styles.actions, settings.holidayRegion === r.code && local.on]}
                onPress={() => { setPicking(false); void run(() => api.updateGroupSettings(groupId, { holidayRegion: r.code })); }}>
                <Text style={[styles.rowTitle, styles.flex]}>{r.name}</Text>
                {settings.holidayRegion === r.code && <Text style={local.check}>✓</Text>}
              </Pressable>
            ))}
            <Pressable onPress={() => setPicking(false)}><Text style={styles.link}>Cerrar</Text></Pressable>
          </ScrollView>
        </Modal>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  arrow: { fontSize: 28, color: tone('#1a5cf6') },
  yearArrow: { paddingHorizontal: 14 },
  date: { width: 96, color: HOLIDAY_RED, fontWeight: '600' },
  on: { backgroundColor: tone('#e8effe') },
  check: { fontSize: 18, color: tone('#1a5cf6'), fontWeight: '700' },
}));
