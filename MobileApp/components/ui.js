import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { colors } from '../lib/theme';

/** Pictogram; altijd naast tekst of binnen een knop met een `accessibilityLabel`, dus zelf onzichtbaar voor schermlezers. */
export function Icon({ name, size = 22, color = colors.text, style }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} style={style} accessible={false} importantForAccessibility="no"/>;
}
export function Button({ label, onPress, variant = 'primary', disabled, loading, style, accessibilityLabel, icon }) {
  const muted = disabled || loading;
  const ink = variant === 'primary' ? colors.bg : variant === 'danger' ? colors.danger : colors.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || label}
    accessibilityState={{ disabled: !!muted, busy: !!loading }} disabled={muted} onPress={onPress}
    style={({ pressed }) => [s.button, s[variant], pressed && !muted && s.pressed, muted && s.disabled, style]}>
    {loading && <ActivityIndicator color={variant === 'primary' ? colors.bg : colors.accent} size="small"/>}
    {!!icon && !loading && <Icon name={icon} size={20} color={ink}/>}
    <Text style={[s.buttonText, { color: ink }]}>{label}</Text>
  </Pressable>;
}
export function IconButton({ icon, label, onPress, disabled, loading, color = colors.text, style }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
    disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [s.iconButton, disabled && s.disabled, pressed && s.pressed, style]}>
    {loading ? <ActivityIndicator color={colors.accent} size="small"/> : <Icon name={icon} color={color}/>}</Pressable>;
}
/** Tegel met pictogram en korte tekst, voor acties en schermkeuzes in een raster. */
export function Tile({ icon, label, onPress, disabled, selected, basis = '30%', style }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, selected: !!selected }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.tile, { flexBasis: basis }, selected && s.chipSelected, disabled && s.disabled, pressed && s.pressed, style]}>
    <Icon name={icon} size={24} color={colors.accent}/>
    <Text style={[s.tileText, selected && { color: colors.accent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text></Pressable>;
}
/** Keuzebalk bovenaan een scherm: één onderdeel tegelijk in beeld in plaats van één lange lijst. */
export function Segments({ items, value, onChange, disabled }) {
  return <View style={s.segments} accessibilityRole="tablist">{items.map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: item.id === value, disabled: !!disabled }}
    disabled={disabled} onPress={() => onChange(item.id)} style={[s.segment, item.id === value && s.segmentActive, disabled && s.disabled]}>
    <Text style={[s.segmentText, item.id === value && { color: colors.text }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{item.label}</Text></Pressable>)}</View>;
}
export function SwitchRow({ label, hint, value, onChange, disabled }) {
  return <View style={s.switchRow}><View style={{ flex: 1, gap: 3 }}><Text style={s.switchLabel}>{label}</Text>{!!hint && <Text style={s.hint}>{hint}</Text>}</View>
    <Switch accessibilityLabel={label} value={!!value} disabled={disabled} onValueChange={onChange} trackColor={{ false: colors.line, true: '#1b6f80' }} thumbColor={value ? colors.accent : colors.muted}/></View>;
}
export function ScreenHead({ title, subtitle, children }) {
  return <View style={s.screenHead}><View style={{ flex: 1, gap: 3 }}><Text accessibilityRole="header" style={s.screenTitle}>{title}</Text>{!!subtitle && <Text style={s.hint}>{subtitle}</Text>}</View>{children}</View>;
}
/** Spelers in twee kolommen: elf veldspelers passen zo zonder scrollen in beeld. */
export function PlayerGrid({ players, selected, onSelect, disabled }) {
  return <View style={s.playerGrid}>{players.map(player => {
    const active = selected === player.id;
    const name = [player.firstName, player.lastName].filter(Boolean).join(' ');
    return <Pressable key={player.id} accessibilityRole="button" accessibilityLabel={`#${player.number} ${name}`} accessibilityState={{ selected: active, disabled: !!disabled }}
      disabled={disabled} onPress={() => onSelect(player.id)} style={({ pressed }) => [s.player, active && s.chipSelected, disabled && s.disabled, pressed && s.pressed]}>
      <Text style={s.shirt}>{player.number}</Text><Text style={s.playerName} numberOfLines={2}>{name}</Text>
      {active && <Icon name="check-circle" size={18} color={colors.accent}/>}</Pressable>;
  })}</View>;
}
export function Card({ title, subtitle, children, style }) {
  return <View style={[s.card, style]}>{title && <Text accessibilityRole="header" style={s.title}>{title}</Text>}{subtitle && <Text style={s.muted}>{subtitle}</Text>}{children}</View>;
}
export function Field({ label, error, style, ...props }) {
  return <View style={[{ gap: 7 }, style]}>{label && <Text style={s.label}>{label}</Text>}<TextInput
    accessibilityLabel={label} placeholderTextColor="#71869f" selectionColor={colors.accent}
    style={[s.input, props.editable === false && s.disabled, props.multiline && { minHeight: 90, textAlignVertical: 'top' }, error && { borderColor: colors.danger }]} {...props}/>
    {error && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}</View>;
}
export function Chip({ label, selected, onPress, disabled, swatch, style }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: !!selected, disabled: !!disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [s.chip, selected && s.chipSelected, disabled && s.disabled, pressed && s.pressed, style]}>
    {!!swatch && <View style={[s.swatch, { backgroundColor: swatch }]}/>}
    <Text style={[s.chipText, selected && { color: colors.accent }]}>{label}</Text></Pressable>;
}
export function EmptyState({ title, message, onAction, actionLabel }) {
  return <Card style={{ paddingVertical: 28 }}>{title && <Text accessibilityRole="header" style={s.title}>{title}</Text>}<Text style={s.muted}>{message}</Text>{onAction && <Button label={actionLabel} onPress={onAction}/>}</Card>;
}
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  return open;
}
const FieldScroll = createContext(null);
/** ScrollView die een `RevealField` naar boven kan halen zodra het toetsenbord open is. */
export function FieldScrollView({ scrollRef, typing, contentStyle, children, ...props }) {
  const own = useRef(null), content = useRef(null);
  const scroll = scrollRef || own;
  const context = useMemo(() => ({
    typing,
    reveal: view => {
      if (!view || !content.current) return;
      view.measureLayout(content.current, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 4), animated: true }), () => {});
    },
  }), [typing, scroll]);
  return <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" {...props}><View ref={content} collapsable={false} style={contentStyle}>
    <FieldScroll.Provider value={context}>{children}</FieldScroll.Provider></View></ScrollView>;
}
/**
 * Veld met iets belangrijks eronder (zoekresultaten, de knop Opslaan): scrolt naar boven
 * zodra het toetsenbord open is, zodat dat in het overblijvende stuk scherm staat.
 */
