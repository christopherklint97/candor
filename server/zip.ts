import { crc32 } from "node:zlib";

export type ZipFile = {
	name: string;
	date: Date;
	size: number;
	/** Called twice: the checksum stands before the file. */
	read(): AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
};

const BIG = 0xffffffff;

/**
 * A zip file, made while it is sent. Nothing is packed smaller, since photos and video already
 * are. Can be bigger than 4 GB as long as each file in it isn't.
 */
export async function* zip(
	files: AsyncIterable<ZipFile> | Iterable<ZipFile>,
): AsyncGenerator<Uint8Array> {
	const directory: Uint8Array[] = [];
	let offset = 0;
	for await (const { name, date, size, read } of files) {
		let sum = 0;
		for await (const bytes of read()) sum = crc32(bytes, sum);
		const text = Buffer.from(name);
		const time =
			(date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
		const day =
			(Math.max(0, date.getUTCFullYear() - 1980) << 9) |
			((date.getUTCMonth() + 1) << 5) |
			date.getUTCDate();
		// What the file's own heading and its line in the directory have in common.
		const about = Buffer.alloc(26);
		about.writeUInt16LE(45, 0); // version that is needed: 4.5, for big ones
		about.writeUInt16LE(0x0800, 2); // the name is UTF-8
		about.writeUInt16LE(time, 6);
		about.writeUInt16LE(day, 8);
		about.writeUInt32LE(sum, 10);
		about.writeUInt32LE(size, 14);
		about.writeUInt32LE(size, 18);
		about.writeUInt16LE(text.length, 22);

		const line = Buffer.alloc(46);
		line.writeUInt32LE(0x02014b50, 0);
		line.writeUInt16LE(45, 4);
		about.copy(line, 6);
		const extra = Buffer.alloc(offset >= BIG ? 12 : 0);
		if (extra.length) {
			extra.writeUInt16LE(1, 0);
			extra.writeUInt16LE(8, 2);
			extra.writeBigUInt64LE(BigInt(offset), 4);
		}
		line.writeUInt16LE(extra.length, 30);
		line.writeUInt32LE(Math.min(offset, BIG), 42);
		directory.push(line, text, extra);

		yield Buffer.concat([Buffer.from("PK\x03\x04"), about, text]);
		for await (const bytes of read()) yield bytes;
		offset += 30 + text.length + size;
	}

	const lines = Buffer.concat(directory);
	yield lines;
	const count = directory.length / 3;
	const end = Buffer.alloc(98);
	// The record for big files, where it is, and the usual one, which points to it.
	end.writeUInt32LE(0x06064b50, 0);
	end.writeBigUInt64LE(44n, 4);
	end.writeUInt16LE(45, 12);
	end.writeUInt16LE(45, 14);
	end.writeBigUInt64LE(BigInt(count), 24);
	end.writeBigUInt64LE(BigInt(count), 32);
	end.writeBigUInt64LE(BigInt(lines.length), 40);
	end.writeBigUInt64LE(BigInt(offset), 48);
	end.writeUInt32LE(0x07064b50, 56);
	end.writeBigUInt64LE(BigInt(offset + lines.length), 64);
	end.writeUInt32LE(1, 72);
	end.writeUInt32LE(0x06054b50, 76);
	end.writeUInt16LE(Math.min(count, 0xffff), 84);
	end.writeUInt16LE(Math.min(count, 0xffff), 86);
	end.writeUInt32LE(Math.min(lines.length, BIG), 88);
	end.writeUInt32LE(Math.min(offset, BIG), 92);
	// A small one gets only the usual end, which every program understands.
	yield offset < BIG && count < 0xffff ? end.subarray(76) : end;
}
