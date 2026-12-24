import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Icon, Sheet, sharedStyles as s } from './ui';
import { useI18n } from '../lib/i18n';
import { eventMeta, eventPlayer, eventSide, undoableEvents } from '../lib/match-events';
import { colors } from '../lib/theme';

const ICONS = { GOAL: 'soccer', POINT: 'plus-minus-variant', SCORE_SET: 'plus-minus-variant', SET_WON: 'trophy-outline', SET: 'trophy-outline', SUB: 'swap-vertical', TIMEOUT: 'timer-sand', TECHNICAL_TIMEOUT: 'timer-sand', FOUL: 'whistle-outline' };
const CARDS = { CARD_GREEN: ['match.green', '#3ddc84'], CARD_YELLOW: ['match.yellow', '#ffd23f'], CARD_RED: ['match.red', '#ff4d5a'] };
const signed = (value) => `${value < 0 ? '−' : '+'}${Math.abs(value)}`;
const playerName = (player) => player ? `#${player.number} ${[player.firstName, player.lastName].filter(Boolean).join(' ')}` : '';

function describe(t, match, profile, event) {
  const meta = eventMeta(event);
  const player = playerName(eventPlayer(match, event.playerInId));
  const count = (label) => Number.isFinite(meta.from) && Number.isFinite(meta.to) ? `${label} ${meta.from} → ${meta.to}` : label;
  if (CARDS[event.type]) return { title: t(CARDS[event.type][0]), detail: player };
  switch (event.type) {
    case 'GOAL': return { title: t('match.goal'), detail: player };
    case 'SUB': return { title: t('match.sub'), detail: `${playerName(eventPlayer(match, event.playerOutId)) || '?'} → ${player || '?'}` };
    case 'POINT': return { title: `${t(profile.score === 'Goal' ? 'undo.score' : 'match.points')} ${signed(Number(meta.delta ?? 1))}` };
    case 'SCORE_SET': return { title: t('undo.score'), detail: `${meta.fromHome}–${meta.fromAway} → ${meta.toHome}–${meta.toAway}` };
    case 'SET_WON': return { title: t('undo.setWon') };
    case 'SET': return { title: count(t('match.set')) };
    case 'FOUL': return { title: count(t(profile.stat ? `stat.${profile.id}` : 'match.foul')) };
    case 'TIMEOUT': return { title: t('live.timeoutStart') };
    default: return { title: t('live.technicalTimeout') };
  }
}

/** Laatste acties; kiezen en daarna bevestigen, zodat één verkeerde tik niets terugdraait. */
export function UndoSheet({ visible, match, profile, teamName, periodShort, disabled, busy, onUndo, onClose }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(null);
  useEffect(() => { setSelected(null); }, [visible, match?.id]);
  const events = undoableEvents(match, profile.hasSets);
  const active = events.some((event) => event.id === selected);
  return <Sheet visible={visible} title={t('undo.title')} subtitle={t(events.length ? 'undo.hint' : 'undo.empty')} closeLabel={t('common.close')} onClose={onClose}
    footer={events.length ? <Button icon="undo" label={t('undo.confirm')} variant="danger" disabled={disabled || !active} loading={busy} onPress={() => onUndo(selected)}/> : null}>
    <View style={{ gap: 8 }}>{events.map((event) => {
      const { title, detail } = describe(t, match, profile, event);
      const side = eventSide(match, event);
      const chosen = event.id === selected;
      const when = profile.timer === 'up' ? `${event.minute}′` : event.period ? periodShort(event.period) : '';
      const lines = [detail, side && (match[`${side}Team`]?.shortName || teamName(side))].filter(Boolean).join(' · ');
      return <Pressable key={event.id} accessibilityRole="button" accessibilityLabel={[when, title, lines].filter(Boolean).join(', ')} accessibilityState={{ selected: chosen, disabled: !!disabled }} disabled={disabled}
        onPress={() => setSelected(chosen ? null : event.id)} style={({ pressed }) => [local.row, chosen && local.chosen, pressed && { opacity: .7 }]}>
        <Text style={local.when} numberOfLines={1}>{when}</Text>
        {CARDS[event.type] ? <View style={[local.card, { backgroundColor: CARDS[event.type][1] }]}/> : <Icon name={ICONS[event.type] ?? 'circle-small'} color={colors.accent}/>}
        <View style={{ flex: 1, gap: 2 }}><Text style={local.title}>{title}</Text>{!!lines && <Text style={s.muted}>{lines}</Text>}</View>
        {chosen && <Icon name="check-circle" size={20} color={colors.accent}/>}
      </Pressable>;
    })}</View>
  </Sheet>;
}
const local = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  chosen: { borderColor: colors.accent, backgroundColor: '#11323d' },
  when: { minWidth: 34, color: colors.muted, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  card: { width: 15, height: 21, borderRadius: 3, marginHorizontal: 4 }, title: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
