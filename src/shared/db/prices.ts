// "Today's price of a printing" is written once, here (refactor P03). The price_snapshots table
// belongs to the catalog module, but queries in every module read it, and a query may import only
// the kernel, db and card-search (ADR 0009), so the SQL fragments live in db. Lint keeps the table's
// name out of every other template string.
//
// Each function returns a fragment to place inside a larger `sql` template. Its arguments are SQL
// text that names a column or expression of the caller's query: `"p.id"` or sql`p.id`. Pass only
// code literals, never user input (a string is inserted as it is).
import { sql, type SQL } from "drizzle-orm";

type SqlText = string | SQL;

const text = (value: SqlText): SQL => (typeof value === "string" ? sql.raw(value) : value);

/**
 * One row per finish, with that finish's newest price: columns `finish` and `usd_cents`.
 * Use it as `join lateral ${latestPriceRows("p.id")} latest on true`.
 */
export function latestPriceRows(printing: SqlText): SQL {
  return sql`(select lp.finish, lp.usd_cents
                from latest_prices lp
               where lp.printing_id = ${text(printing)})`;
}

/** The newest price of a printing in one finish (null when unpriced), as a scalar. */
export function latestPrice(printing: SqlText, finish: SqlText): SQL {
  return sql`(select lp.usd_cents from latest_prices lp
               where lp.printing_id = ${text(printing)} and lp.finish = ${text(finish)})`;
}

/** Left join `latest_prices` for one (printing, finish) pair so Postgres can hash-join. */
export function latestPriceJoin(printing: SqlText, finish: SqlText, alias = "lp"): SQL {
  const tableAlias = sql.raw(alias);
  return sql`left join latest_prices ${tableAlias} on ${tableAlias}.printing_id = ${text(printing)} and ${tableAlias}.finish = ${text(finish)}`;
}

/** The newest price in the printing's cheapest finish (null when unpriced), as a scalar. */
export function cheapestPrice(printing: SqlText): SQL {
  return sql`(select min(lp.usd_cents) from latest_prices lp
               where lp.printing_id = ${text(printing)})`;
}

/** A JSON object `{ finish: usd_cents }` of the newest price of each finish, as a scalar. */
export function latestPricesByFinish(printing: SqlText): SQL {
  return sql`(select jsonb_object_agg(lp.finish, lp.usd_cents)
                from latest_prices lp
               where lp.printing_id = ${text(printing)})`;
}

/** The price from the printing's newest snapshot day, any finish (cheapest that day), as a scalar. */
export function newestDayPrice(printing: SqlText): SQL {
  return sql`(select lp.usd_cents from latest_prices lp
               where lp.printing_id = ${text(printing)}
               order by lp.day desc, lp.usd_cents asc limit 1)`;
}

/** The newest price, nonfoil preferred over any other finish (a hint, such as for auto-pick). */
export function nonfoilFirstPrice(printing: SqlText): SQL {
  return sql`(select lp.usd_cents from latest_prices lp
               where lp.printing_id = ${text(printing)}
               order by (lp.finish = 'nonfoil') desc, lp.day desc limit 1)`;
}

/** The newest price (`usd_cents`) and its day (`day`) of a printing in a finish: a one-row set. */
export function latestSnapshot(printing: SqlText, finish: SqlText): SQL {
  return sql`(select lp.usd_cents, lp.day from latest_prices lp
               where lp.printing_id = ${text(printing)} and lp.finish = ${text(finish)})`;
}

/** The newest day any price was recorded, as a scalar (null before the first sync). */
export function newestPriceDay(): SQL {
  return sql`(select max(day) from latest_prices)`;
}

/** Every price recorded on the newest day: columns `printing_id`, `finish`, `usd_cents`. */
export function newestDayPrices(): SQL {
  return sql`(select printing_id, finish, usd_cents from latest_prices
               where day = ${newestPriceDay()})`;
}
