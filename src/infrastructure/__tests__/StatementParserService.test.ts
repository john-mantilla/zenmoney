import { describe, it, expect } from 'vitest';
import {
  StatementParserService,
  parseStatementMoney,
  parseStatementDate,
} from '@infrastructure/services/StatementParserService';

const REDEBAN_SAMPLE = `Fecha de Transacción,Hora,Ubicación,Tipo de Transacción,Bolsillo,Valor de la Transacción,Respuesta de la Transacción ,Valor Comisión,Valor impuesto
,,,,,,,,(Valor 4x1.000)
28/11/2026,11:24 AM ,OXXO CHICAMOCHA ANGA          ,COMPRA                        ,Ahorros11,"6,250.00",APROBADA  ,.00,25.00
26/11/2026,06:56 PM ,DAVI PORTAL PYMES BOGOTA      ,ABONO EN LINEA                ,Ahorros11,"2,200,000.00",APROBADA  ,.00,.00
25/11/2026,05:53 PM ,DOMIORIENTE CONUCOS MANGA     ,COMPRA                        ,Ahorros11,"49,800.00",RECHAZADA ,.00,.00
22/11/2026,03:04 PM ,TIENDA D1 GIRON EL LLA        ,COMPRA                        ,Ahorros11,"85,990.00",APROBADA  ,.00,343.96
22/11/2026,01:19 PM ,SUPERMERCADO MAS POR M        ,COMPRA                        ,Ahorros11,"22,650.00",APROBADA  ,.00,90.60,,,,
,,,,
,,,Reporte Movimiento Transacciones,
,,,01/11/26-28/11/26,
,,,,
,Generador por:,****6042,Fecha Generación: ,46354.530949548614
,,,,
,Información General,,,
,Emisor,REDEBAN,,
,Archivo,MOV_511614******98663.xls,,
,,,,
,Nombre de Tarjeta,Alimentacion,,
,,,,
,Saldo,"$2,558,233.53",,
,,,,
,Número de Tarjeta,511614******98663,,`;

describe('StatementParserService', () => {
  const parser = new StatementParserService();

  it('parsea correctamente el extracto real de Redeban (.xls con contenido CSV)', () => {
    const parsed = parser.parse(REDEBAN_SAMPLE, 'MOV_511614******98663.xls');

    // La fila RECHAZADA debe ser ignorada (quedan 4 válidas)
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.metadata.ignoredRowsCount).toBe(1);

    // Verificar fila de compra
    expect(parsed.rows[0]).toMatchObject({
      date: '2026-11-28',
      description: 'OXXO CHICAMOCHA ANGA',
      type: 'expense',
      amount: 6250,
      feeAmount: 0,
      taxAmount: 25,
    });

    // Verificar fila de abono (income)
    expect(parsed.rows[1]).toMatchObject({
      date: '2026-11-26',
      description: 'DAVI PORTAL PYMES BOGOTA',
      type: 'income',
      amount: 2200000,
    });

    // Verificar metadatos del pie
    expect(parsed.metadata.issuer).toBe('REDEBAN');
    expect(parsed.metadata.cardName).toBe('Alimentacion');
    expect(parsed.metadata.reportedBalance).toBe(2558233.53);
    expect(parsed.metadata.periodStart).toBe('2026-11-22');
    expect(parsed.metadata.periodEnd).toBe('2026-11-28');
  });

  it('normaliza formatos numéricos y fechas variadas', () => {
    expect(parseStatementMoney('"$2,558,233.53"')).toBe(2558233.53);
    expect(parseStatementMoney('.00')).toBe(0);
    expect(parseStatementMoney('2.200.000,00')).toBe(2200000);
    expect(parseStatementMoney('(45,000)')).toBe(-45000);

    expect(parseStatementDate('28/11/2026')).toBe('2026-11-28');
    expect(parseStatementDate('2026-11-22')).toBe('2026-11-22');
    expect(parseStatementDate('01/11/26')).toBe('2026-11-01');
  });
});
