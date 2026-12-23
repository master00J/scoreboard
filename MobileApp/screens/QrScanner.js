import { useEffect } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ActivityIndicator, AppState, Linking, StyleSheet, Text } from 'react-native';
import { Button, sharedStyles as s } from '../components/ui';
import { colors } from '../lib/theme';
import { useI18n } from '../lib/i18n';

export function QrScanner({ onCode, onCancel }) {
  const { t } = useI18n();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const undecided = permission?.status === 'undetermined';
  useEffect(() => { if (undecided) void requestPermission(); }, [undecided, requestPermission]);
  // Terug uit de toestelinstellingen: opnieuw kijken of de camera nu mag.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void getPermission(); });
    return () => subscription.remove();
  }, [getPermission]);
  if (!permission || undecided) return <ActivityIndicator color={colors.accent} />;
  if (!permission.granted) {
    return <>
      <Text style={s.muted}>{t('connection.cameraDenied')}</Text>
      {/* Na twee keer weigeren vraagt Android het niet meer: dan kan het alleen nog in de instellingen. */}
      <Button label={t(permission.canAskAgain ? 'connection.allowCamera' : 'connection.settings')}
        onPress={() => void (permission.canAskAgain ? requestPermission() : Linking.openSettings()).catch(() => {})} />
      <Button label={t('common.cancel')} variant="secondary" onPress={onCancel} />
    </>;
  }
  return <>
    <CameraView
      style={local.camera}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={({ data }) => onCode(String(data))}
    />
    <Button label={t('common.cancel')} variant="secondary" onPress={onCancel} />
  </>;
}

const local = StyleSheet.create({
  camera: { height: 320, borderRadius: 18, overflow: 'hidden' },
});
