import { describe, expect, it } from "vitest";
import { BUILT_IN_SOUNDS, MAX_SOUND_BYTES, resolveSoundKey, validateSoundFile } from "./sounds";

describe("sonidos", () => {
  it("hay exactamente 5 sonidos integrados con archivo propio", () => {
    expect(BUILT_IN_SOUNDS.map((s) => s.key)).toEqual(["minimal", "campana", "marimba", "pulso", "brisa"]);
    expect(new Set(BUILT_IN_SOUNDS.map((s) => s.file)).size).toBe(5);
  });
  it("prioridad: recordatorio → tipo → global", () => {
    expect(resolveSoundKey({ reminder: "pulso", type: "campana", global: "brisa", hasCustom: false })).toBe("pulso");
    expect(resolveSoundKey({ reminder: null, type: "campana", global: "brisa", hasCustom: false })).toBe("campana");
    expect(resolveSoundKey({ reminder: null, type: null, global: "brisa", hasCustom: false })).toBe("brisa");
  });
  it("'custom' solo vale si hay archivo; si no, cae al siguiente nivel", () => {
    expect(resolveSoundKey({ reminder: "custom", type: "campana", global: "brisa", hasCustom: false })).toBe("campana");
    expect(resolveSoundKey({ reminder: "custom", type: null, global: "minimal", hasCustom: true })).toBe("custom");
  });
  it("claves desconocidas caen a 'minimal'", () => {
    expect(resolveSoundKey({ reminder: "zzz", type: "yyy", global: "xxx", hasCustom: true })).toBe("minimal");
  });
  it("valida tamaño (≤ 1 MB) y formato (mp3/wav)", () => {
    const f = (size: number, type: string, name: string) => validateSoundFile({ size, type, name });
    expect(f(1000, "audio/mpeg", "a.mp3")).toBeNull();
    expect(f(1000, "audio/wav", "a.wav")).toBeNull();
    expect(f(1000, "", "tono.WAV")).toBeNull(); // algunos móviles no informan el tipo
    expect(f(MAX_SOUND_BYTES, "audio/mpeg", "a.mp3")).toBeNull();
    expect(f(MAX_SOUND_BYTES + 1, "audio/mpeg", "a.mp3")).toMatch(/1 MB/);
    expect(f(1000, "audio/ogg", "a.ogg")).toMatch(/MP3 o WAV/);
    expect(f(1000, "application/pdf", "a.pdf")).toMatch(/MP3 o WAV/);
  });
});
