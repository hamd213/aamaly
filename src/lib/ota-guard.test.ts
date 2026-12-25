import { describe, expect, it } from 'vitest';
import {
  canUseDirectNativeIosCamera,
  compareVersions,
  evaluateOtaCandidate,
  getEffectiveInstalledVersion,
  shouldRunAutoOtaCheck,
} from './ota-guard';

describe('ota-guard', () => {
  it('compares dotted and semver versions accurately', () => {
    expect(compareVersions('1.6', '1.6.0')).toBe(0);
    expect(compareVersions('1.6.0', '1.6.1')).toBe(-1);
    expect(compareVersions('v1.6.2', '1.6.1')).toBe(1);
    expect(compareVersions('1.6.1-beta.1', '1.6.1')).toBe(-1);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('not-a-version', '1.6.1')).toBeNull();
  });

  it('picks the highest version among embedded, builtin, and current versions', () => {
    expect(
      getEffectiveInstalledVersion({
        embeddedVersion: '1.6.1',
        builtinVersion: '1.6',
        currentVersion: '1.6.0',
      })
    ).toBe('1.6.1');
  });

  it('blocks older or same-version Codemagic OTA releases on fresh native builds', () => {
    const older = evaluateOtaCandidate({
      latestVersion: '1.6.0',
      releaseId: 'rel-old',
      embeddedVersion: '1.6.1',
      builtinVersion: '1.6.1',
      currentVersion: '1.6.1',
      currentStatus: 'builtin',
    });
    expect(older.allow).toBe(false);
    expect(older.reason).toBe('older_or_same');

    const same = evaluateOtaCandidate({
      latestVersion: '1.6.1',
      releaseId: 'rel-same',
      embeddedVersion: '1.6.1',
      builtinVersion: '1.6.1',
      currentVersion: '1.6.1',
      currentStatus: 'builtin',
    });
    expect(same.allow).toBe(false);
    expect(same.reason).toBe('older_or_same');
  });

  it('allows genuinely newer OTA releases unless explicitly ignored', () => {
    const newer = evaluateOtaCandidate({
      latestVersion: '1.6.2',
      releaseId: 'rel-new',
      embeddedVersion: '1.6.1',
      builtinVersion: '1.6.1',
      currentVersion: '1.6.1',
      currentStatus: 'builtin',
    });
    expect(newer.allow).toBe(true);
    expect(newer.reason).toBe('newer');

    const ignoredAuto = evaluateOtaCandidate({
      latestVersion: '1.6.2',
      releaseId: 'rel-new',
      embeddedVersion: '1.6.1',
      builtinVersion: '1.6.1',
      currentVersion: '1.6.1',
      currentStatus: 'builtin',
      ignoredReleaseIds: ['rel-new'],
      manual: false,
    });
    expect(ignoredAuto.allow).toBe(false);
    expect(ignoredAuto.reason).toBe('ignored');

    const ignoredManual = evaluateOtaCandidate({
      latestVersion: '1.6.2',
      releaseId: 'rel-new',
      embeddedVersion: '1.6.1',
      builtinVersion: '1.6.1',
      currentVersion: '1.6.1',
      currentStatus: 'builtin',
      ignoredReleaseIds: ['rel-new'],
      manual: true,
    });
    expect(ignoredManual.allow).toBe(true);
  });

  it('disables automatic startup OTA checks by default on local Mac builds and enables them on CI builds', () => {
    expect(shouldRunAutoOtaCheck({ buildOrigin: 'local', userPreference: 'auto' })).toBe(false);
    expect(shouldRunAutoOtaCheck({ buildOrigin: 'ci', userPreference: 'auto' })).toBe(true);
    expect(shouldRunAutoOtaCheck({ buildOrigin: 'local', userPreference: 'on' })).toBe(true);
    expect(shouldRunAutoOtaCheck({ buildOrigin: 'ci', userPreference: 'off' })).toBe(false);
  });

  it('does not prompt a fresh IPA whose embedded version is the latest OTA version', () => {
    const decision = evaluateOtaCandidate({
      latestVersion: '1.6.4+otk.9f04e760ea69.42',
      releaseId: 'rel-42',
      embeddedVersion: '1.6.4',
      builtinVersion: '1.6.4',
      currentVersion: '1.6.4',
      currentStatus: 'builtin',
    });
    expect(decision.allow).toBe(false);
    expect(decision.reason).toBe('older_or_same');
  });

  it('does not prompt when the latest OTA is older than the installed IPA version', () => {
    const decision = evaluateOtaCandidate({
      latestVersion: '1.6.3+otk.9f04e760ea69.42',
      releaseId: 'rel-42',
      embeddedVersion: '1.6.4',
      builtinVersion: '1.6.4',
      currentVersion: '1.6.4',
      currentStatus: 'builtin',
    });
    expect(decision.allow).toBe(false);
  });

  it('compares OtaKit sequence numbers when the base app version is unchanged', () => {
    const newer = evaluateOtaCandidate({
      latestVersion: '1.6.3+otk.hash.42',
      embeddedVersion: '1.6.3',
      builtinVersion: '1.6.3',
      currentVersion: '1.6.3+otk.hash.41',
      currentStatus: 'success',
    });
    expect(newer.allow).toBe(true);

    const same = evaluateOtaCandidate({
      latestVersion: '1.6.3+otk.hash.42',
      embeddedVersion: '1.6.3',
      builtinVersion: '1.6.3',
      currentVersion: '1.6.3+otk.otherhash.42',
      currentStatus: 'success',
    });
    expect(same.allow).toBe(false);

    const older = evaluateOtaCandidate({
      latestVersion: '1.6.3+otk.hash.41',
      embeddedVersion: '1.6.3',
      builtinVersion: '1.6.3',
      currentVersion: '1.6.3+otk.otherhash.42',
      currentStatus: 'success',
    });
    expect(older.allow).toBe(false);
  });

  it('handles OtaKit +otk.<hash>.<seq> release strings accurately', () => {
    expect(
      evaluateOtaCandidate({
        latestVersion: '1.6.0+otk.f11a0aac38b7.29',
        releaseId: 'rel-29',
        embeddedVersion: '1.6.1',
        builtinVersion: '1.6.1',
        currentVersion: '1.6.1',
        currentStatus: 'builtin',
      }).allow
    ).toBe(false);

    expect(
      evaluateOtaCandidate({
        latestVersion: '1.6.1+otk.def456.31',
        releaseId: 'rel-31',
        embeddedVersion: '1.6.1',
        builtinVersion: '1.6.1',
        currentVersion: '1.6.1+otk.abc123.30',
        currentStatus: 'success',
      }).allow
    ).toBe(true);
  });

  it('disables direct native iOS camera capture on native IPAs older than 1.6.3 to prevent missing Info.plist crashes', () => {
    expect(canUseDirectNativeIosCamera(undefined)).toBe(false);
    expect(canUseDirectNativeIosCamera('')).toBe(false);
    expect(canUseDirectNativeIosCamera('1.6.1')).toBe(false);
    expect(canUseDirectNativeIosCamera('1.6.2')).toBe(false);
    expect(canUseDirectNativeIosCamera('1.6.3')).toBe(true);
    expect(canUseDirectNativeIosCamera('1.6.4')).toBe(true);
    expect(canUseDirectNativeIosCamera('2.0.0')).toBe(true);
  });
});
