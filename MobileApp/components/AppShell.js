import { Component, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
// Niet de SafeAreaView van react-native: die doet niets op Android, waar de app onder de status- en navigatiebalk doorloopt.
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { FieldScrollView, Icon, useKeyboardOpen } from './ui';
import { I18nProvider, useI18n } from '../lib/i18n';
import { useController } from '../lib/useController';
import { colors } from '../lib/theme';
import { sportProfile } from '../lib/match-state';
import { ConnectionScreen } from '../screens/ConnectionScreen';
import { MatchScreen } from '../screens/MatchScreen';
import { SetupScreen } from '../screens/SetupScreen';
import { MediaScreen } from '../screens/MediaScreen';
import { DisplayScreen } from '../screens/DisplayScreen';

const TABS=[['match','soccer'],['display','monitor'],['media','play-circle-outline'],['setup','clipboard-list-outline']];
const SPORT_ICONS={FOOTBALL:'soccer',FUTSAL:'soccer',BASKETBALL:'basketball',VOLLEYBALL:'volleyball',HOCKEY:'hockey-sticks'};
/** Houdt het toestel wakker zolang het gekoppeld is: tijdens een wedstrijd mag de telefoon niet vergrendelen vlak voor een doelpunt. */
function KeepAwake(){useKeepAwake();return null;}
function Shell() {
  const c=useController();const {t}=useI18n();
  const [tab,setTab]=useState('connection');const scroll=useRef(null);const typing=useKeyboardOpen();
  const select=value=>{setTab(value);scroll.current?.scrollTo({y:0,animated:false});};
  // De terugknop van Android gaat eerst naar Wedstrijd, zodat een misgreep de bediening niet afsluit.
  const connectedNow=c.canCall;
  useEffect(()=>{
    if(tab==='match'||!connectedNow)return undefined;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{select('match');return true;});
    return()=>subscription.remove();
  },[tab,connectedNow]);
  const connectWithCode=useRef(c.connectWithCode);
  connectWithCode.current=c.connectWithCode;
  useEffect(()=>{if(c.sessionToken)setTab('match');},[c.sessionToken]);
  useEffect(()=>{
    const consume=url=>{if(!url)return;try{const parsed=new URL(url);if(parsed.protocol==='arenacue:'){const code=parsed.searchParams.get('code');if(code){void connectWithCode.current(code);setTab('connection');}}}catch{}};
    void Linking.getInitialURL().then(consume).catch(()=>{});
    const subscription=Linking.addEventListener('url',event=>consume(event.url));return()=>subscription.remove();
  },[]);
  useEffect(()=>{
    if(!c.notice)return;
    // Verbindingsfouten blijven staan; een geweigerde actie of waarschuwing verdwijnt vanzelf zodat de bediening vrij blijft.
    const rejected=c.notice.kind==='error'&&c.notice.key?.startsWith('cmd.');
    const ms=c.notice.kind==='error'?(rejected?10000:0):c.notice.kind==='warning'?10000:6000;
    if(!ms)return;
    const timer=setTimeout(c.dismissNotice,ms);return()=>clearTimeout(timer);
  },[c.notice]);
  const connectedColor=c.connected?colors.success:c.canCall?colors.warning:colors.muted;
  const tabIcon=(id,icon)=>id==='match'&&c.activeMatchDetails?SPORT_ICONS[sportProfile(c.activeMatchDetails.sport).id]:icon;
  // Foutcodes van de desktop geven sport/kleur als code mee; hier in de UI-taal zetten.
  const noticeValues=c.notice?.values&&Object.fromEntries(Object.entries(c.notice.values).map(([key,value])=>[key,
    key==='sport'?t(`sport.${sportProfile(value).id}`):key==='color'?t(`color.${value}`):value]));
  const props={canCall:c.canCall,canMutate:c.canMutate,role:c.role,isCloud:c.isCloud,baseUrl:c.config.baseUrl,sessionToken:c.sessionToken,
    callBridge:c.callBridge,sendCommand:c.sendCommand,snapshot:c.snapshot,activeMatchDetails:c.activeMatchDetails,onStatus:c.onStatus};
  if(!c.hydrated)return <SafeAreaView style={s.loading}><ActivityIndicator size="large" color={colors.accent}/><Text style={s.muted}>{t('common.loading')}</Text></SafeAreaView>;
  return <SafeAreaView style={s.safe} edges={['top','left','right','bottom']}>
    <StatusBar style="light"/>
    {c.connected&&<KeepAwake/>}
    <View style={s.header}>
      <View style={s.brand}><Image source={require('../assets/arenacue-mark.png')} resizeMode="contain" style={s.logo}/><Text style={s.brandName} numberOfLines={1}>ArenaCue</Text></View>
      <Pressable accessibilityRole="button" onPress={()=>select('connection')} accessibilityLabel={`${t('nav.connection')}: ${t(`connection.${c.state}`)}`} accessibilityState={{selected:tab==='connection'}}
        style={({pressed})=>[s.connection,tab==='connection'&&{borderColor:colors.accent},pressed&&{opacity:.7}]}>
        <View style={[s.dot,{backgroundColor:connectedColor}]}/><Text style={[s.connectionText,{color:connectedColor}]} numberOfLines={1}>{t(`connection.${c.state}`)}</Text>
        <Icon name="cog-outline" size={18} color={colors.muted}/>
      </Pressable>
    </View>
    <KeyboardAvoidingView style={{flex:1}} behavior="padding">
      <FieldScrollView scrollRef={scroll} typing={typing} style={{flex:1}} contentStyle={s.content}
        refreshControl={<RefreshControl refreshing={c.refreshing&&!c.authenticating} onRefresh={()=>c.refresh(true)} tintColor={colors.accent} colors={[colors.accent]} enabled={c.canCall}/> }>
        {tab!=='connection'&&c.canCall&&!c.connected&&<View style={s.banner}><Icon name="wifi-alert" color={colors.warning}/><View style={{flex:1,gap:4}}><Text style={s.bannerText}>{t('connection.staleHint')}</Text>{Number.isFinite(c.age)&&<Text style={s.muted}>{t('connection.lastUpdate',{seconds:Math.floor(c.age/1000)})}</Text>}</View></View>}
        {tab!=='connection'&&c.canCall&&c.role==='viewer'&&<Text style={s.readOnly}>{t('connection.viewerHint')}</Text>}
        {tab==='match'&&<MatchScreen controller={c} onConnect={()=>select('connection')} onDisplay={()=>select('display')}/>}
        {tab==='connection'&&<ConnectionScreen controller={c} onConnected={()=>select('match')}/>}
        {tab==='setup'&&<SetupScreen {...props}/>}
        {tab==='media'&&<MediaScreen {...props}/>}
        {tab==='display'&&<DisplayScreen {...props}/>}
      </FieldScrollView>
      {/* Zwevende melding: live-knoppen verspringen niet wanneer er een melding verschijnt of verdwijnt. */}
      {c.notice&&<View style={[s.notice,{borderLeftColor:c.notice.kind==='error'?colors.danger:c.notice.kind==='warning'?colors.warning:colors.accent}]} accessibilityLiveRegion="polite">
        <View style={{flex:1,gap:4}}><Text style={s.noticeText}>{c.notice.text||t(c.notice.key,noticeValues)}</Text>
          {typeof c.notice.details==='string'&&<Text style={s.muted}>{c.notice.details}</Text>}</View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={c.dismissNotice} style={s.dismiss}><Icon name="close" color={colors.muted}/></Pressable>
      </View>}
    </KeyboardAvoidingView>
    <View style={s.tabs}>{TABS.map(([id,icon])=><Pressable key={id} accessibilityRole="tab" accessibilityState={{selected:id===tab}} accessibilityLabel={t(`nav.${id}`)}
      onPress={()=>select(id)} style={[s.tab,id===tab&&s.activeTab]}><Icon name={tabIcon(id,icon)} size={24} color={id===tab?colors.accent:colors.muted}/><Text style={[s.tabText,id===tab&&{color:colors.accent}]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t(`nav.${id}`)}</Text></Pressable>)}</View>
  </SafeAreaView>;
}
class ErrorBoundary extends Component {
  state={error:null};
  static getDerivedStateFromError(error){return {error};}
  render(){
    if(!this.state.error) return this.props.children;
    return <SafeAreaView style={s.loading}><Text style={s.noticeText}>ArenaCue Control kon niet starten.</Text><Text style={s.muted}>{String(this.state.error?.message||this.state.error)}</Text></SafeAreaView>;
  }
}
export default function AppShell(){return <SafeAreaProvider><ErrorBoundary><I18nProvider><Shell/></I18nProvider></ErrorBoundary></SafeAreaProvider>;}
const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.bg},loading:{flex:1,backgroundColor:colors.bg,justifyContent:'center',alignItems:'center',gap:15},
  header:{paddingHorizontal:16,paddingVertical:8,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderBottomWidth:1,borderBottomColor:colors.line},brand:{flexDirection:'row',gap:8,alignItems:'center'},logo:{width:30,height:30},brandName:{color:colors.text,fontSize:17,fontWeight:'700',letterSpacing:-.4},
  connection:{flexDirection:'row',gap:8,minHeight:44,paddingHorizontal:14,alignItems:'center',flexShrink:1,borderRadius:22,borderWidth:1,borderColor:colors.line,backgroundColor:colors.panel},dot:{width:8,height:8,borderRadius:4},connectionText:{fontSize:13,fontWeight:'600',flexShrink:1},
  content:{padding:14,gap:12,paddingBottom:24,width:'100%',maxWidth:780,alignSelf:'center'},tabs:{flexDirection:'row',backgroundColor:'#0b1420',borderTopWidth:1,borderTopColor:colors.line,paddingHorizontal:4,paddingTop:5,paddingBottom:4},tab:{flex:1,alignItems:'center',justifyContent:'center',paddingVertical:5,minHeight:52,gap:3,borderRadius:13},activeTab:{backgroundColor:'#112b37'},tabText:{color:colors.muted,fontSize:11,fontWeight:'600',textAlign:'center'},
  notice:{position:'absolute',left:14,right:14,bottom:12,paddingLeft:12,paddingVertical:10,borderLeftWidth:3,borderWidth:1,borderColor:colors.line,backgroundColor:colors.panelRaised,borderRadius:12,flexDirection:'row',gap:8,elevation:8,shadowColor:'#000',shadowOpacity:.45,shadowRadius:12,shadowOffset:{width:0,height:4}},noticeText:{color:colors.text,fontSize:14,lineHeight:21},muted:{color:colors.muted,fontSize:13,lineHeight:20},dismiss:{width:42,alignItems:'center',justifyContent:'center'},banner:{flexDirection:'row',gap:12,padding:14,backgroundColor:'#2d241c',borderRadius:14},bannerText:{color:colors.warning,fontSize:14,lineHeight:21},readOnly:{color:colors.muted,fontSize:14,lineHeight:22,padding:14,borderWidth:1,borderColor:colors.line,borderRadius:14},
});
