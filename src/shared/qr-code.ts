import { qrcodegen } from "./vendor/qrcodegen";
/** Local QR encoding; pairing secrets never leave the desktop to generate an image. */
export function pairingQrDataUrl(text: string): string {
  if (text.length > 500) throw Error("Pairing URL is too long.");
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
  const border = 4,
    size = qr.size + border * 2;
  let path = "";
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++)
      if (qr.getModule(x, y)) path += `M${x + border},${y + border}h1v1h-1z`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${path}" fill="black"/></svg>`)}`;
}
