import { NextRequest } from "next/server";

const markerColors: Record<string, string> = {
	City: "00c8ff",
	Airport: "c800ff",
	Park: "00ff64",
	Place: "ffff00",
};

function coordinate(value: string | null, fallback: number, limit: number) {
	const number = Number(value);
	return value?.trim() && Number.isFinite(number) && Math.abs(number) <= limit
		? number.toFixed(4)
		: fallback.toFixed(4);
}

export async function GET(request: NextRequest) {
	const { searchParams } = request.nextUrl;
	const lat = coordinate(searchParams.get("lat") ?? request.headers.get("cf-iplatitude"), 37.7749, 85.0511);
	const lon = coordinate(searchParams.get("lon") ?? request.headers.get("cf-iplongitude"), -122.4194, 180);
	const center = `${lon},${lat}`;
	const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
	if (!token) {
		return Response.json({ error: "Mapbox is not configured" }, { status: 503 });
	}

	try {
		const locations = await fetch(new URL("/conquer-earth-locations.geojson", request.url));
		if (!locations.ok) throw new Error(`Locations returned ${locations.status}`);
		const { features } = await locations.json() as GeoJSON.FeatureCollection<GeoJSON.Point, { type: string }>;

		// Native pins keep the overlay below Mapbox's 8,192-character URL limit.
		const pins = features.slice(0, 30).map(({ geometry, properties }) => {
			const [lng, lat] = geometry.coordinates;
			const color = markerColors[properties.type] ?? "ff479c";
			return `pin-s+${color}(${lng.toFixed(4)},${lat.toFixed(4)})`;
		});
		pins.push(`pin-l+00c8ff(${center})`);

		const url = new URL(`https://api.mapbox.com/styles/v1/mapbox/dark-v11/static/${pins.join(",")}/${center},1.5,0/1200x630`);
		url.searchParams.set("access_token", token);
		const image = await fetch(url);
		if (!image.ok) throw new Error(`Mapbox returned ${image.status}`);

		return new Response(image.body, {
			headers: {
				"Content-Type": image.headers.get("Content-Type") ?? "image/png",
				"Cache-Control": "public, max-age=3600, s-maxage=3600",
			},
		});
	} catch (error) {
		console.error("Error generating OG image:", error);
		return Response.json({ error: "Failed to generate image" }, { status: 502 });
	}
}
