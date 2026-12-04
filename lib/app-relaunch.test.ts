import { describe, expect, it } from "vitest";
import { relaunchOptions } from "./app-relaunch";

describe("relaunchOptions", () => {
  it("start bij een portable exe de exe zelf opnieuw, niet de uitgepakte kopie", () => {
    expect(
      relaunchOptions(
        { PORTABLE_EXECUTABLE_FILE: "C:\\Users\\club\\Desktop\\RAFC TEST.EXE" },
        ["C:\\Users\\club\\AppData\\Local\\Temp\\nsx1.tmp\\app\\ArenaCue.exe", "--flag"],
      ),
    ).toEqual({ execPath: "C:\\Users\\club\\Desktop\\RAFC TEST.EXE", args: ["--flag"] });
  });

  it("laat een geïnstalleerde app of ontwikkelversie aan Electron over", () => {
    expect(relaunchOptions({}, ["electron.exe", "."])).toBeUndefined();
    expect(relaunchOptions({ PORTABLE_EXECUTABLE_FILE: "  " }, ["app.exe"])).toBeUndefined();
  });
});
