import { directMode, walletHeaders, walletPreflight, walletServer } from "../../../../../wallet";

export const OPTIONS = walletPreflight;

export async function POST(request: Request, { params }: { params: Promise<{ registration: string }> }) {
  if (!directMode()) return new Response(null, { status: 404 });
  const { registration } = await params;
  if (!/^[0-9a-f]{64}$/.test(registration) || !request.body) {
    return new Response("AA==", { headers: walletHeaders });
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let frame = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    frame += decoder.decode(value, { stream: true });
    if (frame.length > 256_000) {
      await reader.cancel();
      return new Response(null, { status: 413, headers: walletHeaders });
    }
  }
  const reply = await walletServer().walletFrame(registration, frame + decoder.decode());
  return new Response(reply, { headers: walletHeaders });
}
