# Catalog provenance

The [live catalog receipt](https://cst-nor-studio.newmecha.workers.dev/catalog-release.json) identifies the research inputs used by the deployed workbench. For a GitHub release, `source.revisionUrl` opens the exact source commit. Each entry under `files` gives the SHA-256 of one catalog or decoder file from that revision. For a combined research release, `source.snapshot` identifies the reviewed research index used for the build.

The receipt covers the NOR field catalog, ErrorManager and system codes, public board and EMC evidence, repair rules, and the diagnostic decoder files. An individual finding’s evidence links describe the observation and scope behind it. The receipt identifies which copy of those definitions the workbench used.

The [public verification workflow](https://github.com/fixmy-repair/CST-NOR-Studio/actions/workflows/public-workbench.yml) checks and builds the app after workbench or evidence-note changes. Its `catalog-receipt` artifact records the inputs from that run. A GitHub-based release compares those hashes with the files from the same commit before preparing the Workers. Use the live receipt when citing what the deployed workbench showed.

In the signed-in Research workspace, editors can open **Research synchronization** to compare the two deployed receipts by file. The same view shows the research index recorded for the protected Worker build and the index currently active in D1. A later index activation can occur independently of a catalog deployment.
