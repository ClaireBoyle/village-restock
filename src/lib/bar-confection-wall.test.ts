import { describe, expect, it } from 'vitest';
import { barConfectionWall } from './bar-confection-wall';
import type { PlacementView } from './restock-logic';

const row = (productName: string, heading: string | null = null) => ({ placementId: productName, productName, heading } as unknown as PlacementView);

describe('Gold Class Bar confection wall', () => {
  it('Thins go in the confection drawer with the chips, after the Pringles', () => {
    const out = barConfectionWall([row('Peanut M&Ms', 'Chocolate'), row('Twisties', 'chips'), row('Pringles Original'), row('Thins Original'), row('Thins Light & Tangy'), row('Fairy Floss')]);
    expect(out.map((r) => r.productName)).toEqual(['Peanut M&Ms', 'Twisties', 'Pringles Original', 'Thins Original', 'Thins Light & Tangy', 'Fairy Floss']);
    expect(out.find((r) => r.productName === 'Twisties')?.heading).toBe('Confection drawer');
    expect(out.filter((r) => r.heading === 'Other confection')).toEqual([]);
  });
  it('Thins stay in the drawer even without a chips heading', () => {
    const out = barConfectionWall([row('Thins Original'), row('Mars Bar')]);
    expect(out.map((r) => [r.productName, r.heading])).toEqual([['Thins Original', 'Confection drawer'], ['Mars Bar', null]]);
  });
});
