type Env = { ASSETS: { fetch(request: Request): Promise<Response> } };

export default {
  async fetch(request: Request, env: Env) {
    const file = await env.ASSETS.fetch(request);
    if (file.status !== 200 || new URL(request.url).pathname !== "/og.mp4") return file;

    // Apple probes the preview with bytes=0-1. Static assets can return the
    // entire MP4 for that request, which makes the preview fall back to a photo.
    const headers = new Headers(file.headers);
    headers.set("Accept-Ranges", "bytes");
    const range = request.headers.get("Range")?.match(/^bytes=(\d*)-(\d*)$/i);
    const validator = request.headers.get("If-Range");
    if (
      request.method !== "GET" || !range || (!range[1] && !range[2]) ||
      (validator && validator !== headers.get("ETag") && validator !== headers.get("Last-Modified"))
    ) {
      return new Response(file.body, { headers });
    }

    const data = await file.arrayBuffer();
    const size = data.byteLength;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) {
      headers.set("Content-Range", `bytes */${size}`);
      headers.delete("Content-Length");
      return new Response(null, { status: 416, headers });
    }

    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(new Uint8Array(data, start, end - start + 1), { status: 206, headers });
  },
};
