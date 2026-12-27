export interface CaseTemplate {
  id: string;
  name: string;
  symptoms: string;
  boardNotes: string;
}

export interface TemplateChoice {
  key: string;
  template: CaseTemplate;
  saved: boolean;
}

export const builtInCaseTemplates: readonly CaseTemplate[] = [
  {
    id: 'single-beep', name: 'Single beep / no power',
    symptoms: 'Single beep; LED and boot behavior:',
    boardNotes: 'Check standby current, APU / flash controller / EMC UART, PSU seating, and power rails. Record measurements before replacing components.',
  },
  {
    id: 'intermittent-blod', name: 'Intermittent BLOD',
    symptoms: 'Blue light duration, cold vs warm boot, trigger and reset conditions:',
    boardNotes: 'Capture raw UART records, power state and sequence. Compare AC removal vs board/PSU disconnection.',
  },
  {
    id: 'shutdown-under-load', name: 'Shutdown under load',
    symptoms: 'Load, time to shutdown, recovery and reproduction conditions:',
    boardNotes: 'Record APU / ambient temperatures, VRM and PMIC observations, power rails and QC test results.',
  },
  {
    id: 'nor-reconstruction', name: 'NOR corruption / reconstruction',
    symptoms: 'Boot behavior, NOR state and firmware reinstall outcome:',
    boardNotes: 'Record original NOR hash, donor EDM/revision, NVS / identity preservation, Wi-Fi / BT behavior, and exact offsets.',
  },
  {
    id: 'flash-controller', name: 'Flash controller initialization',
    symptoms: 'Boot stage, flash controller UART response:',
    boardNotes: 'Record EMC version, sequence, response word and translated ErrorManager code; preserve unknown fields.',
  },
  {
    id: 'vrm-pmic', name: 'VRM / PMIC failure',
    symptoms: 'Power sequence and shutdown behavior:',
    boardNotes: 'Record IC7002 or revision-specific PMIC, rails, I2C / GP_I2C_SCL / GP_I2C_SDA, register values and VRM control lines.',
  },
  { id: 'general', name: 'General research case', symptoms: '', boardNotes: '' },
];
