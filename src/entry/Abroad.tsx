import { useState, type CSSProperties } from 'react';
import { charged, price, rateOf } from '../core/abroad.ts';
import { frontedIn, sum } from '../core/money.ts';
import type { Fronted, Payment } from '../core/types.ts';
import { money, MoneyInput } from '../ui/parts.tsx';
import { livePayments, PayPicker } from '../ui/pickers.tsx';

/** What was picked for 國外刷卡, next to an amount being typed. */
export interface Far {
  /** null: not picked, so it goes by what is likely. */
  abroad: boolean | null;
  /** The amount typed holds the fee already. */
  inside: boolean;
  /** The fee as typed. null: worked out from the card's rate. */
  fee: string | null;
  /** 公司補助, as typed. It is only shown for a bill that comes back, or where there is one. */
  covered: string;
}
export const NEAR: Far = { abroad: null, inside: false, fee: null, covered: '' };
/** An amount with what belongs to paying abroad. */
interface Cost { amount: number; fee?: number; covered?: number }

/** The amount to show in the field, and the picks, for something that was saved. With 幫別人墊 the field holds the whole sum. */
export const farFrom = (e: Cost & { fronted?: Fronted[] }): Far & { amount: string } =>
  ({ amount: e.amount || e.fronted?.length ? String(sum([price(e), frontedIn(e)])) : '', abroad: e.fee !== undefined, inside: false, fee: e.fee === undefined ? null : String(e.fee), covered: e.covered ? String(e.covered) : '' });

/** What it cost me, and the fee in it when there is one to speak of. `others`: how much of the sum typed was for someone else. */
export function costOf(typed: string, far: Far, payment: Payment | undefined, likely = false, others = 0): Cost {
  const given = far.fee === null ? undefined : money(far.fee), mine = sum([money(typed), -others]), covered = money(far.covered);
  if (payment?.type !== 'card' || !(far.abroad ?? likely) || (!rateOf(payment) && given === undefined)) return { amount: mine };
  return { ...charged(mine, rateOf(payment), far.inside, given, sum([covered, others])), ...(covered > 0 && { covered }) };
}

/** How it was paid, and for a card whether abroad: that adds the bank's fee, or marks how much of the amount it was. */
export function PayRow({ payments, value, far, cost, bill, onPay, onFar }: { payments: Payment[]; value: string | null; far: Far; cost: Cost; bill?: boolean; onPay: (id: string) => void; onFar: (more: Partial<Far>) => void }) {
  const payment = payments.find((p) => p.id === value), on = cost.fee !== undefined, ways = livePayments(payments).length;
  // Stays while it is being changed.
  const [covers] = useState(!!far.covered);
  return (
    <>
      <div className="pay-row" style={{ '--n': ways } as CSSProperties}>
        <PayPicker payments={payments} value={value} onChange={onPay} />
        {payment?.type === 'card' && (rateOf(payment) > 0 || on) && <button type="button" className="pill" aria-pressed={on} onClick={() => onFar({ abroad: !on, inside: false, fee: null })}>國外刷卡</button>}
      </div>
      {on && (
        <div className="abroad">
          <button type="button" className="pill" aria-pressed={far.inside} onClick={() => onFar({ inside: !far.inside, fee: null })}>金額已含手續費</button>
          <label className="abroad-fee"><span className="sub">手續費</span><MoneyInput label="國外交易手續費" placeholder="0" value={far.fee ?? String(cost.fee)} onChange={(fee) => onFar({ fee })} /></label>
        </div>
      )}
      {on && (bill || covers || !!far.covered) && <label className="line"><span>公司補助<span className="sub">不算自己花的，手續費會照算</span></span><MoneyInput label="公司補助" placeholder="沒有" value={far.covered} onChange={(covered) => onFar({ covered, fee: null })} /></label>}
    </>
  );
}
