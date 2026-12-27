# HDMI configuration and EMCAREA checksums

**Evidence:** paired EDM-044 NOR comparison, additive checksum validation, and bench-reported conversion.

The stored selector distinguishes the RTD2175P VERDE and MN864739 FLAVA3 configurations. It describes the image's configuration. Inspect the board to identify the physical transmitter and interposer wiring.

The conversion changes the configuration selector and flag and updates two 16-bit little-endian zero-sum additive checksums. The second checksum was previously described as a write counter. Its observed change follows the additive checksum arithmetic. On the paired reference, the profile-preserving conversion changed five bytes. The 20-byte possible USB-C controller profile stayed byte-identical, as did the independent 64-byte EMC identity checksum.

Verify the board and wiring against the revision-specific guide before programming. A passing offline checksum establishes the integrity of the checked range. Record boot and HDMI output separately on the bench.

[Tech MeoW interposer test-point maps](https://techmeow.app/ps5-hdmi-tool/pdf/mapa-de-pontos-interposer-pt.pdf)
