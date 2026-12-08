// Decay scoring and periodic memory maintenance.
import { observeRuntimeWorkload } from '../../runtime/runtimeWorkloadDiagnostics';
import { type MemoryTier, type MemoryEntry } from './types';
import { loadMemories } from './query';
import { updateMemoryState } from './state';

async function performMemoryMaintenance() {
  const memories = await loadMemories();
  const now = Date.now();
  for (const memory of memories) {
    if (
      memory.type !== 'dynamic'
      || memory.pinned
      || memory.protected
      || memory.anchor
      || memory.importance >= 8
      || memory.domain === '边界'
      || memory.domain === '称呼'
      || memory.domain === '约定'
      || memory.activationCount <= 0
      || memory.lastActiveAt <= 0
    ) continue;
    const daysSince = Math.max(0, (now - memory.lastActiveAt) / 86400000);
    const score = calculateDecayScore(memory, now);
    let nextTier: MemoryTier = memory.tier;
    if (memory.tier === 'core' && daysSince > 180 && score < 0.5) nextTier = 'working';
    else if (memory.activationCount >= 8 || (memory.activationCount >= 4 && score >= 4)) nextTier = 'core';
    else if (memory.activationCount >= 2 || score >= 1.5) nextTier = 'working';
    else if (daysSince > 45 && score < 1) nextTier = 'peripheral';
    if (nextTier !== memory.tier) {
      await updateMemoryState(memory.id, { tier: nextTier });
    }
  }
  return { checked: memories.length, autoResolved: 0, archived: 0 };
}

export async function runMemoryMaintenance(diagnosticParentToken?: number) {
  return observeRuntimeWorkload(
    'memory.maintenance_actual',
    () => performMemoryMaintenance(),
    (value) => ({ memoryCount: value.checked }),
    { parentToken: diagnosticParentToken },
  );
}

export function calculateDecayScore(memory: MemoryEntry, now = Date.now()) {
  if (memory.pinned || memory.protected || memory.type === 'permanent') return 999;
  if (memory.type === 'feel') return 50;
  if (memory.activationCount <= 0 || memory.lastActiveAt <= 0) return 0;
  const daysSince = Math.max(0, (now - memory.lastActiveAt) / 86400000);
  const hours = daysSince * 24;
  const timeWeight = 1 + Math.exp(-hours / 36);
  const emotionWeight = 1 + memory.arousal * 0.8;
  const combinedWeight = daysSince <= 3 ? timeWeight * 0.7 + emotionWeight * 0.3 : emotionWeight * 0.7 + timeWeight * 0.3;
  const emotionalHalfLife = memory.arousal >= 0.7
    ? 0.032
    : memory.arousal < 0.3 && memory.importance <= 4 && memory.tier === 'peripheral'
      ? 0.075
      : 0.05;
  const baseScore = memory.importance * Math.max(1, memory.activationCount) ** 0.3 * Math.exp(-emotionalHalfLife * daysSince) * combinedWeight;
  const urgencyBoost = memory.arousal > 0.7 ? 1.5 : 1;
  return Number((baseScore * urgencyBoost).toFixed(4));
}
