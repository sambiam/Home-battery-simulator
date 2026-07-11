import { describe, expect, it } from 'vitest';
import {
  autoDetectMapping,
  buildEntityPool,
  composeEntityKey,
  emptyMapping,
  mergeMappings,
  parseEntityKey,
  pruneMapping,
} from '../domain/entityMapping';
import type { EntityBatchInfo } from '../domain/schema';

function batch(overrides: Partial<EntityBatchInfo> & { batchId: string; entityIds: string[] }): EntityBatchInfo {
  return {
    label: overrides.batchId,
    isDefault: false,
    createdAt: '',
    stats: [],
    warnings: [],
    totalRows: 0,
    ...overrides,
  };
}

describe('composeEntityKey / parseEntityKey', () => {
  it('round-trips a batch id and entity id', () => {
    const key = composeEntityKey('batch_1', 'sensor.pv_power');
    expect(parseEntityKey(key)).toEqual({ batchId: 'batch_1', entityId: 'sensor.pv_power' });
  });

  it('returns null for a key with no separator (legacy/malformed)', () => {
    expect(parseEntityKey('sensor.pv_power')).toBeNull();
  });
});

describe('buildEntityPool', () => {
  it('emits one option per (batch, entity) pair, preserving cross-batch duplicates', () => {
    const batches = [
      batch({ batchId: 'a', entityIds: ['sensor.pv_power'] }),
      batch({ batchId: 'b', entityIds: ['sensor.pv_power'], isDefault: true, label: 'Default' }),
    ];
    const pool = buildEntityPool(batches);
    expect(pool).toHaveLength(2);
    expect(pool.map((o) => o.key)).toEqual([
      composeEntityKey('a', 'sensor.pv_power'),
      composeEntityKey('b', 'sensor.pv_power'),
    ]);
  });

  it('orders the preferred batch first', () => {
    const batches = [
      batch({ batchId: 'a', entityIds: ['sensor.x'] }),
      batch({ batchId: 'b', entityIds: ['sensor.y'] }),
    ];
    const pool = buildEntityPool(batches, 'b');
    expect(pool[0]!.batchId).toBe('b');
  });
});

describe('autoDetectMapping', () => {
  it('prefers an exact known-entity match over a pattern match', () => {
    const batches = [batch({ batchId: 'a', entityIds: ['sensor.pv_power', 'sensor.some_solar_power_thing'] })];
    const mapping = autoDetectMapping(buildEntityPool(batches));
    expect(parseEntityKey(mapping.assignments.solarKw!)).toEqual({ batchId: 'a', entityId: 'sensor.pv_power' });
  });

  it('picks the earliest pool entry (preferred batch) on ties', () => {
    const batches = [
      batch({ batchId: 'new', entityIds: ['sensor.house_consumption'] }),
      batch({ batchId: 'old', entityIds: ['sensor.house_consumption'] }),
    ];
    const mapping = autoDetectMapping(buildEntityPool(batches, 'new'));
    expect(parseEntityKey(mapping.assignments.houseLoadKw!)?.batchId).toBe('new');
  });

  it('leaves a field unassigned when nothing in the pool matches', () => {
    const batches = [batch({ batchId: 'a', entityIds: ['sensor.unrelated'] })];
    const mapping = autoDetectMapping(buildEntityPool(batches));
    expect(mapping.assignments.solarKw).toBeUndefined();
  });
});

describe('pruneMapping', () => {
  it('drops assignments whose batch is no longer in the pool', () => {
    const mapping = emptyMapping();
    mapping.assignments.solarKw = composeEntityKey('gone', 'sensor.pv_power');
    mapping.assignments.houseLoadKw = composeEntityKey('a', 'sensor.house_consumption');
    const pool = buildEntityPool([batch({ batchId: 'a', entityIds: ['sensor.house_consumption'] })]);
    const pruned = pruneMapping(mapping, pool);
    expect(pruned.assignments.solarKw).toBeUndefined();
    expect(pruned.assignments.houseLoadKw).toBe(composeEntityKey('a', 'sensor.house_consumption'));
  });
});

describe('mergeMappings', () => {
  it('returns the suggestion unchanged when there is no previous mapping', () => {
    const suggested = emptyMapping();
    suggested.assignments.solarKw = composeEntityKey('a', 'sensor.pv_power');
    expect(mergeMappings(suggested, undefined)).toBe(suggested);
  });

  it('lets previous per-field choices and conventions win, filling gaps from the suggestion', () => {
    const suggested = emptyMapping();
    suggested.assignments.solarKw = composeEntityKey('a', 'sensor.pv_power');
    suggested.assignments.houseLoadKw = composeEntityKey('a', 'sensor.house_consumption');

    const previous = emptyMapping();
    previous.assignments.houseLoadKw = composeEntityKey('b', 'sensor.my_load');
    previous.batteryPowerConvention = 'positive-discharge';

    const merged = mergeMappings(suggested, previous);
    expect(merged.assignments.solarKw).toBe(composeEntityKey('a', 'sensor.pv_power'));
    expect(merged.assignments.houseLoadKw).toBe(composeEntityKey('b', 'sensor.my_load'));
    expect(merged.batteryPowerConvention).toBe('positive-discharge');
  });
});
