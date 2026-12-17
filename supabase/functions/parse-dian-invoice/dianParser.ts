/**
 * ZenMoney — Parser puro de XML UBL 2.1 (Factura Electrónica DIAN)
 *
 * Extrae monto, fecha, número de factura, comercio normalizado (ARA, D1, Alkosto, etc.)
 * y construye una descripción resumida con los productos de mayor costo:
 * Ej: "6 productos • Aceite de Oliva, Carne Res, Queso"
 */

export interface ParsedDianInvoice {
  amount: number | null;
  issueDate: string;
  invoiceNumber: string;
  supplierNit: string;
  merchantName: string;
  description: string;
}

const MERCHANT_ALIAS_RULES: { pattern: RegExp; name: string }[] = [
  { pattern: /JERONIMO\s+MARTINS/i, name: 'ARA' },
  { pattern: /\bKOBA\s+COLOMBIA\b|\bTIENDAS\s+D1\b|\bD1\s+S\.?A\.?S\b/i, name: 'D1' },
  { pattern: /COLOMBIANA\s+DE\s+COMERCIO|\bALKOSTO\b/i, name: 'Alkosto' },
  { pattern: /\bKTRONIX\b/i, name: 'Ktronix' },
  { pattern: /ALMACENES\s+[EÉ]XITO/i, name: 'Éxito' },
  { pattern: /\bCARULLA\b/i, name: 'Carulla' },
  { pattern: /\bSURTIMAX\b/i, name: 'Surtimax' },
  { pattern: /\bCENCOSUD\b|\bJUMBO\b/i, name: 'Jumbo' },
  { pattern: /\bOL[IÍ]MPICA\b/i, name: 'Olímpica' },
  { pattern: /\bPRICE\s*SMART\b/i, name: 'PriceSmart' },
  { pattern: /\bDOLLAR\s*CITY\b/i, name: 'Dollarcity' },
  { pattern: /\bSODIMAC\b|\bHOMECENTER\b/i, name: 'Homecenter' },
  { pattern: /\bFARMATODO\b/i, name: 'Farmatodo' },
  { pattern: /\bCRUZ\s+VERDE\b/i, name: 'Cruz Verde' },
  { pattern: /\bLOCATEL\b/i, name: 'Locatel' },
  { pattern: /\bFALABELLA\b/i, name: 'Falabella' },
  { pattern: /\bDECATHLON\b/i, name: 'Decathlon' },
  { pattern: /\bRAPPI\b/i, name: 'Rappi' },
  { pattern: /\bMERCADO\s*LIBRE\b/i, name: 'Mercado Libre' },
  { pattern: /\bCREPES\s*(&|AND)\s*WAFFLES\b/i, name: 'Crepes & Waffles' },
  { pattern: /\bJUAN\s+VALDEZ\b/i, name: 'Juan Valdez' },
  { pattern: /\bCINE\s+COLOMBIA\b/i, name: 'Cine Colombia' },
  { pattern: /\bCOMFANDI\b/i, name: 'Comfandi' },
  { pattern: /\bCOLSUBSIDIO\b/i, name: 'Colsubsidio' },
  { pattern: /\bCAFAM\b/i, name: 'Cafam' },
];

const NIT_ALIAS_MAP: Record<string, string> = {
  '900480569': 'ARA',
  '900276962': 'D1',
  '890900943': 'Alkosto',
  '890900608': 'Éxito',
  '890901672': 'Olímpica',
  '800242106': 'Homecenter',
  '900822089': 'Dollarcity',
  '860020308': 'Farmatodo',
  '800149695': 'Cruz Verde',
  '900155107': 'Jumbo',
};

const LOWERCASE_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'con', 'para', 'por', 'al']);

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

