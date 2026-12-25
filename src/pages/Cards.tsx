import { useState } from 'react';
import { onCard } from '../core/abroad.ts';
import { statement, statementDays } from '../core/analyse.ts';
import { addMonths, dayOf, monthOf, today } from '../core/dates.ts';
import { frontedIn, paidOut, sum } from '../core/money.ts';
import type { Entry } from '../core/types.ts';
import { save, useBook, type Change } from '../data/store.ts';
import { frontedLine, nameOf } from '../entry/EntryRow.tsx';
import { openEntry } from '../entry/sheet.ts';
import { Icon } from '../ui/Icons.tsx';
import { dayName, monthLong, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { cx, LinkRow, Panel, Roll, Seg, TopBar } from '../ui/parts.tsx';
import { livePayments, payChoices } from '../ui/pickers.tsx';

/** 對帳單: tick off what the card's statement lists, and what is left over is wrong or missing. */
export function Cards() {
  const book = useBook(), now = useToday();
  const cards = livePayments(book.payments).filter((p) => p.type === 'card');
  const [picked, setPicked] = useState<string | null>(null);
  const card = cards.find((c) => c.id === picked) ?? cards[0], day = card?.statementDay;
  // The newest statement that has closed.
  const [m, setM] = useState(() => (day && dayOf(now) < day ? addMonths(monthOf(now), -1) : monthOf(now)));
  if (!card || !day) {
    return (
      <>
        <TopBar title="對信用卡帳單" />
        <div className="page-cols"><Panel><p className="explain">{card ? `填上${card.name}的結帳日，就能照帳單的期間一筆一筆對。` : '先加一張信用卡。'}</p><LinkRow href="/settings/payments" name="去填結帳日" /></Panel></div>
      </>
    );
  }
  const s = statement(book, card.id, m, day), [from, to] = statementDays(m, day);
  const left = s.list.filter((e) => !e.reconciledOn), fees = sum(s.list.map((e) => e.fee ?? 0)), covered = sum(s.list.map((e) => e.covered ?? 0)), fronted = sum(s.list.map(frontedIn));
  const parts = [fees > 0 && `國外交易手續費 ${yuan(fees)} 元`, covered > 0 && `公司補助 ${yuan(covered)} 元`, fronted > 0 && `幫別人墊 ${yuan(fronted)} 元`].filter(Boolean);
  const tick = (es: Entry[], on: boolean) => save(es.map((e) => { const { reconciledOn: _, ...rest } = e; return { kind: 'entry', rec: on ? { ...rest, reconciledOn: today() } : rest } as Change; }));
  const lost = book.entries.filter((e) => !e.deleted && e.kind === 'expense' && !e.paymentId && e.date >= from && e.date <= to).length;
  return (
    <>
      <TopBar title="對信用卡帳單" />
      <div className="page-cols">
        <div className="hero">
          {cards.length > 1 && <Seg label="哪張卡" options={payChoices(book.payments, 'card').map(({ icon: _, ...o }) => o)} value={card.id} onChange={setPicked} />}
          <div className="month-turn">
            <button type="button" className="round" aria-label="上一期" onClick={() => setM(addMonths(m, -1))}><Icon name="back" size={18} width={1.6} /></button>
            <span>{monthLong(m, now)}帳單<span className="sub">{dayName(from)}到 {dayName(to)}</span></span>
            <button type="button" className="round" aria-label="下一期" onClick={() => setM(addMonths(m, 1))}><Icon name="next" size={18} width={1.6} /></button>
          </div>
          <div><span className="hero-label">{left.length ? `還有 ${left.length} 筆沒對，記到的總共` : '都對好了，總共'}</span><Roll exact className="hero-num mid" value={s.total} />{parts.length > 0 && <span className="sub">其中{parts.join('，')}</span>}</div>
        </div>
        <Panel title="記到的" note={`已對 ${yuan(s.ticked)}`}>
          {s.list.map((e) => (
            <div key={e.id} className={cx('row', 'tickable', e.reconciledOn && 'ticked')}>
              <button type="button" className="round soft" role="checkbox" aria-checked={!!e.reconciledOn} aria-label={`${e.note} 對過了`} onClick={() => tick([e], !e.reconciledOn)}>{e.reconciledOn && <Icon name="check" size={18} width={2} />}</button>
              <button type="button" className="row-main" onClick={() => openEntry({ is: 'edit', entry: e })}><span>{nameOf(e, book.categories.find((c) => c.id === e.categoryId))}</span><span className="sub">{dayName(e.date)}{!!e.fee && `，${yuan(onCard(e))} 加手續費 ${yuan(e.fee)}`}</span>{(!!e.covered || !!e.fronted?.length) && <span className="sub">{[e.covered && `公司補助 ${yuan(e.covered)}`, frontedLine(e), `自己花 ${yuan(e.amount)}`].filter(Boolean).join('，')}</span>}</button>
              <span className="row-value">{yuan(paidOut(e))}</span>
            </div>
          ))}
          {s.instalments.map((i) => <div key={i.id} className="row"><span className="chip"><Icon name="repeat" size={18} /></span><span className="row-main"><span>{i.name}</span><span className="sub">這個月的分期</span></span><span className="row-value">{yuan(i.amount)}</span></div>)}
          {!s.list.length && !s.instalments.length && <p className="none">這一期沒有記到刷卡</p>}
          {left.length > 1 && <button type="button" className="add-row" onClick={() => tick(left, true)}><Icon name="check" size={18} width={1.6} />剩下的都對</button>}
        </Panel>
        {lost > 0 && <p className="sub explain">這段期間還有 {yuan(lost)} 筆沒記支付方式，不在這裡面。</p>}
      </div>
    </>
  );
}