export function RevealField({ onFocus, onBlur, ...props }) {
  const parent = useContext(FieldScroll);
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  const typing = parent?.typing, reveal = parent?.reveal;
  useEffect(() => {
    if (!focused || !typing || !reveal) return undefined;
    const timer = setTimeout(() => reveal(ref.current), 80);
    return () => clearTimeout(timer);
  }, [focused, typing, reveal, props.value]);
  return <View ref={ref} collapsable={false}><Field {...props} onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); onBlur?.(event); }}/></View>;
}
/**
 * `footer`: knoppen die altijd zichtbaar blijven, ook boven een lange spelerslijst. Tijdens het typen
 * maken ze plaats, anders vallen de zoekresultaten tussen het toetsenbord en de knoppen weg.
 */
export function Sheet({ visible, title, subtitle, onClose, closeLabel, footer, children }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const typing = useKeyboardOpen();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><View style={s.backdrop}><View style={[s.sheet, { paddingBottom: typing ? 12 : 22 + insets.bottom }, !typing && { maxHeight: Math.round(height * .9) }]} accessibilityViewIsModal>
      <View style={s.sheetHead}><View style={{ flex: 1, gap: 5 }}><Text accessibilityRole="header" style={s.sheetTitle}>{title}</Text>{subtitle && <Text style={s.muted}>{subtitle}</Text>}</View>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} hitSlop={8} style={s.close}><Icon name="close"/></Pressable></View>
      <FieldScrollView typing={typing} style={{ flexShrink: 1 }} contentStyle={{ gap: 16, paddingBottom: footer ? 14 : 24 }}>{children}</FieldScrollView>
      {footer && !typing && <View style={s.sheetFoot}>{footer}</View>}
    </View></View></KeyboardAvoidingView>
  </Modal>;
}
export function ConfirmButton({ label, title, message, confirmLabel, cancelLabel, onConfirm, disabled, variant = 'danger', style, icon }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function confirm() {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { if (await onConfirm() !== false) setOpen(false); }
    finally { lock.current = false; setBusy(false); }
  }
  return <>{icon ? <IconButton icon={icon} label={title || label} color={variant === 'danger' ? colors.danger : colors.text} disabled={disabled} onPress={() => setOpen(true)} style={style}/>
    : <Button label={label} variant={variant} disabled={disabled} onPress={() => setOpen(true)} style={style}/>}
    <Sheet visible={open} title={title} onClose={() => !busy && setOpen(false)} closeLabel={cancelLabel}>
      <Text style={s.muted}>{message}</Text><Button label={confirmLabel || label} variant={variant} onPress={confirm} loading={busy}/>
      <Button label={cancelLabel} variant="secondary" onPress={() => setOpen(false)} disabled={busy}/>
    </Sheet></>;
}
export const sharedStyles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  column: { flex: 1, minWidth: 110, gap: 10 },
  text: { color: colors.text, fontSize: 16, lineHeight: 24 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  item: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 10 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
});
const s = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: 18, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 12 },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  label: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  input: { backgroundColor: colors.bg, color: colors.text, fontSize: 16, borderWidth: 1, borderColor: colors.line, borderRadius: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  button: { minHeight: 50, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  primary: { backgroundColor: colors.accent }, secondary: { backgroundColor: colors.panelRaised, borderWidth: 1, borderColor: colors.line },
  danger: { backgroundColor: '#321d29', borderWidth: 1, borderColor: '#64303f' }, ghost: { backgroundColor: 'transparent' },
  buttonText: { color: colors.text, fontWeight: '700', fontSize: 15, textAlign: 'center' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] }, disabled: { opacity: 0.38 },
  chip: { minHeight: 46, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  swatch: { width: 12, height: 17, borderRadius: 3 },
  chipSelected: { borderColor: colors.accent, backgroundColor: '#11323d' }, chipText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  iconButton: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelRaised, alignItems: 'center', justifyContent: 'center' },
  tile: { flexGrow: 1, minHeight: 68, paddingVertical: 10, paddingHorizontal: 6, gap: 6, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  tileText: { color: colors.text, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  segments: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: 14, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  segment: { flex: 1, minHeight: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }, segmentActive: { backgroundColor: '#1d3a4c' },
  segmentText: { color: colors.muted, fontSize: 13, lineHeight: 17, fontWeight: '700', textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }, switchLabel: { color: colors.text, fontSize: 15, fontWeight: '600' }, hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  screenHead: { flexDirection: 'row', alignItems: 'center', gap: 12 }, screenTitle: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -.4 },
  playerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  player: { width: '48%', flexGrow: 1, minHeight: 52, paddingVertical: 6, paddingHorizontal: 10, gap: 8, flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  shirt: { color: colors.accent, fontSize: 18, fontWeight: '800', minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] }, playerName: { color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '600', flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#000000aa' },
  sheet: { backgroundColor: colors.panel, padding: 18, paddingBottom: 18, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '90%', width: '100%', maxWidth: 700, alignSelf: 'center' },
  sheetHead: { flexDirection: 'row', gap: 14, alignItems: 'center', paddingBottom: 14 }, sheetTitle: { color: colors.text, fontSize: 21, fontWeight: '700' },
  sheetFoot: { gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line },
  close: { minWidth: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 23, backgroundColor: colors.panelRaised },
});
