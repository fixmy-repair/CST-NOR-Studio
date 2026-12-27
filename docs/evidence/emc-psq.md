# EMC firmware, power sequencing, and replay evidence

C.S.T. NOR Studio builds its public EMC views from the same validated index as the Research workspace. The public catalog lists 3,518 callback entries across 11 distinct EMC firmware body fingerprints. Different names for the same body are shown as aliases.

## Power-sequence mappings

Each callback address is paired with the PSQ step and the specific EMC body that contains it. For example, the public callback table shows step `204A` at `0x0010FBEE` in retail EMC 1.26.0. Other indexed bodies list different addresses for that step. Use the full EMC body SHA-256 when comparing callbacks across builds.

[Browse PSQ 204A in NOR Studio](https://cst-nor-studio.newmecha.workers.dev/?scope=sequence&q=PSQ%20204A#research)

## Flash controller replay

The reviewed `808710xx` translation links to 13 callback entries in the indexed retail EMC 1.26.0 body. The replay view records the internal response family `A30100xx` and the retained response mask `0xFF`. It also lists unresolved interpretations. The firmware mapping and replay outcomes are distinct from public console observations.

[Open the scoped replay in NOR Studio](https://cst-nor-studio.newmecha.workers.dev/?scope=replay&q=80871055#research)

## Source fingerprints

Open an evidence record to see its source fingerprint. A replay record also includes the test file fingerprint when the index has one. The generated catalog carries the report and test names, firmware body fingerprints, and diagnostic metadata.
