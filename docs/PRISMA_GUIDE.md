# Guide Prisma ORM

DataForge Studio intègre un générateur dynamique de fichiers `schema.prisma` depuis le Concepteur ERD.

## Structure d'un schéma Prisma

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique
  orders    Order[]
  createdAt DateTime @default(now())
  @@map("users")
}

model Order {
  id        Int      @id @default(autoincrement())
  userId    Int
  total     Decimal
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
  @@map("orders")
}
```

## Commandes courantes

- `npx prisma validate` : vérifie la validité syntaxique du schéma.
- `npx prisma generate` : régénère le client TypeScript typé.
- `npx prisma migrate dev --name init` : crée et applique une migration en développement.
- `npx prisma migrate deploy` : applique les migrations en production.

## Bonnes pratiques

- Indexer systématiquement les colonnes de clés étrangères (`@@index([userId])`).
- Mapper les noms SQL en `snake_case` via `@@map` et `@map`.
- Limiter les chargements imbriqués pour éviter les requêtes N+1 ou les sur-extractions mémoire.
- **Note** : dans le runtime hébergé de cette instance DataForge Studio, l'ORM actif côté backend est Drizzle ORM (`src/db/schema.ts`).
