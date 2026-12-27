import { applyRecipe, clearErrorManager, compare, inspect, manifest, normalize, previewIdentityRestore, reconcileEdits, repairChecksums, restoreIdentity, setIdentity, setLanMac, setModelSku, setConsoleEdition, sha256, NOR_SIZE, type IdentityRestoreGroup, type ManualRecipe, type NorComparison, type NorEdit, type NorReport } from '../lib/nor';
import type { ConsoleEdition } from '../lib/console-identity';
import { wirelessRepairBlocker, type IdentityEdits } from '../lib/identity-fields';
import { convertHdmi, inspectHdmiSource, type HdmiTarget } from '../lib/hdmi-conversion';
import type { IdentityRestorePreimage, IdentityRestorePreview } from './protocol';

/** The domain boundary owns image bytes. Callers only receive copies. */
export class NorImage {
  private constructor(private readonly data: Uint8Array, readonly sourceLength: number) {}
  static fromRead(bytes: Uint8Array): NorImage {
    const normalized = normalize(bytes);
    return new NorImage(normalized.bytes, normalized.sourceLength);
  }
  static fromEdited(bytes: Uint8Array, sourceLength: number): NorImage {
    return new NorImage(bytes.slice(), sourceLength);
  }
  copy(): Uint8Array { return this.data.slice(); }
}

export interface NorAnalyzer {
  inspect(image: Uint8Array, name: string, sourceLength: number): Promise<NorReport>;
  compare(current: Uint8Array, other: Uint8Array, currentName: string, otherName: string): Promise<NorComparison>;
}

export interface NorEditor {
  applyRecipe(image: Uint8Array, report: NorReport, recipe: ManualRecipe): Promise<{bytes: Uint8Array; edits: NorEdit[]; after: NorReport}>;
  repairChecksums(image: Uint8Array, baseline: Uint8Array): {bytes: Uint8Array; edits: NorEdit[]};
  setLanMac(image: Uint8Array, address: string): {bytes: Uint8Array; edits: NorEdit[]};
  setConsoleEdition(image: Uint8Array, edition: ConsoleEdition, syncSku: boolean): {bytes: Uint8Array; edits: NorEdit[]};
  clearErrorManager(image: Uint8Array): {bytes: Uint8Array; edits: NorEdit[]};
  setIdentity(image: Uint8Array, values: IdentityEdits): {bytes: Uint8Array; edits: NorEdit[]};
  setModelSku(image: Uint8Array, model: string): {bytes: Uint8Array; edits: NorEdit[]};
  restoreIdentity(image: Uint8Array, original: Uint8Array, selection: readonly IdentityRestoreGroup[]): {bytes: Uint8Array; edits: NorEdit[]};
}

export const defaultAnalyzer: NorAnalyzer = {inspect, compare};
export const defaultEditor: NorEditor = {applyRecipe, repairChecksums, setLanMac, setConsoleEdition, clearErrorManager, setIdentity, setModelSku, restoreIdentity};

export class NorSession {
  private original: NorImage | null = null;
  private current: NorImage | null = null;
  private originalReport: NorReport | null = null;
  private currentReport: NorReport | null = null;
  private stagedEdits: NorEdit[] = [];
  private reviewedHdmi: {report: NorReport; target: HdmiTarget; outputSha256: string} | null = null;

  constructor(private readonly analyzer: NorAnalyzer = defaultAnalyzer, private readonly editor: NorEditor = defaultEditor) {}

  private loaded(): {original: NorImage; current: NorImage; originalReport: NorReport; report: NorReport} {
    if (!this.original || !this.current || !this.originalReport || !this.currentReport) throw new Error('Load a NOR first.');
    return {original: this.original, current: this.current, originalReport: this.originalReport, report: this.currentReport};
  }

  async open(bytes: Uint8Array, name: string): Promise<NorReport> {
    const image = NorImage.fromRead(bytes);
    const report = await this.analyzer.inspect(image.copy(), name, image.sourceLength);
    this.original = image;
    this.current = NorImage.fromEdited(image.copy(), image.sourceLength);
    this.originalReport = this.currentReport = report;
    this.stagedEdits = [];
    this.reviewedHdmi = null;
    return report;
  }

  async compare(bytes: Uint8Array, name: string): Promise<NorComparison> {
    const {current, report} = this.loaded();
    return this.analyzer.compare(current.copy(), NorImage.fromRead(bytes).copy(), report.SourceName, name);
  }

