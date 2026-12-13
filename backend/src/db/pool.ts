import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config({ path: "../infra/.env" });

export const pool = new Pool({
  host: process.env.APP_DB_HOST ?? process.env.POSTGRES_HOST ?? "127.0.0.1",
  port: Number(process.env.APP_DB_PORT ?? process.env.POSTGRES_PORT ?? 5433),
  database: process.env.POSTGRES_DB,
  user: process.env.APP_DB_USER,
  password: process.env.APP_DB_PASSWORD,
  allowExitOnIdle: true,
});