export type OtaBuildOrigin = 'local' | 'ci';
export type OtaAutoCheckPref = 'auto' | 'on' | 'off';

export const OTA_AUTO_CHECK_PREF_KEY = 'aamaly_ota_auto_check_pref';
export const OTA_IGNORED_RELEASES_KEY = 'aamaly_ota_ignored_releases';

export interface ParsedVersion {
  core: number[];
  prerelease: string | null;
  otaSequence: number | null;
}

function parseOtaSequence(buildMetadata: string | undefined): number | null {
  if (!buildMetadata) return null;
  const match = buildMetadata.match(/(?:^|\.)(\d+)$/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseVersion(raw: string | null | undefined): ParsedVersion | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  if (!cleaned) return null;
  const plusIdx = cleaned.indexOf('+');
  const withoutBuild = plusIdx === -1 ? cleaned : cleaned.slice(0, plusIdx);
  const buildMetadata = plusIdx === -1 ? undefined : cleaned.slice(plusIdx + 1);
  const dashIdx = withoutBuild.indexOf('-');
  const coreStr = dashIdx === -1 ? withoutBuild : withoutBuild.slice(0, dashIdx);
  const prerelease = dashIdx === -1 ? null : withoutBuild.slice(dashIdx + 1) || null;
  const segments = coreStr.split('.');
  if (segments.length === 0 || segments.some(seg => !/^\d+$/.test(seg))) {
    return null;
  }
  return {
    core: segments.map(seg => Number.parseInt(seg, 10)),
    prerelease,
    otaSequence: parseOtaSequence(buildMetadata),
  };
}

/**
 * Compares two version strings (e.g. "1.6", "1.6.1", "1.6.0+otk.f11a0aac38b7.29").
 * Returns -1 if a < b, 0 if equal, 1 if a > b, or null if either is unparseable.
 */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;

  const maxLen = Math.max(pa.core.length, pb.core.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = pa.core[i] ?? 0;
    const vb = pb.core[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }

  if (pa.prerelease === pb.prerelease) return 0;
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  return pa.prerelease < pb.prerelease ? -1 : 1;
}

export function getEffectiveInstalledVersion(input: {
  embeddedVersion?: string | null;
  builtinVersion?: string | null;
  currentVersion?: string | null;
}): string {
  const candidates = [input.embeddedVersion, input.builtinVersion, input.currentVersion]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  let best = candidates[0] ?? '0.0.0';
  for (let i = 1; i < candidates.length; i += 1) {
    const next = candidates[i];
    const cmp = compareVersions(next, best);
    if (cmp === 1 || (cmp === null && parseVersion(next) !== null && parseVersion(best) === null)) {
      best = next;
    }
  }
  return best;
}

export interface OtaCandidateInput {
  latestVersion: string;
  releaseId?: string | null;
  embeddedVersion?: string | null;
  builtinVersion?: string | null;
  currentVersion?: string | null;
  currentStatus?: string | null;
  ignoredReleaseIds?: readonly string[];
  manual?: boolean;
}

export interface OtaCandidateDecision {
  allow: boolean;
  reason: 'newer' | 'older_or_same' | 'ignored' | 'unknown_version';
  effectiveCurrentVersion: string;
}

/**
 * Decides whether a remote OTA release should be offered to the user.
 * Protects newer native/Mac builds from being downgraded or re-prompted by
 * older or same-version Codemagic OTA releases.
 */
export function evaluateOtaCandidate(input: OtaCandidateInput): OtaCandidateDecision {
  const effectiveCurrentVersion = getEffectiveInstalledVersion({
    embeddedVersion: input.embeddedVersion,
    builtinVersion: input.builtinVersion,
    currentVersion: input.currentVersion,
  });

  const normalizedReleaseId = input.releaseId?.trim() || '';
  if (!input.manual && normalizedReleaseId && input.ignoredReleaseIds?.includes(normalizedReleaseId)) {
    return { allow: false, reason: 'ignored', effectiveCurrentVersion };
  }

  const cmp = compareVersions(input.latestVersion, effectiveCurrentVersion);
  if (cmp === -1) {
    return { allow: false, reason: 'older_or_same', effectiveCurrentVersion };
  }

  if (cmp === 0) {
    // An IPA built from the same commit as the latest OTA already embeds that
    // release (embedded version equals the OTA core version), so never prompt
    // on first launch just because OtaKit appended a sequence. A new OTA
    // prompt requires bumping package.json version on the release push.
    const embeddedCore = parseVersion(input.embeddedVersion)?.core;
    const latestCore = parseVersion(input.latestVersion)?.core;
    if (
      input.currentStatus === 'builtin' &&
      embeddedCore && latestCore &&
      embeddedCore.length === latestCore.length &&
      embeddedCore.every((segment, i) => segment === latestCore[i])
    ) {
      return { allow: false, reason: 'older_or_same', effectiveCurrentVersion };
    }

    // Build metadata is normally ignored by SemVer, but OtaKit uses the final
    // numeric segment (+otk.<hash>.<sequence>) as a monotonically increasing
    // release sequence. A native builtin has no OTA sequence, so treat it as 0.
    const latestSeq = parseVersion(input.latestVersion)?.otaSequence ?? null;
    const currentSeq = parseVersion(input.currentVersion)?.otaSequence
      ?? (input.currentStatus === 'builtin' ? 0 : null);

    if (latestSeq !== null && currentSeq !== null && latestSeq > currentSeq) {
      return { allow: true, reason: 'newer', effectiveCurrentVersion };
    }

    return { allow: false, reason: 'older_or_same', effectiveCurrentVersion };
  }

  if (cmp === 1) {
    return { allow: true, reason: 'newer', effectiveCurrentVersion };
  }

  return { allow: true, reason: 'unknown_version', effectiveCurrentVersion };
}

/**
 * Determines whether automatic startup OTA checks should run.
 * Local Mac/Xcode builds default to OFF so freshly built local apps do not
 * pop up stale Codemagic OTA prompts on launch; CI/Codemagic builds default to ON.
 */
export function shouldRunAutoOtaCheck(input: {
  buildOrigin: OtaBuildOrigin;
  userPreference?: OtaAutoCheckPref | null;
}): boolean {
  if (input.userPreference === 'on') return true;
  if (input.userPreference === 'off') return false;
  return input.buildOrigin === 'ci';
}

/**
 * Minimum native iOS IPA MARKETING_VERSION that includes NSCameraUsageDescription
 * in Info.plist. Older native IPAs running an OTA web bundle must not trigger
 * <input capture="environment">, otherwise iOS TCC terminates the app (SIGABRT)
 * and OtaKit rolls back to the built-in bundle on next launch.
 */
export const MIN_IOS_NATIVE_CAMERA_VERSION = '1.6.3';

export function canUseDirectNativeIosCamera(builtinVersion: string | null | undefined): boolean {
  const cmp = compareVersions(builtinVersion, MIN_IOS_NATIVE_CAMERA_VERSION);
  return cmp === 0 || cmp === 1;
}

export function readOtaAutoCheckPref(): OtaAutoCheckPref {
  try {
    const raw = window.localStorage.getItem(OTA_AUTO_CHECK_PREF_KEY);
    if (raw === 'on' || raw === 'off' || raw === 'auto') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function writeOtaAutoCheckPref(pref: OtaAutoCheckPref): void {
  try {
    window.localStorage.setItem(OTA_AUTO_CHECK_PREF_KEY, pref);
  } catch {
    // ignore storage errors
  }
}

export function readIgnoredOtaReleases(): string[] {
  try {
    const raw = window.localStorage.getItem(OTA_IGNORED_RELEASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function ignoreOtaRelease(releaseId: string): string[] {
  const id = releaseId.trim();
  if (!id) return readIgnoredOtaReleases();
  const current = readIgnoredOtaReleases();
  if (current.includes(id)) return current;
  const next = [...current.slice(-19), id];
  try {
    window.localStorage.setItem(OTA_IGNORED_RELEASES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
