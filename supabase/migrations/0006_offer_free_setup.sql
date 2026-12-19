-- Offer extra: setup fee free. Run once in Supabase after 0005.
alter table public.invoices add column if not exists offer_free_setup boolean not null default false;
alter table public.invoices add column if not exists offer_setup numeric(14,2) not null default 0;  -- setup fee on the invoice when the offer was made