  private introducedDamage(before: NorReport, after: NorReport): string[] {
    const existing = new Set(before.ValidationChecks.filter(check => check.State === 'Damage').map(check => check.Code));
    return after.ValidationChecks.filter(check => check.State === 'Damage' && !existing.has(check.Code)).map(check => check.Code);
  }

  private commit(bytes: Uint8Array, after: NorReport, edits: NorEdit[], before: NorReport, operation: string): {report: NorReport; edits: NorEdit[]} {
    if (this.currentReport !== before) throw new Error('The loaded NOR changed while preparing this edit.');
    if (bytes.length !== NOR_SIZE) throw new Error('Edited image is not exactly 2 MiB.');
    const introduced = this.introducedDamage(before, after);
    if (introduced.length) throw new Error(`${operation} introduced damage: ${introduced.join(', ')}`);
    this.current = NorImage.fromEdited(bytes, before.SourceLength);
    this.currentReport = after;
    this.reviewedHdmi = null;
    const original = this.loaded().original;
    this.stagedEdits = after.NormalizedSha256 === this.originalReport?.NormalizedSha256
      ? []
      : reconcileEdits(original.copy(), bytes, [...this.stagedEdits, ...edits]);
    return {report: after, edits: [...this.stagedEdits]};
  }

  async recipe(recipe: ManualRecipe): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const result = await this.editor.applyRecipe(current.copy(), report, recipe);
    return this.commit(result.bytes, result.after, result.edits, report, 'Edit');
  }

  async lanMac(address: string): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const result = this.editor.setLanMac(current.copy(), address);
    const after = await this.analyzer.inspect(result.bytes, report.SourceName, report.SourceLength);
    return this.commit(result.bytes, after, result.edits, report, 'Edit');
  }

  async identity(values: IdentityEdits): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const result = this.editor.setIdentity(current.copy(), values);
    const after = await this.analyzer.inspect(result.bytes, report.SourceName, report.SourceLength);
    return this.commit(result.bytes, after, result.edits, report, 'Identity edit');
  }

  async repairWirelessAddresses(address: string, sourceSha256: string) {
    const {report} = this.loaded();
    if (sourceSha256 !== report.NormalizedSha256) throw new Error('The loaded NOR changed. Review the wireless addresses again.');
    const blocker = wirelessRepairBlocker(report);
    if (blocker) throw new Error(blocker);
    return this.identity({wlanMacAddress: address});
  }

  validateHdmi(sourceSha256: string) {
    const {current, report} = this.loaded();
    if (report.NormalizedSha256 !== sourceSha256) throw new Error('The loaded NOR changed.');
    return inspectHdmiSource(current.copy(), report);
  }

  private hdmiInput(sourceSha256: string) {
    const {original, current, report, originalReport} = this.loaded();
    if (report.NormalizedSha256 !== sourceSha256) throw new Error('The loaded NOR changed. Preview the HDMI conversion again.');
    if (report.NormalizedSha256 !== originalReport.NormalizedSha256 || this.stagedEdits.length)
      throw new Error('Revert the current edits or reopen the original dump before converting HDMI.');
    return {bytes: original.copy(), current, report};
  }

  async previewHdmi(sourceSha256: string, target: HdmiTarget = 'flava3') {
    const {bytes, current, report} = this.hdmiInput(sourceSha256);
    this.reviewedHdmi = null;
    const {preview} = await convertHdmi(bytes, report, target);
    if (this.current !== current) throw new Error('The loaded NOR changed. Preview the HDMI conversion again.');
    this.reviewedHdmi = {report, target, outputSha256: preview.outputSha256};
    return preview;
  }

  async exportHdmi(sourceSha256: string, outputSha256: string, target: HdmiTarget = 'flava3') {
    const {bytes, current, report} = this.hdmiInput(sourceSha256);
    const reviewed = this.reviewedHdmi;
    if (reviewed?.report !== report || reviewed.target !== target || reviewed.outputSha256 !== outputSha256)
      throw new Error('Preview the HDMI conversion before exporting.');
    const conversion = await convertHdmi(bytes, report, target);
    const {preview} = conversion;
    if (this.current !== current || this.reviewedHdmi !== reviewed || preview.outputSha256 !== outputSha256)
      throw new Error('The HDMI preview changed. Review the conversion again.');
    if (!conversion.bytes) throw new Error('The NOR already has the target HDMI configuration.');

    const name = report.SourceName.replace(/\.[^.]+$/, '') + `.${target}.bin`;
    return {
      bytes: conversion.bytes,
      manifest: {
        ...manifest(report, conversion.report, name, preview.edits),
        recipe: `${preview.source.configuration}-to-${target}-v1`,
        sourceChecksums: preview.source.checksums,
        outputChecksums: preview.outputChecksums,
        profilePreserved: preview.profilePreserved,
      },
    };
  }

  async modelSku(model: string): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const result = this.editor.setModelSku(current.copy(), model);
    const after = await this.analyzer.inspect(result.bytes, report.SourceName, report.SourceLength);
    return this.commit(result.bytes, after, result.edits, report, 'Model / SKU edit');
  }

  async previewIdentityRestore(source: Uint8Array): Promise<IdentityRestorePreview> {
    const {current, report} = this.loaded();
    const original = NorImage.fromRead(source).copy();
    const rows = previewIdentityRestore(current.copy(), original);
    return {rows, sourceSha256: await sha256(original), targetSha256: report.NormalizedSha256};
  }

  async restoreIdentity(source: Uint8Array, selection: readonly IdentityRestoreGroup[], preimage: IdentityRestorePreimage): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const original = NorImage.fromRead(source).copy();
    if (preimage.targetSha256 !== report.NormalizedSha256 || preimage.sourceSha256 !== await sha256(original))
      throw new Error('The original or donor NOR changed. Review the identity restore again.');
    const rows = previewIdentityRestore(current.copy(), original);
    if (!selection.length || selection.some(id => !rows.some(row => row.id === id && row.changed && !row.problem)))
      throw new Error('Select only available changes from the identity restore preview.');
    const result = this.editor.restoreIdentity(current.copy(), original, selection);
    const after = await this.analyzer.inspect(result.bytes, report.SourceName, report.SourceLength);
    return this.commit(result.bytes, after, result.edits, report, 'Identity restore');
  }

  async edition(edition: ConsoleEdition, syncSku: boolean): Promise<{report: NorReport; edits: NorEdit[]}> {
    const {current, report} = this.loaded();
    const result = this.editor.setConsoleEdition(current.copy(), edition, syncSku);
    const after = await this.analyzer.inspect(result.bytes, report.SourceName, report.SourceLength);
    return this.commit(result.bytes, after, result.edits, report, 'Edition edit');
  }

  revert(): {report: NorReport; edits: NorEdit[]} {
    const {original, originalReport} = this.loaded();
    this.current = NorImage.fromEdited(original.copy(), original.sourceLength);
    this.currentReport = originalReport;
    this.stagedEdits = [];
    this.reviewedHdmi = null;
    return {report: originalReport, edits: []};
  }

  report(): NorReport { return this.loaded().report; }
  image(): Uint8Array { return this.loaded().current.copy(); }

  async export(name?: string, clearErrors = false) {
    const {current, report, original, originalReport} = this.loaded();
    const snapshot = current.copy();
    const baseline = original.copy();
    const cleared = clearErrors ? this.editor.clearErrorManager(snapshot) : {bytes: snapshot, edits: []};
    const {bytes, edits: checksumEdits} = this.editor.repairChecksums(cleared.bytes, baseline);
    const saveEdits = [...cleared.edits, ...checksumEdits];
    const exportEdits = saveEdits.length
      ? reconcileEdits(baseline, bytes, [...this.stagedEdits, ...saveEdits])
      : this.stagedEdits;
    const expectedHash = saveEdits.length ? await sha256(bytes) : report.NormalizedSha256;
    const verified = await this.analyzer.inspect(bytes, report.SourceName, report.SourceLength);
    if (verified.NormalizedSha256 !== expectedHash) throw new Error('Output hash changed during export.');
    if (clearErrors && (verified.ErrorManagerPrimaryRecords.length || verified.ErrorManagerAlternateRecords.length))
      throw new Error('Error Manager records remain in the verified output.');
    const introduced = this.introducedDamage(originalReport, verified);
    if (introduced.length) throw new Error(`Output introduced damage: ${introduced.join(', ')}.`);
    const outputName = name || report.SourceName.replace(/\.bin$/i, '') + '.workbench.bin';
    return {bytes, manifest: manifest(originalReport, verified, outputName, exportEdits), report: verified, clearedErrorRecords: cleared.edits.length};
  }
}
