import { GroupMember, LabConfig, OfficialTwistId } from './types';

export const ALL_OFFICIAL_TWISTS: OfficialTwistId[] = [
  'fuel_charging',
  'one_way',
  'rush_hour',
  'fog',
  'toll_budget',
  'teleport_tunnels',
  'wind_drift',
  'rival_steals',
];

/**
 * Deterministic 32-bit FNV-1a string hash for group CMS IDs and config fingerprinting.
 */
export function hashStringToSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 37042 : h;
}

/**
 * Combines all group members' CMS IDs deterministically (sorted for order invariance).
 */
export function groupSeed(members: GroupMember[]): number {
  const cmsJoined = members
    .map((m) => m.cmsId.trim())
    .filter(Boolean)
    .sort()
    .join('-');
  return hashStringToSeed(cmsJoined || 'CS370-DEFAULT');
}

/**
 * Deterministically assigns 2 of the 8 official twists from the group's CMS IDs
 * (mirroring oel_instance.py Section 3.2).
 */
export function assignTwistsFromCms(members: GroupMember[]): [OfficialTwistId, OfficialTwistId] {
  const seed = groupSeed(members);
  const rng = createRng(seed ^ 0x9e3779b9);
  const pool = [...ALL_OFFICIAL_TWISTS];
  const i1 = Math.floor(rng() * pool.length);
  const first = pool.splice(i1, 1)[0];
  const i2 = Math.floor(rng() * pool.length);
  const second = pool[i2];
  return [first, second];
}

/**
 * Deterministic mulberry32 PRNG returning values in [0, 1).
 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatMembersStamp(members: GroupMember[]): string {
  const valid = members.filter((m) => m.name.trim() || m.cmsId.trim());
  if (valid.length === 0) return 'Author 1 (000001), Author 2 (000002)';
  return valid
    .map((m) => `${m.name.trim() || 'Student'} (${m.cmsId.trim() || 'CMS'})`)
    .join(', ');
}

export function configFingerprint(config: LabConfig): string {
  const key = [
    groupSeed(config.members),
    `${config.rows}x${config.cols}`,
    `S${config.numStops}`,
    config.returnToDepot ? 'R1' : 'R0',
    config.assignedTwists.join('+'),
    config.enableThirdTwist ? config.thirdTwist : 'N3',
  ].join('|');
  return hashStringToSeed(key).toString(16).slice(0, 6).toUpperCase();
}

/**
 * Official CS-370 OEL stamp() helper (Section 3.5):
 * Every table, plot, console output, and report figure MUST include the full name and CMS ID
 * of every group member.
 */
export function stamp(config: LabConfig, tag: string, seedOverride?: number): string {
  const seed = seedOverride ?? groupSeed(config.members);
  const roster = formatMembersStamp(config.members);
  const fp = configFingerprint(config);
  return `CS-370 OEL | ${roster} | Seed ${seed} | CFG-${fp} | ${tag}`;
}
