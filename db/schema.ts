// db/schema.ts
import {
  pgTable,
  serial,
  text,
  timestamp,
  doublePrecision,
  integer,
  boolean,
  primaryKey,
  pgEnum,
  customType,
} from "drizzle-orm/pg-core";

const geographyPoint = customType<{ data: string }>({
  dataType() {
    return "geography(Point, 4326)";
  },
});

export const roleEnum = pgEnum("role", ["user", "manager", "admin"]);
export const tradeTypeEnum = pgEnum("trade_type", ["PERP", "BINARY"]);
export const sideEnum = pgEnum("side", ["LONG", "SHORT", "CALL", "PUT"]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").default("user").notNull(),
  tonAddress: text("ton_address"),
  age: integer("age"),
  educationLevel: text("education_level"),
  build: text("build"),
  preferences: text("preferences"),
  photos: text("photos").array(),
  location: geographyPoint("location"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const marketCandles = pgTable(
  "market_candles",
  {
    symbol: text("symbol").notNull(),
    timeframe: text("timeframe").notNull(),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    open: doublePrecision("open").notNull(),
    high: doublePrecision("high").notNull(),
    low: doublePrecision("low").notNull(),
    close: doublePrecision("close").notNull(),
    volume: doublePrecision("volume").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.symbol, table.timestamp] }),
  })
);

export const wallets = pgTable("wallets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  usdkBalance: doublePrecision("usdk_balance").default(0).notNull(),
  perpMargin: doublePrecision("perp_margin").default(0).notNull(),
  binaryBalance: doublePrecision("binary_balance").default(0).notNull(),
  stakedUsdk: doublePrecision("staked_usdk").default(0).notNull(),
  tonSubwalletAddress: text("ton_subwallet_address"),
});

export const usdkLedger = pgTable("usdk_ledger", {
  id: serial("id").primaryKey(),
  txHash: text("tx_hash").notNull().unique(),
  prevHash: text("prev_hash").notNull(),
  fromUserId: integer("from_user_id"),
  toUserId: integer("to_user_id"),
  amount: doublePrecision("amount").notNull(),
  txType: text("tx_type").notNull(), // TRADE_FEE, PAYOUT, DEPOSIT, WITHDRAW, ESCROW, STAKE, TRANSFER
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const positions = pgTable("positions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  symbol: text("symbol").notNull(),
  type: tradeTypeEnum("type").notNull(),
  side: sideEnum("side").notNull(),
  amount: doublePrecision("amount").notNull(),
  leverage: integer("leverage").default(1),
  entryPrice: doublePrecision("entry_price").notNull(),
  commissionOrPayout: doublePrecision("commission_or_payout").notNull(),
  expiresAt: timestamp("expires_at"),
  isOpen: boolean("is_open").default(true).notNull(),
  pnl: doublePrecision("pnl").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const sokoListings = pgTable("soko_listings", {
  id: serial("id").primaryKey(),
  sellerId: integer("seller_id").references(() => users.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  priceUsdk: doublePrecision("price_usdk").notNull(),
  location: geographyPoint("location"),
  escrowStatus: text("escrow_status").default("OPEN"), // OPEN, LOCKED, RELEASED, DISPUTED
  buyerId: integer("buyer_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const matches = pgTable("matches", {
  id: serial("id").primaryKey(),
  userAId: integer("user_a_id").references(() => users.id).notNull(),
  userBId: integer("user_b_id").references(() => users.id).notNull(),
  status: text("status").default("PENDING"), // PENDING, MATCHED, REJECTED
  createdAt: timestamp("created_at").defaultNow(),
});

export const rentals = pgTable("rentals", {
  id: serial("id").primaryKey(),
  hostId: integer("host_id").references(() => users.id).notNull(),
  title: text("title").notNull(),
  nightlyRateUsdk: doublePrecision("nightly_rate_usdk").notNull(),
  location: geographyPoint("location"),
  isAvailable: boolean("is_available").default(true),
});
