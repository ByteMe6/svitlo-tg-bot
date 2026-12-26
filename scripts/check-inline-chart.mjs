import { createCanvas, loadImage } from '@napi-rs/canvas';

async function check(origin, label) {
  const response = await fetch(`${origin.replace(/\/$/, '')}/api/inline-chart/19.1.jpg?lang=uk`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.headers.get('content-type')?.startsWith('image/jpeg')) throw new Error('not JPEG');
  const bytes = Buffer.from(await response.arrayBuffer());
  const length = response.headers.get('content-length');
  if ((length !== null && Number(length) !== bytes.length) || bytes.subarray(-2).toString('hex') !== 'ffd9') {
    throw new Error('incomplete response');
  }
  const image = await loadImage(bytes);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const [red, green, blue] = context.getImageData(10, image.height - 10, 1, 1).data;
  if (red >= 40 || green >= 40 || blue >= 40) throw new Error('unexpected image bottom');
  console.log(`::notice::Inline ${label} JPEG complete: ${image.width}x${image.height}, ${bytes.length} bytes`);
}

await check(process.env.INLINE_CHART_ORIGIN ?? 'http://127.0.0.1:3000', 'local');
if (process.env.WEBAPP_BASE_URL) {
  try {
    await check(process.env.WEBAPP_BASE_URL, 'public');
  } catch (error) {
    const message = error instanceof Error && /^HTTP \d+$/.test(error.message) ? error.message : 'network or invalid response';
    console.log(`::warning::Inline public JPEG check failed: ${message}`);
  }
} else {
  console.log('::warning::Inline public JPEG check skipped: WEBAPP_BASE_URL is unset');
}
