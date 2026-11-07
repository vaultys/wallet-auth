import { directMode, walletHeaders, walletPreflight, walletServer } from "../../../wallet";

export const OPTIONS = walletPreflight;

export async function GET() {
  if (!directMode()) return new Response(null, { status: 404 });
  return Response.json(await walletServer().wellKnown(), { headers: walletHeaders });
}
