import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { productCardSelect } from "../../src/lib/product-query.ts";
import { productOffer } from "../../src/lib/product-configuration.ts";

const port = process.env.OPS03_REHEARSAL_PORT;
const database = process.env.OPS03_REHEARSAL_DATABASE;
const secret = process.env.OPS03_SYNTHETIC_APP_PASSWORD;
assert.match(port ?? "", /^\d{4,5}$/);
assert.ok(Number(port) <= 65535);
assert.match(database ?? "", /^ops01_restore_[a-f0-9]{32}$/);
assert.match(secret ?? "", /^[a-f0-9]{64}$/);
assert.equal(process.env.DATABASE_URL, undefined);
const url = new URL("postgresql://app_3dkid@127.0.0.1");
url.port = port;
url.pathname = "/" + database;
url.password = secret;
url.searchParams.set("connect_timeout", "5");

const prisma = new PrismaClient({ datasourceUrl: url.href });
try {
  await prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const [identity] = await tx.$queryRaw`SELECT current_database() database, current_user role,
      host(inet_server_addr()) host, inet_server_port() port`;
    assert.deepEqual(identity, { database, role: "app_3dkid", host: "127.0.0.1", port: Number(port) });
    const product = await tx.product.findUnique({ where: { id: "ops02_p_2" }, select: productCardSelect });
    assert.ok(product);
    assert.equal(productOffer(product).hasColorOptions, true);
    assert.equal((await tx.customerCart.findUniqueOrThrow({ where: { userId: "ops02_customer_b" } })).lines.length, 1);
    assert.equal((await tx.order.findUniqueOrThrow({ where: { id: "ops02_paid_order" }, select: { paymentStatus: true, items: true } })).items[0].quantity, 1);
    assert.equal((await tx.orderNotification.findUniqueOrThrow({ where: { id: "ops03_notification" } })).state, "RETRY");
  });
  console.log("PASS restored database serves the real Prisma projection, product offer, variant cart, order snapshot and outbox.");
} catch {
  console.error("OPS03_RESTORED_PRISMA_CHECK_FAILED");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
