#!/usr/bin/env bash
# Start an image as it runs in production, with a throwaway key and owner. Save an entry and read it
# back, see that another login is kept out and that nothing written can be read in the files, and
# make a backup.
#
#   ./scripts/smoke.sh <image>
set -euo pipefail
[ $# = 1 ] || { sed -n '2,6p' "$0"; exit 2; }

umask 077
settings=$(mktemp)
container=
finish() {
	rm -f "$settings"
	[ -z "$container" ] || { docker logs "$container" 2>&1 | tail -20; docker rm -f "$container" >/dev/null; }
}
trap finish EXIT
printf 'CANDOR_OWNER=smoke@example.com\nCANDOR_KEY=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '\n')" >"$settings"

container=$(docker run -d --read-only --tmpfs /tmp --tmpfs /data --cap-drop ALL \
	--security-opt no-new-privileges:true --memory 300m --env-file "$settings" "$1")

docker exec "$container" bun -e '
	const { readFileSync, readdirSync } = await import("node:fs");
	const at = "http://127.0.0.1:3340";
	const as = (login) => ({ "tailscale-user-login": login });
	const owner = as("smoke@example.com");
	const check = (what, yes) => {
		console.log(yes ? "ok" : "FAILED", what);
		if (!yes) process.exit(1);
	};
	for (let i = 0; i < 50 && !(await fetch(`${at}/api/health`).catch(() => null)); i++) await Bun.sleep(200);

	const page = await fetch(at, { headers: owner });
	check("the page", page.ok && (await page.text()).includes("<div id=\"root\""));

	const secret = "heron" + crypto.randomUUID();
	const sound = crypto.randomUUID();
	const put = await fetch(`${at}/api/media/${sound}`, {
		method: "PUT",
		headers: { ...owner, "content-type": "audio/mp4" },
		body: secret.repeat(50),
	});
	check("a file is saved", put.ok);
	const sync = (login, since, entries) =>
		fetch(`${at}/api/sync`, {
			method: "POST",
			headers: { ...as(login), "content-type": "application/json" },
			body: JSON.stringify({ since, entries, gone: [], journals: [] }),
		});
	const entry = {
		id: crypto.randomUUID(), journal: "journal", title: secret, at: "2027-01-04T21:30",
		doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: secret }] }] },
		mood: 1, place: secret, starred: false, deleted: null,
		media: [{ id: sound, kind: "sound", type: "audio/mp4", seconds: 1 }],
	};
	const saved = await sync("smoke@example.com", null, [{ base: 0, entry }]);
	check("an entry is saved", saved.ok && (await saved.json()).saved.length === 1);
	const read = await (await sync("smoke@example.com", null, [])).json();
	check("and read back", Bun.deepEquals(read.entries[0]?.entry, entry));
	const heard = await fetch(`${at}/api/media/${sound}`, { headers: { ...owner, range: "bytes=0-40" } });
	check("a part of the file", heard.status === 206 && (await heard.text()) === secret.repeat(2).slice(0, 41));

	for (const path of ["/", `/api/media/${sound}`, "/api/export"])
		check(`another login gets nothing from ${path}`, (await fetch(at + path, { headers: as("other@example.com") })).status === 403);
	check("another login can not sync", (await sync("other@example.com", null, [])).status === 403);

	let bytes = 0;
	for (const file of readdirSync("/data", { recursive: true, withFileTypes: true })) {
		if (!file.isFile()) continue;
		const inside = readFileSync(`${file.parentPath}/${file.name}`);
		bytes += inside.length;
		check(`nothing to read in ${file.name.replace(sound, "the file")}`, !inside.includes(secret.slice(0, 20)));
	}
	check("there was something to look at", bytes > 10_000);
'
docker exec "$container" bun server/backup.ts smoke-1
