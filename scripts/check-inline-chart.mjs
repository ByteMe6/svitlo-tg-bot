import { createCanvas, loadImage } from '@napi-rs/canvas';

const origin = process.env.INLINE_CHART_ORIGIN ?? 'http://127.0.0.1:3000';
const response = await fetch(`${origin}/api/inline-chart/19.1.jpg?lang=uk`);
if (!response.ok) throw new Error(`inline chart returned HTTP ${response.status}`);
if (!response.headers.get('content-type')?.startsWith('image/jpeg')) {
  throw new Error('inline chart is not JPEG');
}
const bytes = Buffer.from(await response.arrayBuffer());
if (Number(response.headers.get('content-length')) !== bytes.length ||
    bytes.subarray(-2).toString('hex') !== 'ffd9') {
  throw new Error('inline chart response is incomplete');
}
const image = await loadImage(bytes);
const canvas = createCanvas(image.width, image.height);
const context = canvas.getContext('2d');
context.drawImage(image, 0, 0);
const [red, green, blue] = context.getImageData(10, image.height - 10, 1, 1).data;
if (red >= 40 || green >= 40 || blue >= 40) throw new Error('inline chart bottom is unexpected');
console.log(`::notice::Inline JPEG complete: ${image.width}x${image.height}, ${bytes.length} bytes`);
