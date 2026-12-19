'use client';
import { useState } from 'react';
import { saveOffer } from '../../../actions';
import { SubmitButton } from '@/components/SubmitButton';
import { suggestedOffer } from '@/lib/offer';

const tzs = (n: number) => 'TSh ' + Math.round(n).toLocaleString('en-US');

export function OfferForm({ invoiceId, monthly, until, title, initial }: { invoiceId: string; monthly: number; until: string; title: string; initial?: { months: number; amount: number; until: string | null; title?: string | null; freeSetup?: boolean } }) {
  const [months, setMonths] = useState(initial?.months ?? 12);
  const [amount, setAmount] = useState(String(initial?.amount ?? suggestedOffer(monthly, 12)));
  const standard = monthly * months;
  const price = Number(amount.replace(/[^\d.]/g, '')) || 0;
  const saving = standard - price;
  const bad = price <= 0 || price >= standard;

  return (
    <form action={saveOffer} className="grid gap-3">
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <div className="grid grid-cols-2 gap-3">
        <label className="label" htmlFor="of-months">Months
          <select id="of-months" name="months" value={months} className="input"
            onChange={(e) => { const m = Number(e.target.value); setMonths(m); setAmount(String(suggestedOffer(monthly, m))); }}>
            {[3, 6, 12, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
          </select>
        </label>
        <label className="label" htmlFor="of-amount">Offer price (TSh)
          <input id="of-amount" name="amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className="input num" />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="label" htmlFor="of-title">Offer name
          <input id="of-title" name="title" defaultValue={initial?.title ?? title} className="input" placeholder="End-of-year offer" />
        </label>
        <label className="label" htmlFor="of-until">Offer ends
          <input id="of-until" name="until" type="date" defaultValue={initial?.until ?? until} className="input" />
        </label>
      </div>
      <label className="inline-flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="free_setup" value="1" defaultChecked={initial?.freeSetup ?? true} className="accent-indigo" /> Setup fee is free
      </label>
      <p className={`rounded-xl px-3 py-2.5 text-sm ${bad ? 'bg-coral-soft text-coral-ink' : 'bg-teal-soft text-teal-ink'}`}>
        {bad
          ? `The price must be below the normal ${tzs(standard)}.`
          : <>Normal price {months} × {tzs(monthly)} = <span className="num">{tzs(standard)}</span>. Client saves <span className="num font-semibold">{tzs(saving)}</span> ({Math.round((saving / standard) * 100)}%).</>}
      </p>
      <div><SubmitButton pendingText="Saving…">{initial ? 'Update offer' : 'Add offer to invoice'}</SubmitButton></div>
    </form>
  );
}
