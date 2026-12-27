# Separate console with sync and thermal events

A separate console log contained repeated shutdown entries, a reported interconnect event pair, and a later high-temperature sequence.

## Evidence scope

Reviewed archive excerpts preserve the case history and diagnostic observations.

## Observation 1

**Repeated shutdown records.** Historical 80800000 events were reported with SoC readings between 55.96 °C and 71.75 °C. The originating fault was unresolved.

## Observation 2

**First interconnect event.** The archive reports 80830061 at PSQ 217B, followed by 808B00FF about five seconds later. The 0061 subtype remains unresolved.

## Observation 3

**Second interconnect event.** 808B00FF was reported at PSQ 2186 with an unavailable temperature field. The order does not establish causation.

## Observation 4

**High-temperature observation.** The archive reports a SoC reading of 96.86 °C with 80950000. The precise meaning of the code remains unresolved.

## Observation 5

**Subsequent thermal event.** 808D0000 was reported at 98.69 °C about 16 seconds after the prior high-temperature observation. The underlying cooling fault was not established.
