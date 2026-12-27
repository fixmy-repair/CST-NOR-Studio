# Changelog

All notable changes to the C.S.T. NOR Studio web app are recorded here. This follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- Added the EDM-010 Bench Guide with original diagrams, searchable rail references, and a public Credits page.
- Removed public GitHub evidence links and counters. Component links use stable case IDs.

- Case and repair submissions can include photos from a camera or photo library. The owner reviews the selected photos before publication, and a GitHub link is no longer required.
- Comments publish after Cloudflare verification. Commenters can edit or remove their own comments, and the site owner can moderate comments and remove cases. Anyone can report a case or comment to the owner dashboard.
- Simplified Research Studio sign-in and signup after the owner account was enrolled. Owner sign-in still verifies an authenticator code.
- Ported the original PS5 Research Studio layout across Overview, Cases, Compare, ErrorManager, Evidence, Components, and Templates. Component and template drafts are saved in the current browser.
- The original ErrorManager collections and component registry use reviewed public descriptions, GitHub evidence, and links to matching console cases.
- Research matches the prototype’s case filters, overview cards, template grid and dialogs. Custom templates are saved in the current browser.
- The full 20-case archive is available as reviewed public cases with 73 GitHub-cited evidence records.
- Approved contributor accounts can submit cases and evidence for review. Anyone can upvote published repairs and submit comments using Cloudflare Turnstile.
- The owner dashboard reviews contributor applications, case submissions, and comments. Owner access requires an authenticator app.
- The public Research workspace groups its main case tools and reference catalogs, and links each cited case to its GitHub evidence.
- Compare bench readings across console cases by recorded test-point label. Each reading links to its source and retains its unit and test conditions.
- Replay evidence includes scoped USB-PDC results for `808CD190` and `808C3A90`, with the controller image and EMC builds listed separately.
- Reviewed case publications can include a separate repair validation with its observed result and test conditions linked to the original repair.
- Open a field’s research definition from the NOR Field explorer. Public definitions have permalinks and link to the matching catalog revision and available GitHub evidence.
- Workbench releases publish a catalog receipt with the source revision and SHA-256 for the catalog and decoder files used in the build.
- Reviewed case publications can include selected bench readings with their recorded values, units, test conditions, and source citation.
- Compare public cases by error code, PSQ step, or both in the same record. Matches show their original observations, evidence citations, and correction status, with a link to share the comparison.
- Reviewed case follow-ups can support, contradict, or supersede earlier public observations. Superseded evidence remains accessible in the timeline and search results.
- Community cases support structured bench readings. Diagnostic searches show measurement records with their actual link or same-case context.
- Component mappings link to case evidence and repair outcomes for the recorded board revision and diagnostic code range.
- A NOR Error Manager lookup opens the exact slot’s field definitions. Repair searches carry the recorded PSQ step from NOR or UART.
- Research now lists repair outcomes with their linked diagnostics. Cases can record validation after a repair and retain both results with their test conditions.
- Public Research now shows firmware-scoped PSQ callbacks and reviewed offline replay findings, with firmware and source fingerprints.
- Research can find public case records by exact code, registry family, PSQ step, or code and step on the same record. In case comparison, shared observations link to their source timeline records.
- Reviewed archive cases can retain their PSQ steps, linked observations, and commit-pinned evidence notes in the community workspace.
- Research uses a dedicated dashboard with an icon sidebar, case details, and a research timeline. The public workspace accepts console cases, evidence, and repair votes without accounts. Records can link to GitHub Markdown evidence.
- Reorganized Research around an overview dashboard and sidebar. The public catalog has dedicated reference sections, and the signed-in case workspace has separate screens for cases, comparison, ErrorManager, evidence, components, and templates.
- Updated Error Manager, UART and Error Codes with the latest EMC research. USB-PDC entries distinguish the firmware request path from unconfirmed hardware fault causes.
- Updated the field explorer and repair classifications from the current NOR map. The Thermal tab shows named zones, stored polling gates, fan mode, and the drive thermal source selector. Erased thresholds are displayed as erased.
- HDMI conversion verifies and downloads the NOR in one action. The NOR editor updates affected EMC checksums automatically while editing and saving.
- Simplified HDMI conversion to the current profile, replacement chip, and verified download. Byte changes and checksum details are available in the patch report. The hardware checklist is collapsible.
- HDMI conversion now shows target-specific hardware checks and links to Tech MeoW's test point maps and installation guide. Removed the manual recipe controls from the HDMI workspace.
- Integrity checks flag missing or malformed console identity fields. Editing the Wi-Fi MAC updates both stored Bluetooth addresses.
- Updated the EMC errlog catalog with revised AC-input and disc-drive event descriptions, EDM-010 thermal sensor evidence, and clearer limits on what the host-command records can identify.
- Updated Error Manager and Error Codes from the PS5 EMC research catalog. The views show decoded subcodes, board-scoped component matches, and the limits of the firmware evidence.
- Locked the page horizontally and stopped mobile overscroll at the page edges. Wide tables and tabs still scroll within their own areas.
- Sized mobile form text to prevent iPhone Safari focus zoom and wrapped Error Manager descriptions inside their column.
- Wrapped long report text, including SHA-256 fingerprints, on narrow screens.
- Expanded the Error Codes catalog with firmware, Sony diagnostics, and public PS5 error IDs. Error Manager and UART use the EMC catalog to describe recorded codes.
- Error Manager columns sort in either direction, with Date / time newest first by default.
- Error Manager shows the console’s UTC timestamp after the slot, with decoded power state, wake causes, sequence step, device power, and temperatures.
- Simplified the NOR Editor tabs and added Health check summaries for protected NVS and Registry checksums, boot and EMC firmware, USB-PDC, and stored Error Manager records from both physical banks.

