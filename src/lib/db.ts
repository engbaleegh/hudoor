import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const store = globalThis as unknown as { prisma?: PrismaClient };

function create() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL غير مضبوط");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 5 }) });
}

/** يُنشأ عند أول استعلام، حتى يكتمل بناء الموقع دون قاعدة بيانات. */
export const db = new Proxy({} as PrismaClient, {
  get(_, key) {
    store.prisma ??= create();
    const value = Reflect.get(store.prisma, key);
    return typeof value === "function" ? value.bind(store.prisma) : value;
  },
});
