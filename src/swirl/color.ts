// Hex → linear-ish 0..1 RGB for shader uniforms / per-cell colors.
export function hexToRgb01(hex: string): [number, number, number] {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Nudge a colour's temperature. mood in [-1,1]: +1 warms it (lift red, drop
// blue → ember), -1 cools it (drop red, deepen blue → midnight). Used for the
// slow palette "weather" so the piece is never quite the same twice.
export function tempShift(
  rgb: [number, number, number],
  mood: number,
): [number, number, number] {
  const c = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  return [c(rgb[0] * (1 + mood * 0.2)), c(rgb[1] * (1 + mood * 0.03)), c(rgb[2] * (1 - mood * 0.24))];
}
