-- Pay-now offer on invoices, e.g. "12 months for TSh 550,000 instead of 12 x 55,000".
-- Run once in Supabase: SQL Editor > New query > paste > Run.
alter table public.invoices add column if not exists offer_months int;
alter table public.invoices add column if not exists offer_amount numeric(14,2);        -- price for all the months, before VAT
alter table public.invoices add column if not exists offer_monthly numeric(14,2);       -- the normal monthly charge on this invoice, before VAT
alter table public.invoices add column if not exists offer_until date;                  -- last day the offer can be taken
alter table public.invoices add column if not exists offer_accepted_at timestamptz;
alter table public.invoices add column if not exists offer_title text;               -- e.g. End-of-year offer

-- Months a client has already paid for. Automatic monthly billing skips them.
alter table public.subscriptions add column if not exists prepaid_until date;