### Added

- Select live UART results and submit them to an existing case or with a new case, directly from the UART workspace.

- Submit selected UART records from a pasted transcript as one batch. Each record remains individually reviewable.
- Find related cases directly from a UART error record. Matches on both error code and PSQ appear first, followed by code-only matches.

- Add UART / EMC extracts an error code, PSQ step, and available temperatures from pasted logs. The pasted text stays in the browser, while optional SoC and ambient readings can be reviewed and published with the record.

- Research links reviewed thermal, fan, USB power, and power-sequence replay findings to their exact diagnostic codes. Public code lookups can open the corresponding signed-in case evidence.

- Research editors can preview and restore JSON backups from the prototype or another case workspace. The import preserves the original bytes and checks for changes to the file or active snapshot.

- Signed-in Research editors can download verified case backups, review the records affected by a restore, and reactivate an archived case snapshot.

- Signed-in Research can record whether new evidence supports or contradicts an earlier observation. Case and ErrorManager views show links in both directions.

- Added a public Research workspace with searchable diagnostics, board mappings, NOR fields, and PSQ steps. Diagnostic results open in the existing Error Codes view.
- Made stored NOR and UART error codes open Research directly. A lookup from a pasted reply also opens Research with the decoded code.

- Added an interactive circuit trace and diagnostic checks for `80050000` on EDM-033. The guide marks unverified connections and separates the EDM-020 schematic from the confirmed repair.
- Added a confirmed EDM-033 repair and annotated photo for UART `80050000`. The technician found a partially shorted capacitor and a blown F7102 fuse. The console booted normally after repair.

