import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { authClient } from './src/auth-client';
import { HomeScreen } from './src/HomeScreen';
import { SignInScreen } from './src/SignInScreen';
import { styles } from './src/styles';

export default function App() {
  const { data: session, isPending } = authClient.useSession();

  return (
    <>
      {isPending ? (
        <View style={styles.center}><ActivityIndicator /></View>
      ) : session ? (
        <HomeScreen />
      ) : (
        <SignInScreen />
      )}
      <StatusBar style="auto" />
    </>
  );
}
