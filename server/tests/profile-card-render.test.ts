import { createCanvas, loadImage } from '@napi-rs/canvas';
import { expect, it } from 'vitest';
import { profileCardData, type ProfileCardData } from 'shared/figures';
import { renderProfileCard } from '../src/seo/renderProfileCard.js';

async function draw(card: ProfileCardData) {
  const bytes = await renderProfileCard(card);
  expect(bytes.readUInt16BE()).toBe(0xffd8);
  const image = await loadImage(bytes);
  expect([image.width, image.height]).toEqual([1200, 630]);
  const ctx = createCanvas(image.width, image.height).getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx;
}

it('draws all three earned pieces in display order, with the same stats when rearranged', async () => {
  const levels = [3, 12, 6].map((id) => ({ id, grade: 1 }));
  const first = await draw(profileCardData('rook', 58, 8, levels, [3, 12, 6], false));
  const next = await draw(profileCardData('rook', 58, 8, levels, [6, 3, 12], false));
  // Compare decoded regions, without a platform-specific snapshot of text rendering.
  const changed = (x: number) => {
    const a = first.getImageData(x, 280, 110, 220).data;
    const b = next.getImageData(x, 280, 110, 220).data;
    return a.filter((v, i) => Math.abs(v - b[i]) > 25).length;
  };
  expect(changed(80)).toBe(0);
  for (const x of [600, 810, 1020]) expect(changed(x)).toBeGreaterThan(2000);
});

it('can render a long username and an empty collection without relying on system fonts', async () => {
  await draw(profileCardData('M'.repeat(30), 0, 0, [], [], true));
});
