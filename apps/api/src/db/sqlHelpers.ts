import { type SQL, sql } from 'drizzle-orm';

// SQLite has no array type. Passing the list as one JSON parameter works with zero elements
// and stays clear of D1's limit of 100 bound parameters per query.
export const inList = (column: SQL, values: string[]) => sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
