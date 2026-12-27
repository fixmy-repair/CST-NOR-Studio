# CFI-1115A NVS erase and rollback observations

An archived CFI-1115A bench comparison recorded different power and boot behavior across a full NVS erase, original restore, and a separate selective test.

## Evidence scope

Reviewed archive excerpts preserve the case history and diagnostic observations.

## Observation 1

**Full erase and rollback.** A fully erased NVS test image produced no visible power response. Its readback did not show regeneration. Restoring the original image restored the power response. A full menu boot after that rollback was not separately reported.

## Observation 2

**Separate boot observation.** A separate image that retained hardware settings reached the menu and demonstrated Wi-Fi and wireless controller operation. The test did not identify which stored values the wireless hardware used.

## Observation 3

**Readback changes.** The post-boot readback had 189 differences from the original and 61 outside the initial changed byte set. All four firmware banks were unchanged.

## Observation 4

**Wireless readback.** A wireless configuration marker persisted in the readback, while the console connected and displayed its original Wi-Fi address. No router-side station address was captured.

## Observation 5

**System information readback.** A separate System Information test marker persisted following boot. The two tests started independently from the same baseline.

## Observation 6

**Peer-copy changes.** Two independent readbacks each showed 973 additional NVS changes. Most matched already stored values from peer copies. The observation did not establish a rule for bank selection or how new data is generated.
