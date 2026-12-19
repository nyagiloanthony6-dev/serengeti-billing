'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { addDays, addMonths, fmtDate, todayTZ } from '@/lib/format';
import { monthlyCharge, offerFigures, offerOpen, offerTitle, setupCharge, type OfferInvoice } from '@/lib/offer';
import { runMonthlyBilling, runReminders } from '@/lib/billing';
import { notifyClient } from '@/lib/notify';
import type { Client, Invoice, Settings } from '@/lib/types';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const num = (f: FormData, k: string) => {
  const v = Number(String(f.get(k) ?? '').replace(/,/g, ''));
  return Number.isFinite(v) ? v : 0;
};

async function db() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  return supabase;
}

// ---------- Auth ----------
export async function signIn(_: unknown, form: FormData) {
  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: str(form, 'email'), password: str(form, 'password') });
  if (error) return { error: 'Email or password is wrong. Check them and try again.' };
  redirect('/');
}

export async function signOut() {
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

// ---------- Clients ----------
export async function saveClient(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const row = {
    name: str(form, 'name'),
    contact_person: str(form, 'contact_person'),
    phone: str(form, 'phone'),
    email: str(form, 'email'),
    tin: str(form, 'tin'),
    address: str(form, 'address'),
    notes: str(form, 'notes'),
  };
  if (!row.name) throw new Error('Client name is required');
  if (id) {
    const { error } = await supabase.from('clients').update(row).eq('id', id);
    if (error) throw new Error(error.message);
    revalidatePath(`/clients/${id}`);
  } else {
    const { data, error } = await supabase.from('clients').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    redirect(`/clients/${data.id}`);
  }
  revalidatePath('/clients');
}

// ---------- Subscriptions ----------
export async function addSubscription(form: FormData) {
  const supabase = await db();
  const client_id = str(form, 'client_id');
  const row = {
    client_id,
    product_id: str(form, 'product_id'),
    setup_fee: num(form, 'setup_fee'),
    training_fee: num(form, 'training_fee'),
    monthly_fee: num(form, 'monthly_fee'),
    billing_day: Math.min(28, Math.max(1, num(form, 'billing_day') || 1)),
    start_date: str(form, 'start_date') || todayTZ(),
    notes: str(form, 'notes'),
  };
  const { error } = await supabase.from('subscriptions').insert(row);
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${client_id}`);
}

export async function setSubscriptionStatus(form: FormData) {
  const supabase = await db();
  const { error } = await supabase.from('subscriptions').update({ status: str(form, 'status') }).eq('id', str(form, 'id'));
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${str(form, 'client_id')}`);
}

