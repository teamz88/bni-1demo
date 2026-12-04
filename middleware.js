// Member Q&A and BNI 1st Choice are private: it is served only on the internal hub (bni1.omadligai.com).
// On every other host (the public bni.omadligai.com, *.vercel.app) it answers 404.
const PRIVATE_HOSTS = ['bni1.omadligai.com', 'bni-1demo.vercel.app', 'localhost', '127.0.0.1'];

export const config = { matcher: ['/member-qa', '/member-qa/:path*', '/first-choice', '/first-choice/:path*'] };

export default function middleware(request) {
  const host = new URL(request.url).hostname.toLowerCase();
  if (PRIVATE_HOSTS.includes(host)) return; // continue to the page
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}
