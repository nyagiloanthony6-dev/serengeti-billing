import type { Invoice, InvoiceItem } from './types';
import { fmtDate, tzs } from './format';

export type OfferInvoice = Invoice & {
  offer_months?: number | null; offer_amount?: number | null; offer_monthly?: number | null;
  offer_until?: string | null; offer_accepted_at?: string | null;
};

/** The normal monthly charge on an invoice: the sum of its monthly-subscription lines, before VAT. */
export const monthlyCharge = (items: Pick<InvoiceItem, 'kind' | 'quantity' | 'unit_price'>[]) =>
  items.filter((i) => i.kind === 'monthly').reduce((a, i) => a + Number(i.quantity) * Number(i.unit_price), 0);

/** Suggested price: the months minus two free (12 months -> pay 10). Rounded down to 5,000. */
export const suggestedOffer = (monthly: number, months: number) => {
  const free = months >= 12 ? 2 : months >= 6 ? 1 : 0;
  return Math.floor((monthly * (months - free)) / 5000) * 5000;
};

export function offerFigures(inv: OfferInvoice) {
  const months = Number(inv.offer_months || 0);
  const price = Number(inv.offer_amount || 0);
  const monthly = Number(inv.offer_monthly || 0);
  if (!months || !price || !monthly) return null;
  const vat = 1 + Number(inv.vat_rate || 0) / 100;
  const standard = monthly * months;
  const saving = standard - price;
  // What the client pays today if they take the offer: the invoice total with the month swapped for the offer.
  const payNow = Math.round((Number(inv.total) + (price - monthly) * vat) * 100) / 100;
  return { months, price, monthly, standard, saving, pct: Math.round((saving / standard) * 100), payNow: payNow - Number(inv.amount_paid || 0), vat };
}

/** Is the offer still open to the client today? */
export function offerOpen(inv: OfferInvoice, today: string) {
  return !!offerFigures(inv) && !inv.offer_accepted_at && ['draft', 'sent', 'partially_paid'].includes(inv.status) && (!inv.offer_until || inv.offer_until >= today);
}

/** One or two lines for SMS, WhatsApp and email. */
export function offerMessage(inv: OfferInvoice, today: string): string | null {
  const f = offerFigures(inv);
  if (!f || !offerOpen(inv, today)) return null;
  const extra = Math.abs(f.payNow - f.price * f.vat) > 1 ? ` Total to pay now with the other items: ${tzs(f.payNow)}.` : '';
  return `OFFER: ${f.months} months for ${tzs(f.price)} instead of ${f.months} x ${tzs(f.monthly)} = ${tzs(f.standard)}. You save ${tzs(f.saving)}.${extra}${inv.offer_until ? ` Valid until ${fmtDate(inv.offer_until)}.` : ''}`;
}
