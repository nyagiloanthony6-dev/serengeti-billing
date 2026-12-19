import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import type { Client, Invoice, InvoiceItem, Payment, Settings } from '../types';
import { fmtDate, tzs, METHOD_LABEL, todayTZ } from '../format';
import { offerFigures, offerOpen, offerTitle, type OfferInvoice } from '../offer';

const C = { ink: '#15183A', muted: '#5B607E', line: '#DCDFEC', indigo: '#2D2F8F', saffron: '#F2A007', coral: '#E4572E', teal: '#0A6466', sunk: '#F3F4FA' };

const s = StyleSheet.create({
  page: { paddingTop: 30, paddingHorizontal: 36, paddingBottom: 34, fontSize: 9.5, color: C.ink, fontFamily: 'Helvetica', lineHeight: 1.3 },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  mark: { width: 26, height: 26, borderRadius: 6, backgroundColor: C.indigo, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  markText: { color: '#FFFFFF', fontFamily: 'Helvetica-Bold', fontSize: 12.5 },
  wm: { fontFamily: 'Helvetica-Bold', fontSize: 16 },
  muted: { color: C.muted },
  h1: { fontFamily: 'Helvetica-Bold', fontSize: 22, color: C.indigo, textAlign: 'right' },
  label: { fontSize: 7.5, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 2 },
  bold: { fontFamily: 'Helvetica-Bold' },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 7.5, color: C.muted, textTransform: 'uppercase', paddingVertical: 4 },
  td: { paddingVertical: 5, borderTopWidth: 0.5, borderTopColor: C.line },
  box: { backgroundColor: C.sunk, borderRadius: 6, padding: 10 },
  stripe: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, flexDirection: 'row' },
});

