/**
 * Hoe de app zichzelf opnieuw start (na een terugzetting, een crash of de GPU-terugval).
 *
 * De portable exe pakt de app uit in een tijdelijke map, wacht tot de app sluit en wist die map
 * dan. Een gewone `app.relaunch()` start de app uit die tijdelijke map, die op dat moment net
 * gewist wordt: er komt dan niets op. Daarom start een portable app de portable exe zelf opnieuw
 * (`PORTABLE_EXECUTABLE_FILE`), die de app opnieuw uitpakt.
 *
 * `undefined` betekent: de standaard van Electron (zelfde exe, zelfde argumenten).
 */
export function relaunchOptions(
  env: Record<string, string | undefined>,
  argv: readonly string[],
): { execPath: string; args: string[] } | undefined {
  const portableExe = env.PORTABLE_EXECUTABLE_FILE?.trim();
  if (!portableExe) return undefined;
  return { execPath: portableExe, args: argv.slice(1) };
}
