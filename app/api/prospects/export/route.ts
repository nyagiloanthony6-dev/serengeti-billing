import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth';
import { todayTZ } from '@/lib/format';
import { FOLLOWUP_METHOD, PROSPECT_STATUS } from '@/lib/prospects';

export const dynamic = 'force-dynamic';

const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** One CSV cell: quoted, inner quotes doubled, and no leading =+-@ so Excel never runs it as a formula. */
const cell = (v: unknown) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return `"${t.replace(/"/g, '""')}"`;
};

/** 0754123456 -> "0754 123 456". The spaces stop Excel turning a phone into a number and dropping the leading 0. */
const phoneText = (v: string | null) => {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (d.length === 12 && d.startsWith('255')) return `+255 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  return v ?? '';
};

/** Prospects as a CSV file that opens in Excel. Uses the same filters as the Prospects page. */
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s.user || s.role === 'none') return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const isAdmin = s.role === 'admin';
  const p = req.nextUrl.searchParams;
  const supabase = createClient();
  const today = todayTZ();

  let q = supabase.from('prospects').select('*, sales_staff(full_name)').order('visited_on', { ascending: false });
  if (p.get('status')) q = q.eq('status', p.get('status')!);
  if (p.get('product')) q = q.contains('products', [p.get('product')!]);
  if (isDate(p.get('from'))) q = q.gte('visited_on', p.get('from')!);
  if (isDate(p.get('to'))) q = q.lte('visited_on', p.get('to')!);
  if (isAdmin && p.get('staff')) q = q.eq('sales_user_id', p.get('staff')!);
  if (p.get('q')) {
    const t = p.get('q')!.replace(/[%,()]/g, ' ');
    q = q.or(`business_name.ilike.%${t}%,contact_person.ilike.%${t}%,phone.ilike.%${t}%,location.ilike.%${t}%`);
  }
  if (p.get('view') === 'due') q = q.lte('next_followup', today).not('status', 'in', '(won,lost)');

  const { data: rows, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (rows ?? []).map((r: any) => r.id);
  const { data: fups } = ids.length
    ? await supabase.from('prospect_followups').select('prospect_id, done_on, method, outcome').in('prospect_id', ids).order('done_on', { ascending: false })
    : { data: [] as any[] };
  const byProspect = new Map<string, any[]>();
  for (const f of fups ?? []) byProspect.set(f.prospect_id, [...(byProspect.get(f.prospect_id) ?? []), f]);

  const head = [
    'Business name', 'Contact person', 'Phone', 'Location', 'GPS (lat, lng)', 'Map link',
    'Product pitched', 'Route from', 'Route to (destinations)',
    'Status', 'Day visited', 'Next follow-up', 'Follow-ups logged', 'Last follow-up date', 'Last follow-up', 'Notes',
    ...(isAdmin ? ['Sales officer'] : []),
  ];
  const lines = (rows ?? []).map((r: any) => {
    const f = byProspect.get(r.id) ?? [];
    const last = f[0];
    const gps = r.latitude != null ? `${r.latitude}, ${r.longitude}` : '';
    return [
      r.business_name, r.contact_person, phoneText(r.phone), r.location, gps,
      gps ? `https://www.google.com/maps?q=${r.latitude},${r.longitude}` : '',
      (r.products ?? []).join(', '), r.route_origin ?? '', (r.route_destinations ?? []).join(', '),
      PROSPECT_STATUS[r.status]?.label ?? r.status, r.visited_on, r.next_followup ?? '',
      f.length, last?.done_on ?? '', last ? `${FOLLOWUP_METHOD[last.method] ?? last.method}: ${last.outcome}` : '', r.notes ?? '',
      ...(isAdmin ? [r.sales_staff?.full_name ?? ''] : []),
    ].map(cell).join(',');
  });

  // BOM so Excel reads Swahili/English text as UTF-8.
  const csv = '﻿' + [head.map(cell).join(','), ...lines].join('\r\n');
  const who = isAdmin ? 'all' : (s.name || 'my').split(' ')[0].toLowerCase();
  return new NextResponse(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="prospects-${who}-${today}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
