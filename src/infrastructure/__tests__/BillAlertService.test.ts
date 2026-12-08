import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockGetAll = vi.fn();
const mockScheduleNotificationAsync = vi.fn();
const mockCancelScheduledNotificationAsync = vi.fn();
const mockGetItem = vi.fn();
const mockSetItem = vi.fn();
const mockRemoveItem = vi.fn();

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (...args: any[]) => mockGetItem(...args),
    setItem: (...args: any[]) => mockSetItem(...args),
    removeItem: (...args: any[]) => mockRemoveItem(...args),
  },
}));

vi.mock('@/src/data/repositories/HybridTransactionRepository', () => ({
  HybridTransactionRepository: class {
    getAll = mockGetAll;
  },
}));

vi.mock('../services/BudgetAlertService', () => ({
  BudgetAlertService: {
    requestPermissions: vi.fn().mockResolvedValue(true),
  },
}));

import { BillAlertService } from '../services/BillAlertService';

const makeTodayStr = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

describe('BillAlertService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    BillAlertService.setNotificationModule({
      scheduleNotificationAsync: mockScheduleNotificationAsync,
      cancelScheduledNotificationAsync: mockCancelScheduledNotificationAsync,
      SchedulableTriggerInputTypes: {
        DATE: 'date',
        TIME_INTERVAL: 'timeInterval',
      },
    });
    mockScheduleNotificationAsync.mockResolvedValue('notif-bill-1');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('programa la alerta con trigger DATE para las 2:00 PM cuando aún es antes de las 14:00', async () => {
    const morning = new Date(2026, 11, 7, 9, 30, 0);
    vi.setSystemTime(morning);
    const todayStr = makeTodayStr(morning);

    mockGetItem.mockResolvedValue(null);
    mockGetAll.mockResolvedValue([
      {
        id: 'bill-1',
        amount: 120000,
        description: 'Internet',
        status: 'pending',
        transactionDate: todayStr,
        aiMetadata: { isBill: true, dueDate: todayStr },
      },
    ]);

    await BillAlertService.scheduleBillAlerts();

    expect(mockScheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const callArg = mockScheduleNotificationAsync.mock.calls[0][0];
    expect(callArg.content.data).toEqual({ screen: 'bills' });
    expect(callArg.trigger).toEqual({
      type: 'date',
      date: new Date(2026, 11, 7, 14, 0, 0),
    });
  });

  it('cancela alertas previas y limpia la firma cuando ya no hay facturas por vencer hoy', async () => {
    const morning = new Date(2026, 11, 7, 11, 0, 0);
    vi.setSystemTime(morning);

    mockGetAll.mockResolvedValue([]);
    mockGetItem.mockResolvedValueOnce(JSON.stringify(['notif-bill-1']));

    await BillAlertService.scheduleBillAlerts();

    expect(mockCancelScheduledNotificationAsync).toHaveBeenCalledWith('notif-bill-1');
    expect(mockRemoveItem).toHaveBeenCalledWith('zenmoney:scheduled_bill_notification_ids');
    expect(mockRemoveItem).toHaveBeenCalledWith('zenmoney:last_notified_bill_signature');
    expect(mockScheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('no reprograma si la firma del día ya fue notificada', async () => {
    const morning = new Date(2026, 11, 7, 10, 0, 0);
    vi.setSystemTime(morning);
    const todayStr = makeTodayStr(morning);

    mockGetAll.mockResolvedValue([
      {
        id: 'bill-1',
        amount: 120000,
        description: 'Internet',
        status: 'pending',
        transactionDate: todayStr,
        aiMetadata: { isBill: true, dueDate: todayStr },
      },
    ]);
    mockGetItem.mockResolvedValue(`${todayStr}_1_120000`);

    await BillAlertService.scheduleBillAlerts();

    expect(mockScheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
