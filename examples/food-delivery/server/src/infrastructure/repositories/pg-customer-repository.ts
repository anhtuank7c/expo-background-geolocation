import type { Pool, PoolClient } from 'pg';
import type { Customer } from '../../domain/entities';
import type { CustomerRepository } from '../../domain/ports';

interface CustomerRow {
  id: string;
  name: string;
}

export class PgCustomerRepository implements CustomerRepository {
  constructor(private readonly db: Pool | PoolClient) {}

  async findById(id: string): Promise<Customer | null> {
    const { rows } = await this.db.query<CustomerRow>(
      'SELECT id, name FROM customers WHERE id = $1',
      [id],
    );
    return rows[0] ? { id: rows[0].id, name: rows[0].name } : null;
  }

  async upsert(customer: Customer): Promise<void> {
    await this.db.query(
      `INSERT INTO customers (id, name) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
      [customer.id, customer.name],
    );
  }
}
