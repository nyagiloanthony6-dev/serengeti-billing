-- Offer name shown to clients, e.g. "End-of-year offer". Run once in Supabase after 0004.
alter table public.invoices add column if not exists offer_title text;
