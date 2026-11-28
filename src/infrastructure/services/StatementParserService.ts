/**
 * ZenMoney — StatementParserService
 *
 * Servicio puro de parseo y normalización de extractos bancarios y de tarjetas
 * en formatos CSV, XLS (incluyendo CSV/HTML exportado con extensión .xls como Redeban)
 * y XLSX.
 */

import * as XLSX from 'xlsx';
import {
  ParsedStatement,
  StatementMetadata,
  StatementRow,
} from '@domain/entities/Reconciliation';

interface ColumnMap {
  dateCol: number;
  timeCol: number;
  descCol: number;
  typeCol: number;
  amountCol: number;
  debitCol: number;
  creditCol: number;
  statusCol: number;
  feeCol: number;
  taxCol: number;
  categoryCol: number;
}

const REJECTED_STATUS_KEYWORDS = [
  'rechaz',
  'declin',
  'anulad',
  'fallid',
  'revers',
  'cancel',
  'deneg',
];

const INCOME_TYPE_KEYWORDS = [
  'abono',
  'consign',
  'recarga',
  'credito',
  'crédito',
  'devoluci',
  'reembolso',
  'ingreso',
  'deposito',
  'depósito',
  'transferencia recibida',
];

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Parsea montos monetarios en formatos mixtos:
 * - "$2,558,233.53" -> 2558233.53
 * - "6,250.00"      -> 6250
 * - ".00"           -> 0
 * - "2.200.000,00"  -> 2200000
 * - "(45,000)"      -> -45000
 */
export function parseStatementMoney(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }

  let str = String(raw ?? '').trim();
  if (!str) return null;

  let isNegative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true;
    str = str.slice(1, -1);
  }
  if (str.includes('-')) {
    isNegative = true;
  }

  // Conservar solo dígitos, puntos y comas
  str = str.replace(/[^0-9.,]/g, '');
  if (!str) return null;

  if (str.startsWith('.')) {
    str = '0' + str;
  } else if (str.startsWith(',')) {
    str = '0' + str;
  }

  const lastDot = str.lastIndexOf('.');
  const lastComma = str.lastIndexOf(',');

  let normalized = str;
  if (lastDot !== -1 && lastComma !== -1) {
    // El último separador es el decimal
    if (lastDot > lastComma) {
      normalized = str.replace(/,/g, '');
    } else {
      normalized = str.replace(/\./g, '').replace(',', '.');
    }
  } else if (lastComma !== -1) {
    const decimals = str.length - lastComma - 1;
    if (decimals === 3 && str.indexOf(',') === lastComma && str.length > 4) {
      // Ej. "6,250" -> miles
      normalized = str.replace(/,/g, '');
    } else if (decimals <= 2) {
      normalized = str.replace(',', '.');
    } else {
      normalized = str.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const decimals = str.length - lastDot - 1;
    if (decimals === 3 && str.length > 4) {
      // Ej. "6.250" -> miles
      normalized = str.replace(/\./g, '');
    }
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return isNegative ? -Math.abs(num) : num;
}

/**
 * Normaliza fechas a YYYY-MM-DD desde DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD o DD/MM/YY.
 */
export function parseStatementDate(raw: unknown): string | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;

  // YYYY-MM-DD o YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s.*)?$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return formatValidatedDate(Number(y), Number(m), Number(d));
  }

  // DD/MM/YYYY o DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
  if (dmyMatch) {
    const [, dStr, mStr, yStr] = dmyMatch;
    let year = Number(yStr);
    if (yStr.length === 2) {
      year += 2000;
    }
    return formatValidatedDate(year, Number(mStr), Number(dStr));
  }

  return null;
}

function formatValidatedDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parsea texto delimitado (coma o punto y coma) respetando comillas.
 */
function parseDelimitedText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  if (lines.length === 0) return [];

  // Detectar delimitador predominante en la primera línea no vacía
  const firstNonEmpty = lines.find(l => l.trim().length > 0) || '';
  const commaCount = (firstNonEmpty.match(/,/g) || []).length;
  const semiCount = (firstNonEmpty.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  for (const line of lines) {
    if (!line.trim()) {
      rows.push([]);
      continue;
    }
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

function isPlainTextBuffer(bytes: Uint8Array): boolean {
  // ZIP (.xlsx) empieza con PK\x03\x04; OLE2 (.xls binario) empieza con D0 CF 11 E0
  if (bytes.length >= 4) {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return false;
    }
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
      return false;
    }
  }
  // Verificar si los primeros bytes son texto legible
  const sampleLen = Math.min(bytes.length, 256);
  let binaryCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13)) {
      binaryCount++;
    }
  }
  return binaryCount === 0;
}