- Added a target selector for Realtek RTD2175P and Panasonic/Nuvoton MN864739. The Realtek recipe passed byte-for-byte round-trip verification with the preserved USB-C profile.
- Added the hardware-confirmed VERDE to FLAVA3 HDMI configuration recipe with a byte-level preview, dual EMCAREA checksum verification, a preserved USB-C profile, and a downloadable verification report.
- Added Wi-Fi and Bluetooth address repair under Conversions for the verified EDM-044 platform, with a three-address byte preview and verified Save As.
- Added a selectable before-and-after identity restore preview, staged Model / SKU changes from the CFI dropdown, and Slim edition guidance.
- Added Error Manager catalog descriptions, automatic motherboard serial and network address edits, and exact identity restore from a compatible original dump. Save As appears when the image has changes.
- Linked stored Error Manager warnings to the Error Manager tab and added a Save As choice to keep or clear the stored records in the output.
- Ported all current desktop integrity checks to the browser, including EMC SLB2 structure, firmware metadata and MBR loader counts, and USB-PDC data beyond its declared container. Browser and desktop reports are checked for parity across the full check list.
- Aligned Console information and Identity with the parser. The views separate product-code branch and product code, list the Kiban and CARLO IDs and wireless addresses, and display independently stored OSAREA version records.
- Shows the stored CFI model and console family in the header, plus copy controls for identity, firmware history, and hardware details. Supports staged Disc/Digital edits on matching original retail PS5 dumps, with optional SKU suffix changes.
- Added a Safari companion transport for Programmer and UART on macOS. It uses the Safari extension bundled with the companion and keeps hardware traffic on the Mac. The installer is pending Developer ID signing, notarization, and live Safari and hardware verification.
- Matched the CFI dropdown height to its adjacent model field in Safari and other browsers while keeping the native option list.
- Added a read-only CFI model picker beside the stored model. It groups region and disc/digital references for the loaded NOR series, preserves its CFI text format, and makes clear that choosing a reference does not edit the dump.
- Console information now shows the stored Sony HDMI IC type from HWCTRL `+0x0061/+0x0062`, its raw pair and checksum state, and a separately labeled observed reference IC. Two user-identified board dumps matched their supplied MD5 values: USM-010 `FF/FF` Flava3 / Panasonic MN864739 and EDM-044 `FF/01` Verde / Realtek RTD2175P. The loaded NOR does not independently identify its fitted physical chip.
- Connect remains the primary hardware button. Safari no longer receives Chromium's `targetAddressSpace` fetch option, but a live Safari 27.2 test confirmed WebKit still blocks the public HTTPS page from fetching the local HTTP companion before a pairing request reaches it. The UI now explains the native-window fallback. Added Refresh approval to Programmer and UART for browsers that can pair, and new requests replace stale pending prompts.
- Redesigned the companion connection around explicit approval of the public website. Programmer and UART share an origin-scoped local bridge session with Unpair and confirmed Quit controls. The companion page now directs users to the website instead of a duplicate localhost workbench.
- Published companion preview 0.1.0-preview.6 for macOS Apple Silicon and Windows x64. It adds pairing refresh and fixes Mac Quit; the earlier Mac native window passed the isolated EF7015 write, power-cycle reread, restore, and final reread. Windows hardware use remains unverified. Downloads include a local runtime and show archive size and SHA-256.
- Removed the macOS custom-scheme launch button after duplicate preview copies and stale Launch Services registrations caused a `-47` file-busy launch error. The companion page now directs users to open one installed Applications copy.
- Added installable PWA icons, stable app identity, and an Install app action while keeping NOR images outside the offline cache.
- Moved Safari fallback NOR and UART hardware controls into the native utility window. The companion no longer bundles or automatically opens the static website; Mac and Windows packages now contain the utility and bridge only. The Mac window passed a live EF7015 one-sector write, power-cycle reread, original-image restoration, and final power-cycle reread; Windows runtime hardware validation remains pending.
- Moved the CH341A signal-voltage warning and chip-voltage/wiring note directly above the status footer. UART now offers the local companion's serial ports in Safari and as an alternate transport in Chrome/Edge; its connection buttons match the Programmer layout and the redundant 115200 · 8N1 badge is gone. The companion download page detects Windows or macOS and puts the matching preview first.
- Published an Apple Silicon macOS companion preview at `/companion/`. The app bundles the local bridge and workbench, opens the browser when ready, and offers a same-site ZIP download with a visible SHA-256. The preview is ad hoc signed for integrity but is not Developer ID signed or notarized. The release manifest and archive stay outside the offline app cache.
- Moved the CH341A-specific voltage warning and voltage/wiring footnote behind detected CH341A hardware. Connect and Read chip now share a button width. Connected programmers expose Re-detect chip, which rereads JEDEC and clears prior backup and write eligibility before accepting the result.
- Made the Programmer connection generic: the view offers **Connect** and shows the detected programmer model, hardware ID when available, transport, and SPI NOR chip separately after connection. The provider interface can report identities for future programmer families.
- Rebuilt NOR Editor around the reference's Dump, Console information, Edit, Changes, and Health card order. The empty view shows only the Dump dropzone and capabilities; detailed analysis tabs appear after a file opens.
- Enabled identified EF7015 writes in WebUSB and the bundled local companion without release flags. The browser still requires two matching reads, a downloaded backup, explicit chip isolation, an exact preimage match, changed-sector programming, and a full-chip reread. A live direct WebUSB one-sector write, power-cycle reread, original-backup restore, and final power-cycle reread passed on an isolated spare. The final two reads matched the original SHA-256 `007BD5DA89042F57…`.
- Cleared programmer connection state after physical USB disconnects even when the device close call fails; added the corresponding emulated-device check. Write preflight now names the two fresh reads while they run.
- Fixed WebUSB connection by opening the device picker directly from the Connect click; the previous confirmation consumed the required browser user gesture.
- Resynchronized the sanitized repair contract to 640 entries; all desktop/browser comparison parity tests pass again.
- Programmer reads now show live bytes, per-pass percentage, total two-pass bar progress, and measured average read speed. The local companion streams the image instead of delivering each whole pass at once; success and error events show dismissible toasts.
- Rebuilt the shared shell and Programmer screen around NOR Studio's visible panel hierarchy: wider canvas, status pills, rounded workspace tabs, separate connection/read/write cards, progress log, and setup guidance. UART and Error Codes now use the same two-column structure. The UI code, artwork, parser, and hardware gates remain C.S.T. implementations.
- Close reference-inspired layout across all six workspaces: centered canvas, status pills, rounded navigation, stacked cards, and a stable background with original C.S.T. branding.
- Capability-based programmer provider registry. WebUSB is preferred where supported, with a local companion alternative and a dedicated install/launch page.
- Synchronized the sanitized repair contract with the current .NET parser (639 classified entries) after comparison-parity drift.
- Removed the unused `bridge=1` query parameter from local workbench links.
- Opt-in native CH34x bridge spare-chip writer with two fresh reads, backup and target SHA-256 checks, changed-sector programming, and full-chip verification. A one-sector EF7015 spare-chip write and restore passed after separate USB power cycles and double rereads.
- A two-sector EF7015 native-bridge write, power-cycle reread, original-backup restore, and final power-cycle reread passed on the same isolated spare.
- Chrome WebUSB identified the restored EF7015 spare and completed two matching full reads with the original backup hash. Backup filenames now use the user's local date.
- Network-first navigation for public app pages so an old service-worker shell no longer keeps the previous WebUSB-only Safari message visible indefinitely.
- Native CH34x loopback bridge adapter for two matching EF7015 reads from Safari, Chrome, or Edge when the bridge serves the C.S.T. static build.
- Recognize JEDEC `EF7015` as a 3.3 V, 2 MiB Winbond W25Q16JV variant in the CH341A allowlist. Unknown IDs remain blocked.
- Read-only stored video resolution preference from Registry `VIDEOOUT_mode` at NVS `+0x3748`, with both OSAREA copies, raw values, active selector, and a clear distinction from live HDMI output.

