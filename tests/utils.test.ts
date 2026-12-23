import { describe, it, expect } from "vitest";
import { direction, forecast, bytes, days } from "../src/utils";
import { setLanguage, t } from "../src/locales";
describe("review gestures", () => {
  it("requires threshold and uses dominant axis", () => {
    expect(direction(99, 0, 100)).toBe("");
    expect(direction(-160, 80, 100)).toBe("left");
    expect(direction(100, -70, 100)).toBe("right");
    expect(direction(100, -150, 100)).toBe("up");
    expect(direction(-50, 120, 100)).toBe("down");
  });
  it("uses local language and units", () => {
    setLanguage("uk");
    expect(t("а", "б", "c")).toBe("б");
    expect(bytes(1024)).toBe("1 KiB");
    expect(days(Date.now() / 1000 + 100)).toBe(0);
  });
  it("requires consistent disk observations", () => {
    const samples = [0, 1, 2, 3, 4].map((i) => ({
      capacity: 200,
      free: 100 - i * 5,
      at: i * 7 * 86400,
    }));
    expect(forecast(samples.slice(1))).toBeNull();
    expect(forecast(samples)).toBe(112);
    samples[2].capacity = 300;
    expect(forecast(samples)).toBeNull();
  });
});
