import type { CSSProperties } from 'react';
import { charged, price, rateOf } from '../core/abroad.ts';
import type { Payment } from '../core/types.ts';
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
}
export const NEAR: Far = { abroad: null, inside: false, fee: null };

/** The amount to show in the field, and the picks, for something that was saved. */
export const farFrom = (e: { amount: number; fee?: number }): Far & { amount: string } =>
  ({ amount: e.amount ? String(price(e)) : '', abroad: e.fee !== undefined, inside: false, fee: e.fee === undefined ? null : String(e.fee) });

/** The whole sum, and the fee in it when there is one to speak of. */
export function costOf(typed: string, far: Far, payment: Payment | undefined, likely = false): { amount: number; fee?: number } {
  const given = far.fee === null ? undefined : money(far.fee);
  if (payment?.type !== 'card' || !(far.abroad ?? likely) || (!rateOf(payment) && given === undefined)) return { amount: money(typed) };
  return charged(money(typed), rateOf(payment), far.inside, given);
}

/** How it was paid, and for a card whether abroad: that adds the bank's fee, or marks how much of the amount it was. */
export function PayRow({ payments, value, far, cost, onPay, onFar }: { payments: Payment[]; value: string | null; far: Far; cost: { amount: number; fee?: number }; onPay: (id: string) => void; onFar: (more: Partial<Far>) => void }) {
  const payment = payments.find((p) => p.id === value), on = cost.fee !== undefined, ways = livePayments(payments).length;
  return (
    <>
      <div className="pay-row" style={{ '--n': ways } as CSSProperties}>
        <PayPicker payments={payments} value={value} onChange={onPay} />
        {payment?.type === 'card' && (rateOf(payment) > 0 || on) && <button type="button" className="pill" aria-pressed={on} onClick={() => onFar({ ...NEAR, abroad: !on })}>國外刷卡</button>}
      </div>
      {on && (
        <div className="abroad">
          <button type="button" className="pill" aria-pressed={far.inside} onClick={() => onFar({ inside: !far.inside, fee: null })}>金額已含手續費</button>
          <label className="abroad-fee"><span className="sub">手續費</span><MoneyInput label="國外交易手續費" placeholder="0" value={far.fee ?? String(cost.fee)} onChange={(fee) => onFar({ fee })} /></label>
        </div>
      )}
    </>
  );
}
