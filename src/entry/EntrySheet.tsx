import { useDesk } from '../ui/hooks.ts';
import { Sheet } from '../ui/parts.tsx';
import { EntryForm } from './EntryForm.tsx';
import { closeEntry, useOpened } from './sheet.ts';

export function EntrySheet() {
  const o = useOpened(), desk = useDesk();
  const title = o?.is === 'edit' ? '改這一筆' : o?.is === 'due' ? '要記這筆嗎？' : '記一筆';
  return (
    <Sheet open={!!o} onClose={closeEntry} title={title}>
      {o && (
        <EntryForm
          key={o.is === 'edit' ? o.entry.id : o.is === 'due' ? `${o.due.item.id} ${o.due.date}` : 'new'} keypad={!desk} onDone={closeEntry}
          {...(o.is === 'edit' ? { entry: o.entry } : o.is === 'due' ? { due: o.due } : { date: o.date })}
        />
      )}
    </Sheet>
  );
}
