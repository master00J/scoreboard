import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chip, ConfirmButton, Icon, RevealField, Segments, SwitchRow, sharedStyles as s } from './ui';
import { ANNOUNCEMENT_DURATIONS, ANNOUNCEMENT_PRESET_LIMIT, ANNOUNCEMENT_TEXT_MAX, announcementVisible, changeAnnouncement, cleanAnnouncementText, desktopNow, readAnnouncement } from '../lib/announcement';
import { createBridgeApi } from '../lib/bridgeApi';
import { useI18n } from '../lib/i18n';
import { formatCountdown } from '../lib/match-state';
import { colors } from '../lib/theme';

/** Mededeling op het stadionscherm. Staat in de instellingen van de desktop en gaat dus via het lokale netwerk. */
export function AnnouncementCard({ canCall, canMutate, isCloud, baseUrl, sessionToken, callBridge, snapshot, onStatus }) {
  const { t } = useI18n();
  const [json, setJson] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState('');
  const [duration, setDuration] = useState(0);
  const [, tick] = useState(0);
  const seeded = useRef(false), lock = useRef(false), alive = useRef(true), latest = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const api = useMemo(() => createBridgeApi({ baseUrl, sessionToken, isCloud, callBridge }), [baseUrl, sessionToken, isCloud, callBridge]);

  const load = useCallback(async () => {
    if (!canCall || isCloud) return;
    const id = ++latest.current;
    let response = null;
    try { response = await api.get('/settings'); } catch { /* hieronder als mislukt getoond */ }
    // Een ouder antwoord mag een nieuwere stand of een lopende wijziging niet overschrijven.
    if (!alive.current || id !== latest.current || lock.current) return;
    if (!response?.ok) { setFailed(true); return; }
    const value = response.data?.displayExtrasJson || '{}';
    setFailed(false); setJson(value);
    if (!seeded.current) { seeded.current = true; setText(readAnnouncement(value).text); }
  }, [api, canCall, isCloud]);
  // Elke wijziging op de pc verandert `updatedAt`: zo blijft de kaart gelijk met het bedieningspaneel.
  useEffect(() => { void load(); }, [load, snapshot?.updatedAt]);

  const announcement = useMemo(() => readAnnouncement(json), [json]);
  const now = desktopNow(snapshot);
  const live = announcementVisible(announcement, now);
  useEffect(() => {
    if (!live || !announcement.until) return undefined;
    const timer = setInterval(() => tick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [live, announcement.until]);

  async function save(patch) {
    if (!canMutate || lock.current) return;
    lock.current = true; latest.current += 1; setSaving(true);
    try {
      // Eerst de laatste stand lezen, zodat een wijziging op de pc niet verloren gaat.
      const current = await api.get('/settings');
      if (!current.ok) throw new Error('settings');
      const next = changeAnnouncement(current.data?.displayExtrasJson, patch);
      const response = await api.patch('/settings', { displayExtrasJson: next });
      if (!response.ok) throw new Error('settings');
      if (alive.current) setJson(next);
    } catch { if (alive.current) onStatus?.(t('announce.saveFailed'), 'error'); }
    finally { lock.current = false; if (alive.current) { setSaving(false); void load(); } }
  }

  const cleaned = cleanAnnouncementText(text);
  const disabled = !canMutate || saving || json == null;
  const show = () => { Keyboard.dismiss(); void save({ active: true, text: cleaned, until: duration ? desktopNow(snapshot) + duration * 1000 : null }); };
  if (isCloud) return <Card title={t('announce.title')}><Text style={s.muted}>{t('announce.cloud')}</Text></Card>;
  if (json == null) return <Card title={t('announce.title')}>
    <Text style={s.muted}>{t(failed ? 'announce.loadError' : 'common.loading')}</Text>
    {failed && <Button label={t('common.refresh')} variant="secondary" onPress={load}/>}
  </Card>;
  return <Card title={t('announce.title')}>
    <RevealField label={t('announce.text')} placeholder={t('announce.placeholder')} value={text} onChangeText={setText} maxLength={ANNOUNCEMENT_TEXT_MAX} editable={canMutate} multiline/>
    <View style={s.row}>{ANNOUNCEMENT_DURATIONS.map((seconds) => <Chip key={seconds} label={t(`announce.duration_${seconds}`)} selected={duration === seconds} disabled={!canMutate} onPress={() => setDuration(seconds)} style={{ flexGrow: 1 }}/>)}</View>
    <Button icon="monitor-share" label={t(live && cleaned !== announcement.text ? 'announce.update' : 'announce.show')} disabled={disabled || !cleaned} loading={saving} onPress={show}/>
    {live && <View style={[local.live, announcement.tone === 'alert' && local.alert]}>
      <View style={local.liveHead}><Icon name="bullhorn-outline" color={announcement.tone === 'alert' ? colors.danger : colors.accent}/>
        <Text accessibilityLiveRegion="polite" style={local.liveTitle}>{t('announce.onScreen')}{announcement.until ? ` · ${formatCountdown(Math.max(0, Math.ceil((announcement.until - now) / 1000)))}` : ''}</Text></View>
      <Text style={s.text}>{announcement.text}</Text>
      <Button icon="stop" label={t('announce.stop')} variant="danger" disabled={disabled} onPress={() => save({ active: false, until: null })}/>
    </View>}
    <Text style={s.muted}>{t('announce.position')}</Text>
    <Segments value={announcement.position} disabled={disabled} onChange={(position) => save({ position })} items={['top', 'bottom'].map((id) => ({ id, label: t(`announce.position_${id}`) }))}/>
    <SwitchRow label={t('announce.tone_alert')} value={announcement.tone === 'alert'} disabled={disabled} onChange={(alert) => save({ tone: alert ? 'alert' : 'neutral' })}/>
    {announcement.presets.length > 0 && <Text style={s.muted}>{t('announce.saved')}</Text>}
    {announcement.presets.map((preset) => <View key={preset} style={local.preset}>
      <Pressable accessibilityRole="button" accessibilityLabel={preset} disabled={!canMutate} onPress={() => setText(preset)} style={({ pressed }) => [local.presetText, pressed && { opacity: .7 }]}><Text style={s.text} numberOfLines={2}>{preset}</Text></Pressable>
      <ConfirmButton icon="trash-can-outline" label={t('announce.presetRemove')} title={t('announce.presetRemove')} message={preset} confirmLabel={t('announce.presetRemove')} cancelLabel={t('common.cancel')} disabled={disabled}
        onConfirm={() => save((current) => ({ presets: current.presets.filter((item) => item !== preset) }))}/>
    </View>)}
    <Button icon="star-outline" label={t('announce.save')} variant="secondary" disabled={disabled || !cleaned || announcement.presets.includes(cleaned)}
      onPress={() => save((current) => ({ presets: [cleaned, ...current.presets.filter((item) => item !== cleaned)].slice(0, ANNOUNCEMENT_PRESET_LIMIT) }))}/>
  </Card>;
}
const local = StyleSheet.create({
  live: { gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#1f5f73', backgroundColor: '#0d2b36' }, alert: { borderColor: '#64303f', backgroundColor: '#321d29' },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 10 }, liveTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  preset: { flexDirection: 'row', alignItems: 'center', gap: 8 }, presetText: { flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
});
