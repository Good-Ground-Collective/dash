import { createHash } from 'node:crypto';

import type { DBAdapter, DBTransactionAdapter, Where } from 'better-auth';
import { z } from 'zod';

const deviceCodeModel = 'deviceCode';
const deviceCodeField = 'deviceCode';
const deviceCodeFieldSchema = z.object({ [deviceCodeField]: z.string() });

/** Keeps a bench's device code out of storage: the code is hashed with a one-way hash on every write and every lookup, so the stored value is never the code a bench holds. */
export class HashedDeviceCodes {
  /** Wraps an adapter so `deviceCode` rows are written and found by the hash of the code, including inside its transactions. Every other model passes through untouched. */
  wrap(adapter: DBAdapter): DBAdapter {
    return {
      ...this.wrapOperations(adapter),
      transaction: (callback) =>
        adapter.transaction((trx) => callback(this.wrapOperations(trx))),
    };
  }

  private wrapOperations(adapter: DBTransactionAdapter): DBTransactionAdapter {
    return {
      ...adapter,
      create: (data) =>
        adapter.create(
          data.model === deviceCodeModel
            ? { ...data, data: this.hashData(data.data) }
            : data,
        ),
      findOne: (data) =>
        adapter.findOne({ ...data, where: this.hashWhere(data) }),
      findMany: (data) =>
        adapter.findMany({ ...data, where: this.hashWhere(data) }),
      count: (data) => adapter.count({ ...data, where: this.hashWhere(data) }),
      update: (data) =>
        adapter.update({
          ...data,
          where: this.hashWhere(data),
          update: this.hashUpdate(data),
        }),
      updateMany: (data) =>
        adapter.updateMany({
          ...data,
          where: this.hashWhere(data),
          update: this.hashUpdate(data),
        }),
      delete: (data) =>
        adapter.delete({ ...data, where: this.hashWhere(data) }),
      deleteMany: (data) =>
        adapter.deleteMany({ ...data, where: this.hashWhere(data) }),
      consumeOne: (data) =>
        adapter.consumeOne({ ...data, where: this.hashWhere(data) }),
      incrementOne: (data) =>
        adapter.incrementOne({
          ...data,
          where: this.hashWhere(data),
          set:
            data.set === undefined
              ? undefined
              : this.hashUpdate({ model: data.model, update: data.set }),
        }),
    };
  }

  private hashUpdate<Update extends object>(data: {
    model: string;
    update: Update;
  }): Update {
    return data.model === deviceCodeModel
      ? this.hashData(data.update)
      : data.update;
  }

  private hashData<Data extends object>(data: Data): Data {
    const parsed = deviceCodeFieldSchema.safeParse(data);
    return parsed.success
      ? { ...data, [deviceCodeField]: this.hash(parsed.data.deviceCode) }
      : data;
  }

  private hashWhere(data: { model: string; where: Where[] }): Where[];
  private hashWhere(data: {
    model: string;
    where?: Where[] | undefined;
  }): Where[] | undefined;
  private hashWhere(data: {
    model: string;
    where?: Where[] | undefined;
  }): Where[] | undefined {
    if (data.model !== deviceCodeModel) {
      return data.where;
    }
    return data.where?.map((clause) =>
      clause.field === deviceCodeField
        ? { ...clause, value: this.hashValue(clause.value) }
        : clause,
    );
  }

  private hashValue(value: Where['value']): Where['value'] {
    const code = z.string().safeParse(value);
    if (code.success) {
      return this.hash(code.data);
    }
    const codes = z.array(z.string()).safeParse(value);
    return codes.success ? codes.data.map((each) => this.hash(each)) : value;
  }

  private hash(code: string): string {
    return createHash('sha256').update(code).digest('base64url');
  }
}
