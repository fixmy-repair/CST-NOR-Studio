export const edm010GuideUrl = '/?scope=edm010#research';
export const researchCreditsUrl = '/?scope=credits#research';
export const edm010StandbyCase = 'c0adc9e4-aebf-402c-8940-cf0908e8092c';

export const edm010References = {
  tyKhan: 'https://www.facebook.com/Pkznl',
  sonyLights: 'https://www.playstation.com/en-us/support/hardware/ps5-ps4-power-indicator-lights/',
  winbondNor: 'https://www.winbond.com/hq/product/code-storage-flash/qspi-nor/w25q-jv/?__locale=en&partNo=W25Q16JVBYIQG',
};

export const railGroups = ['Input and standby', 'Main and memory', 'Storage and HDMI'] as const;
type RailGroup = (typeof railGroups)[number];
interface RailReference {
  group: RailGroup;
  name: string;
  nominal: string;
  references: string;
  regions: string;
  status: 'Documented reference' | 'Mapping unresolved';
}

export const edm010Rails: readonly RailReference[] = [
  { group: 'Input and standby', name: '12V_MAIN', nominal: '12 V', references: 'CN7001 · C7113.2 / C7087.1', regions: 'A01 / B12', status: 'Documented reference' },
  { group: 'Input and standby', name: '5V_EVER', nominal: '5 V', references: 'IC7001 · C3636.1 / C7042.1', regions: 'A02', status: 'Documented reference' },
  { group: 'Input and standby', name: '5V_ACPI_SOC / SSB / WIFI', nominal: '5 V', references: 'F7001 / F7003 / F7002', regions: 'A03 / A08 / B02', status: 'Documented reference' },
  { group: 'Input and standby', name: '1.95V_EVER', nominal: '1.95 V', references: 'IC7003 · C7010.1 / C7029.1', regions: 'B04', status: 'Mapping unresolved' },
  { group: 'Input and standby', name: '1.15V_SS_PG1', nominal: '1.15 V', references: 'C7032.2 / C5002.2', regions: 'A08 / B03', status: 'Mapping unresolved' },
  { group: 'Input and standby', name: '3.3V_SS_PG1', nominal: '3.3 V', references: 'C7033.1 / R3523.1', regions: 'A08 / B03', status: 'Mapping unresolved' },
  { group: 'Main and memory', name: '5V_MAIN', nominal: '5 V', references: 'IC7107 · C7134.1 · PSW_MDCDC R7107.2', regions: 'A13', status: 'Documented reference' },
  { group: 'Main and memory', name: '3.3V_VRM', nominal: '3.3 V', references: 'IC7104 · R7325.1 / C7114.2', regions: 'A13 / B09', status: 'Mapping unresolved' },
  { group: 'Main and memory', name: 'SOC_V18_S5 / SOC_V33_S5', nominal: '1.8 V / 3.3 V', references: 'C7115.1 / R3501.1', regions: 'A06 / B13', status: 'Documented reference' },
  { group: 'Main and memory', name: 'SOC_VSOC / SOC_VMEMP', nominal: '1.0 V / 0.85 V', references: 'IC7108 / IC7109 · C7211.2 / C7209.2', regions: 'A09 / B08', status: 'Documented reference' },
  { group: 'Main and memory', name: 'G6_VMEMIO / G6_MEMVPP', nominal: '1.35 V / 1.8 V', references: 'C7199.1 / CL7142.1', regions: 'A14 / B08', status: 'Documented reference' },
  { group: 'Main and memory', name: 'SOC_VCORE / VGFX', nominal: 'Dynamic', references: 'IC7301 / VRM stages', regions: 'A05 / B09', status: 'Mapping unresolved' },
  { group: 'Storage and HDMI', name: '5V_ACPI_FC', nominal: '5 V', references: 'F7502 · SSD PMIC input branch', regions: 'A10 / B06', status: 'Documented reference' },
  { group: 'Storage and HDMI', name: '3.3V_M2_VDD', nominal: '3.3 V', references: 'IC7550 · F7501 · PSW_M2', regions: 'A15 / B11', status: 'Documented reference' },
  { group: 'Storage and HDMI', name: '5V_HDMI', nominal: '5 V', references: 'IC7008 · C3034.2 / CL7027.1', regions: 'A04 / B05', status: 'Documented reference' },
  { group: 'Storage and HDMI', name: '1.8V_HDMI', nominal: '1.8 V', references: 'R3021.2 / CL7028.1', regions: 'A04 / B05', status: 'Documented reference' },
  { group: 'Storage and HDMI', name: '0.9V_HDMI / 0.9V_HDMI_SB', nominal: '0.9 V', references: 'CL7030.1 / CL7029.1', regions: 'A04 / B05', status: 'Documented reference' },
];

export const edm010Maps = [
  { side: 'Side A', label: 'APU side', regions: [
    ['A02', '5V_EVER'], ['A04', 'HDMI encoder'], ['A07', 'Southbridge / SPI NOR'],
    ['A03', 'SoC fuse branch'], ['A06', 'APU / auxiliary power'], ['A08', 'Standby PMIC'],
    ['A05', 'Core VRM'], ['A09', 'SoC / memory supplies'], ['A10', 'SSD fuse branch'],
    ['A01', '12 V input'], ['A13', '5V_MAIN'], ['A11', 'Flash controller'],
    ['A15', 'M.2 supply'], ['A14', 'GDDR6 supplies'], ['A12', 'NAND'],
  ] },
  { side: 'Side B', label: 'Memory side', regions: [
    ['B01', 'Wi-Fi / Bluetooth'], ['B02', 'Wi-Fi fuse branch'], ['B05', 'HDMI supplies'],
    ['B04', '1.95 V area candidate'], ['B03', 'Southbridge standby'], ['B08', 'GDDR6 array'],
    ['B06', 'SSD PMIC'], ['B07', 'Auxiliary regulators'], ['B09', 'VRM stages'],
    ['B10', 'NAND / controller'], ['B13', 'Lower auxiliary supplies'], ['B12', '12 V contacts'],
    ['B11', 'M.2 slot'],
  ] },
] as const;
