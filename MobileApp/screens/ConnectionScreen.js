import { useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chip, ConfirmButton, Icon, RevealField, Sheet, sharedStyles as s } from '../components/ui';
import { colors } from '../lib/theme';
import { locales, useI18n } from '../lib/i18n';

/** Google Play vraagt de privacyverklaring ook in de app zelf. */
const PRIVACY_URL = 'https://arenacue.be/privacy';
const LANGUAGE_LABELS = { nl: 'Nederlands', en: 'English', fr: 'Français', it: 'Italiano', de: 'Deutsch' };

function ScannerPane({ onCode, onCancel }) {
  const { QrScanner } = require('./QrScanner');
  return <QrScanner onCode={onCode} onCancel={onCancel} />;
}

export function ConnectionScreen({ controller:c, onConnected }) {
  const {t,locale,setLocale}=useI18n();
  const [manual,setManual]=useState(false);
  const [code,setCode]=useState('');
  const [scanner,setScanner]=useState(false);
  const scanned=useRef(false);
  const [other,setOther]=useState(false);
  const cfg=c.config;
  // Is het toestel al gekoppeld, dan staan de koppelvelden niet in de weg.
  const pairing=!c.canCall||other;
  async function apply(value) {
    setCode('');
    const ok=await c.connectWithCode(value);
    if(ok) onConnected();
    else setManual(true);
    return ok;
  }
  function mode(connectionMode) {
    c.updateConfig({connectionMode,baseUrl:connectionMode==='cloud'?'https://arenacue.be':'',pairingCode:'',cloudPairToken:'',operatorPin:'',venueId:''});
  }
  return <>
    {!c.canCall && <View style={local.intro}>
      <View style={local.icon}><Icon name="qrcode-scan" size={30} color={colors.accent}/></View>
      <Text accessibilityRole="header" style={local.title}>{t('connection.title')}</Text>
      <Text style={s.muted}>{t('connection.intro')}</Text>
    </View>}
    {c.canCall && <Card title={t(`connection.${c.state}`)} subtitle={`${cfg.baseUrl} · ${t(`common.${c.role}`)}`}>
      <Button icon="refresh" label={t(c.connected?'common.refresh':'connection.retry')} variant="secondary" onPress={()=>c.refresh(true)} loading={c.refreshing}/>
      <ConfirmButton label={t('connection.disconnect')} title={t('connection.disconnect')} message={t('connection.disconnectBody')}
        confirmLabel={t('common.confirm')} cancelLabel={t('common.cancel')} onConfirm={c.disconnect}/>
    </Card>}
    {!c.canCall && c.hasCredentials && <Card title={t(`connection.${c.state}`)} subtitle={cfg.baseUrl || t('connection.savedHint')}>
      <Text style={s.muted}>{t('connection.savedHint')}</Text>
      <Button label={t('connection.reconnect')} loading={c.authenticating} onPress={async()=>{if(await c.authenticate())onConnected();}}/>
    </Card>}
    {c.canCall && <Button icon="link-variant" label={t('connection.other')} variant="secondary" onPress={()=>setOther(value=>!value)}/>}
    {pairing && <><Card>
      <Button icon="qrcode-scan" label={t('connection.scan')} onPress={()=>{scanned.current=false;setScanner(true);}} disabled={c.authenticating}/>
      <RevealField label={t('connection.paste')} placeholder="ACPAIR:…" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} multiline/>
      <Button label={t('connection.useCode')} variant="secondary" loading={c.authenticating} disabled={!code.trim()||c.authenticating} onPress={()=>apply(code)}/>
    </Card>
    <Button label={t('connection.manual')} variant="ghost" onPress={()=>setManual(value=>!value)}/>
    {manual && <Card>
      <View style={s.row}><Chip label={t('connection.local')} selected={!c.isCloud} onPress={()=>mode('local')} disabled={c.authenticating}/><Chip label={t('connection.cloud')} selected={c.isCloud} onPress={()=>mode('cloud')} disabled={c.authenticating}/></View>
      <Text style={s.muted}>{t(c.isCloud?'connection.cloudHint':'connection.localHint')}</Text>
      <RevealField label={t(c.isCloud?'connection.cloudAddress':'connection.address')} value={cfg.baseUrl} onChangeText={baseUrl=>c.updateConfig({baseUrl})}
        placeholder={c.isCloud?'https://arenacue.be':'http://192.168.1.10:17890'} autoCapitalize="none" autoCorrect={false} keyboardType="url" editable={!c.authenticating}/>
      {c.isCloud?<RevealField label={t('connection.venue')} value={cfg.venueId} onChangeText={venueId=>c.updateConfig({venueId})} autoCapitalize="none" autoCorrect={false} editable={!c.authenticating}/>
        :<RevealField label={t('connection.pairingCode')} value={cfg.pairingCode} onChangeText={pairingCode=>c.updateConfig({pairingCode})} keyboardType="number-pad" maxLength={12} editable={!c.authenticating}/>}
      <Text style={s.muted}>{t('connection.role')}</Text>
      <View style={s.row}>{['operator','viewer'].map(role=><Chip key={role} label={t(`common.${role}`)} selected={cfg.role===role} onPress={()=>c.updateConfig({role})} disabled={c.authenticating}/>)}</View>
      {cfg.role==='operator' && (!c.isCloud||!cfg.cloudPairToken) && <RevealField label={t('connection.pin')} value={cfg.operatorPin} onChangeText={operatorPin=>c.updateConfig({operatorPin})} secureTextEntry keyboardType="number-pad" maxLength={12} editable={!c.authenticating}/>}
      <Button label={t('connection.connect')} loading={c.authenticating} disabled={!cfg.baseUrl.trim()} onPress={async()=>{if(await c.authenticate())onConnected();}}/>
    </Card>}
    </>}
    <Card title={t('common.language')}><View style={s.row}>{locales.map((value)=><Chip key={value} label={LANGUAGE_LABELS[value]} selected={locale===value} onPress={()=>setLocale(value)}/>)}</View></Card>
    <Button icon="shield-lock-outline" label={t('connection.privacy')} variant="ghost" onPress={()=>void Linking.openURL(PRIVACY_URL).catch(()=>c.onStatus(PRIVACY_URL))}/>
    <Sheet visible={scanner} title={t('connection.scan')} subtitle={t('connection.scanHint')} closeLabel={t('common.close')} onClose={()=>setScanner(false)}>
      {scanner && <ScannerPane onCancel={()=>setScanner(false)} onCode={(data)=>{
        if(scanned.current)return;scanned.current=true;setScanner(false);void apply(data);
      }}/>}
    </Sheet>
  </>;
}
const local=StyleSheet.create({intro:{gap:12,paddingVertical:8},icon:{width:64,height:64,borderRadius:19,backgroundColor:'#103440',alignItems:'center',justifyContent:'center'},title:{color:colors.text,fontSize:26,fontWeight:'700',letterSpacing:-.6,lineHeight:32}});