function toSmartTitleCase(text: string): string {
  const words = text.trim().split(/\s+/);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Normaliza la razón social o NIT de un comercio colombiano a su marca comercial legible.
 */
export function normalizeColombianMerchant(rawName: string, nit?: string): string {
  const cleanNit = (nit || '').replace(/\D/g, '').slice(0, 9);
  if (cleanNit && NIT_ALIAS_MAP[cleanNit]) {
    return NIT_ALIAS_MAP[cleanNit];
  }

  const decoded = decodeXmlEntities(rawName || '').replace(/\s+/g, ' ').trim();
  if (!decoded) return 'Proveedor Factura Electrónica';

  for (const rule of MERCHANT_ALIAS_RULES) {
    if (rule.pattern.test(decoded)) {
      return rule.name;
    }
  }

  // Limpiar sufijos legales comunes si no coincide con un alias conocido
  const withoutLegalSuffix = decoded
    .replace(/[.,]?\s*\b(S\.?\s*A\.?\s*S\.?|S\.?\s*A\.?|LTDA\.?|E\.?\s*U\.?|S\.?\s*C\.?\s*A\.?)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const base = withoutLegalSuffix || decoded;
  const isAllUpper = base === base.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(base);
  return isAllUpper ? toSmartTitleCase(base) : base;
}

function cleanProductName(raw: string): string {
  let cleaned = decodeXmlEntities(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    // Remover códigos numéricos/SKU al inicio (ej: "7701234567 - ACEITE" o "00123 ACEITE")
    .replace(/^\d{4,14}\s*[-–:|]?\s*/, '')
    .trim();

  if (!cleaned) return '';

  const isAllUpper = cleaned === cleaned.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(cleaned);
  if (isAllUpper) {
    cleaned = toSmartTitleCase(cleaned);
  }

  if (cleaned.length > 34) {
    cleaned = `${cleaned.slice(0, 31).trim()}...`;
  }

  return cleaned;
}

/**
 * Extrae las líneas <cac:InvoiceLine> del XML, las ordena por mayor costo y construye
 * el resumen con formato: "6 productos • Aceite de Oliva, Carne Res, Queso".
 */
export function buildDianProductsSummary(invoiceXml: string, merchantName: string): string {
  const lineRegex = /<cac:InvoiceLine>([\s\S]*?)<\/cac:InvoiceLine>/g;
  const parsedLines: { name: string; amount: number }[] = [];

  let match: RegExpExecArray | null;
  while ((match = lineRegex.exec(invoiceXml)) !== null) {
    const lineXml = match[1];
    const amountMatch = /<cbc:LineExtensionAmount[^>]*>([\d.,]+)<\/cbc:LineExtensionAmount>/.exec(lineXml);
    const itemBlockMatch = /<cac:Item>([\s\S]*?)<\/cac:Item>/.exec(lineXml);
    const itemXml = itemBlockMatch ? itemBlockMatch[1] : lineXml;
    const descMatch =
      /<cbc:Description>([\s\S]*?)<\/cbc:Description>/.exec(itemXml) ||
      /<cbc:Name>([\s\S]*?)<\/cbc:Name>/.exec(itemXml);

    const rawDesc = descMatch ? descMatch[1] : '';
    const name = cleanProductName(rawDesc);
    const lineAmount = amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 0;

    if (name) {
      parsedLines.push({
        name,
        amount: isNaN(lineAmount) ? 0 : lineAmount,
      });
    }
  }

  if (parsedLines.length === 0) {
    return `Factura Electrónica (${merchantName})`;
  }

  // Filtrar líneas accesorias (bolsas/propinas) si existen productos principales
  const nonAccessory = parsedLines.filter(
    (l) => !/^(bolsa|bolsas|propina|servicio voluntario|empaque)\b/i.test(l.name)
  );
  const candidates = nonAccessory.length > 0 ? nonAccessory : parsedLines;

  // Ordenar de mayor a menor costo
  const sorted = [...candidates].sort((a, b) => b.amount - a.amount);

  const uniqueTopNames: string[] = [];
  const seen = new Set<string>();
  for (const item of sorted) {
    const key = item.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueTopNames.push(item.name);
      if (uniqueTopNames.length >= 3) break;
    }
  }

  const totalCount = parsedLines.length;
  const countLabel = totalCount === 1 ? '1 producto' : `${totalCount} productos`;
  return `${countLabel} • ${uniqueTopNames.join(', ')}`;
}

/**
 * Parsea un XML UBL 2.1 de factura electrónica DIAN (incluyendo AttachedDocument con CDATA).
 */
export function parseDianInvoiceXml(
  outerXml: string,
  fallbackSubjectName: string,
  fallbackEmailId: string,
  fallbackDate: string,
  subjectNit?: string
): ParsedDianInvoice {
  const cdataMatch =
    /<cac:ExternalReference>[\s\S]*?<cbc:Description>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/cbc:Description>/.exec(outerXml);
  const invoiceXml = cdataMatch ? cdataMatch[1] : outerXml;

  const amountMatch = /<cbc:PayableAmount[^>]*>([\d.]+)<\/cbc:PayableAmount>/.exec(invoiceXml);
  const issueDateMatch = /<cbc:IssueDate>([\d-]+)<\/cbc:IssueDate>/.exec(invoiceXml);
  const supplierBlockMatch = /<cac:AccountingSupplierParty>[\s\S]*?<\/cac:AccountingSupplierParty>/.exec(invoiceXml);
  const supplierBlock = supplierBlockMatch ? supplierBlockMatch[0] : '';

  const storeNameMatch = /<cac:PhysicalLocation>[\s\S]*?<cbc:Name>([^<]+)<\/cbc:Name>/.exec(supplierBlock);
  const registrationNameMatch = /<cac:PartyLegalEntity>[\s\S]*?<cbc:RegistrationName>([^<]+)<\/cbc:RegistrationName>/.exec(supplierBlock);
  const legalNameMatch = /<cac:PartyName>[\s\S]*?<cbc:Name>([^<]+)<\/cbc:Name>/.exec(supplierBlock);
  const invoiceIdMatch = /<cbc:ID>([^<]+)<\/cbc:ID>/.exec(invoiceXml);
  const supplierNitMatch = /<cbc:CompanyID[^>]*>([^<]+)<\/cbc:CompanyID>/.exec(supplierBlock);

  const amount = amountMatch ? parseFloat(amountMatch[1]) : null;
  const issueDate = issueDateMatch ? issueDateMatch[1] : fallbackDate;
  const invoiceNumber = invoiceIdMatch?.[1]?.trim() || fallbackEmailId;
  const supplierNit = supplierNitMatch?.[1]?.trim() || subjectNit || 'dian';

  const rawMerchant =
    storeNameMatch?.[1] ||
    registrationNameMatch?.[1] ||
    legalNameMatch?.[1] ||
    fallbackSubjectName;

  const merchantName = normalizeColombianMerchant(rawMerchant, supplierNit);
  const description = buildDianProductsSummary(invoiceXml, merchantName);

  return {
    amount: amount && !isNaN(amount) ? amount : null,
    issueDate,
    invoiceNumber,
    supplierNit,
    merchantName,
    description,
  };
}
