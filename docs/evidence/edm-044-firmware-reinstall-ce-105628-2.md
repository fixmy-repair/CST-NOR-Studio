# EDM-044 game launch error CE-105628-2 after reinstall

A CFI-2015 Digital Slim reportedly showed CE-105628-2 when launching games after a system software reinstall. No resolved outcome was recorded.

## Evidence scope

Reviewed archive excerpts preserve the case history and diagnostic observations.

## Observation 1

**Pre-reinstall verification.** The archived comparison verified a small model metadata change while the existing model string was retained. The reviewed additive checks passed. No boot or game-launch compatibility was established by those checks.

## Observation 2

**Post-reinstall NOR comparison.** The two 2 MiB reads differed by 1,149 bytes. The recorded slot changed from B to A. EMC and USB-PDC banks remained byte-identical across those two reads. The NOR version record is stored metadata.

## Observation 3

**Game launch observation.** The console displayed CE-105628-2 when launching games. The archive contains no matching UART capture or verified resolution.
