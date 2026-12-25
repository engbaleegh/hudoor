import { NextResponse } from "next/server";
import { isExpired } from "./auth";
import { sha256 } from "./crypto";
import { db } from "./db";

export const failure = (status: number, error: string) => NextResponse.json({ error }, { status });

/** يتعرف على أداة السحب من رمزها، ومنه نعرف الشركة. */
export async function agentFrom(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  return db.agent.findUnique({ where: { tokenHash: sha256(token) }, include: { company: true } });
}

export type AgentWithCompany = NonNullable<Awaited<ReturnType<typeof agentFrom>>>;
export const agentBlocked = (agent: AgentWithCompany) => isExpired(agent.company);
