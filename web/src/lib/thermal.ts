export type ThermalZone = {
  Index: number;
  DisplayName: string;
  /** Legacy report key for the stored polling-gate byte. */
  StateRaw: number;
  PollingGateRaw: number;
  OrdinaryPathPollingGateEnabled: boolean;
  CriticalRaw: number;
  AlertRaw: number;
  HysteresisRaw: number;
  CriticalCelsius: number | null;
  AlertCelsius: number | null;
  HysteresisCelsius: number | null;
  InitialModeRaw: number;
  EffectiveInitialMode: 1 | 2 | 4;
};
export type DriveThermalSource = { SelectorRaw: number; SourceId: number | null; Label: string };

const u16 = (data: Uint8Array, offset: number) => data[offset] | (data[offset + 1] << 8);

const thermalZoneNames = ['Main SoC', 'Local Temp 1', 'Local Temp 2', 'Local Temp 3'];
const storedQ8_8 = (raw: number) => raw === 0xffff ? null : raw / 256;
export const formatStoredTemperature = (celsius: number | null) => celsius === null ? 'Erased' : `${celsius.toFixed(2)} °C`;
export const thermalFanModes = { 1: 'Auto Servo', 2: 'Full', 4: 'Manual' };

export function thermalZones(nvs: Uint8Array): ThermalZone[] {
  return thermalZoneNames.map((displayName, index) => {
    const offset = 0x210 + index * 6;
    const critical = u16(nvs, offset);
    const alert = u16(nvs, offset + 2);
    const hysteresis = u16(nvs, offset + 4);
    const pollingGate = nvs[0x200 + index];
    const mode = nvs[0x246 + index];
    return {
      Index: index, DisplayName: displayName, StateRaw: pollingGate, PollingGateRaw: pollingGate,
      OrdinaryPathPollingGateEnabled: pollingGate !== 0,
      CriticalRaw: critical, AlertRaw: alert, HysteresisRaw: hysteresis,
      CriticalCelsius: storedQ8_8(critical), AlertCelsius: storedQ8_8(alert), HysteresisCelsius: storedQ8_8(hysteresis),
      InitialModeRaw: mode, EffectiveInitialMode: mode === 0 ? 4 : mode === 1 ? 2 : 1,
    };
  });
}

export function driveThermalSource(nvs: Uint8Array): DriveThermalSource {
  const raw = nvs[0x204];
  if (raw >= 1 && raw <= 3) return { SelectorRaw: raw, SourceId: raw, Label: thermalZoneNames[raw] };
  if (raw === 0x12) return { SelectorRaw: raw, SourceId: 0x11, Label: 'Extra 1' };
  return { SelectorRaw: raw, SourceId: null, Label: 'Unknown' };
}
