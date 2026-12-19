# Guide Drizzle ORM

Drizzle ORM est l'ORM PostgreSQL utilisé activement par le backend de DataForge Studio (`src/db/schema.ts`, `src/db/index.ts`, `src/db/repository.ts`).

## Approche SQL-first

Contrairement à Prisma qui repose sur un DSL propriétaire (`schema.prisma`) et un moteur de génération binaire, Drizzle déclare les tables directement en TypeScript et produit des requêtes SQL très proches du SQL natif.

```ts
import { pgTable, serial, varchar, integer, index } from 'drizzle-orm/pg-core';

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id).notNull(),
    status: varchar('status', { length: 255 }).notNull().default('pending'),
  },
  (table) => [index('idx_orders_user_id').on(table.userId)],
);
```

## Comparatif rapide : Prisma vs Drizzle

| Critère | Prisma | Drizzle |
| --- | --- | --- |
| Définition du schéma | DSL `schema.prisma` | TypeScript natif |
| Proximité SQL | Abstraction élevée | Très proche du SQL |
| Empreinte runtime | Plus importante | Très légère (serverless friendly) |
| Migrations | `prisma migrate` | `drizzle-kit push` / `generate` |