## [0.2.0] - 2026-11-28

### Changed

- Reworked the empty NOR workspace into a local dropzone and capability guide. NOR detail tabs appear only after an image opens.
- Reworked the loaded workspace around dump, console information, health, and guarded edit review cards.
- Anchored the background to the viewport so page length no longer shifts its colors between workspaces. Added a compact mobile workspace navigation.
- Moved image ownership, editing, damage checks, and export verification into a typed `NorSession` domain class. Added worker protocol and hardware port interfaces while keeping deterministic binary parsing as pure functions.

### Added

- A linked, public changelog page.
- Public-asset-only service-worker caching and stricter typed worker request arguments.

## [0.1.0] - 2026-11-28 (preview, reconstructed)

### Added

- Astro 7.4, React, TypeScript, Tailwind 4, and Workers Static Assets shell with offline public-asset cache.
- Browser NOR normalization, NVS reconstruction, validation, reports, comparisons, repair assessment, manual recipes, checksum repair, LAN MAC editing, and patch manifests.
- Integrity, identity, banks, fields, thermal, Bluetooth, OSAREA, USB-PDC, saved logs, Error Manager, conversion, programmer, UART, error code, hardware guide, and help views.
- Public sanitized field catalog, curated error interpretations, private-corpus differential tests, and browser preview deployment.
- CH341A and UART browser adapters with software gates and emulated-device tests. Live-console UART validation remains pending.

[Unreleased]: https://cst-nor-studio.newmecha.workers.dev/changelog/
[0.2.0]: https://cst-nor-studio.newmecha.workers.dev/changelog/
[0.1.0]: https://cst-nor-studio.newmecha.workers.dev/changelog/