export function InvoicePdf({ inv, client, items, payments, settings }: { inv: Invoice; client: Client; items: InvoiceItem[]; payments: Payment[]; settings: Settings }) {
  // Long invoices get tighter rows so everything stays on one A4 page.
  const showPay = inv.status !== 'paid' && inv.status !== 'void' && !!(settings.mobile_money || settings.bank_account_number);
  const dense = items.length > 9;
  const rowPad = items.length > 16 ? 2 : dense ? 3 : 5;
  const rowFont = items.length > 16 ? 8 : dense ? 8.8 : 9.5;
  const balance = Number(inv.total) - Number(inv.amount_paid);
  const statusText = inv.status === 'paid' ? 'PAID' : inv.status === 'void' ? 'VOID' : inv.status === 'draft' ? 'DRAFT' : balance < Number(inv.total) ? 'PART PAID' : 'DUE';
  return (
    <Document title={`Invoice ${inv.number}`} author={settings.brand_name}>
      <Page size="A4" style={s.page}>
        <View style={s.between}>
          <View>
            <View style={[s.row, { alignItems: 'center', marginBottom: 6 }]}>
              <View style={s.mark}><Text style={s.markText}>s<Text style={{ color: C.saffron }}>/</Text></Text></View>
              <Text style={s.wm}>serengeti<Text style={{ color: C.coral, fontFamily: 'Helvetica' }}>/</Text><Text style={{ color: C.indigo, fontFamily: 'Helvetica' }}>labs</Text></Text>
            </View>
            <Text style={s.bold}>{settings.company_name}</Text>
            {settings.address ? <Text style={s.muted}>{settings.address}</Text> : null}
            <Text style={s.muted}>{[settings.phone, settings.email].filter(Boolean).join(' · ')}</Text>
            {settings.tin || settings.vrn ? <Text style={s.muted}>{[settings.tin && `TIN ${settings.tin}`, settings.vrn && `VRN ${settings.vrn}`].filter(Boolean).join(' · ')}</Text> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.h1}>{Number(inv.vat_rate) > 0 ? 'TAX INVOICE' : 'INVOICE'}</Text>
            <Text style={[s.bold, { fontSize: 11, marginTop: 4 }]}>{inv.number}</Text>
            <Text style={[s.bold, { marginTop: 6, color: statusText === 'PAID' ? C.teal : statusText === 'VOID' ? C.muted : C.coral }]}>{statusText}</Text>
          </View>
        </View>

        <View style={[s.row, { marginTop: 14, gap: 12 }]}>
          <View style={[s.box, { flex: 1.4 }]}>
            <Text style={s.label}>Bill to</Text>
            <Text style={[s.bold, { fontSize: 11 }]}>{client.name}</Text>
            {client.contact_person ? <Text>{client.contact_person}</Text> : null}
            {client.address ? <Text style={s.muted}>{client.address}</Text> : null}
            <Text style={s.muted}>{[client.phone, client.email].filter(Boolean).join(' · ')}</Text>
            {client.tin ? <Text style={s.muted}>TIN {client.tin}</Text> : null}
          </View>
          <View style={[s.box, { flex: 1 }]}>
            <Text style={s.label}>Issue date</Text><Text style={[s.bold, { marginBottom: 6 }]}>{fmtDate(inv.issue_date)}</Text>
            <Text style={s.label}>Due date</Text><Text style={[s.bold, { marginBottom: inv.period_start ? 6 : 0 }]}>{fmtDate(inv.due_date)}</Text>
            {inv.period_start ? <><Text style={s.label}>Service period</Text><Text style={s.bold}>{fmtDate(inv.period_start)} – {fmtDate(inv.period_end)}</Text></> : null}
          </View>
        </View>

        <View style={{ marginTop: 14 }}>
          <View style={s.row}>
            <Text style={[s.th, { flex: 1 }]}>Description</Text>
            <Text style={[s.th, { width: 40, textAlign: 'right' }]}>Qty</Text>
            <Text style={[s.th, { width: 90, textAlign: 'right' }]}>Unit price</Text>
            <Text style={[s.th, { width: 95, textAlign: 'right' }]}>Amount</Text>
          </View>
          {items.map((it) => (
            <View key={it.id} style={[s.row, { fontSize: rowFont }]} wrap={false}>
              <Text style={[s.td, { paddingVertical: rowPad }, { flex: 1, paddingRight: 8 }]}>{it.description}</Text>
              <Text style={[s.td, { paddingVertical: rowPad }, { width: 40, textAlign: 'right' }]}>{Number(it.quantity)}</Text>
              <Text style={[s.td, { paddingVertical: rowPad }, { width: 90, textAlign: 'right' }, Number(it.unit_price) === 0 ? { fontFamily: 'Helvetica-Bold', color: C.teal } : {}]}>{Number(it.unit_price) === 0 ? 'FREE' : tzs(it.unit_price)}</Text>
              <Text style={[s.td, { paddingVertical: rowPad }, { width: 95, textAlign: 'right' }, Number(it.unit_price) === 0 ? { fontFamily: 'Helvetica-Bold', color: C.teal } : {}]}>{Number(it.unit_price) === 0 ? 'FREE' : tzs(it.amount)}</Text>
            </View>
          ))}
        </View>

        <View style={[s.row, { marginTop: 10, gap: 18, alignItems: 'flex-start' }]} wrap={false}>
          {showPay ? (
            <View style={[s.box, { flex: 1 }]} wrap={false}>
              <Text style={[s.bold, { marginBottom: 6 }]}>How to pay</Text>
              <View style={[s.row, { gap: 14 }]}>
                {settings.mobile_money ? <View style={{ flex: 1 }}><Text style={s.label}>Mobile money</Text><Text>{settings.mobile_money}</Text></View> : null}
                {settings.bank_account_number ? (
                  <View style={{ flex: 1.3 }}>
                    <Text style={s.label}>Bank transfer</Text>
                    <Text>{settings.bank_name}{settings.bank_branch ? `, ${settings.bank_branch}` : ''}</Text>
                    <Text>{settings.bank_account_name}</Text>
                    <Text style={s.bold}>A/C {settings.bank_account_number}</Text>
                    {settings.bank_swift ? <Text style={s.muted}>SWIFT {settings.bank_swift}</Text> : null}
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
          {showPay ? null : <View style={{ flex: 1 }} />}
          <View style={{ width: 220 }}>
            {[
              ['Subtotal', tzs(inv.subtotal)],
              ...(Number(inv.vat_rate) > 0 ? [[`VAT ${Number(inv.vat_rate)}%`, tzs(inv.vat_amount)]] : []),
              ['Total', tzs(inv.total)],
              ...(Number(inv.amount_paid) > 0 ? [['Paid', `- ${tzs(inv.amount_paid)}`]] : []),
            ].map(([k, v]) => (
              <View key={k} style={[s.between, { paddingVertical: 3 }]}><Text style={s.muted}>{k}</Text><Text>{v}</Text></View>
            ))}
            <View style={[s.between, { marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.ink }]}>
              <Text style={[s.bold, { fontSize: 11 }]}>Balance due</Text>
              <Text style={[s.bold, { fontSize: 13, color: C.indigo }]}>{inv.status === 'void' ? '—' : tzs(balance)}</Text>
            </View>
          </View>
        </View>

        {payments.length ? (
          <View style={{ marginTop: 10 }}>
            <Text style={s.label}>Payments received</Text>
            {payments.map((p) => (
              <Text key={p.id} style={[s.muted, { fontSize: 8.5 }]}>{fmtDate(p.paid_at)} · {METHOD_LABEL[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ''} · {tzs(p.amount)}</Text>
            ))}
          </View>
        ) : null}

        {(() => {
          const o = offerFigures(inv as OfferInvoice);
          if (!o || !offerOpen(inv as OfferInvoice, todayTZ())) return null;
          return (
            <View style={{ marginTop: 12, borderRadius: 6, borderWidth: 1, borderColor: C.saffron, backgroundColor: '#FFF6E0', paddingVertical: 9, paddingHorizontal: 12 }} wrap={false}>
              <View style={s.between}>
                <Text style={[s.bold, { fontSize: 8, color: '#8A5A00', letterSpacing: 0.8 }]}>{offerTitle(inv as OfferInvoice).toUpperCase()}{inv.offer_until ? `  ·  VALID UNTIL ${fmtDate(inv.offer_until).toUpperCase()}` : ''}</Text>
                <Text style={[s.bold, { fontSize: 8.5, color: '#FFFFFF', backgroundColor: C.teal, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }]}>SAVE {tzs(o.saving)}</Text>
              </View>
              {o.freeSetup ? (
                <Text style={[s.bold, { marginTop: 5, fontSize: 12, color: C.indigo }]}>Setup fee is FREE{o.setup ? <Text style={{ fontFamily: 'Helvetica', fontSize: 10, color: C.muted }}>  (normally {tzs(o.setup)})</Text> : null}</Text>
              ) : null}
              <Text style={{ marginTop: o.freeSetup ? 3 : 6, fontSize: 11 }}>
                {o.freeSetup ? 'Plus: pay ' : 'Pay '}<Text style={s.bold}>{tzs(o.price)}</Text> for <Text style={s.bold}>{o.months} months</Text> instead of {o.months} × {tzs(o.monthly)} = <Text style={{ textDecoration: 'line-through' }}>{tzs(o.standard)}</Text>.
              </Text>
              <Text style={[s.muted, { marginTop: 2 }]}>No monthly invoices until the {o.months} months are used.</Text>
              <View style={[s.between, { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: C.saffron, alignItems: 'flex-end' }]}>
                <Text style={[s.bold, { fontSize: 11 }]}>Total to pay with the offer</Text>
                <Text style={[s.bold, { fontSize: 16, color: C.indigo }]}>{tzs(o.payNow)}</Text>
              </View>
            </View>
          );
        })()}

        {inv.notes ? <Text style={[s.muted, { marginTop: 10 }]}>{inv.notes}</Text> : null}
        {settings.invoice_footer ? <Text fixed style={[s.muted, { position: 'absolute', left: 36, right: 36, bottom: 14, fontSize: 8.5, textAlign: 'center' }]}>{settings.invoice_footer}</Text> : null}

        <View style={s.stripe} fixed>
          <View style={{ flex: 3, backgroundColor: C.indigo }} />
          <View style={{ flex: 1, backgroundColor: C.saffron }} />
          <View style={{ flex: 1, backgroundColor: C.coral }} />
        </View>
      </Page>
    </Document>
  );
}
