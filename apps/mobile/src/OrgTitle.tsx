import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { api } from './api';

/** Foto de la organización de cada grupo, para no pedirla en cada pantalla. */
const byGroup = new Map<string, Promise<string | null>>();

/** Hay que llamarlo al cambiar la foto de una organización. */
export function forgetOrganizationPhotos() {
  byGroup.clear();
}

function photoOfGroup(groupId: string): Promise<string | null> {
  let photo = byGroup.get(groupId);
  if (!photo) {
    photo = api.group(groupId).then((g) => g.organizationPhoto ?? null).catch(() => null);
    byGroup.set(groupId, photo);
  }
  return photo;
}

/** Título de la cabecera con la foto de la organización delante (U2), si tiene. */
export function OrgTitle({ photo, children }: { photo: string | null | undefined; children: React.ReactNode }) {
  return (
    <View style={title.row}>
      {photo ? <Image source={{ uri: photo }} style={title.logo} accessibilityLabel="Foto de la organización" /> : null}
      <Text style={title.text} numberOfLines={1}>{children}</Text>
    </View>
  );
}

/** Lo mismo en las pantallas de un grupo: busca la foto de su organización. */
export function GroupTitle({ groupId, children }: { groupId: string; children: React.ReactNode }) {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void photoOfGroup(groupId).then((p) => live && setPhoto(p));
    return () => { live = false; };
  }, [groupId]);
  return <OrgTitle photo={photo}>{children}</OrgTitle>;
}

const title = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 260 },
  logo: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#eee' },
  text: { fontSize: 17, fontWeight: '600', color: '#0a1a4f', flexShrink: 1 },
});
