# PS5 repair evidence

These notes document the observations behind selected entries in [C.S.T. NOR Studio](https://cst-nor-studio.newmecha.workers.dev/#research).

- [EDM-010 single beep and no LED](80810001-edm010.md)
- [EDM-033 intermittent two-second blue light](80810001-edm033.md)
- [EDM-033 shutdown under load](edm-033-load-shutdown-e2e00619.md)
- [EDM-044 NOR read with reported 86000005](edm-044-nor-read-86000005.md)
- [EDM-020 wireless module replacement](edm-020-wireless-repair-report.md)
- [Main SoC PMIC fatal status 80940410](pmic-fatal-status-80940410.md)
- [Intermittent load shutdown after disassembly](intermittent-load-shutdown-after-reseat.md)
- [Boot failure after matched flash controller replacement](flash-controller-replacement-80870003.md)
- [EDM-044 repeated 80871060 at PSQ 2039](edm-044-repeated-80871060.md)
- [EDM-033 early initialization after SSD controller replacements](edm-033-early-init-ssd-replacements.md)
- [Recurring 80800023 shutdown records](recurring-80800023-shutdown.md)
- [Separate console with sync and thermal events](repeated-sync-and-thermal-events.md)
- [Earlier 808D0000 thermal record at PSQ 217B](early-808d0000-thermal-event.md)
- [EDM-044 boot and wireless comparison with two donor images](edm-044-two-donor-boot-comparison.md)
- [CFI-1115A NVS erase and rollback observations](cfi-1115a-nvs-erase-recovery-observation.md)
- [Slim Wi-Fi failure and donor comparison](slim-wifi-failure-donor-observation.md)
- [EDM-044 game launch error CE-105628-2 after reinstall](edm-044-firmware-reinstall-ce-105628-2.md)
- [Stored disc-drive event and 8093xxxx correlation](stored-disc-drive-event-correlation.md)
- [808710xx flash controller diagnostic family](808710xx.md)
- [Flash controller repair reports](flash-controller-repair-outcomes.md)
- [EMC firmware, power sequencing, and replay evidence](emc-psq.md)
- [USB-PDC status replay evidence](usb-pdc-replays.md)
- [NOR Error Manager records and UART correlation](nor-error-manager-records.md)
- [Board mappings and case evidence](board-mapping-case-evidence.md)
- [Bench measurements and diagnostic context](bench-measurements.md)
- [Corrections to public case evidence](case-evidence-corrections.md)
- [Comparing console cases](comparing-console-cases.md)
- [Catalog provenance](catalog-provenance.md)
- [NOR change evidence](nor-change-evidence.md)
- [HDMI configuration and EMCAREA checksums](hdmi-profile.md)

A public case can reference a GitHub Markdown file. Link to the file at a specific commit when citing evidence that needs to stay reproducible. Include the board revision, firmware build, observed behavior, and what was verified. Remove console identifiers and customer information before posting.

Anyone can submit a case or a repair result from Research. New submissions appear after review. Anyone can vote on a published repair without an account.
