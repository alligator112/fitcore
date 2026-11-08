import { afterEach, describe, expect, it } from 'vitest';
import { createWorld, type World } from '@/test/world';

describe('смена часового пояса', () => {
  let w: World;
  afterEach(async () => {
    await w?.db.delete();
  });

  it('в поездке день считается по новому поясу', async () => {
    w = await createWorld('2026-11-04');
    const U = await w.onboard({ timezone: 'UTC' });
    w.setDate('2026-11-04'); // 09:00 UTC
    await w.profile.syncTimezone(U, 'Pacific/Auckland'); // там уже вечер того же дня или следующий день
    expect((await w.db.users.get(U))!.timezone).toBe('Pacific/Auckland');
    await w.profile.syncTimezone(U, 'Asia/Tokyo');
    expect((await w.db.users.get(U))!.timezone).toBe('Asia/Tokyo');
  });

  it('если пояс не менялся, запись не обновляется', async () => {
    w = await createWorld('2026-11-04');
    const U = await w.onboard({ timezone: 'Asia/Tokyo' });
    const before = (await w.db.users.get(U))!.updatedAt;
    await w.profile.syncTimezone(U, 'Asia/Tokyo');
    expect((await w.db.users.get(U))!.updatedAt).toBe(before);
  });
});
