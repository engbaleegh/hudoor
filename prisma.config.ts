import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // generate لا يحتاج قاعدة بيانات، فلا نفشل إذا لم يُضبط العنوان بعد.
  // الترحيل يحتاج الاتصال المباشر لا المجمّع (pooled).
  datasource: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "" },
});
