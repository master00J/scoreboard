import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chip, ConfirmButton, Icon, Segments, Sheet, SwitchRow, sharedStyles as s } from './ui';
import { useI18n } from '../lib/i18n';
import { SHOOTOUT_ROUND_CHOICES, shootoutIsSuddenDeath, shootoutMarks, shootoutNextSide, shootoutScreenBlock, shootoutTally, shootoutWinner } from '../lib/shootout';
import { colors } from '../lib/theme';

const SIDES = ['home', 'away'];
const MARKS = { scored: { backgroundColor: '#1f9d5b', borderColor: colors.success }, missed: { backgroundColor: '#b3313d', borderColor: colors.danger } };
const titleKey = (sport) => sport === 'HOCKEY' ? 'shootout.titleHockey' : 'shootout.title';

/** De lopende reeks. Elke ploeg heeft eigen knoppen: twee keer tikken kan zo nooit een trap voor de andere ploeg tellen. */
export function ShootoutCard({ shootout, sport, status, displayMode, teamName, disabled, sendCommand }) {
  const { t } = useI18n();
  const tally = shootoutTally(shootout), marks = shootoutMarks(shootout);
  const winner = shootoutWinner(shootout), next = shootoutNextSide(shootout);
  const block = shootoutScreenBlock(shootout, displayMode, status);
  const noKicks = !shootout.kicks.length;
  const other = shootout.firstSide === 'home' ? 'away' : 'home';
  const headline = winner ? t('shootout.winner', { team: teamName(winner) }) : t('shootout.next', { team: teamName(next) });
  return <Card>
    <View style={local.head}>
      <Text accessibilityRole="header" style={[s.title, { flex: 1 }]}>{t(titleKey(sport))}</Text>
      {!winner && shootoutIsSuddenDeath(shootout) && <Text style={local.sudden}>{t('shootout.suddenDeath')}</Text>}
    </View>
    <Text accessibilityLiveRegion="polite" style={[local.headline, winner && { color: colors.success }]}>{headline}</Text>
    <View style={local.sides}>{SIDES.map((side) => {
      const up = next === side;
      return <View key={side} style={[local.side, up && local.up, winner === side && local.won]}>
        <Text style={local.team} numberOfLines={2}>{teamName(side)}</Text>
        <Text style={local.score}>{tally[`${side}Scored`]}</Text>
        <View style={local.marks}>{marks[side].map((mark, index) => <View key={index} style={[local.mark, MARKS[mark]]}/>)}</View>
        <Button label={t('shootout.scored')} accessibilityLabel={`${teamName(side)}: ${t('shootout.scored')}`} icon="check" variant={up ? 'primary' : 'secondary'} disabled={disabled || !up}
          style={local.kick} onPress={() => sendCommand({ type: 'shootout:kick', side, scored: true })}/>
        <Button label={t('shootout.missed')} accessibilityLabel={`${teamName(side)}: ${t('shootout.missed')}`} icon="close" variant={up ? 'danger' : 'secondary'} disabled={disabled || !up}
          style={local.kick} onPress={() => sendCommand({ type: 'shootout:kick', side, scored: false })}/>
      </View>;
    })}</View>
    {(block === 'playing' || block === 'screenMode') && <View style={local.warning}>
      <View style={local.head}><Icon name="monitor-off" color={colors.warning}/><Text style={local.warningText}>{t(block === 'playing' ? 'shootout.waits' : 'shootout.notOnScreen')}</Text></View>
      <Button label={t(block === 'playing' ? 'shootout.toFullTime' : 'shootout.showNow')} variant="secondary" disabled={disabled}
        onPress={() => sendCommand(block === 'playing' ? { type: 'match:setStatus', status: 'FULL_TIME' } : { type: 'display:setMode', mode: 'MATCH' })}/>
    </View>}
    <SwitchRow label={t('shootout.onScreen')} value={shootout.onScreen} disabled={disabled} onChange={(visible) => sendCommand({ type: 'shootout:setVisible', visible })}/>
    {noKicks && <Button label={t('shootout.startWith', { team: teamName(other) })} variant="secondary" disabled={disabled} onPress={() => sendCommand({ type: 'shootout:start', firstSide: other, rounds: shootout.rounds })}/>}
    <View style={local.head}>
      <Button label={t('shootout.undo')} icon="undo" variant="secondary" disabled={disabled || noKicks} style={{ flex: 1 }} onPress={() => sendCommand({ type: 'shootout:undo' })}/>
      <ConfirmButton icon="trash-can-outline" label={t('shootout.clear')} title={t('shootout.clear')} message={t('shootout.clearConfirm')} confirmLabel={t('shootout.clear')} cancelLabel={t('common.cancel')} disabled={disabled}
        onConfirm={() => sendCommand({ type: 'shootout:clear' }).then(() => true)}/>
    </View>
  </Card>;
}

export function ShootoutStartSheet({ visible, sport, teamName, disabled, busy, onStart, onClose }) {
  const { t } = useI18n();
  const [rounds, setRounds] = useState(5);
  const [firstSide, setFirstSide] = useState('home');
  return <Sheet visible={visible} title={t(titleKey(sport))} closeLabel={t('common.close')} onClose={onClose}
    footer={<Button label={t(sport === 'HOCKEY' ? 'shootout.startHockey' : 'shootout.start')} disabled={disabled} loading={busy} onPress={() => onStart(firstSide, rounds)}/>}>
    <Text style={s.title}>{t('shootout.firstSide')}</Text>
    <Segments value={firstSide} onChange={setFirstSide} items={SIDES.map((id) => ({ id, label: teamName(id) }))}/>
    <View style={s.row}>{SHOOTOUT_ROUND_CHOICES.map((n) => <Chip key={n} label={t('shootout.rounds', { n })} selected={rounds === n} onPress={() => setRounds(n)} style={{ flexGrow: 1 }}/>)}</View>
    <Text style={s.muted}>{t('shootout.hint')}</Text>
  </Sheet>;
}
const local = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sudden: { color: colors.warning, fontSize: 13, fontWeight: '700' },
  headline: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  sides: { flexDirection: 'row', gap: 10 },
  side: { flex: 1, alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  up: { borderColor: colors.accent, backgroundColor: '#0d2b36' }, won: { borderColor: colors.success, backgroundColor: '#0f2a1e' },
  team: { color: colors.text, fontSize: 14, lineHeight: 19, minHeight: 38, fontWeight: '600', textAlign: 'center', textAlignVertical: 'center' },
  score: { color: colors.text, fontSize: 44, lineHeight: 50, fontWeight: '700', fontVariant: ['tabular-nums'] },
  marks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, minHeight: 16 },
  mark: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.muted },
  kick: { alignSelf: 'stretch', minHeight: 56, paddingHorizontal: 6 },
  warning: { gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#6b5230', backgroundColor: '#2d241c' }, warningText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
});
