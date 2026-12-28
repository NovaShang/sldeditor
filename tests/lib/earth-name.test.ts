import { expect, it } from 'vitest';
import { isEarthName } from '../../src/health/check';

it.each(['PE', 'PEN', 'PE bar', 'Earth bar', '接地排'])('%s is the earth', (name) => expect(isEarthName(name)).toBe(true));

it.each(['L1 L2 L3 N PE', 'L1/L2/L3/N/PE', '3P+N+PE', '3N PE', 'L N PE', 'ABC N PE', 'MDB'])('%s carries the supply', (name) =>
  expect(isEarthName(name)).toBe(false),
);
