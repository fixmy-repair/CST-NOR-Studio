type Field = {
  bits: number;
  signed: boolean;
  multiplier: number;
  divisor: number;
  bias: number;
  celsius: number[];
};

// Invert truncation toward zero, then encode the result as register bits.
// At zero delta both signs contribute, so the signed field wraps into two runs.
export function temperatureInputs(field: Field, degrees: number): [number, number][] {
  if (degrees < field.celsius[0] || degrees > field.celsius[1]) return [];
  const delta = degrees - field.bias;
  const size = 2 ** field.bits;
  const first = (n: number) => Math.ceil(n * field.divisor / field.multiplier);
  const near = first(Math.abs(delta));
  const far = first(Math.abs(delta) + 1) - 1;
  const lo = Math.max(field.signed ? -size / 2 : 0, delta <= 0 ? -far : near);
  const hi = Math.min((field.signed ? size / 2 : size) - 1, delta >= 0 ? far : -near);
  if (lo < 0 && hi >= 0) return [[0, hi], [size + lo, size - 1]];
  return [[lo & (size - 1), hi & (size - 1)]];
}
