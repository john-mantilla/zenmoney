import { BudgetRepository } from '@domain/repositories/BudgetRepository';
import { Budget, CreateBudgetInput } from '@domain/entities/Budget';
import { LocalDatabase } from '../local/LocalDatabase';

export class SqliteBudgetRepository implements BudgetRepository {
  private getDb() {
    return LocalDatabase.getDb();
  }

  async getById(id: string): Promise<Budget | null> {
    const db = this.getDb();
    const row = await db.getFirstAsync<any>('SELECT * FROM budgets WHERE id = ?;', [id]);
    if (!row) return null;
    return this.toDomain(row);
  }

  async getAll(): Promise<Budget[]> {
    const db = this.getDb();
    const rows = await db.getAllAsync<any>('SELECT * FROM budgets;');
    return rows.map(this.toDomain);
  }

  async getByMonth(year: number, month: number): Promise<Budget[]> {
    const db = this.getDb();
    const rows = await db.getAllAsync<any>('SELECT * FROM budgets WHERE year = ? AND month = ?;', [year, month]);
    return rows.map(this.toDomain);
  }

  async create(input: CreateBudgetInput): Promise<Budget> {
    const db = this.getDb();
    const familyGroupId = (input as any).familyGroupId || 'offline-family';
    const ownerUserId = input.scope === 'individual' ? ((input as any).ownerUserId || 'offline-user') : null;
    const isOverrideInt = input.isOverride ? 1 : 0;

    // Verificar si ya existe un registro para evitar duplicados en SQLite
    const existing = await db.getFirstAsync<any>(
      `SELECT id FROM budgets 
       WHERE category_id = ? AND year = ? AND month = ? AND scope = ? 
       AND COALESCE(owner_user_id, '') = COALESCE(?, '')
       AND is_override = ?;`,
      [input.categoryId, input.year, input.month, input.scope || 'family', ownerUserId, isOverrideInt]
    );

    if (existing) {
      return this.update(existing.id, input);
    }

    const id = (input as any).id || Math.random().toString(36).substring(2, 15);
    const createdAt = new Date().toISOString();
    const hasRolloverInt = input.hasRollover ? 1 : 0;
    const overrideReason = input.overrideReason || null;

    await db.runAsync(
      `INSERT INTO budgets (id, family_group_id, category_id, amount_limit, year, month, scope, owner_user_id, has_rollover, is_override, override_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        familyGroupId,
        input.categoryId,
        input.amountLimit,
        input.year,
        input.month,
        input.scope || 'family',
        ownerUserId,
        hasRolloverInt,
        isOverrideInt,
        overrideReason,
        createdAt
      ]
    );

    return {
      id,
      familyGroupId,
      categoryId: input.categoryId,
      amountLimit: input.amountLimit,
      year: input.year,
      month: input.month,
      scope: input.scope || 'family',
      ownerUserId,
      hasRollover: Boolean(input.hasRollover),
      isOverride: Boolean(input.isOverride),
      overrideReason: input.overrideReason,
      createdAt
    };
  }

  async update(id: string, data: Partial<CreateBudgetInput>): Promise<Budget> {
    const db = this.getDb();
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error(`Presupuesto no encontrado: ${id}`);
    }

    const amountLimit = data.amountLimit !== undefined ? data.amountLimit : existing.amountLimit;
    const year = data.year !== undefined ? data.year : existing.year;
    const month = data.month !== undefined ? data.month : existing.month;
    const scope = data.scope !== undefined ? data.scope : existing.scope;
    const hasRollover = data.hasRollover !== undefined ? data.hasRollover : existing.hasRollover;
    const hasRolloverInt = hasRollover ? 1 : 0;
    const isOverride = data.isOverride !== undefined ? data.isOverride : existing.isOverride;
    const isOverrideInt = isOverride ? 1 : 0;
    const overrideReason = data.overrideReason !== undefined ? data.overrideReason : existing.overrideReason;

    await db.runAsync(
      `UPDATE budgets SET amount_limit = ?, year = ?, month = ?, scope = ?, has_rollover = ?, is_override = ?, override_reason = ? WHERE id = ?;`,
      [amountLimit, year, month, scope, hasRolloverInt, isOverrideInt, overrideReason || null, id]
    );

    return {
      ...existing,
      amountLimit,
      year,
      month,
      scope,
      hasRollover: Boolean(hasRollover),
      isOverride: Boolean(isOverride),
      overrideReason: overrideReason || undefined,
    };
  }

  async delete(id: string): Promise<void> {
    const db = this.getDb();
    await db.runAsync('DELETE FROM budgets WHERE id = ?;', [id]);
  }

  async bulkSave(budgets: Budget[]): Promise<void> {
    if (!budgets || budgets.length === 0) return;
    const db = this.getDb();

    const runInserts = async () => {
      for (const b of budgets) {
        await db.runAsync(
          `INSERT OR REPLACE INTO budgets (id, family_group_id, category_id, amount_limit, year, month, scope, owner_user_id, has_rollover, is_override, override_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            b.id,
            b.familyGroupId,
            b.categoryId,
            b.amountLimit,
            b.year,
            b.month,
            b.scope,
            b.ownerUserId,
            b.hasRollover ? 1 : 0,
            b.isOverride ? 1 : 0,
            b.overrideReason || null,
            b.createdAt
          ]
        );
      }
    };

    if (typeof (db as any).withTransactionAsync === 'function') {
      await (db as any).withTransactionAsync(runInserts);
    } else {
      await runInserts();
    }
  }

  async syncWithRemote(remoteBudgets: Budget[], year?: number, month?: number): Promise<void> {
    const db = this.getDb();
    await this.bulkSave(remoteBudgets);

    const remoteIds = remoteBudgets.map(b => b.id);
    let query = `DELETE FROM budgets WHERE id NOT IN (SELECT record_id FROM sync_actions_queue WHERE table_name = 'budgets')`;
    const params: any[] = [];

    if (year !== undefined && month !== undefined) {
      query += ' AND year = ? AND month = ?';
      params.push(year, month);
    }

    if (remoteIds.length > 0) {
      const placeholders = remoteIds.map(() => '?').join(',');
      query += ` AND id NOT IN (${placeholders})`;
      params.push(...remoteIds);
    }

    await db.runAsync(query + ';', params);
  }

  async getUnsynced(): Promise<Budget[]> {
    const db = this.getDb();
    const rows = await db.getAllAsync<any>(
      `SELECT * FROM budgets WHERE id IN (SELECT record_id FROM sync_actions_queue WHERE table_name = 'budgets' AND action_type = 'INSERT');`
    );
    return rows.map(row => this.toDomain(row));
  }

  public toDomain(row: any): Budget {
    return {
      id: row.id,
      familyGroupId: row.family_group_id,
      categoryId: row.category_id,
      amountLimit: row.amount_limit,
      year: row.year,
      month: row.month,
      scope: row.scope,
      ownerUserId: row.owner_user_id,
      hasRollover: row.has_rollover === 1 || row.has_rollover === true || row.has_rollover === 'true',
      isOverride: row.is_override === 1 || row.is_override === true || row.is_override === 'true',
      overrideReason: row.override_reason || undefined,
      createdAt: row.created_at
    };
  }
}