export async function updateSubscriptionFee(form: FormData) {
  const supabase = await db();
  const { error } = await supabase
    .from('subscriptions')
    .update({ monthly_fee: num(form, 'monthly_fee'), billing_day: Math.min(28, Math.max(1, num(form, 'billing_day') || 1)) })
    .eq('id', str(form, 'id'));
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${str(form, 'client_id')}`);
}

// Bills setup + training for one subscription right away.
export async function invoiceSetupNow(form: FormData) {
  const supabase = await db();
  const subId = str(form, 'id');
  const { data: sub, error } = await supabase.from('subscriptions').select('*, products(*)').eq('id', subId).single();
  if (error || !sub) throw new Error(error?.message ?? 'Subscription not found');
  const { data: s } = await supabase.from('settings').select('*').eq('id', 1).single();
  const today = todayTZ();
  const { data: number, error: ne } = await supabase.rpc('next_invoice_number');
  if (ne) throw new Error(ne.message);
  const { data: inv, error: ie } = await supabase
    .from('invoices')
    .insert({ number, client_id: sub.client_id, issue_date: today, due_date: addDays(today, s?.default_due_days ?? 7), status: 'sent', vat_rate: s?.vat_rate ?? 0 })
    .select('id')
    .single();
  if (ie || !inv) throw new Error(ie?.message);
  const name = sub.products?.name ?? 'Product';
  const items = [];
  if (Number(sub.setup_fee) > 0) items.push({ invoice_id: inv.id, subscription_id: sub.id, kind: 'setup', description: `${name} · setup fee`, quantity: 1, unit_price: sub.setup_fee, sort: 0 });
  if (Number(sub.training_fee) > 0) items.push({ invoice_id: inv.id, subscription_id: sub.id, kind: 'training', description: `${name} · training`, quantity: 1, unit_price: sub.training_fee, sort: 1 });
  if (items.length) await supabase.from('invoice_items').insert(items);
  await supabase.from('subscriptions').update({ setup_invoiced: true }).eq('id', sub.id);
  redirect(`/invoices/${inv.id}`);
}

// ---------- Invoices ----------
type ItemInput = { description: string; quantity: number; unit_price: number; kind?: string };

export async function createInvoice(form: FormData) {
  const supabase = await db();
  const items = JSON.parse(str(form, 'items') || '[]') as ItemInput[];
  const clean = items.filter((i) => i.description.trim() && Number(i.quantity) > 0);
  if (!str(form, 'client_id')) throw new Error('Choose a client');
  if (!clean.length) throw new Error('Add at least one line');
  const { data: number, error: ne } = await supabase.rpc('next_invoice_number');
  if (ne) throw new Error(ne.message);
  const today = todayTZ();
  const { data: inv, error } = await supabase
    .from('invoices')
    .insert({
      number,
      client_id: str(form, 'client_id'),
      issue_date: str(form, 'issue_date') || today,
      due_date: str(form, 'due_date') || addDays(today, 7),
      vat_rate: num(form, 'vat_rate'),
      notes: str(form, 'notes'),
      status: str(form, 'intent') === 'draft' ? 'draft' : 'sent',
    })
    .select('id')
    .single();
  if (error || !inv) throw new Error(error?.message);
  const { error: itemErr } = await supabase.from('invoice_items').insert(
    clean.map((i, idx) => ({
      invoice_id: inv.id,
      description: i.description.trim(),
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      kind: ['setup', 'training', 'monthly'].includes(i.kind ?? '') ? i.kind : 'other',
      sort: idx,
    }))
  );
  if (itemErr) throw new Error(itemErr.message);
  redirect(`/invoices/${inv.id}`);
}

/** Change an invoice that is not fully paid yet: dates, VAT, notes and lines. */
export async function updateInvoice(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const items = JSON.parse(str(form, 'items') || '[]') as (ItemInput & { subscription_id?: string | null })[];
  const clean = items.filter((i) => i.description.trim() && Number(i.quantity) > 0);
  if (!clean.length) throw new Error('Add at least one line');
  const { data: inv } = await supabase.from('invoices').select('status').eq('id', id).single();
  if (!inv) throw new Error('Invoice not found');
  if (!['draft', 'sent', 'partially_paid'].includes(inv.status)) throw new Error('Paid or void invoices cannot be edited');

  const today = todayTZ();
  const status = inv.status === 'draft' && str(form, 'intent') === 'send' ? 'sent' : inv.status;
  const { error } = await supabase.from('invoices').update({
    issue_date: str(form, 'issue_date') || today,
    due_date: str(form, 'due_date') || addDays(today, 7),
    vat_rate: num(form, 'vat_rate'),
    notes: str(form, 'notes'),
    status,
  }).eq('id', id);
  if (error) throw new Error(error.message);

  const { error: delErr } = await supabase.from('invoice_items').delete().eq('invoice_id', id);
  if (delErr) throw new Error(delErr.message);
  const { error: itemErr } = await supabase.from('invoice_items').insert(
    clean.map((i, idx) => ({
      invoice_id: id,
      subscription_id: i.subscription_id || null,
      description: i.description.trim(),
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      kind: ['setup', 'training', 'monthly'].includes(i.kind ?? '') ? i.kind : 'other',
      sort: idx,
    }))
  );
  if (itemErr) throw new Error(itemErr.message);
  await supabase.rpc('recalc_invoice', { p_invoice: id });
  const monthly = monthlyCharge(clean.map((i) => ({ kind: i.kind ?? 'other', quantity: Number(i.quantity), unit_price: Number(i.unit_price) })) as any);
  const setupNow = clean.filter((i) => i.kind === 'setup').reduce((a, i) => a + Number(i.quantity) * Number(i.unit_price), 0);
  await updateInvoiceRow(supabase, id, { offer_monthly: monthly || null, offer_setup: setupNow }, (q) => q.is('offer_accepted_at', null).not('offer_months', 'is', null));
  revalidatePath(`/invoices/${id}`);
  revalidatePath('/invoices');
  revalidatePath('/');
  redirect(`/invoices/${id}`);
}

export async function setInvoiceStatus(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const status = str(form, 'status');
  if (!['sent', 'void'].includes(status)) throw new Error('Unsupported status');
  const { error } = await supabase.from('invoices').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
  if (status === 'sent') await supabase.rpc('recalc_invoice', { p_invoice: id });
  revalidatePath(`/invoices/${id}`);
  revalidatePath('/invoices');
}

export async function deleteDraft(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const { error } = await supabase.from('invoices').delete().eq('id', id).eq('status', 'draft');
  if (error) throw new Error(error.message);
  redirect('/invoices');
}

export async function recordPayment(form: FormData) {
  const supabase = await db();
  const invoice_id = str(form, 'invoice_id');
  const amount = num(form, 'amount');
  if (amount <= 0) throw new Error('Enter an amount above zero');
  // A payment that covers the pay-now offer (and is more than the plain balance) means the client took it.
  const { data: inv } = await supabase.from('invoices').select('*').eq('id', invoice_id).single();
  if (inv && (str(form, 'take_offer') === '1' || (offerOpen(inv as OfferInvoice, todayTZ()) && amount > Number(inv.total) - Number(inv.amount_paid) + 1 && amount >= (offerFigures(inv as OfferInvoice)?.payNow ?? Infinity) - 1))) {
    await takeOffer(supabase, invoice_id);
  }
  const { error } = await supabase.from('payments').insert({
    invoice_id,
    amount,
    method: str(form, 'method') || 'mobile_money',
    reference: str(form, 'reference'),
    paid_at: str(form, 'paid_at') || todayTZ(),
    notes: str(form, 'notes'),
  });
  if (error) throw new Error(error.message);
  revalidatePath(`/invoices/${invoice_id}`);
  revalidatePath('/');
}

export async function deletePayment(form: FormData) {
  const supabase = await db();
  const { error } = await supabase.from('payments').delete().eq('id', str(form, 'id'));
  if (error) throw new Error(error.message);
  revalidatePath(`/invoices/${str(form, 'invoice_id')}`);
}

export async function sendInvoiceReminder(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const { data: inv } = await supabase.from('invoices').select('*, clients(*)').eq('id', id).single();
  const { data: s } = await supabase.from('settings').select('*').eq('id', 1).single();
  if (!inv || !s) throw new Error('Invoice not found');
  const kind = inv.amount_paid > 0 || inv.last_reminder_at ? 'reminder' : 'new';
  const sent = await notifyClient(supabase, kind, inv as Invoice, inv.clients as Client, s as Settings);
  revalidatePath(`/invoices/${id}`);
  redirect(`/invoices/${id}?sent=${encodeURIComponent(sent.join(',') || 'none')}`);
}

// ---------- Products ----------
export async function saveProduct(form: FormData) {
  const supabase = await db();
  const id = str(form, 'id');
  const row = {
    name: str(form, 'name'),
    code: str(form, 'code').toUpperCase(),
    description: str(form, 'description'),
    setup_fee: num(form, 'setup_fee'),
    training_fee: num(form, 'training_fee'),
    monthly_fee: num(form, 'monthly_fee'),
    active: form.get('active') === 'on',
  };
  const { error } = id
    ? await supabase.from('products').update(row).eq('id', id)
    : await supabase.from('products').insert({ ...row, active: true });
  if (error) throw new Error(error.message);
  revalidatePath('/products');
}

// ---------- Settings ----------
export async function saveSettings(form: FormData) {
  const supabase = await db();
  const fields = ['company_name', 'brand_name', 'address', 'phone', 'email', 'tin', 'vrn', 'bank_name', 'bank_account_name', 'bank_account_number', 'bank_branch', 'bank_swift', 'mobile_money', 'invoice_prefix', 'invoice_footer'];
  const row: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f, str(form, f)]));
  row.default_due_days = Math.max(0, num(form, 'default_due_days'));
  row.vat_rate = Math.max(0, num(form, 'vat_rate'));
  row.updated_at = new Date().toISOString();
  const { error } = await supabase.from('settings').update(row).eq('id', 1);
  if (error) throw new Error(error.message);
  revalidatePath('/settings');
  redirect('/settings?saved=1');
}

// ---------- Run billing manually ----------
export async function runBillingNow() {
  const supabase = await db();
  const r = await runMonthlyBilling(supabase, { notify: true });
  const reminded = await runReminders(supabase);
  revalidatePath('/');
  redirect(`/?billed=${r.invoicesCreated.length}&reminded=${reminded}`);
}

// ---------- Pay-now offer ----------
/** Update an invoice, leaving out any offer column the database doesn't have yet (a migration not run).
 *  Returns the columns that had to be left out, and any other error. */
async function updateInvoiceRow(supabase: Awaited<ReturnType<typeof db>>, id: string, row: Record<string, unknown>, extra?: (q: any) => any) {
  const missing: string[] = [];
  let data = { ...row };
  for (let i = 0; i < 8; i++) {
    let q: any = supabase.from('invoices').update(data).eq('id', id);
    if (extra) q = extra(q);
    const { error } = await q;
    if (!error) return { missing, error: null as string | null };
    const col = error.message.match(/'(offer_[a-z_]+)' column/)?.[1] ?? error.message.match(/column "?(offer_[a-z_]+)"? .*does not exist/)?.[1];
    if (!col || !(col in data)) return { missing, error: error.message };
    missing.push(col);
    const { [col]: _, ...rest } = data;
    data = rest;
  }
  return { missing, error: 'Could not save the offer.' };
}
const NEED = (missing: string[]) =>
  missing.some((c) => ['offer_months', 'offer_amount', 'offer_monthly', 'offer_until', 'offer_accepted_at'].includes(c)) ? '0004'
  : missing.includes('offer_title') ? '0005' : missing.length ? '0006' : '';

export async function saveOffer(form: FormData) {
  const supabase = await db();
  const id = str(form, 'invoice_id');
  const back = (q: string) => redirect(`/invoices/${id}?${q}`);
  const months = Math.round(num(form, 'months'));
  const amount = num(form, 'amount');
  const { data: items } = await supabase.from('invoice_items').select('kind, quantity, unit_price').eq('invoice_id', id);
  const monthly = monthlyCharge((items ?? []) as any);
  const free_setup = str(form, 'free_setup') === '1';
  if (!monthly) back('offer_error=' + encodeURIComponent('This invoice has no monthly subscription line to make an offer on.'));
  if (months < 2 || months > 36) back('offer_error=' + encodeURIComponent('Choose between 2 and 36 months.'));
  if (amount <= 0 || amount >= monthly * months) back('offer_error=' + encodeURIComponent('The offer price must be less than the normal price for those months.'));
  const { missing, error } = await updateInvoiceRow(supabase, id, {
    offer_months: months, offer_amount: amount, offer_monthly: monthly,
    offer_until: str(form, 'until') || null, offer_accepted_at: null, offer_title: str(form, 'title') || null,
    offer_free_setup: free_setup, offer_setup: setupCharge((items ?? []) as any),
  });
  revalidatePath(`/invoices/${id}`);
  if (error) back('offer_error=' + encodeURIComponent(error));
  if (missing.length) back('need=' + NEED(missing));
}

export async function removeOffer(form: FormData) {
  const supabase = await db();
  const id = str(form, 'invoice_id');
  await updateInvoiceRow(supabase, id, { offer_months: null, offer_amount: null, offer_monthly: null, offer_until: null, offer_title: null, offer_free_setup: false, offer_setup: 0 }, (q) => q.is('offer_accepted_at', null));
  revalidatePath(`/invoices/${id}`);
}

export async function acceptOffer(form: FormData) {
  const supabase = await db();
  const id = str(form, 'invoice_id');
  await takeOffer(supabase, id);
  revalidatePath(`/invoices/${id}`);
  revalidatePath('/');
}

/** Swap the invoice's monthly lines for one prepaid line at the offer price, and mark the
 *  subscriptions as paid ahead so monthly billing skips those months. */
async function takeOffer(supabase: Awaited<ReturnType<typeof db>>, id: string) {
  const { data: inv } = await supabase.from('invoices').select('*').eq('id', id).single();
  if (!inv) throw new Error('Invoice not found');
  const o = inv as OfferInvoice;
  if (o.offer_accepted_at) return;
  const f = offerFigures(o);
  if (!f) throw new Error('This invoice has no pay-now offer.');
  if (!['draft', 'sent', 'partially_paid'].includes(o.status)) throw new Error('Paid or void invoices cannot take an offer.');

  const { data: items } = await supabase.from('invoice_items').select('*').eq('invoice_id', id).order('sort');
  const monthlyLines = (items ?? []).filter((i: any) => i.kind === 'monthly');
  if (!monthlyLines.length) throw new Error('This invoice has no monthly line to replace.');

  const start = o.period_start || o.issue_date;
  const end = addDays(addMonths(start, f.months), -1);
  const names = Array.from(new Set(monthlyLines.map((i: any) => String(i.description).split(' · ')[0])));
  const subIds = Array.from(new Set(monthlyLines.map((i: any) => i.subscription_id).filter(Boolean))) as string[];

  const { error: delErr } = await supabase.from('invoice_items').delete().in('id', monthlyLines.map((i: any) => i.id));
  if (delErr) throw new Error(delErr.message);
  const { error: insErr } = await supabase.from('invoice_items').insert({
    invoice_id: id,
    subscription_id: subIds[0] ?? null,
    kind: 'monthly',
    description: `${names.join(' + ')} · ${f.months} months prepaid (${fmtDate(start)} – ${fmtDate(end)}) · ${offerTitle(o).toLowerCase()}, normal price ${f.months} × ${f.monthly.toLocaleString('en-US')}`,
    quantity: 1,
    unit_price: f.price,
    sort: Math.min(...monthlyLines.map((i: any) => Number(i.sort))),
  });
  if (insErr) throw new Error(insErr.message);

  if (f.freeSetup) {
    for (const it of (items ?? []).filter((i: any) => i.kind === 'setup' && Number(i.unit_price) > 0)) {
      await supabase.from('invoice_items').update({ unit_price: 0, description: `${it.description} · FREE with ${offerTitle(o).toLowerCase()} (normally ${Number(it.unit_price).toLocaleString('en-US')})` }).eq('id', it.id);
    }
  }
  await supabase.from('invoices').update({ offer_accepted_at: new Date().toISOString(), period_start: start, period_end: end, status: o.status === 'draft' ? 'sent' : o.status }).eq('id', id);
  await supabase.rpc('recalc_invoice', { p_invoice: id });
  if (subIds.length) await supabase.from('subscriptions').update({ prepaid_until: end }).in('id', subIds);
}

/** Campaign: put the same offer (e.g. End-of-year: 12 months, 2 free) on every unpaid invoice with a monthly line. */
export async function applyOfferToAll(_: unknown, form: FormData): Promise<{ ok?: string; error?: string }> {
  const supabase = await db();
  const months = Math.round(num(form, 'months'));
  const free = Math.round(num(form, 'free'));
  const until = str(form, 'until') || null;
  const title = str(form, 'title') || 'End-of-year offer';
  const replace = str(form, 'replace') === '1';
  const send = str(form, 'send') === '1';
  const freeSetup = str(form, 'free_setup') === '1';
  if (months < 2 || free < 1 || free >= months) return { error: 'Free months must be at least 1 and fewer than the months.' };

  const { data: invs, error } = await supabase.from('invoices').select('*, clients(*)').in('status', ['draft', 'sent', 'partially_paid']);
  if (error) return { error: error.message };
  const { data: items } = await supabase.from('invoice_items').select('invoice_id, kind, quantity, unit_price').in('invoice_id', (invs ?? []).map((i: any) => i.id));
  const { data: settings } = await supabase.from('settings').select('*').eq('id', 1).single();

  let done = 0, skipped = 0, sent = 0;
  let needNote = '';
  for (const inv of (invs ?? []) as any[]) {
    if (inv.offer_accepted_at || (inv.offer_months && !replace)) { skipped++; continue; }
    const mine = (items ?? []).filter((i: any) => i.invoice_id === inv.id) as any;
    const monthly = monthlyCharge(mine);
    if (!monthly) { skipped++; continue; }
    const setup = setupCharge(mine);
    const price = Math.floor((monthly * (months - free)) / 5000) * 5000;
    const { missing, error: e } = await updateInvoiceRow(supabase, inv.id, {
      offer_months: months, offer_amount: price, offer_monthly: monthly, offer_until: until, offer_title: title, offer_accepted_at: null,
      offer_free_setup: freeSetup, offer_setup: setup,
    });
    if (e) return { error: e };
    if (NEED(missing) === '0004') return { error: 'Run supabase/migrations/0004_pay_now_offer.sql in Supabase first.' };
    if (missing.length) needNote = NEED(missing);
    done++;
    if (send && settings && inv.status !== 'draft') {
      const fresh = { ...inv, offer_months: months, offer_amount: price, offer_monthly: monthly, offer_until: until, offer_title: title, offer_free_setup: freeSetup, offer_setup: setup };
      const r = await notifyClient(supabase, 'reminder', fresh as Invoice, inv.clients as Client, settings as Settings);
      if (r.length) sent++;
    }
  }
  revalidatePath('/invoices');
  const warn = needNote ? ` Note: run supabase/migrations/${needNote === '0005' ? '0005_offer_title.sql and 0006_offer_free_setup.sql' : '0006_offer_free_setup.sql'} in Supabase so the ${needNote === '0005' ? 'offer name and free setup fee' : 'free setup fee'} also show.` : '';
  return { ok: `${title} added to ${done} invoice${done === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped: no monthly line, already has an offer, or already taken)` : ''}.${send ? ` Sent to ${sent} client${sent === 1 ? '' : 's'}.` : ''}${warn}` };
}
