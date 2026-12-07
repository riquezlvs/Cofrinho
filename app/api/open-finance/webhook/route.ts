import { handlePluggyWebhook } from "@/lib/security/pluggyWebhook";

export async function POST(req: Request) {
  return handlePluggyWebhook(req);
}
