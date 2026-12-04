/**
 * Hoe de app zichzelf opnieuw start (na een terugzetting, een crash of de GPU-terugval).
 *
 * De portable exe pakt de app uit in een tijdelijke map, wacht tot de app sluit en wist die map
 * dan. Een gewone `app.relaunch()` start de app uit die tijdelijke map, die op dat moment net
 * gewist wordt: er komt dan niets op. Een portable app start daarom de portable exe zelf opnieuw
 * (`PORTABLE_EXECUTABLE_FILE`). Elke start pakt uit in dezelfde map, dus de nieuwe start wacht
 * tot de oude starter (de ouder van de app) die map gewist heeft en weg is.
 *
 * Het wachten doet een verborgen PowerShell, die Electron zelf start nadat de app gesloten is
 * (`app.relaunch({ execPath, args })`). Een kindproces van de app zelf werkt niet: Node sluit
 * gekoppelde kindprocessen mee af, en een losgekoppelde PowerShell start niet.
 */
export type RelaunchPlan =
  | { kind: "electron" }
  | { kind: "portable"; execPath: string; args: string[] };

/** Hoelang de nieuwe start hoogstens wacht op de oude starter. */
export const PORTABLE_RELAUNCH_WAIT_SEC = 60;

export function relaunchPlan(
  env: Record<string, string | undefined>,
  argv: readonly string[],
  launcherPid: number,
): RelaunchPlan {
  const portableExe = env.PORTABLE_EXECUTABLE_FILE?.trim();
  if (!portableExe || !Number.isInteger(launcherPid) || launcherPid <= 0) return { kind: "electron" };
  const systemRoot = env.SystemRoot?.trim() || env.SYSTEMROOT?.trim() || "C:\\Windows";
  return {
    kind: "portable",
    execPath: `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-EncodedCommand",
      encodePowerShell(portableRelaunchScript(portableExe, argv.slice(1), launcherPid)),
    ],
  };
}

/** Het script achter `-EncodedCommand`; apart voor de tests. */
export function portableRelaunchScript(exe: string, args: readonly string[], launcherPid: number): string {
  const lines = [
    `Wait-Process -Id ${launcherPid} -Timeout ${PORTABLE_RELAUNCH_WAIT_SEC} -ErrorAction SilentlyContinue`,
    args.length > 0
      ? `Start-Process -FilePath ${psQuote(exe)} -ArgumentList @(${args.map(psQuote).join(", ")})`
      : `Start-Process -FilePath ${psQuote(exe)}`,
  ];
  return lines.join("; ");
}

/** Een string tussen enkele aanhalingstekens; PowerShell vervangt daarin niets. */
function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** `-EncodedCommand` verwacht UTF-16LE in base64; zo hoeft niets op de opdrachtregel ge-escaped. */
function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}
