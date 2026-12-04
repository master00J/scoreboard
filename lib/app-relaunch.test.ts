import { describe, expect, it } from "vitest";
import { portableRelaunchScript, relaunchPlan } from "./app-relaunch";

const portableEnv = { PORTABLE_EXECUTABLE_FILE: "C:\\Users\\club\\Desktop\\RAFC TEST.EXE", SystemRoot: "C:\\WINDOWS" };

describe("relaunchPlan", () => {
  it("start bij een portable exe de exe zelf opnieuw, na de oude starter", () => {
    const plan = relaunchPlan(portableEnv, ["C:\\Temp\\abc\\Stadium Scoreboard.exe", "--flag"], 4242);
    expect(plan.kind).toBe("portable");
    if (plan.kind !== "portable") return;
    expect(plan.execPath).toBe("C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    const encoded = plan.args[plan.args.indexOf("-EncodedCommand") + 1];
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe(
      portableRelaunchScript("C:\\Users\\club\\Desktop\\RAFC TEST.EXE", ["--flag"], 4242),
    );
  });

  it("laat een geïnstalleerde app of ontwikkelversie aan Electron over", () => {
    expect(relaunchPlan({}, ["electron.exe", "."], 4242)).toEqual({ kind: "electron" });
    expect(relaunchPlan({ PORTABLE_EXECUTABLE_FILE: "  " }, ["app.exe"], 4242)).toEqual({ kind: "electron" });
    expect(relaunchPlan(portableEnv, ["app.exe"], 0)).toEqual({ kind: "electron" });
  });
});

describe("portableRelaunchScript", () => {
  it("wacht op de oude starter en start dan de exe met dezelfde argumenten", () => {
    expect(portableRelaunchScript("C:\\Desk\\RAFC TEST.EXE", ["--inspect=9333"], 77)).toBe(
      "Wait-Process -Id 77 -Timeout 60 -ErrorAction SilentlyContinue; " +
        "Start-Process -FilePath 'C:\\Desk\\RAFC TEST.EXE' -ArgumentList @('--inspect=9333')",
    );
  });

  it("zet aanhalingstekens in een pad veilig, en laat lege argumenten weg", () => {
    expect(portableRelaunchScript("C:\\Club's map\\app.exe", [], 5)).toBe(
      "Wait-Process -Id 5 -Timeout 60 -ErrorAction SilentlyContinue; Start-Process -FilePath 'C:\\Club''s map\\app.exe'",
    );
  });
});
