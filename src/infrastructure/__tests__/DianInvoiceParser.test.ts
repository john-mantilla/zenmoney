import { describe, it, expect } from 'vitest';
import {
  normalizeColombianMerchant,
  buildDianProductsSummary,
  parseDianInvoiceXml,
} from '../../../supabase/functions/parse-dian-invoice/dianParser';

const sampleAttachedXml = `
<AttachedDocument>
  <cac:Attachment>
    <cac:ExternalReference>
      <cbc:Description><![CDATA[
        <Invoice>
          <cbc:ID>FE-98765</cbc:ID>
          <cbc:IssueDate>2026-12-17</cbc:IssueDate>
          <cac:AccountingSupplierParty>
            <cac:Party>
              <cac:PartyLegalEntity>
                <cbc:RegistrationName>JERONIMO MARTINS COLOMBIA S.A.S.</cbc:RegistrationName>
                <cbc:CompanyID>900480569</cbc:CompanyID>
              </cac:PartyLegalEntity>
            </cac:Party>
          </cac:AccountingSupplierParty>
          <cac:LegalMonetaryTotal>
            <cbc:PayableAmount currencyID="COP">124500.00</cbc:PayableAmount>
          </cac:LegalMonetaryTotal>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">1200.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>BOLSA PLASTICA</cbc:Description></cac:Item>
          </cac:InvoiceLine>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">19200.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>QUESO</cbc:Description></cac:Item>
          </cac:InvoiceLine>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">42900.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>7701234567 - ACEITE DE OLIVA</cbc:Description></cac:Item>
          </cac:InvoiceLine>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">5400.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>PAN TAJADO</cbc:Description></cac:Item>
          </cac:InvoiceLine>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">38500.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>CARNE RES</cbc:Description></cac:Item>
          </cac:InvoiceLine>
          <cac:InvoiceLine>
            <cbc:LineExtensionAmount currencyID="COP">17300.00</cbc:LineExtensionAmount>
            <cac:Item><cbc:Description>LECHE DESLACTOSADA</cbc:Description></cac:Item>
          </cac:InvoiceLine>
        </Invoice>
      ]]></cbc:Description>
    </cac:ExternalReference>
  </cac:Attachment>
</AttachedDocument>
`;

describe('DianInvoiceParser', () => {
  it('normaliza comercios colombianos reconocidos por razón social o NIT', () => {
    expect(normalizeColombianMerchant('JERONIMO MARTINS COLOMBIA S.A.S.', '900480569')).toBe('ARA');
    expect(normalizeColombianMerchant('KOBA COLOMBIA S.A.S.')).toBe('D1');
    expect(normalizeColombianMerchant('COLOMBIANA DE COMERCIO S.A.')).toBe('Alkosto');
    expect(normalizeColombianMerchant('PANADERIA LA ESPIGA S.A.S.')).toBe('Panaderia la Espiga');
  });

  it('extrae los 3 productos de mayor costo en el formato solicitado', () => {
    const parsed = parseDianInvoiceXml(sampleAttachedXml, 'Fallback', 'mail-1', '2026-12-17');

    expect(parsed.merchantName).toBe('ARA');
    expect(parsed.amount).toBe(124500);
    expect(parsed.issueDate).toBe('2026-12-17');
    expect(parsed.invoiceNumber).toBe('FE-98765');
    expect(parsed.description).toBe('6 productos • Aceite de Oliva, Carne Res, Queso');
  });

  it('hace fallback limpio cuando el XML no contiene líneas InvoiceLine', () => {
    const summary = buildDianProductsSummary('<Invoice><cbc:ID>1</cbc:ID></Invoice>', 'Alkosto');
    expect(summary).toBe('Factura Electrónica (Alkosto)');
  });
});
