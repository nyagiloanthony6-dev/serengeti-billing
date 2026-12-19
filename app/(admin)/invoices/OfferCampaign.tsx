'use client';
import { useFormState } from 'react-dom';
import { applyOfferToAll } from '../../actions';
import { SubmitButton } from '@/components/SubmitButton';

export function OfferCampaign({ title, until, canSend, open }: { title: string; until: string; canSend: boolean; open: number }) {
  const [state, action] = useFormState(applyOfferToAll, {} as { ok?: string; error?: string });
  return (
    <details className="card mb-5 overflow-hidden" open={!!state.ok || !!state.error}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-gradient-to-r from-saffron-soft to-white px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-saffron-ink">Offer campaign</span>
          <span className="font-semibold">Add an {title.toLowerCase()} to all {open} unpaid invoices</span>
        </span>
        <span className="btn-secondary">Set up</span>
      </summary>
      <form action={action} className="grid gap-4 border-t border-line/70 p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="label" htmlFor="oc-title">Offer name<input id="oc-title" name="title" defaultValue={title} className="input" /></label>
          <label className="label" htmlFor="oc-months">Pay for
            <select id="oc-months" name="months" defaultValue="12" className="input">
              {[3, 6, 12, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
            </select>
          </label>
          <label className="label" htmlFor="oc-free">Months free
            <select id="oc-free" name="free" defaultValue="2" className="input">
              {[1, 2, 3, 4].map((m) => <option key={m} value={m}>{m} free</option>)}
            </select>
          </label>
          <label className="label" htmlFor="oc-until">Offer ends<input id="oc-until" name="until" type="date" defaultValue={until} className="input" /></label>
        </div>
        <p className="text-sm text-muted">Each invoice gets its own price from its monthly fee. With 12 months and 2 free, a 55,000 a month client is offered <span className="num font-semibold text-ink">550,000</span> for the year instead of 660,000.</p>
        <div className="grid gap-2 text-sm">
          <label className="inline-flex items-center gap-2 font-medium"><input type="checkbox" name="free_setup" value="1" defaultChecked className="accent-indigo" /> Setup fee is free</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" name="replace" value="1" className="accent-indigo" /> Replace offers already on invoices</label>
          {canSend && <label className="inline-flex items-center gap-2"><input type="checkbox" name="send" value="1" className="accent-indigo" /> Send the offer to each client now by SMS / email</label>}
        </div>
        {state.error && <p role="alert" className="text-sm font-medium text-coral-ink">{state.error}</p>}
        {state.ok && <p role="status" className="rounded-xl bg-teal-soft px-3 py-2 text-sm font-medium text-teal-ink">{state.ok}</p>}
        <div><SubmitButton pendingText="Adding…">Add offer to unpaid invoices</SubmitButton></div>
      </form>
    </details>
  );
}
