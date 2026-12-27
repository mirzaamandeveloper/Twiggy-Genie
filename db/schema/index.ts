import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const dishVegTypeEnum = pgEnum("dish_veg_type", ["veg", "egg", "nonveg"]);
export const cartStatusEnum = pgEnum("cart_status", ["active", "closed"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: text("password_hash"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    check("users_email_normalized", sql`${table.email} = lower(btrim(${table.email}))`),
    check("users_email_nonempty", sql`length(${table.email}) > 0`),
  ],
);

export const userProfiles = pgTable(
  "user_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    city: varchar("city", { length: 120 }),
    address: varchar("address", { length: 500 }),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    defaultBudget: integer("default_budget").notNull().default(500),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("user_profiles_user_unique").on(table.userId),
    check("user_profiles_budget_nonnegative", sql`${table.defaultBudget} >= 0`),
    check(
      "user_profiles_coordinates_pair",
      sql`(${table.latitude} IS NULL) = (${table.longitude} IS NULL)`,
    ),
    check(
      "user_profiles_latitude_range",
      sql`${table.latitude} IS NULL OR (${table.latitude} BETWEEN -90 AND 90)`,
    ),
    check(
      "user_profiles_longitude_range",
      sql`${table.longitude} IS NULL OR (${table.longitude} BETWEEN -180 AND 180)`,
    ),
  ],
);

export const userDietaryPreferences = pgTable(
  "user_dietary_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    diet: dietEnum("diet").notNull().default("veg"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("user_dietary_preferences_user_unique").on(table.userId)],
);