function extractGrid(input: string | Uint8Array | ArrayBuffer): string[][] {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('<')) {
      const wb = XLSX.read(input, { type: 'string', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' });
    }
    return parseDelimitedText(input);
  }

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (isPlainTextBuffer(bytes)) {
    const decoder = new TextDecoder('utf-8');
    const text = decoder.decode(bytes);
    if (text.trim().startsWith('<')) {
      const wb = XLSX.read(text, { type: 'string', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' });
    }
    return parseDelimitedText(text);
  }

  const wb = XLSX.read(bytes, { type: 'array', raw: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' });
}

function detectHeaderAndColumns(grid: string[][]): { headerIndex: number; cols: ColumnMap } | null {
  const maxScan = Math.min(grid.length, 20);

  for (let r = 0; r < maxScan; r++) {
    const row = grid[r];
    if (!row || row.length < 2) continue;
    const norm = row.map(normalizeText);

    const dateCol = norm.findIndex(
      c => c.includes('fecha') && !c.includes('generaci')
    );
    if (dateCol === -1) continue;

    const amountCol = norm.findIndex(
      c =>
        (c.includes('valor') || c.includes('monto') || c.includes('importe')) &&
        !c.includes('comisi') &&
        !c.includes('impuesto') &&
        !c.includes('4x1')
    );
    const debitCol = norm.findIndex(
      c => c.includes('debito') || c.includes('cargo') || c.includes('retiro') || c.includes('egreso')
    );
    const creditCol = norm.findIndex(
      c => c.includes('credito') || c.includes('abono') || c.includes('ingreso') || c.includes('consign')
    );

    if (amountCol === -1 && debitCol === -1 && creditCol === -1) continue;

    const descCol = norm.findIndex(
      c =>
        c.includes('ubica') ||
        c.includes('descrip') ||
        c.includes('comercio') ||
        c.includes('detalle') ||
        c.includes('concepto') ||
        c.includes('establecimiento')
    );
    const timeCol = norm.findIndex(c => c === 'hora' || c.startsWith('hora '));
    const typeCol = norm.findIndex(c => c.includes('tipo'));
    const statusCol = norm.findIndex(
      c => c.includes('respuesta') || c.includes('estado') || c.includes('status')
    );
    const feeCol = norm.findIndex(c => c.includes('comisi'));
    const taxCol = norm.findIndex(
      c => c.includes('impuesto') || c.includes('4x1') || c.includes('iva')
    );
    const categoryCol = norm.findIndex(
      c => c.includes('bolsillo') || c.includes('categor')
    );

    return {
      headerIndex: r,
      cols: {
        dateCol,
        timeCol,
        descCol,
        typeCol,
        amountCol,
        debitCol,
        creditCol,
        statusCol,
        feeCol,
        taxCol,
        categoryCol,
      },
    };
  }

  return null;
}

function extractFooterMetadata(
  grid: string[][],
  startRow: number,
  fileName: string
): Partial<StatementMetadata> {
  const meta: Partial<StatementMetadata> = { fileName };

  for (let r = startRow; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.length === 0) continue;

    for (let c = 0; c < row.length; c++) {
      const key = normalizeText(row[c]);
      const val = String(row[c + 1] ?? '').trim();
      if (!key) continue;

      if (key === 'emisor' && val) {
        meta.issuer = val;
      } else if (key === 'nombre de tarjeta' && val) {
        meta.cardName = val;
      } else if (key === 'numero de tarjeta' && val) {
        meta.cardNumberMasked = val;
      } else if (
        (key === 'saldo' || key === 'saldo final' || key === 'saldo actual') &&
        val
      ) {
        const parsedBal = parseStatementMoney(val);
        if (parsedBal !== null) {
          meta.reportedBalance = parsedBal;
        }
      }
    }
  }

  return meta;
}

export class StatementParserService {
  parse(
    input: string | Uint8Array | ArrayBuffer,
    fileName: string
  ): ParsedStatement {
    const grid = extractGrid(input);
    const detected = detectHeaderAndColumns(grid);

    if (!detected) {
      throw new Error(
        'No se pudieron detectar las columnas de fecha y valor en el archivo. Verifica que sea un extracto CSV o Excel válido.'
      );
    }

    const { headerIndex, cols } = detected;
    const rows: StatementRow[] = [];
    let ignoredRowsCount = 0;
    let lastTransactionRowIndex = headerIndex;

    for (let r = headerIndex + 1; r < grid.length; r++) {
      const cells = grid[r];
      if (!cells || cells.every(c => !String(c ?? '').trim())) continue;

      const dateStr = parseStatementDate(cells[cols.dateCol]);
      if (!dateStr) {
        // Puede ser línea secundaria de encabezado (ej. ",,,,,,,,(Valor 4x1.000)") o pie de reporte
        continue;
      }

      lastTransactionRowIndex = r;

      // Filtrar transacciones rechazadas / anuladas si existe columna de estado
      const rawStatus =
        cols.statusCol !== -1 ? String(cells[cols.statusCol] ?? '').trim() : undefined;
      if (rawStatus) {
        const normStatus = normalizeText(rawStatus);
        if (REJECTED_STATUS_KEYWORDS.some(kw => normStatus.includes(kw))) {
          ignoredRowsCount++;
          continue;
        }
      }

      // Determinar monto y tipo (ingreso vs gasto)
      let amount = 0;
      let type: StatementRow['type'] = 'expense';

      if (cols.debitCol !== -1 || cols.creditCol !== -1) {
        const debitVal = cols.debitCol !== -1 ? parseStatementMoney(cells[cols.debitCol]) : null;
        const creditVal = cols.creditCol !== -1 ? parseStatementMoney(cells[cols.creditCol]) : null;
        if (creditVal && Math.abs(creditVal) > 0) {
          amount = Math.abs(creditVal);
          type = 'income';
        } else if (debitVal && Math.abs(debitVal) > 0) {
          amount = Math.abs(debitVal);
          type = 'expense';
        }
      } else if (cols.amountCol !== -1) {
        const rawAmount = parseStatementMoney(cells[cols.amountCol]);
        if (rawAmount === null || Math.abs(rawAmount) === 0) {
          ignoredRowsCount++;
          continue;
        }
        amount = Math.abs(rawAmount);
        if (rawAmount < 0) {
          type = 'expense';
        } else if (cols.typeCol !== -1) {
          const normType = normalizeText(cells[cols.typeCol]);
          type = INCOME_TYPE_KEYWORDS.some(kw => normType.includes(kw))
            ? 'income'
            : 'expense';
        }
      }

      if (amount <= 0) {
        ignoredRowsCount++;
        continue;
      }

      const description =
        (cols.descCol !== -1 ? String(cells[cols.descCol] ?? '').trim() : '') ||
        (cols.typeCol !== -1 ? String(cells[cols.typeCol] ?? '').trim() : '') ||
        'Movimiento bancario';

      const feeAmount =
        cols.feeCol !== -1 ? parseStatementMoney(cells[cols.feeCol]) ?? 0 : 0;
      const taxAmount =
        cols.taxCol !== -1 ? parseStatementMoney(cells[cols.taxCol]) ?? 0 : 0;

      rows.push({
        rowIndex: r + 1,
        date: dateStr,
        time: cols.timeCol !== -1 ? String(cells[cols.timeCol] ?? '').trim() || undefined : undefined,
        description: description.replace(/\s+/g, ' '),
        type,
        amount,
        feeAmount: Math.abs(feeAmount),
        taxAmount: Math.abs(taxAmount),
        rawStatus,
        rawCategory:
          cols.categoryCol !== -1
            ? String(cells[cols.categoryCol] ?? '').trim() || undefined
            : undefined,
      });
    }

    const footerMeta = extractFooterMetadata(grid, lastTransactionRowIndex + 1, fileName);
    const sortedDates = rows.map(r => r.date).sort();

    return {
      rows,
      metadata: {
        fileName,
        issuer: footerMeta.issuer,
        cardName: footerMeta.cardName,
        cardNumberMasked: footerMeta.cardNumberMasked,
        reportedBalance: footerMeta.reportedBalance ?? null,
        periodStart: sortedDates.length > 0 ? sortedDates[0] : undefined,
        periodEnd: sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : undefined,
        ignoredRowsCount,
      },
    };
  }
}
