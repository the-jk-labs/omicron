// SPDX-License-Identifier: AGPL-3.0-or-later
// Every file truncates its tables, so each worker gets its own database, named after DATABASE_URL's
// (`omicron_test_1`, `omicron_test_2`, …). Runs before the test file imports `@/config.ts`.
import process from "node:process";
import { config as loadDotenv } from "dotenv";
import postgres from "postgres";

loadDotenv({ quiet: true });

const url = new URL(process.env.DATABASE_URL!);
const name = `${url.pathname.slice(1)}_${process.env.VITEST_POOL_ID}`;

const sql = postgres(url.href, { max: 1 });
const [existing] = await sql`select 1 from pg_database where datname = ${name}`;
if (!existing) await sql`create database ${sql(name)}`;
await sql.end();

url.pathname = `/${name}`;
process.env.DATABASE_URL = url.href;
