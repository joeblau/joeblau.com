import { getCloudflareContext } from "@opennextjs/cloudflare";
import { geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import world from "world-atlas/land-110m.json";

const land = feature(world as unknown as Topology, "land");
const grid = geoGraticule10();
const markerColors: Record<string, string> = {
	City: "#00c8ff",
	Airport: "#c800ff",
	Park: "#00ff64",
	Place: "#ffff00",
};

function coordinate(value: string | null, fallback: number, limit: number) {
	const number = Number(value);
	return value?.trim() && Number.isFinite(number) && Math.abs(number) <= limit ? number : fallback;
}

export async function GET(request: NextRequest) {
	const { searchParams } = request.nextUrl;
	const lat = coordinate(searchParams.get("lat") ?? request.headers.get("cf-iplatitude"), 37.7749, 90);
	const lon = coordinate(searchParams.get("lon") ?? request.headers.get("cf-iplongitude"), -122.4194, 180);
	const url = new URL("/conquer-earth-locations.geojson", request.url);
	const assets = process.env.NODE_ENV === "production" ? getCloudflareContext().env.ASSETS : undefined;
	const locations = assets ? await assets.fetch(url) : await fetch(url);
	if (!locations.ok) return new Response("Locations unavailable", { status: 502 });
	const { features } = await locations.json() as GeoJSON.FeatureCollection<GeoJSON.Point, { type: string }>;

	// Render from the same points as the live map. The browser's Mapbox token is URL-restricted.
	const projection = geoOrthographic().rotate([-lon, -lat]).translate([375, 375]).scale(370);
	const path = geoPath(projection).digits(1).pointRadius(3.5);
	const markers = new Map<string, string>();
	for (const location of features) {
		const point = path(location);
		if (!point) continue; // Hidden behind the globe.
		const color = markerColors[location.properties.type] ?? "#ff479c";
		markers.set(color, (markers.get(color) ?? "") + point);
	}

	return new ImageResponse(
		<div style={{ display: "flex", width: "100%", height: "100%", background: "#050607", color: "white" }}>
			<svg width="750" height="750" viewBox="0 0 750 750" style={{ position: "absolute", left: 510, top: -60 }}>
				<circle cx="375" cy="375" r="370" fill="#10151a" stroke="#414852" strokeWidth="2" />
				<path d={path(land) ?? ""} fill="#28323b" stroke="#53606b" strokeWidth="0.8" />
				<path d={path(grid) ?? ""} fill="none" stroke="#576675" strokeOpacity="0.35" strokeWidth="1" />
				{Array.from(markers, ([color, points]) => <path key={color} d={points} fill={color} />)}
				<circle cx="375" cy="375" r="12" stroke="white" strokeWidth="2" fill="none" />
				<circle cx="375" cy="375" r="5" fill="white" />
			</svg>
			<div style={{ display: "flex", flexDirection: "column", justifyContent: "center", paddingLeft: 72 }}>
				<div style={{ fontSize: 23, letterSpacing: 4, color: "#9baab8" }}>JOE BLAU</div>
				<div style={{ fontSize: 108, letterSpacing: -5, lineHeight: 1, marginTop: 24 }}>Travel</div>
				<div style={{ fontSize: 108, letterSpacing: -5, lineHeight: 1 }}>Globe</div>
				<div style={{ fontSize: 29, marginTop: 36, color: "#00c8ff" }}>{`${features.length} locations`}</div>
			</div>
		</div>,
		{ width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } },
	);
}