export const userAllergens = pgTable(
  "user_allergens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    allergen: varchar("allergen", { length: 80 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("user_allergens_user_allergen_unique").on(table.userId, table.allergen),
    index("user_allergens_user_idx").on(table.userId),
    check(
      "user_allergens_normalized",
      sql`${table.allergen} = lower(btrim(${table.allergen})) AND length(${table.allergen}) > 0`,
    ),
  ],
);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("user_sessions_token_hash_unique").on(table.tokenHash),
    index("user_sessions_user_expiry_idx").on(table.userId, table.expiresAt),
    check("user_sessions_token_hash_length", sql`length(${table.tokenHash}) = 64`),
  ],
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    name: text("name").notNull(),
    city: varchar("city", { length: 120 }).notNull(),
    cuisine: varchar("cuisine", { length: 120 }).notNull(),
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: varchar("open_hours", { length: 120 }).notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("restaurants_city_idx").on(table.city),
    index("restaurants_cuisine_idx").on(table.cuisine),
    index("restaurants_open_city_idx").on(table.city, table.isOpen),
    check("restaurants_rating_range", sql`${table.rating} BETWEEN 0 AND 5`),
    check("restaurants_price_band_range", sql`${table.priceBand} BETWEEN 1 AND 4`),
    check("restaurants_latitude_range", sql`${table.lat} BETWEEN -90 AND 90`),
    check("restaurants_longitude_range", sql`${table.lng} BETWEEN -180 AND 180`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: varchar("id", { length: 32 }).primaryKey(),
    restaurantId: varchar("restaurant_id", { length: 32 })
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: dishVegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    allergenDataComplete: boolean("allergen_data_complete").notNull().default(false),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("dishes_restaurant_idx").on(table.restaurantId),
    index("dishes_veg_price_idx").on(table.vegType, table.price),
    index("dishes_jain_friendly_idx").on(table.jainFriendly),
    index("dishes_allergens_gin_idx").using("gin", table.allergens),
    check("dishes_spice_level_range", sql`${table.spiceLevel} BETWEEN 0 AND 5`),
    check("dishes_price_positive", sql`${table.price} > 0`),
    check("dishes_prep_minutes_positive", sql`${table.prepMinutes} > 0`),
    check("dishes_rating_range", sql`${table.rating} BETWEEN 0 AND 5`),
  ],
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: varchar("restaurant_id", { length: 32 }).references(
      () => restaurants.id,
      { onDelete: "set null" },
    ),
    status: cartStatusEnum("status").notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    index("carts_user_status_idx").on(table.userId, table.status),
    uniqueIndex("carts_one_active_per_user")
      .on(table.userId)
      .where(sql`${table.status} = 'active'`),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: varchar("dish_id", { length: 32 })
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull().default(1),
    unitPriceSnapshot: integer("unit_price_snapshot").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("cart_items_cart_dish_unique").on(table.cartId, table.dishId),
    index("cart_items_dish_idx").on(table.dishId),
    check("cart_items_quantity_positive", sql`${table.quantity} > 0`),
    check("cart_items_price_positive", sql`${table.unitPriceSnapshot} > 0`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderNumber: varchar("order_number", { length: 40 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    cartId: uuid("cart_id").references(() => carts.id, { onDelete: "set null" }),
    restaurantId: varchar("restaurant_id", { length: 32 }).references(
      () => restaurants.id,
      { onDelete: "set null" },
    ),
    restaurantName: text("restaurant_name").notNull(),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    subtotal: integer("subtotal").notNull(),
    total: integer("total").notNull(),
    deliveryContactName: varchar("delivery_contact_name", { length: 120 }).notNull(),
    deliveryAddress: varchar("delivery_address", { length: 500 }).notNull(),
    deliveryCity: varchar("delivery_city", { length: 120 }).notNull(),
    deliveryLatitude: doublePrecision("delivery_latitude"),
    deliveryLongitude: doublePrecision("delivery_longitude"),
    estimatedDeliveryMinutes: integer("estimated_delivery_minutes"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("orders_order_number_unique").on(table.orderNumber),
    index("orders_user_placed_idx").on(table.userId, table.placedAt),
    index("orders_status_placed_idx").on(table.status, table.placedAt),
    check("orders_subtotal_nonnegative", sql`${table.subtotal} >= 0`),
    check("orders_total_equals_subtotal", sql`${table.total} = ${table.subtotal}`),
    check(
      "orders_delivery_coordinates_pair",
      sql`(${table.deliveryLatitude} IS NULL) = (${table.deliveryLongitude} IS NULL)`,
    ),
    check(
      "orders_delivery_latitude_range",
      sql`${table.deliveryLatitude} IS NULL OR ${table.deliveryLatitude} BETWEEN -90 AND 90`,
    ),
    check(
      "orders_delivery_longitude_range",
      sql`${table.deliveryLongitude} IS NULL OR ${table.deliveryLongitude} BETWEEN -180 AND 180`,
    ),
    check(
      "orders_eta_positive",
      sql`${table.estimatedDeliveryMinutes} IS NULL OR ${table.estimatedDeliveryMinutes} > 0`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: varchar("dish_id", { length: 32 }).references(() => dishes.id, {
      onDelete: "set null",
    }),
    dishName: text("dish_name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: integer("line_total").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("order_items_order_idx").on(table.orderId),
    check("order_items_unit_price_positive", sql`${table.unitPrice} > 0`),
    check("order_items_quantity_positive", sql`${table.quantity} > 0`),
    check(
      "order_items_line_total_matches",
      sql`${table.lineTotal} = ${table.unitPrice} * ${table.quantity}`,
    ),
  ],
);

export const orderStatusEvents = pgTable(
  "order_status_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatusEnum("from_status"),
    toStatus: orderStatusEnum("to_status").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("order_status_events_order_created_idx").on(table.orderId, table.createdAt),
  ],
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    cartFingerprint: varchar("cart_fingerprint", { length: 64 }).notNull(),
    total: integer("total").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    highValueApprovedAt: timestamp("high_value_approved_at", {
      withTimezone: true,
    }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("order_confirmations_token_hash_unique").on(table.tokenHash),
    index("order_confirmations_user_cart_idx").on(table.userId, table.cartId),
    index("order_confirmations_expiry_idx").on(table.expiresAt),
    check("order_confirmations_hash_length", sql`length(${table.tokenHash}) = 64`),
    check(
      "order_confirmations_fingerprint_length",
      sql`length(${table.cartFingerprint}) = 64`,
    ),
    check("order_confirmations_total_nonnegative", sql`${table.total} >= 0`),
  ],
);

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("mcp_tokens_hash_unique").on(table.tokenHash),
    index("mcp_tokens_user_expiry_idx").on(table.userId, table.expiresAt),
    check("mcp_tokens_hash_length", sql`length(${table.tokenHash}) = 64`),
  ],
);

export const authRateLimits = pgTable(
  "auth_rate_limits",
  {
    bucketHash: varchar("bucket_hash", { length: 64 }).notNull(),
    action: varchar("action", { length: 32 }).notNull(),
    hitCount: integer("hit_count").notNull(),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({
      name: "auth_rate_limits_pk",
      columns: [table.bucketHash, table.action],
    }),
    index("auth_rate_limits_updated_idx").on(table.updatedAt),
    check("auth_rate_limits_bucket_hash_length", sql`length(${table.bucketHash}) = 64`),
    check("auth_rate_limits_hit_count_positive", sql`${table.hitCount} > 0`),
  ],
);

export const usersRelations = relations(users, ({ many, one }) => ({
  profile: one(userProfiles),
  dietaryPreference: one(userDietaryPreferences),
  allergens: many(userAllergens),
  sessions: many(userSessions),
  mcpTokens: many(mcpTokens),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
  user: one(users, { fields: [userProfiles.userId], references: [users.id] }),
}));

export const userDietaryPreferencesRelations = relations(
  userDietaryPreferences,
  ({ one }) => ({
    user: one(users, {
      fields: [userDietaryPreferences.userId],
      references: [users.id],
    }),
  }),
);

export const userAllergensRelations = relations(userAllergens, ({ one }) => ({
  user: one(users, { fields: [userAllergens.userId], references: [users.id] }),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, { fields: [userSessions.userId], references: [users.id] }),
}));

