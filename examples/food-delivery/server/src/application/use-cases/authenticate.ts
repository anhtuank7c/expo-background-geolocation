import type { Customer, Driver } from '../../domain/entities';
import type {
  CustomerRepository,
  DriverRepository,
  IdGenerator,
  TokenService,
} from '../../domain/ports';

export interface AuthResult<T> {
  readonly token: string;
  readonly profile: T;
}

/**
 * Demo authentication. A real system verifies credentials against an identity
 * provider; here "logging in" simply provisions (idempotently) a driver or
 * customer and mints a JWT. The driver's token is exactly what the app feeds to
 * `BackgroundGeolocation.ready({ authorization: { accessToken } })`, so the
 * tracking upload is authenticated by the same mechanism.
 */
export class AuthenticateDriver {
  constructor(
    private readonly drivers: DriverRepository,
    private readonly tokens: TokenService,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: { id?: string; name: string; vehicle: string }): Promise<AuthResult<Driver>> {
    const id = input.id ?? this.ids.next();
    const existing = await this.drivers.findById(id);
    const driver: Driver = existing ?? {
      id,
      name: input.name,
      vehicle: input.vehicle,
      status: 'available',
    };
    if (!existing) await this.drivers.upsert(driver);
    return { token: this.tokens.issue({ sub: driver.id, role: 'driver' }), profile: driver };
  }
}

export class AuthenticateCustomer {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly tokens: TokenService,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: { id?: string; name: string }): Promise<AuthResult<Customer>> {
    const id = input.id ?? this.ids.next();
    const existing = await this.customers.findById(id);
    const customer: Customer = existing ?? { id, name: input.name };
    if (!existing) await this.customers.upsert(customer);
    return { token: this.tokens.issue({ sub: customer.id, role: 'customer' }), profile: customer };
  }
}
