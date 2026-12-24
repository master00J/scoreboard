import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, EmptyState, Field, Icon, IconButton, RevealField, ScreenHead, Segments, Sheet, SwitchRow, sharedStyles as s } from '../components/ui';
import { createBridgeApi } from '../lib/bridgeApi';
import { useI18n } from '../lib/i18n';
import { displayModeCommand, isLibraryMedia, liveDisplayMode } from '../lib/match-state';
import { colors } from '../lib/theme';

const BUDGETS = ['prematchSeconds', 'matchFirstHalfSeconds', 'halftimeSeconds', 'matchSecondHalfSeconds', 'postmatchSeconds'];
const TYPE_ICONS = { VIDEO: 'video-outline', IMAGE: 'image-outline', AUDIO: 'music-note' };
const seconds = (value) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;

export function MediaScreen({ canCall, canMutate, role, isCloud, baseUrl, sessionToken, callBridge, sendCommand, snapshot, onStatus }) {
  const { t } = useI18n();
  const copy = useRef(t); copy.current = t;
  const status = useRef(onStatus); status.current = onStatus;
  const operation = useRef({ id: 0, controller: null, locked: false });
  const [data, setData] = useState({ sponsors: [], media: [], playlists: [] });
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [part, setPart] = useState('library');
  const [editingSponsor, setEditingSponsor] = useState(null);
  const [budgetDraft, setBudgetDraft] = useState({});
  const [budgetError, setBudgetError] = useState('');
  const disabled = !canMutate || busy;
  const apiFor = useCallback((signal) => createBridgeApi({
    baseUrl, sessionToken, isCloud, callBridge: (...args) => callBridge(...args, { signal }),
  }), [baseUrl, sessionToken, isCloud, callBridge]);
  const fetchData = useCallback(async (signal) => {
    const api = apiFor(signal);
    const r = await Promise.all([api.get('/sponsors'), api.get('/media'), api.get('/playlists')]);
    if (r.some((response) => !response.ok || !Array.isArray(response.data))) throw new Error('load');
    return { sponsors: r[0].data, media: r[1].data.filter(isLibraryMedia), playlists: r[2].data };
  }, [apiFor]);
  const reload = useCallback(async () => {
    if (!canCall || isCloud || operation.current.locked) return;
    operation.current.controller?.abort();
    const controller = new AbortController();
    const id = ++operation.current.id;
    operation.current.controller = controller; setBusy(true);
    try {
      const next = await fetchData(controller.signal);
      if (id === operation.current.id && !controller.signal.aborted) { setData(next); setLoadError(false); }
    } catch {
      if (id === operation.current.id && !controller.signal.aborted) {
        setLoadError(true); status.current?.(copy.current('media.loadError'), 'error');
      }
    } finally { if (id === operation.current.id) setBusy(false); }
  }, [canCall, isCloud, fetchData]);
  useEffect(() => {
    setData({ sponsors: [], media: [], playlists: [] }); setEditingSponsor(null); setQuery(''); setLoadError(false); setBusy(false);
    operation.current.locked = false;
    void reload();
    return () => { operation.current.id += 1; operation.current.controller?.abort(); };
  }, [reload]);

  async function patchSponsor(id, patch) {
    if (disabled || operation.current.locked) return false;
    operation.current.locked = true; operation.current.controller?.abort();
    const controller = new AbortController();
    const generation = ++operation.current.id;
    operation.current.controller = controller;
    setBusy(true); setBudgetError('');
    const current = () => generation === operation.current.id && !controller.signal.aborted;
    try {
      const response = await apiFor(controller.signal).patch('/sponsors/' + encodeURIComponent(id), patch);
      if (!current()) return false;
      if (!response.ok) {
        const message = response.status === 409
          ? t(response.data?.error === 'busy' ? 'errors.busy' : 'errors.notLive')
          : (response.data?.error || response.data?.message || t('media.saveError'));
        setBudgetError(message); onStatus?.(message, 'error'); return false;
      }
      try {
        const next = await fetchData(controller.signal);
        if (!current()) return false;
        setData(next); setLoadError(false); onStatus?.(t('media.saved'), 'success');
      } catch {
        if (!current()) return false;
        setLoadError(true); onStatus?.(t('media.savedRefreshError'), 'warning');
      }
      return true;
    } catch {
      if (current()) { setBudgetError(t('media.saveError')); onStatus?.(t('media.saveError'), 'error'); }
      return false;
    } finally {
      if (generation === operation.current.id) { operation.current.locked = false; setBusy(false); }
    }
  }
  function editBudgets(sponsor) {
    setEditingSponsor(sponsor); setBudgetError('');
    setBudgetDraft(Object.fromEntries(BUDGETS.map((key) => [key, String(seconds(sponsor[key] ?? (key === 'matchFirstHalfSeconds' ? sponsor.matchSeconds : 0)))])));
  }
  async function saveBudgets() {
    if (!editingSponsor || disabled) return false;
    if (BUDGETS.some((key) => !/^\d+$/.test(budgetDraft[key] ?? '') || Number(budgetDraft[key]) > 86400)) {
      setBudgetError(t('media.budgetError')); return false;
    }
    const patch = Object.fromEntries(BUDGETS.map((key) => [key, Number(budgetDraft[key])]));
    patch.matchSeconds = patch.matchFirstHalfSeconds + patch.matchSecondHalfSeconds;
    if (await patchSponsor(editingSponsor.id, patch)) { setEditingSponsor(null); return true; }
    return false;
  }
  /** Eén clip op het stadionscherm; daarna keert het scherm vanzelf terug, net als "media snel tonen" op de pc. */
  const play = (mediaId) => mediaId ? show(displayModeCommand('SPONSOR', { activeMediaId: mediaId })) : false;
  async function show(command) {
    if (disabled || operation.current.locked) return false;
    operation.current.locked = true;
    const generation = operation.current.id; setBusy(true);
    try { return await sendCommand(command) === true; }
    catch { if (generation === operation.current.id) onStatus?.(t('media.playError'), 'error'); return false; }
    finally { if (generation === operation.current.id) { operation.current.locked = false; setBusy(false); } }
  }
  if (isCloud) return <EmptyState title={t('media.cloudTitle')} message={t('media.cloudMessage')}/>;
  if (!canCall) return <EmptyState title={t('media.connectTitle')} message={t('media.connectMessage')}/>;
  const visibleMedia = data.media.filter((item) => String(item.title ?? item.id).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const matchTotal = BUDGETS.filter((key) => key === 'matchFirstHalfSeconds' || key === 'matchSecondHalfSeconds').reduce((sum, key) => sum + (/^\d+$/.test(budgetDraft[key] ?? '') ? Number(budgetDraft[key]) : 0), 0);
  const clip = snapshot?.mode === 'SPONSOR' && snapshot.activeMediaId ? data.media.find((item) => item.id === snapshot.activeMediaId) : null;
  const clipOn = snapshot?.mode === 'SPONSOR' && !!snapshot.activeMediaId;
  const row = (key, item, blocked) => {
    const on = clipOn && snapshot.activeMediaId === item?.id;
    const title = item?.title || item?.id || t('media.inactiveItem');
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={t('media.play') + ' · ' + title} accessibilityState={{ disabled: disabled || blocked, selected: on }} disabled={disabled || blocked}
      onPress={() => { Keyboard.dismiss(); void play(item.id); }} style={({ pressed }) => [local.row, on && local.rowOn, pressed && { opacity: 0.7 }]}>
      <Icon name={TYPE_ICONS[item?.type] ?? 'image-outline'} color={on ? colors.accent : colors.muted}/>
      <Text style={[local.rowTitle, (disabled || blocked) && { color: colors.muted }]}>{title}</Text>
      <Icon name={on ? 'monitor' : 'play-circle-outline'} size={28} color={disabled || blocked ? colors.line : colors.accent}/>
    </Pressable>;
  };
  return <>
    <ScreenHead title={t('media.title')}><IconButton icon="refresh" label={t('media.refresh')} onPress={reload} loading={busy}/></ScreenHead>
    {role === 'viewer' && <Text style={s.muted}>{t('media.viewer')}</Text>}
    {loadError && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{t('media.loadError')}</Text>}
    {clipOn && <View style={local.now}><View style={{ gap: 3 }}><Text style={s.muted}>{t('media.onScreen')}</Text>{!!clip && <Text style={s.title}>{clip.title}</Text>}</View>
      <Button icon="scoreboard-outline" label={t('media.stop')} disabled={disabled} onPress={() => show(displayModeCommand(liveDisplayMode(snapshot)))}/></View>}
    <Segments value={part} onChange={(id) => { Keyboard.dismiss(); setPart(id); }} items={[{ id: 'library', label: t('media.tabLibrary') }, { id: 'playlists', label: t('media.tabPlaylists') }, { id: 'sponsors', label: t('media.tabSponsors') }]}/>
    {part === 'library' && <Card>
      <RevealField label={t('media.search')} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false}/>
      {!visibleMedia.length && !busy && <Text style={s.muted}>{t('media.noMedia')}</Text>}
      <View>{visibleMedia.map((item) => row(item.id, item, false))}</View>
      <Text style={s.muted}>{t('media.uploadHint')}</Text>
    </Card>}
    {part === 'playlists' && <>
      {!data.playlists.length && !busy && <Text style={s.muted}>{t('media.noPlaylists')}</Text>}
      {data.playlists.map((playlist) => <Card key={playlist.id} title={playlist.name || playlist.slot}>
        {!playlist.items?.length && <Text style={s.muted}>{t('media.noItems')}</Text>}
        {!!playlist.items?.length && <View>{playlist.items.map((item) => row(item.id, item.media, !item.mediaId || !item.media || !item.media.active))}</View>}
      </Card>)}
    </>}
    {part === 'sponsors' && <>
      {!data.sponsors.length && !busy && <Text style={s.muted}>{t('media.noSponsors')}</Text>}
      {data.sponsors.map((sponsor) => <Card key={sponsor.id}>
        <SwitchRow label={sponsor.name} hint={t('media.matchTotal', { count: seconds(sponsor.matchFirstHalfSeconds ?? sponsor.matchSeconds) + seconds(sponsor.matchSecondHalfSeconds) })}
          value={sponsor.active} disabled={disabled} onChange={(active) => patchSponsor(sponsor.id, { active })}/>
        <Button label={t('media.budgets')} accessibilityLabel={t('media.budgets') + ' · ' + sponsor.name} variant="secondary" disabled={busy} onPress={() => editBudgets(sponsor)}/>
      </Card>)}
    </>}
    <Sheet visible={!!editingSponsor} title={t('media.budgetTitle', { name: editingSponsor?.name ?? '' })} subtitle={t('media.budgetHint')} closeLabel={t('media.cancel')} onClose={() => !busy && setEditingSponsor(null)}>
      {BUDGETS.map((key) => <Field key={key} label={t('media.' + key)} value={budgetDraft[key] ?? ''} onChangeText={(value) => setBudgetDraft((current) => ({ ...current, [key]: value }))} keyboardType="number-pad" maxLength={5} editable={!disabled}/>)}
      <Text style={s.text}>{t('media.matchTotal', { count: matchTotal })}</Text>
      {!!budgetError && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{budgetError}</Text>}
      <Button label={t('media.save')} onPress={saveBudgets} loading={busy} disabled={!canMutate}/>
      <Button label={t('media.cancel')} variant="secondary" disabled={busy} onPress={() => setEditingSponsor(null)}/>
    </Sheet>
  </>;
}
const local = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 9, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.line }, rowOn: { backgroundColor: '#11323d', borderRadius: 10 },
  rowTitle: { flex: 1, color: colors.text, fontSize: 15, lineHeight: 21 },
  now: { gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#1f5f73', backgroundColor: '#0d2b36' },
});