export const restaurantsRelations = relations(restaurants, ({ many }) => ({
  dishes: many(dishes),
}));

export const dishesRelations = relations(dishes, ({ one }) => ({
  restaurant: one(restaurants, {
    fields: [dishes.restaurantId],
    references: [restaurants.id],
  }),
}));

export const cartsRelations = relations(carts, ({ one, many }) => ({
  user: one(users, { fields: [carts.userId], references: [users.id] }),
  restaurant: one(restaurants, {
    fields: [carts.restaurantId],
    references: [restaurants.id],
  }),
  items: many(cartItems),
  confirmations: many(orderConfirmations),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, { fields: [cartItems.cartId], references: [carts.id] }),
  dish: one(dishes, { fields: [cartItems.dishId], references: [dishes.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  cart: one(carts, { fields: [orders.cartId], references: [carts.id] }),
  restaurant: one(restaurants, {
    fields: [orders.restaurantId],
    references: [restaurants.id],
  }),
  items: many(orderItems),
  statusEvents: many(orderStatusEvents),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  dish: one(dishes, { fields: [orderItems.dishId], references: [dishes.id] }),
}));

export const orderStatusEventsRelations = relations(orderStatusEvents, ({ one }) => ({
  order: one(orders, {
    fields: [orderStatusEvents.orderId],
    references: [orders.id],
  }),
}));

export const orderConfirmationsRelations = relations(
  orderConfirmations,
  ({ one }) => ({
    user: one(users, {
      fields: [orderConfirmations.userId],
      references: [users.id],
    }),
    cart: one(carts, {
      fields: [orderConfirmations.cartId],
      references: [carts.id],
    }),
  }),
);

export const mcpTokensRelations = relations(mcpTokens, ({ one }) => ({
  user: one(users, { fields: [mcpTokens.userId], references: [users.id] }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserProfile = typeof userProfiles.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type NewRestaurant = typeof restaurants.$inferInsert;
export type Dish = typeof dishes.$inferSelect;
export type NewDish = typeof dishes.$inferInsert;
