/**
 * Versioning helpers shared by every versioned entity (tariffs, strategies,
 * datasets).
 *
 * Model:
 * - `id` identifies the logical entity; `version` identifies one immutable
 *   snapshot of it.
 * - A version becomes `locked` the moment a completed simulation records it.
 * - `prepareEdit` implements copy-on-write: editing a locked version yields a
 *   brand-new version row; editing an unlocked draft mutates in place.
 */
import type { VersionMeta } from './schema';
import { newId } from './units';

export function createVersionMeta(name: string, notes = ''): VersionMeta {
  return {
    id: newId(),
    version: 1,
    name,
    notes,
    createdAt: new Date().toISOString(),
    locked: false,
  };
}

/**
 * Produce the entity to persist after an edit. Locked versions are immutable,
 * so edits to them become a new version (with optional change notes);
 * unlocked drafts are updated in place.
 */
export function prepareEdit<T extends VersionMeta>(
  current: T,
  edits: Partial<Omit<T, 'id' | 'version' | 'createdAt' | 'locked'>>,
  changeNotes?: string,
): { entity: T; isNewVersion: boolean } {
  if (!current.locked) {
    return {
      entity: { ...current, ...edits, notes: changeNotes ?? current.notes },
      isNewVersion: false,
    };
  }
  return {
    entity: {
      ...current,
      ...edits,
      version: current.version + 1,
      createdAt: new Date().toISOString(),
      locked: false,
      notes: changeNotes ?? '',
    },
    isNewVersion: true,
  };
}

/** Duplicate an entity as a brand-new logical entity (version 1). */
export function duplicateEntity<T extends VersionMeta>(source: T, newName?: string): T {
  return {
    ...source,
    id: newId(),
    version: 1,
    name: newName ?? `${source.name} (copy)`,
    notes: `Duplicated from "${source.name}" v${source.version}`,
    createdAt: new Date().toISOString(),
    locked: false,
  };
}
