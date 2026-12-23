import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entry } from '../core/fixtures.ts';
import { changesFrom, toRow } from '../core/rows.ts';
import type { Entry } from '../core/types.ts';
import { db } from './db.ts';
import { getBook, openBook, receive, save, saveAsPlanned, type Change } from './store.ts';

vi.stubGlobal('BroadcastChannel', undefined);

const make = (over: Partial<Entry>): Entry => ({ ...entry('2026-12-23', 100), id: 'e1', ...over });
const change = (rec: Entry): Change => ({ kind: 'entry', rec });
const inBook = (id: string) => getBook().entries.find((e) => e.id === id);
const onDisk = (id: string) => db.entry.get(id);

describe('rows on the server', () => {
  it('turns a record into a row and back', () => {
    const rec = make({ updatedAt: 1700, note: '拿鐵', foreign: { currency: 'JPY', amount: 500 } });
    const row = toRow('u1', 'entry', { ...rec, dirty: 1 });
    expect(row).toMatchObject({ user_id: 'u1', kind: 'entry', id: 'e1', updated_at: 1700, deleted: false });
    expect(row.data).not.toHaveProperty('dirty');
    expect(changesFrom([row])).toEqual([change(rec)]);
    expect(changesFrom([{ ...row, deleted: true }])[0].rec).toMatchObject({ id: 'e1', deleted: true });
  });
  it('leaves a kind it does not know alone', () => {
    expect(changesFrom([{ kind: 'later', id: 'x', data: {}, updated_at: 1, deleted: false }])).toEqual([]);
  });
});

describe('one record, two devices', () => {
  beforeEach(async () => {
    await db.entry.clear();
    await openBook();
  });

  it('takes a newer edit from the server and has nothing to send back', async () => {
    await save([change(make({ amount: 100 }))]).done;
    const mine = inBook('e1')!.updatedAt;
    await receive([change(make({ amount: 80, updatedAt: mine + 1 }))]);
    expect(inBook('e1')!.amount).toBe(80);
    expect(await onDisk('e1')).toMatchObject({ amount: 80, dirty: 0 });
  });

  it('keeps a newer edit made here, still to be sent', async () => {
    await save([change(make({ amount: 100 }))]).done;
    await receive([change(make({ amount: 80, updatedAt: 5 }))]);
    expect(inBook('e1')!.amount).toBe(100);
    expect(await onDisk('e1')).toMatchObject({ amount: 100, dirty: 1 });
  });

  it('lets any edit win over a bill the app recorded by itself', async () => {
    await saveAsPlanned([change(make({ amount: 22000 }))]);
    expect(await onDisk('e1')).toMatchObject({ dirty: 1 });
    await receive([change(make({ amount: 22500, updatedAt: 1_700_000_000_000 }))]);
    expect(inBook('e1')!.amount).toBe(22500);
  });

  it('settles on the server when both recorded it by themselves', async () => {
    await saveAsPlanned([change(make({ amount: 22000 }))]);
    await receive([change(make({ amount: 22100, updatedAt: 1 }))]);
    expect(inBook('e1')!.amount).toBe(22100);
    expect(await onDisk('e1')).toMatchObject({ amount: 22100, dirty: 0 });
  });

  it('sends an undo as an edit of its own', async () => {
    const { undo, done } = save([change(make({ amount: 100 }))]);
    await done;
    const before = inBook('e1')!.updatedAt;
    undo();
    expect(inBook('e1')).toMatchObject({ deleted: true });
    expect(inBook('e1')!.updatedAt).toBeGreaterThan(before);
  });
});
