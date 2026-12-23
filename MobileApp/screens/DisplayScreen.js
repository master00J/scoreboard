import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Icon, PlayerGrid, Segments, SwitchRow, Tile, sharedStyles as s } from '../components/ui';
import { AnnouncementCard } from '../components/AnnouncementCard';
import { useI18n } from '../lib/i18n';
import { displayModeCommand, liveDisplayMode } from '../lib/match-state';
import { colors } from '../lib/theme';

const MODES = ['MATCH', 'SPONSOR_ROTATION', 'IDLE', 'HALFTIME', 'FULLTIME', 'TEAM_INTRO', 'PLAYER_INTRO'];
const MODE_ICONS = { MATCH: 'scoreboard-outline', SPONSOR_ROTATION: 'rotate-right', IDLE: 'sleep', HALFTIME: 'coffee-outline', FULLTIME: 'flag-checkered', TEAM_INTRO: 'account-group', PLAYER_INTRO: 'account-star', BLACKOUT: 'monitor-off' };
const KNOWN_MODES = [...MODES, 'BLACKOUT', 'SPONSOR', 'CUSTOM', 'GOAL', 'GOAL_INTRO_VIDEO', 'GOAL_PLAYER_VIDEO', 'SUBSTITUTION', 'CARD'];

export function DisplayScreen(props) {
  const { canMutate, role, sendCommand, snapshot, activeMatchDetails, onStatus } = props;
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const disabled = !canMutate || busy;
  const [side, setSide] = useState('home');
  const teams = { home: activeMatchDetails?.homeTeam, away: activeMatchDetails?.awayTeam };
  const introPlayers = (teams[side]?.players ?? []).filter((player) => !player.isCoach);
  const black = snapshot?.mode === 'BLACKOUT';
  const locked = disabled || !!snapshot?.safeMode;
  const activeMode = KNOWN_MODES.includes(snapshot?.mode) ? t('display.mode' + snapshot.mode) : t('display.unknown');
  async function act(command) {
    if (!canMutate || lock.current) return false;
    lock.current = true; setBusy(true);
    try { return await sendCommand(command) === true; }
    catch { if (mounted.current) onStatus?.(t('display.commandError'), 'error'); return false; }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const setMode = (mode, meta) => act(displayModeCommand(mode, meta));
  return <>
    <View style={[local.now, black && local.nowBlack]}>
      <Icon name={MODE_ICONS[snapshot?.mode] ?? 'monitor'} size={30} color={black ? colors.danger : colors.accent}/>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={local.nowLabel}>{t('display.onScreenNow')}</Text>
        <Text accessibilityLiveRegion="polite" style={[local.nowMode, black && { color: colors.danger }]}>{snapshot?.safeMode ? t('display.safeMode') : activeMode}</Text>
      </View>
    </View>
    {role === 'viewer' && <Text style={s.muted}>{t('display.viewer')}</Text>}
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.title}>{t('display.chooseMode')}</Text>
      <View style={local.grid}>{MODES.map((mode) => <Tile key={mode} basis="30%" icon={MODE_ICONS[mode]} label={t('display.mode' + mode)} selected={snapshot?.mode === mode && !snapshot?.safeMode}
        disabled={locked || (!activeMatchDetails && ['TEAM_INTRO', 'PLAYER_INTRO'].includes(mode))} onPress={() => setMode(mode)}/>)}</View>
      <Button icon={black ? 'monitor' : 'monitor-off'} label={t('display.' + (black ? 'restore' : 'blackout'))} variant={black ? 'primary' : 'danger'} disabled={locked} onPress={() => act({ type: 'display:blackout' })}/>
    </View>
    <AnnouncementCard {...props}/>
    <Card title={t('display.intro')}>
      {!activeMatchDetails ? <Text style={s.muted}>{t('display.noMatch')}</Text> : <>
        {snapshot?.mode === 'PLAYER_INTRO' && <Button icon="scoreboard-outline" label={t('display.returnMatch')} disabled={disabled} onPress={() => setMode(liveDisplayMode(snapshot))}/>}
        <Segments value={side} onChange={setSide} items={['home', 'away'].filter((id) => teams[id]).map((id) => ({ id, label: teams[id].name }))}/>
        {!introPlayers.length && <Text style={s.muted}>{t('display.noPlayers')}</Text>}
        <PlayerGrid players={introPlayers} selected={snapshot?.mode === 'PLAYER_INTRO' ? snapshot?.activePlayerId : null} disabled={locked} onSelect={(id) => setMode('PLAYER_INTRO', { activePlayerId: id })}/>
        <Button label={t('display.introBlank')} variant="secondary" disabled={locked} onPress={() => setMode('PLAYER_INTRO', { activePlayerId: null })}/>
      </>}
    </Card>
    <Card title={t('display.capture')}>
      <SwitchRow label={t('display.captureShow')} hint={t(snapshot?.externalCaptureSourceId ? 'display.captureHint' : 'display.noCapture')} value={snapshot?.externalCaptureToDisplay}
        disabled={disabled || !snapshot || (!snapshot.externalCaptureToDisplay && (!snapshot.externalCaptureSourceId || !!snapshot.safeMode))}
        onChange={(enabled) => act({ type: 'display:setExternalCaptureToDisplay', enabled })}/>
    </Card>
  </>;
}
const local = StyleSheet.create({
  now: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: '#1f5f73', backgroundColor: '#0d2b36' }, nowBlack: { borderColor: '#64303f', backgroundColor: '#321d29' },
  nowLabel: { color: colors.muted, fontSize: 13 }, nowMode: { color: colors.text, fontSize: 21, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
